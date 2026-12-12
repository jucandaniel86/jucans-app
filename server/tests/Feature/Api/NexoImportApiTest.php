<?php

namespace Tests\Feature\Api;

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

    private function upload(): TestResponse
    {
        $file = UploadedFile::fake()->createWithContent('nexo.csv', file_get_contents(__DIR__.'/../../Fixtures/Payments/nexo-statement.csv'));

        return $this->post('/api/finance/import', ['provider' => 'nexo', 'file' => $file], ['Accept' => 'application/json']);
    }
}
