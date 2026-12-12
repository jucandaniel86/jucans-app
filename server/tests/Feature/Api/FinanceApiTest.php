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
