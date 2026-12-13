<?php

namespace Tests\Feature\Api;

use App\Models\FinanceCategory;
use App\Models\Transaction;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class NexoImportApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_it_batches_conversion_preserves_exact_amounts_and_scopes_duplicates_to_the_user(): void
    {
        Http::preventStrayRequests();
        Http::fake([
            'https://api.frankfurter.dev/v2/providers/ecb/rates.csv*' => Http::response(
                "date,base,quote,rate\n2025-11-07,EUR,RON,5.08550\n",
            ),
        ]);
        $owner = User::create(['username' => 'nexo-owner', 'pin' => '1234']);
        $other = User::create(['username' => 'nexo-other', 'pin' => '1234']);
        Sanctum::actingAs($owner);

        $this->upload()->assertOk()
            ->assertJsonPath('parsed', 8)
            ->assertJsonPath('imported', 8)
            ->assertJsonPath('duplicates', 0)
            ->assertJsonPath('latest_imported_month', '2025-11')
            ->assertJsonPath('consolidated', 8)
            ->assertJsonCount(0, 'parsing_errors')
            ->assertJsonCount(1, 'rejected')
            ->assertJsonCount(1, 'pending')
            ->assertJsonCount(1, 'unsupported')
            ->assertJsonCount(2, 'missing_conversions');
        $rows = array_column($this->getJson('/api/finance/transactions?provider=nexo')->assertOk()->json('data'), null, 'original_tx_id');

        $this->assertSame('50.86', $rows['DEMO-PURCHASE']['amount_ron']);
        $this->assertSame('5.0855000000', $rows['DEMO-PURCHASE']['exchange_rate']);
        $this->assertSame(['source' => 'frankfurter_ecb', 'effective_date' => '2025-11-07', 'estimated' => true], $rows['DEMO-PURCHASE']['details']['exchange']);
        $this->assertSame('49.50', $rows['DEMO-RON']['amount_ron']);
        $this->assertSame('101.50', $rows['DEMO-EXACT-FX']['amount_ron']);
        $this->assertSame('5.0750000000', $rows['DEMO-EXACT-FX']['exchange_rate']);
        $this->assertNull($rows['DEMO-CRYPTO']['amount_ron']);
        $this->assertNull($rows['DEMO-CRYPTO']['exchange_rate']);
        Http::assertSentCount(1);

        $this->upload()->assertOk()
            ->assertJsonPath('imported', 0)
            ->assertJsonPath('duplicates', 8)
            ->assertJsonPath('missing_conversions', []);
        Sanctum::actingAs($other);
        $this->getJson('/api/finance/transactions?provider=nexo')->assertOk()->assertJsonCount(0, 'data');
        $this->upload()->assertOk()->assertJsonPath('imported', 8)->assertJsonPath('duplicates', 0);
        $this->assertDatabaseCount('transactions', 16);
        Http::assertSentCount(1);
    }

    public function test_manually_valued_btc_salary_counts_as_income_and_survives_reimport(): void
    {
        Http::fake();
        Sanctum::actingAs(User::create(['username' => 'salary-owner', 'pin' => '1234']));
        $catalog = $this->getJson('/api/finance/catalog')->assertOk()->json('categories');
        $this->assertEqualsCanonicalizing(['Salary', 'Social Benefits', 'Other Income'], array_column(
            array_filter($catalog, fn ($category) => $category['is_income']), 'name',
        ));
        $salary = FinanceCategory::where('name', 'Salary')->firstOrFail();
        $csv = <<<'CSV'
            Transaction,Type,Input Currency,Input Amount,Output Currency,Output Amount,USD Equivalent,Fee,Fee Currency,Details,Date / Time (UTC)
            DEMO-SALARY,Top up Crypto,BTC,0.03812345,BTC,0.03812345,$3000,-,-,approved / Example deposit,2026-10-10 14:25:30
            CSV;
        $this->upload($csv)->assertOk()->assertJsonPath('imported', 1)->assertJsonCount(1, 'missing_conversions');
        $row = Transaction::query()->sole();
        $original = $row->details;
        $url = '/api/finance/transactions/'.$row->uuid;
        $this->assertSame('transfer', $row->tx_type);
        $this->assertNull($row->category_id);
        $this->assertNull($row->amount_ron);
        $this->getJson('/api/finance/statistics?month=2026-10')->assertOk()->assertJsonPath('summary.income', '0.00');

        $this->patchJson($url, ['category_id' => $salary->id])->assertUnprocessable()
            ->assertJsonValidationErrors('category_id');
        $this->patchJson($url, ['tx_type' => 'credit', 'category_id' => $salary->id, 'amount_ron' => '13420.55'])
            ->assertOk()->assertJsonPath('data.category.name', 'Salary')
            ->assertJsonPath('data.category.is_income', true)
            ->assertJsonPath('data.amount_ron', '13420.55');
        $this->patchJson($url, ['tx_type' => 'debit'])->assertUnprocessable()
            ->assertJsonValidationErrors('category_id');

        $this->upload($csv)->assertOk()->assertJsonPath('imported', 0)->assertJsonPath('duplicates', 1)
            ->assertJsonPath('missing_conversions', []);
        $this->assertDatabaseCount('transactions', 1);
        $this->getJson($url)->assertOk()->assertJsonPath('data.tx_type', 'credit')
            ->assertJsonPath('data.category_id', $salary->id)->assertJsonPath('data.amount_ron', '13420.55')
            ->assertJsonPath('data.amount', '0.03812345')->assertJsonPath('data.currency', 'BTC')
            ->assertJsonPath('data.provider', 'nexo')->assertJsonPath('data.original_tx_id', 'DEMO-SALARY')
            ->assertJsonPath('data.transaction_date', '2026-10-10T14:25:30.000000Z')
            ->assertJsonPath('data.details', $original)->assertJsonPath('data.exchange_rate', null);
        $this->getJson('/api/finance/statistics?month=2026-10')->assertOk()->assertJsonPath('summary.income', '13420.55');
        Http::assertNothingSent();
    }

    public function test_reimport_keeps_a_deleted_row_excluded(): void
    {
        Http::fake(['https://api.frankfurter.dev/v2/providers/ecb/rates.csv*' => Http::response('Unavailable', 503)]);
        Sanctum::actingAs(User::create(['username' => 'nexo-owner', 'pin' => '1234']));
        $this->upload()->assertOk()->assertJsonPath('imported', 8);
        $uuid = Transaction::query()->where('original_tx_id', 'DEMO-PURCHASE')->value('uuid');

        $this->deleteJson("/api/finance/transactions/{$uuid}")->assertNoContent();
        $this->upload()->assertOk()->assertJsonPath('duplicates', 8)->assertJsonPath('imported', 0);
        $this->assertSoftDeleted('transactions', ['uuid' => $uuid]);
        Http::assertSentCount(1);
    }

    public function test_rate_failure_keeps_original_amounts_and_repeat_import_does_not_update_them(): void
    {
        Http::preventStrayRequests();
        Http::fake(['https://api.frankfurter.dev/v2/providers/ecb/rates.csv*' => Http::response('Unavailable', 503)]);
        Sanctum::actingAs(User::create(['username' => 'nexo-owner', 'pin' => '1234']));

        $this->upload()->assertOk()->assertJsonPath('imported', 8)->assertJsonCount(6, 'missing_conversions');
        $this->upload()->assertOk()->assertJsonPath('duplicates', 8)->assertJsonCount(0, 'missing_conversions');
        $this->assertDatabaseHas('transactions', [
            'original_tx_id' => 'DEMO-PURCHASE',
            'currency' => 'EUR',
            'amount' => '10',
            'amount_ron' => null,
            'exchange_rate' => null,
        ]);
        Http::assertSentCount(1);
    }

    private function upload(?string $csv = null): TestResponse
    {
        $file = UploadedFile::fake()->createWithContent('nexo.csv', $csv ?? file_get_contents(__DIR__.'/../../Fixtures/Payments/nexo-statement.csv'));

        return $this->post('/api/finance/import', ['provider' => 'nexo', 'file' => $file], ['Accept' => 'application/json']);
    }
}
