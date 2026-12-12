<?php

namespace Tests\Feature\Api;

use App\Models\FinanceCategory;
use App\Models\FinanceMerchant;
use App\Models\Transaction;
use App\Models\User;
use App\Payments\Services\MerchantClassificationService;
use Database\Seeders\FinanceCatalogSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class FinanceCatalogApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_aliases_are_case_insensitive_and_conflicting_matches_are_unclassified(): void
    {
        $this->seed(FinanceCatalogSeeder::class);
        $classifier = new MerchantClassificationService;
        foreach ([
            'MEGAIMAGE 0152 COMPOZI' => 'Mega Image',
            'megaimage 0280 vargesu' => 'Mega Image',
            'MEGAIMAGE 0029 VL OLTU' => 'Mega Image',
            'LIDL RO-321' => 'Lidl',
            'HELP FARM 2 - 4' => 'Help Farm',
            'apple.com/bill' => 'Apple',
            'PLAYSTATION' => 'PlayStation',
            'SC STYLE CONSTRUCT SRL' => 'Apa Bolintin',
        ] as $alias => $name) {
            $this->assertSame(FinanceMerchant::where('name', $name)->value('id'), $classifier->match($alias)['merchant_id']);
        }

        $this->assertSame([], $classifier->match('LIDLMARKET'));
        $this->assertSame([], $classifier->match('LIDL RO-321', 'APPLE.COM/BILL'));
        FinanceMerchant::create([
            'name' => 'Conflicting merchant',
            'category_id' => FinanceCategory::firstOrFail()->id,
            'aliases' => ['PLAYSTATION'],
        ]);
        $this->assertSame([], (new MerchantClassificationService)->match('PLAYSTATION'));
    }

    public function test_batch_classification_is_scoped_and_preserves_manual_assignments(): void
    {
        $this->seed(FinanceCatalogSeeder::class);
        $owner = $this->user('owner');
        $other = $this->user('other');
        $match = $this->transaction($owner, 'first', 'Unknown', ['details' => ['merchant' => 'LIDL RO-321']]);
        $this->transaction($owner, 'unknown', 'Unknown');
        $this->transaction($owner, 'manual', 'LIDL RO-321', ['category_id' => FinanceCategory::where('name', 'Other')->value('id')]);
        $deleted = $this->transaction($owner, 'deleted', 'LIDL RO-321');
        $deleted->delete();
        $this->transaction($other, 'first', 'LIDL RO-321');

        $this->postJson('/api/finance/transactions/classify')->assertUnauthorized();
        Sanctum::actingAs($owner);
        $this->postJson('/api/finance/transactions/classify')->assertExactJson(['classified' => 1, 'remaining' => 1]);
        $this->postJson('/api/finance/transactions/classify')->assertExactJson(['classified' => 0, 'remaining' => 1]);
        $this->assertSame('Unknown', $match->fresh()->to);
        $this->assertSame(['merchant' => 'LIDL RO-321'], $match->fresh()->details);
        $this->assertDatabaseHas('transactions', ['original_tx_id' => 'manual', 'merchant_id' => null]);
        $this->assertDatabaseHas('transactions', ['uuid' => $deleted->uuid, 'merchant_id' => null]);
        $this->assertDatabaseHas('transactions', ['original_tx_id' => 'first', 'user_id' => $other->id, 'merchant_id' => null]);

        DB::enableQueryLog();
        $response = $this->getJson('/api/finance/transactions')->assertOk();
        $queries = DB::getQueryLog();
        DB::disableQueryLog();
        $row = collect($response->json('data'))->firstWhere('uuid', $match->uuid);
        $this->assertSame('Lidl', $row['merchant']['name']);
        $this->assertSame('Supermarket', $row['category']['name']);
        foreach (['finance_merchants', 'finance_categories'] as $table) {
            $this->assertCount(1, array_filter($queries, fn ($query) => str_contains($query['query'], $table)));
        }
    }

    public function test_both_providers_classify_on_import_and_reimport_preserves_manual_override(): void
    {
        $this->seed(FinanceCatalogSeeder::class);
        Http::fake();
        Sanctum::actingAs($this->user('owner'));
        $nexo = <<<'CSV'
            Transaction,Type,Input Currency,Input Amount,Output Currency,Output Amount,USD Equivalent,Fee,Fee Currency,Details,Date / Time (UTC)
            DEMO-APPLE,Nexo Card Purchase,USD,-10,RON,49.50,$10,-,-,approved / apple.com/bill | Demo | ROU,2025-11-08 10:00:00
            CSV;
        $this->upload('nexo', $nexo)->assertOk()->assertJsonPath('imported', 1);
        $apple = Transaction::where('original_tx_id', 'DEMO-APPLE')->firstOrFail();
        $this->assertSame('Apple', $apple->merchant->name);
        $this->assertSame('apple.com/bill', $apple->to);

        $category = FinanceCategory::where('name', 'Other')->firstOrFail();
        $this->patchJson("/api/finance/transactions/{$apple->uuid}", ['category_id' => $category->id])
            ->assertOk()->assertJsonPath('data.category.name', 'Other');
        $this->upload('nexo', $nexo)->assertOk()->assertJsonPath('duplicates', 1);
        $this->assertSame($category->id, $apple->fresh()->category_id);

        $ing = file_get_contents(__DIR__.'/../../Fixtures/Payments/ing-statement.csv');
        $ing = str_replace('Atelier RO Oras Test', 'LIDL RO-321 RO Oras Test', $ing);
        $this->upload('ing', $ing)->assertOk()->assertJsonPath('imported', 9);
        $this->assertSame(2, Transaction::where('provider', 'ing')->whereHas('merchant', fn ($query) => $query->where('name', 'Lidl'))->count());
        Http::assertNothingSent();
    }

    public function test_admin_can_create_and_edit_catalog_and_upload_first_party_logos(): void
    {
        Storage::fake('recipe_images');
        $this->getJson('/api/finance/catalog')->assertUnauthorized();
        Sanctum::actingAs($this->user('member'));
        $this->postJson('/api/admin/finance/categories')->assertForbidden();
        $this->postJson('/api/admin/finance/merchants')->assertForbidden();

        Sanctum::actingAs($this->user('admin', true));
        $category = $this->postJson('/api/admin/finance/categories', ['name' => 'Demo', 'icon' => 'tag', 'color' => '#123456'])
            ->assertCreated()->json('data.id');
        $this->patchJson("/api/admin/finance/categories/{$category}", ['name' => 'Demo edited', 'icon' => 'cart', 'color' => '#234567'])
            ->assertOk()->assertJsonPath('data.icon', 'cart');
        $merchant = $this->post('/api/admin/finance/merchants', [
            'name' => 'Demo merchant', 'category_id' => $category, 'aliases' => ['DEMO *'],
            'logo' => UploadedFile::fake()->image('logo.png'),
        ], ['Accept' => 'application/json'])->assertCreated()->assertJsonPath('data.aliases', ['DEMO *'])->json('data.id');
        $path = FinanceMerchant::findOrFail($merchant)->logo;
        Storage::disk('recipe_images')->assertExists($path);
        $this->post("/api/admin/finance/merchants/{$merchant}", [
            '_method' => 'PATCH', 'name' => 'Demo merchant edited', 'category_id' => $category, 'aliases' => '', 'remove_logo' => '1',
        ], ['Accept' => 'application/json'])->assertOk()->assertJsonPath('data.logo_url', null)->assertJsonPath('data.aliases', []);
        Storage::disk('recipe_images')->assertMissing($path);
        $this->getJson('/api/finance/catalog')->assertOk()->assertJsonPath('merchants.0.aliases', []);
        Sanctum::actingAs($this->user('reader'));
        $this->getJson('/api/finance/catalog')->assertOk()->assertJsonMissingPath('merchants.0.aliases');
    }

    private function user(string $name, bool $admin = false): User
    {
        return User::create(['username' => $name, 'pin' => '1234', 'is_admin' => $admin]);
    }

    private function transaction(User $user, string $id, string $recipient, array $extra = []): Transaction
    {
        return Transaction::create($extra + [
            'user_id' => $user->id, 'original_tx_id' => $id, 'provider' => 'ing', 'tx_type' => 'debit',
            'transaction_date' => '2025-11-08 10:00:00', 'to' => $recipient, 'amount' => '12', 'currency' => 'RON',
        ]);
    }

    private function upload(string $provider, string $csv)
    {
        return $this->post('/api/finance/import', ['provider' => $provider, 'file' => UploadedFile::fake()->createWithContent('fixture.csv', $csv)], ['Accept' => 'application/json']);
    }
}
