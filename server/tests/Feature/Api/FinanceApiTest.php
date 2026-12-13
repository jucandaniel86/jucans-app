<?php

namespace Tests\Feature\Api;

use App\Models\FinanceCategory;
use App\Models\FinanceMerchant;
use App\Models\Transaction;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Log;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;
use PDOException;
use Tests\TestCase;

class FinanceApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_endpoints_require_authentication(): void
    {
        $this->getJson('/api/finance/transactions')->assertUnauthorized();
        $this->postJson('/api/finance/import')->assertUnauthorized();
        $url = '/api/finance/transactions/00000000-0000-4000-8000-000000000001';
        $this->getJson($url)->assertUnauthorized();
        $this->patchJson($url)->assertUnauthorized();
        $this->deleteJson($url)->assertUnauthorized();
    }

    public function test_it_imports_and_skips_duplicates_using_the_authenticated_owner(): void
    {
        $owner = $this->user('owner');
        $other = $this->user('other');
        Sanctum::actingAs($owner);

        $this->upload(userId: $other->id)->assertOk()->assertExactJson([
            'parsed' => 9,
            'imported' => 9,
            'duplicates' => 0,
            'errors' => [],
            'latest_imported_month' => '2026-11',
        ]);
        $this->upload()->assertOk()->assertExactJson([
            'parsed' => 9,
            'imported' => 0,
            'duplicates' => 9,
            'errors' => [],
            'latest_imported_month' => null,
        ]);
        $this->assertDatabaseCount('transactions', 9);
        $this->assertDatabaseMissing('transactions', ['user_id' => $other->id]);

        Sanctum::actingAs($other);
        $this->getJson('/api/finance/transactions')->assertOk()->assertJsonCount(0, 'data');
        $this->upload()->assertOk()->assertJsonPath('imported', 9);
        $this->getJson('/api/finance/transactions?show_fees=1')->assertOk()->assertJsonCount(9, 'data')
            ->assertJsonPath('data.0.user_id', $other->id);
    }

    public function test_listing_validates_filters_and_paginates_newest_first(): void
    {
        Sanctum::actingAs($this->user('owner'));
        $this->upload()->assertOk();

        $this->getJson('/api/finance/transactions?start_date=2026-12-01&end_date=2026-12-31')
            ->assertOk()->assertJsonCount(0, 'data');
        $query = '/api/finance/transactions?start_date=2026-11-09&end_date=2026-11-12&provider=ing&tx_type=debit&per_page=1';
        $this->getJson($query)->assertOk()
            ->assertJsonPath('meta.total', 4)
            ->assertJsonPath('data.0.transaction_date', '2026-11-12T00:00:00.000000Z');
        $this->getJson($query.'&page=2')->assertOk()
            ->assertJsonPath('meta.current_page', 2)
            ->assertJsonPath('data.0.transaction_date', '2026-11-11T00:00:00.000000Z');
        $this->getJson('/api/finance/transactions?end_date=2026-11-10')->assertOk()
            ->assertJsonPath('meta.total', 3);
        $this->getJson('/api/finance/transactions?start_date=2026-11-12&end_date=2026-11-01')
            ->assertUnprocessable()->assertJsonValidationErrors('end_date');
    }

    public function test_it_validates_the_upload_and_reports_invalid_csv_content(): void
    {
        Sanctum::actingAs($this->user('owner'));
        $this->upload(provider: 'unsupported')->assertUnprocessable()->assertJsonValidationErrors('provider');
        $this->postJson('/api/finance/import', ['provider' => 'ing'])
            ->assertUnprocessable()->assertJsonValidationErrors('file');
        $this->post('/api/finance/import', [
            'provider' => 'ing',
            'file' => UploadedFile::fake()->createWithContent('statement.txt', 'text'),
        ], ['Accept' => 'application/json'])->assertUnprocessable()->assertJsonValidationErrors('file');
        $this->upload('A,B,C')->assertOk()->assertExactJson([
            'parsed' => 0,
            'imported' => 0,
            'duplicates' => 0,
            'errors' => ['The ING transaction header was not found.'],
            'latest_imported_month' => null,
        ]);
        $this->assertDatabaseCount('transactions', 0);
    }

    public function test_partial_failures_are_reported_without_counting_them_as_duplicates(): void
    {
        Sanctum::actingAs($this->user('owner'));
        Log::spy();
        Transaction::creating(function (Transaction $transaction) {
            if ($transaction->original_tx_id === '0000000000000000000004') {
                throw new PDOException('Sensitive database detail');
            }
        });

        $csv = file_get_contents(__DIR__.'/../../Fixtures/Payments/ing-statement.csv');
        $csv = str_replace('Sold iniţial', '99 noiembrie 2026', $csv);
        $response = $this->upload($csv)->assertOk()
            ->assertJsonPath('parsed', 9)
            ->assertJsonPath('imported', 8)
            ->assertJsonPath('duplicates', 0)
            ->assertJsonCount(2, 'errors')
            ->assertJsonPath('errors.1', 'Transaction 9: database save failed.');

        $this->assertStringContainsString('Expected exactly one debit or credit', $response->json('errors.0'));
        $this->assertStringNotContainsString('Sensitive database detail', $response->getContent());
        $this->assertDatabaseCount('transactions', 8);
    }

    public function test_fees_are_hidden_before_pagination_and_can_be_shown_explicitly(): void
    {
        Sanctum::actingAs($this->user('owner'));
        $this->upload()->assertOk();
        $this->getJson('/api/finance/transactions?per_page=1')
            ->assertOk()->assertJsonPath('meta.total', 8)->assertJsonPath('data.0.tx_type', 'transfer');
        $this->getJson('/api/finance/transactions?per_page=1&show_fees=0')
            ->assertOk()->assertJsonPath('meta.total', 8)->assertJsonPath('data.0.tx_type', 'transfer');
        $this->getJson('/api/finance/transactions?per_page=1&show_fees=1')
            ->assertOk()->assertJsonPath('meta.total', 9)->assertJsonPath('data.0.tx_type', 'fee');
    }

    public function test_category_filter_is_applied_before_pagination(): void
    {
        Sanctum::actingAs($this->user('owner'));
        $this->upload()->assertOk();
        $category = FinanceCategory::create(['name' => 'Drill-down', 'icon' => 'cart', 'color' => '#27806A']);
        $matching = Transaction::query()->where('tx_type', 'debit')->limit(2)->get();
        Transaction::query()->whereKey($matching->modelKeys())->update(['category_id' => $category->id]);

        $this->getJson("/api/finance/transactions?category_id={$category->id}&per_page=1")
            ->assertOk()->assertJsonPath('meta.total', 2)->assertJsonPath('data.0.category_id', $category->id);
        $this->getJson("/api/finance/transactions?category_id={$category->id}&per_page=1&page=2")
            ->assertOk()->assertJsonPath('data.0.category_id', $category->id)->assertJsonPath('links.next', null);
    }

    public function test_merchant_filter_is_applied_before_pagination_and_keeps_user_scope(): void
    {
        $owner = $this->user('owner');
        Sanctum::actingAs($owner);
        $this->upload()->assertOk();
        $category = FinanceCategory::create(['name' => 'Drill-down', 'icon' => 'cart', 'color' => '#27806A']);
        $merchant = FinanceMerchant::create(['name' => 'Test merchant', 'aliases' => [], 'category_id' => $category->id]);
        $matching = Transaction::query()->where('tx_type', 'debit')->limit(3)->get();
        Transaction::query()->whereKey($matching->modelKeys())->update(['merchant_id' => $merchant->id]);
        $matching->first()->delete();

        $url = "/api/finance/transactions?merchant_id={$merchant->id}&per_page=1";
        $this->getJson($url)->assertOk()->assertJsonPath('meta.total', 2)
            ->assertJsonPath('data.0.merchant_id', $merchant->id);
        $this->getJson($url.'&page=2')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.merchant_id', $merchant->id)->assertJsonPath('links.next', null);
        $this->getJson('/api/finance/transactions?merchant_id=0')->assertUnprocessable()
            ->assertJsonValidationErrors('merchant_id');

        Sanctum::actingAs($this->user('other'));
        $this->getJson($url)->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_transaction_management_is_scoped_and_preserves_provider_metadata(): void
    {
        $owner = $this->user('owner');
        Sanctum::actingAs($owner);
        $this->upload()->assertOk();
        $row = Transaction::query()->where('tx_type', 'exchange')->firstOrFail();
        $url = "/api/finance/transactions/{$row->uuid}";
        $this->getJson($url)->assertOk()->assertJsonPath('data.original_tx_id', $row->original_tx_id);
        $this->patchJson($url, ['provider' => 'nexo', 'uuid' => null, 'user_id' => 999, 'original_tx_id' => 'changed'])
            ->assertUnprocessable()->assertJsonValidationErrors(['provider', 'uuid', 'user_id', 'original_tx_id']);
        $this->patchJson($url, ['amount_ron' => '-1.00'])->assertUnprocessable()->assertJsonValidationErrors('amount_ron');
        $this->patchJson($url, [
            'to' => 'Edited merchant',
            'tx_type' => 'transfer',
            'transaction_date' => '2026-11-11 13:15:40',
            'amount_ron' => '25.42',
            'notes' => 'User note',
        ])->assertOk()
            ->assertJsonPath('data.to', 'Edited merchant')
            ->assertJsonPath('data.tx_type', 'transfer')
            ->assertJsonPath('data.amount_ron', '25.42')
            ->assertJsonPath('data.transaction_date', '2026-11-11T13:15:40.000000Z')
            ->assertJsonPath('data.details', $row->details + ['notes' => 'User note']);
        $this->patchJson($url, ['notes' => null])->assertOk()->assertJsonPath('data.details', $row->details);

        Sanctum::actingAs($this->user('other'));
        $this->getJson($url)->assertNotFound();
        $this->patchJson($url, ['to' => 'Cross-account'])->assertNotFound();
        $this->deleteJson($url)->assertNotFound();

        Sanctum::actingAs($owner);
        $this->deleteJson($url)->assertNoContent();
        $this->assertSoftDeleted($row);
        $this->getJson($url)->assertNotFound();
        $this->patchJson($url, ['to' => 'Deleted'])->assertNotFound();
        $this->getJson('/api/finance/transactions?show_fees=1')->assertOk()->assertJsonPath('meta.total', 8);
        $this->upload()->assertOk()->assertJsonPath('duplicates', 9)->assertJsonPath('imported', 0);
        $this->assertSoftDeleted($row);
    }

    public function test_manual_ing_transfer_classification_preserves_direction_and_survives_reimport(): void
    {
        Sanctum::actingAs($this->user('owner'));
        $family = FinanceCategory::where('name', 'Family Transfers')->firstOrFail();
        $csv = <<<'CSV'
            ,Data,,,Detalii tranzactie,,,Debit,,Credit
            10 noiembrie 2026,,,Incasare,,,,,"100,00",
            ,,,Referinta: 100001,,,,,,
            10 noiembrie 2026,,,Incasare,,,,,"50,00",
            ,,,Referinta: 100002,,,,,,
            10 noiembrie 2026,,,Transfer Home'Bank,,,"30,00",,,
            ,,,Referinta: 100003,,,,,,
            10 noiembrie 2026,,,Transfer Home'Bank,,,"20,00",,,
            ,,,Referinta: 100004,,,,,,
            CSV;
        $this->upload($csv)->assertOk()->assertJsonPath('imported', 4);

        $edits = [
            '100.00' => ['tx_type' => 'transfer', 'category_id' => null],
            '50.00' => ['tx_type' => 'credit', 'category_id' => $family->id],
            '30.00' => ['tx_type' => 'debit', 'category_id' => $family->id],
            '20.00' => ['tx_type' => 'transfer', 'category_id' => null],
        ];
        $rows = Transaction::all();
        foreach ($rows as $row) {
            $edit = $edits[$row->amount_ron];
            $url = "/api/finance/transactions/{$row->uuid}";
            $this->patchJson($url, $edit)->assertOk()
                ->assertJsonPath('data.tx_type', $edit['tx_type'])
                ->assertJsonPath('data.category_id', $edit['category_id'])
                ->assertJsonPath('data.details', $row->details);
        }

        $this->upload($csv)->assertOk()->assertJsonPath('imported', 0)->assertJsonPath('duplicates', 4);
        foreach ($rows as $row) {
            $stored = $row->fresh();
            $edit = $edits[$row->amount_ron];
            $direction = in_array($row->amount_ron, ['100.00', '50.00'], true) ? 'incoming' : 'outgoing';
            $this->assertSame($edit, $stored->only(['tx_type', 'category_id']));
            $this->assertSame($direction, $stored->details['direction']);
            $original = ['original_tx_id', 'amount', 'amount_ron', 'currency', 'details'];
            $this->assertSame($row->only($original), $stored->only($original));
            $this->assertTrue($row->transaction_date->equalTo($stored->transaction_date));
        }

        $this->getJson('/api/finance/statistics?month=2026-11')->assertOk()
            ->assertJsonPath('summary.income', '0.00')
            ->assertJsonPath('summary.incoming_family_transfers', '50.00')
            ->assertJsonPath('summary.family_transfers', '30.00')
            ->assertJsonPath('summary.living_expenses', '0.00')
            ->assertJsonPath('summary.total_expenses', '0.00')
            ->assertJsonPath('summary.total_outflow', '30.00')
            ->assertJsonPath('summary.net_cash_flow', '20.00');

        $internal = $rows->firstWhere('amount_ron', '100.00');
        $this->patchJson("/api/finance/transactions/{$internal->uuid}", ['category_id' => $family->id])
            ->assertUnprocessable()->assertJsonValidationErrors('tx_type');
    }

    public function test_ing_pos_corrections_and_manual_refunds_survive_reimport(): void
    {
        Sanctum::actingAs($this->user('owner'));
        $category = FinanceCategory::create(['name' => 'Groceries', 'icon' => 'cart', 'color' => '#27806A']);
        $merchant = FinanceMerchant::create(['name' => 'Market', 'category_id' => $category->id, 'aliases' => []]);
        $csv = <<<'CSV'
            ,Data,,,Detalii tranzactie,,,Debit,,Credit
            10 noiembrie 2026,,,Cumparare POS corectie,,,,,"50,00",
            ,,,Tranzactie la: Market Demo,,,,,,
            ,,,Referinta: 0000000000000000000011,,,,,,
            11 noiembrie 2026,,,Incasare via card,,,,,"24,00",
            ,,,Referinta: 0000000000000000000012,,,,,,
            12 noiembrie 2026,,,Cumparare POS corectie,,,"3,00",,,
            ,,,Referinta: 0000000000000000000013,,,,,,
            CSV;
        $this->upload($csv)->assertOk()->assertJsonPath('imported', 3)->assertJsonPath('errors', []);
        [$correction, $credit, $debit] = Transaction::orderBy('transaction_date')->get();
        $this->assertSame('refund', $correction->tx_type);
        $this->assertSame('Market Demo', $correction->to);
        $this->assertSame('incoming', $correction->details['direction']);
        $this->assertSame('credit', $credit->tx_type);
        $this->assertSame('debit', $debit->tx_type);
        $this->patchJson("/api/finance/transactions/{$debit->uuid}", ['tx_type' => 'refund'])
            ->assertUnprocessable()->assertJsonValidationErrors('tx_type');

        $this->patchJson("/api/finance/transactions/{$credit->uuid}", [
            'tx_type' => 'refund', 'category_id' => $category->id, 'merchant_id' => $merchant->id,
        ])->assertOk()->assertJsonPath('data.tx_type', 'refund')->assertJsonPath('data.details', $credit->details);
        $this->upload($csv)->assertOk()->assertJsonPath('duplicates', 3)->assertJsonPath('imported', 0);

        $stored = $credit->fresh();
        $this->assertSame('refund', $stored->tx_type);
        $this->assertSame($category->id, $stored->category_id);
        $this->assertSame($merchant->id, $stored->merchant_id);
        $this->assertTrue($credit->transaction_date->equalTo($stored->transaction_date));
        $original = ['original_tx_id', 'amount', 'amount_ron', 'currency', 'details'];
        $this->assertSame($credit->only($original), $stored->only($original));
        $this->getJson('/api/finance/transactions?tx_type=refund')->assertOk()->assertJsonCount(2, 'data');

        $this->patchJson("/api/finance/transactions/{$correction->uuid}", ['tx_type' => 'credit'])
            ->assertOk()->assertJsonPath('data.tx_type', 'credit');
        $this->upload($csv)->assertOk()->assertJsonPath('duplicates', 3)->assertJsonPath('imported', 0);
        $this->assertSame('credit', $correction->fresh()->tx_type);
    }

    public function test_ing_cash_withdrawals_set_a_default_without_overriding_rules_or_reimports(): void
    {
        Sanctum::actingAs($this->user('owner'));
        $category = FinanceCategory::where('name', FinanceCategory::CASH_WITHDRAWALS)->firstOrFail();
        $override = FinanceCategory::create(['name' => 'Manual', 'icon' => 'tag', 'color' => '#27806A']);
        $this->postJson('/api/finance/classification-rules', [
            'provider' => 'ing', 'direction' => 'outgoing', 'counterparty' => 'ATM Override',
            'tx_type' => 'debit', 'category_id' => null,
        ])->assertCreated();
        $csv = <<<'CSV'
            ,Data,,,Detalii tranzactie,,,Debit,,Credit
            10 noiembrie 2026,,,Retragere numerar,,,"50,00",,,
            ,,,Referinta: 0000000000000000000011,,,,,,
            11 noiembrie 2026,,,Retragere numerar,,,"24,00",,,
            ,,,Beneficiar: ATM Override,,,,,,
            ,,,Referinta: 0000000000000000000012,,,,,,
            12 noiembrie 2026,,,Transfer între conturile proprii,,,"3,00",,,
            ,,,Referinta: 0000000000000000000013,,,,,,
            CSV;
        $this->upload($csv)->assertOk()->assertJsonPath('imported', 3)->assertJsonPath('errors', []);
        [$cash, $rule, $transfer] = Transaction::orderBy('transaction_date')->get();
        $this->assertSame('debit', $cash->tx_type);
        $this->assertSame($category->id, $cash->category_id);
        $this->assertSame('50.00', $cash->amount_ron);
        $this->assertSame('Retragere numerar', $cash->details['original_type']);
        $this->assertSame('debit', $rule->tx_type);
        $this->assertNull($rule->category_id);
        $this->assertSame('rule', $rule->classification_source);
        $this->assertSame('transfer', $transfer->tx_type);
        $this->assertNull($transfer->category_id);

        $this->patchJson("/api/finance/transactions/{$cash->uuid}", ['category_id' => $override->id])->assertOk();
        $this->upload($csv)->assertOk()->assertJsonPath('duplicates', 3)->assertJsonPath('imported', 0);
        $this->assertSame($override->id, $cash->fresh()->category_id);
        $this->assertSame('manual', $cash->fresh()->classification_source);
        $this->assertSame('rule', $rule->fresh()->classification_source);
        $this->assertNull($rule->fresh()->category_id);
        $this->assertSame('transfer', $transfer->fresh()->tx_type);
    }

    private function upload(?string $csv = null, string $provider = 'ing', ?int $userId = null): TestResponse
    {
        return $this->post('/api/finance/import', [
            'provider' => $provider,
            'file' => UploadedFile::fake()->createWithContent(
                'statement.csv',
                $csv ?? file_get_contents(__DIR__.'/../../Fixtures/Payments/ing-statement.csv'),
            ),
            'user_id' => $userId,
        ], ['Accept' => 'application/json']);
    }

    private function user(string $username): User
    {
        return User::create(['username' => $username, 'pin' => '1234']);
    }
}
