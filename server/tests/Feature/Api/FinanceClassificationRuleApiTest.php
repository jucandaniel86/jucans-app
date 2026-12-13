<?php

namespace Tests\Feature\Api;

use App\Models\FinanceCategory;
use App\Models\Transaction;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class FinanceClassificationRuleApiTest extends TestCase
{
    use RefreshDatabase;

    private const RULES = '/api/finance/classification-rules';

    private const RETROACTIVE = self::RULES.'/retroactive';

    private const STATEMENT = <<<'CSV'
        Data,,,Detalii tranzactie,,Debit,Credit
        1 noiembrie 2026,,,Incasare,,,"125,50"
        ,,,Ordonator: Client Test,,,
        ,,,Referinta: 0000000000000000000011,,,
        2 noiembrie 2026,,,Transfer Home'Bank,,"25,00",
        ,,,Beneficiar: Beneficiar Test,,,
        ,,,Telefon beneficiar: 00 40 (799) 000-001,,,
        ,,,Referinta: 0000000000000000000012,,,
        3 noiembrie 2026,,,Incasare,,,"10,00"
        ,,,Ordonator: Client Test Secundar,,,
        ,,,Referinta: 0000000000000000000013,,,
        CSV;

    protected function setUp(): void
    {
        parent::setUp();

        config(['app.key' => 'base64:'.base64_encode(str_repeat('x', 32))]);
    }

    public function test_rules_are_private_and_apply_to_exact_incoming_names_and_outgoing_phones(): void
    {
        $this->getJson(self::RULES)->assertUnauthorized();
        $this->postJson(self::RETROACTIVE)->assertUnauthorized();
        $owner = $this->user('owner');
        $other = $this->user('other');
        Sanctum::actingAs($owner);
        $salary = FinanceCategory::where('name', 'Salary')->firstOrFail();
        $this->postJson(self::RULES, $this->rule() + ['user_id' => $other->id])
            ->assertUnprocessable()->assertJsonValidationErrors('user_id');
        $rule = $this->postJson(self::RULES, $this->rule([
            'counterparty' => ' CLIENT   TEST ', 'tx_type' => 'credit', 'category_id' => $salary->id,
        ]))->assertCreated()->assertJsonPath('data.counterparty', 'client test')->json('data.id');
        $this->postJson(self::RULES, $this->rule([
            'direction' => 'outgoing', 'counterparty' => '+40 799-000.001',
        ]))->assertCreated()->assertJsonPath('data.counterparty', '40799000001');
        $this->postJson(self::RULES, $this->rule(['tx_type' => 'debit']))
            ->assertUnprocessable()->assertJsonValidationErrors('tx_type');

        DB::flushQueryLog();
        DB::enableQueryLog();
        $this->upload()->assertOk()->assertJsonPath('imported', 3);
        $ruleQueries = array_filter(DB::getQueryLog(), fn ($entry) => str_contains($entry['query'], 'finance_classification_rules'));
        DB::disableQueryLog();
        $this->assertCount(1, $ruleQueries);
        [$incoming, $outgoing, $partial] = Transaction::whereBelongsTo($owner)->orderBy('transaction_date')->get();
        $this->assertSame($salary->id, $incoming->category_id);
        $this->assertSame('incoming', $incoming->details['direction']);
        $this->assertSame('transfer', $outgoing->tx_type);
        $this->assertSame('outgoing', $outgoing->details['direction']);
        $this->assertSame('00 40 (799) 000-001', $outgoing->details['counterparty_phone']);
        $this->assertNull($partial->category_id);

        $this->patchJson("/api/finance/transactions/{$incoming->uuid}", ['category_id' => null])->assertOk();
        $this->upload()->assertOk()->assertJsonPath('duplicates', 3)->assertJsonPath('imported', 0);
        $this->assertSame('manual', $incoming->fresh()->classification_source);
        $this->assertNull($incoming->fresh()->category_id);
        $this->assertSame('transfer', $outgoing->fresh()->tx_type);

        Sanctum::actingAs($other);
        $this->getJson(self::RULES)->assertOk()->assertJsonPath('total', 0);
        $this->deleteJson(self::RULES.'/'.$rule)->assertNotFound();
        $this->upload()->assertOk()->assertJsonPath('imported', 3);
        $this->assertSame(['credit', 'debit', 'credit'], Transaction::whereBelongsTo($other)
            ->orderBy('transaction_date')->pluck('tx_type')->all());
        $this->assertSame(0, Transaction::whereBelongsTo($other)->whereNotNull('category_id')->count());
    }

    public function test_conflicting_targets_are_skipped_on_import_and_retroactive_application(): void
    {
        $owner = $this->user('owner');
        Sanctum::actingAs($owner);
        $rule = $this->postJson(self::RULES, $this->rule([
            'direction' => 'outgoing', 'counterparty' => '+40799000001',
        ]))->assertCreated()->json('data.id');
        $this->postJson(self::RULES, $this->rule([
            'direction' => 'outgoing', 'counterparty' => 'Beneficiar Test', 'tx_type' => 'debit',
            'category_id' => FinanceCategory::where('name', 'Family Transfers')->value('id'),
        ]))->assertCreated();

        $this->upload()->assertOk()->assertJsonPath('imported', 3);
        $outgoing = Transaction::where('original_tx_id', '0000000000000000000012')->firstOrFail();
        $this->assertSame('debit', $outgoing->tx_type);
        $this->assertNull($outgoing->category_id);
        $preview = $this->postJson(self::RETROACTIVE)->assertOk()
            ->assertJsonPath('conflicts', 1)->assertJsonPath('matched', 0)->json('preview_token');
        $this->postJson(self::RETROACTIVE, ['dry_run' => false, 'preview_token' => $preview])
            ->assertOk()->assertJsonPath('updated', 0);
        $this->deleteJson(self::RULES.'/'.$rule)->assertNoContent();
        $this->postJson(self::RETROACTIVE, ['dry_run' => false, 'preview_token' => $preview])->assertConflict();
        $this->assertNull($outgoing->fresh()->category_id);
        $this->postJson(self::RETROACTIVE)->assertOk()->assertJsonPath('conflicts', 0)->assertJsonPath('matched', 1);
    }

    public function test_creation_reuses_identical_rules_and_rejects_an_existing_conflicting_target(): void
    {
        Sanctum::actingAs($this->user('owner'));
        $id = $this->postJson(self::RULES, $this->rule())->assertCreated()->json('data.id');
        $this->postJson(self::RULES, $this->rule(['counterparty' => 'CLIENT   TEST', 'category_id' => null]))
            ->assertOk()->assertJsonPath('data.id', $id);
        $this->postJson(self::RULES, $this->rule(['tx_type' => 'credit']))->assertConflict();
        $this->assertDatabaseCount('finance_classification_rules', 1);
    }

    public function test_internal_transfer_rule_accepts_an_original_ing_sender_without_recipient_or_category(): void
    {
        Sanctum::actingAs($this->user('owner'));
        $this->upload()->assertOk()->assertJsonPath('imported', 3);
        $incoming = Transaction::where('original_tx_id', '0000000000000000000011')->firstOrFail();
        $this->assertNull($incoming->to);

        $saved = $this->patchJson("/api/finance/transactions/{$incoming->uuid}", [
            'tx_type' => 'transfer', 'category_id' => null,
        ])->assertOk()->assertJsonPath('data.tx_type', 'transfer')
            ->assertJsonPath('data.to', null)
            ->assertJsonPath('data.merchant_id', null)
            ->assertJsonPath('data.category_id', null)
            ->assertJsonPath('data.details.direction', 'incoming')
            ->assertJsonPath('data.details.sender', 'Client Test');

        $this->postJson(self::RULES, [
            'provider' => 'ing',
            'direction' => $saved->json('data.details.direction'),
            'counterparty' => $saved->json('data.details.sender'),
            'tx_type' => 'transfer',
            'category_id' => null,
        ])->assertCreated()->assertJsonPath('data.direction', 'incoming')
            ->assertJsonPath('data.counterparty', 'client test')
            ->assertJsonPath('data.category_id', null);

        $this->postJson(self::RULES, $this->rule([
            'direction' => 'outgoing', 'counterparty' => 'Beneficiar Test',
        ]))->assertCreated()->assertJsonPath('data.direction', 'outgoing');
        $this->postJson(self::RULES, $this->rule(['counterparty' => '   ']))
            ->assertUnprocessable()->assertJsonValidationErrors('counterparty');

        $this->postJson(self::RETROACTIVE)->assertOk()
            ->assertJsonPath('matched', 1)->assertJsonPath('totals.0.direction', 'outgoing');
    }

    public function test_retroactive_preview_totals_protect_manual_and_legacy_classifications(): void
    {
        $owner = $this->user('owner');
        Sanctum::actingAs($owner);
        $this->upload()->assertOk()->assertJsonPath('imported', 3);
        [$incoming, $manual, $legacy] = Transaction::orderBy('transaction_date')->get();
        $legacy->update(['classification_source' => null, 'details' => $incoming->details]);
        $this->patchJson("/api/finance/transactions/{$manual->uuid}", ['tx_type' => 'debit'])->assertOk();
        $other = $this->user('other');
        $foreign = Transaction::create(array_replace($incoming->getAttributes(), [
            'user_id' => $other->id, 'details' => $incoming->details, 'classification_source' => null,
        ]));
        $deleted = $incoming->replicate();
        $deleted->original_tx_id = 'deleted-test';
        $deleted->save();
        $deleted->delete();

        $this->postJson(self::RULES, $this->rule())->assertCreated();
        $this->postJson(self::RULES, $this->rule([
            'direction' => 'outgoing', 'counterparty' => '+40 799000001',
        ]))->assertCreated();

        $unreviewed = $this->postJson(self::RETROACTIVE)->assertOk()
            ->assertJsonPath('dry_run', true)
            ->assertJsonPath('matched', 1)
            ->assertJsonPath('updated', 0)
            ->assertJsonPath('legacy_needs_review', 1)
            ->assertJsonPath('legacy_sample_uuids.0', $legacy->uuid)
            ->assertJsonPath('totals.0.amount', '125.50000000')
            ->assertJsonPath('totals.0.amount_ron', '125.50')->json('preview_token');
        $this->assertSame('credit', $incoming->fresh()->tx_type);

        $reviewed = ['reviewed_legacy_uuids' => [$legacy->uuid, $foreign->uuid]];
        $this->postJson(self::RETROACTIVE, $reviewed + ['dry_run' => false, 'preview_token' => $unreviewed])
            ->assertUnprocessable()->assertJsonValidationErrors('preview_token');
        $preview = $this->postJson(self::RETROACTIVE, $reviewed)->assertOk()
            ->assertJsonPath('matched', 2)->assertJsonPath('totals.0.amount_ron', '135.50')->json('preview_token');
        $this->postJson(self::RETROACTIVE, $reviewed + ['dry_run' => false, 'preview_token' => $preview])->assertOk()
            ->assertJsonPath('updated', 2);
        $preview = $this->postJson(self::RETROACTIVE, $reviewed)->assertOk()->json('preview_token');
        $this->postJson(self::RETROACTIVE, $reviewed + ['dry_run' => false, 'preview_token' => $preview])->assertOk()
            ->assertJsonPath('updated', 0)->assertJsonPath('matched', 0);
        $this->assertSame('debit', $manual->fresh()->tx_type);
        $this->assertSame('credit', $foreign->fresh()->tx_type);
        $this->assertSame('credit', $deleted->fresh()->tx_type);
        $stored = $incoming->fresh();
        $this->assertSame('transfer', $stored->tx_type);
        $original = ['original_tx_id', 'amount', 'amount_ron', 'currency', 'details'];
        $this->assertSame($incoming->only($original), $stored->only($original));
        $this->assertTrue($incoming->transaction_date->equalTo($stored->transaction_date));
    }

    public function test_matching_uses_the_provider_and_reports_unvalued_amounts_separately(): void
    {
        Sanctum::actingAs($this->user('owner'));
        $csv = <<<'CSV'
            Transaction,Type,Input Currency,Input Amount,Output Currency,Output Amount,USD Equivalent,Fee,Fee Currency,Details,Date / Time (UTC)
            DEMO-RULE,Top up Crypto,BTC,0.03812345,BTC,0.03812345,$3000,-,-,approved / Client Test,2026-10-10 14:25:30
            CSV;
        $salary = FinanceCategory::where('name', 'Salary')->firstOrFail();
        $rule = $this->rule(['tx_type' => 'credit', 'category_id' => $salary->id]);
        $this->postJson(self::RULES, $rule)->assertCreated();
        $this->upload('nexo', $csv)->assertOk()->assertJsonPath('imported', 1);
        $row = Transaction::where('original_tx_id', 'DEMO-RULE')->firstOrFail();
        $this->assertSame('transfer', $row->tx_type);

        $this->postJson(self::RULES, array_replace($rule, ['provider' => 'nexo']))->assertCreated();
        $this->postJson(self::RETROACTIVE)->assertOk()->assertJsonPath('matched', 1)
            ->assertJsonPath('totals.0.currency', 'BTC')
            ->assertJsonPath('totals.0.amount', '0.03812345')
            ->assertJsonPath('totals.0.amount_ron', null)
            ->assertJsonPath('totals.0.missing_amount_ron', 1);

        $this->upload('nexo', str_replace('DEMO-RULE', 'DEMO-RULE-NEW', $csv))->assertOk()->assertJsonPath('imported', 1);
        $this->assertDatabaseHas('transactions', [
            'original_tx_id' => 'DEMO-RULE-NEW', 'tx_type' => 'credit', 'category_id' => $salary->id, 'amount_ron' => null,
        ]);
    }

    public function test_grouped_preview_paginates_all_candidates_and_binds_bulk_selection_to_confirmation(): void
    {
        $owner = $this->user('owner');
        Sanctum::actingAs($owner);
        $uuid = fn (int $number) => sprintf('00000000-0000-4000-8000-%012d', $number);
        $incoming = [
            'user_id' => $owner->id, 'provider' => 'ing', 'tx_type' => 'credit',
            'transaction_date' => '2026-11-10 00:00:00', 'to' => null, 'amount' => '2.50', 'amount_ron' => null,
            'details' => json_encode(['sender' => 'Client Test', 'direction' => 'incoming']),
        ];
        $rows = [];
        for ($number = 1; $number <= 105; $number++) {
            $rows[] = $incoming + [
                'uuid' => $uuid($number), 'original_tx_id' => "history-{$number}",
                'currency' => $number <= 100 ? 'RON' : 'EUR',
            ];
        }
        $outgoing = array_replace($incoming, [
            'tx_type' => 'debit', 'currency' => 'RON', 'to' => 'Beneficiar Test',
        ]);
        $rows[] = array_replace($outgoing, [
            'uuid' => $uuid(106), 'original_tx_id' => 'history-106',
            'details' => json_encode(['recipient' => 'Beneficiar Test', 'direction' => 'outgoing']),
        ]);
        $rows[] = array_replace($outgoing, [
            'uuid' => $uuid(107), 'original_tx_id' => 'history-107',
            'details' => json_encode([
                'recipient' => 'Beneficiar Test', 'direction' => 'outgoing', 'counterparty_phone' => '+40799000001',
            ]),
        ]);
        Transaction::query()->insert($rows);

        $incomingRule = $this->postJson(self::RULES, $this->rule())->assertCreated()->json('data.id');
        $outgoingRule = $this->postJson(self::RULES, $this->rule([
            'direction' => 'outgoing', 'counterparty' => 'Beneficiar Test',
        ]))->assertCreated()->json('data.id');
        $this->postJson(self::RULES, $this->rule([
            'direction' => 'outgoing', 'counterparty' => '+40799000001', 'tx_type' => 'debit',
            'category_id' => FinanceCategory::where('name', 'Family Transfers')->value('id'),
        ]))->assertCreated();

        DB::flushQueryLog();
        DB::enableQueryLog();
        $first = $this->postJson(self::RETROACTIVE, [
            'selection' => [], 'rule_id' => $incomingRule, 'per_page' => 50,
        ])->assertOk();
        $queries = DB::getQueryLog();
        DB::disableQueryLog();
        $this->assertCount(2, $queries);
        $first->assertJsonPath('matched', 0)->assertJsonPath('conflicts', 1)
            ->assertJsonCount(2, 'groups')->assertJsonPath('groups.0.count', 105)
            ->assertJsonPath('groups.1.count', 1)
            ->assertJsonPath('groups.0.totals.0.amount', '250.00000000')
            ->assertJsonPath('groups.0.totals.1.amount', '12.50000000')
            ->assertJsonPath('candidates.total', 105)->assertJsonCount(50, 'candidates.data')
            ->assertJsonPath('candidates.data.0', [
                'uuid' => $uuid(1), 'transaction_date' => '2026-11-10T00:00:00.000000Z',
                'counterparty' => 'Client Test', 'provider' => 'ing', 'direction' => 'incoming',
                'amount' => '2.50000000', 'currency' => 'RON',
                'current' => ['tx_type' => 'credit', 'category_id' => null, 'category_name' => null],
                'proposed' => ['tx_type' => 'transfer', 'category_id' => null, 'category_name' => null],
                'legacy' => true, 'selected' => false,
            ]);
        $this->postJson(self::RETROACTIVE, [
            'selection' => [], 'rule_id' => $outgoingRule,
        ])->assertOk()->assertJsonCount(1, 'candidates.data')->assertJsonPath('candidates.data.0.uuid', $uuid(106));

        $selection = [
            'rule_ids' => [$incomingRule],
            'include_uuids' => [$uuid(107)], // Explicit selection still cannot include a conflict.
            'exclude_uuids' => [$uuid(1)],
        ];
        $preview = $this->postJson(self::RETROACTIVE, [
            'selection' => $selection, 'rule_id' => $incomingRule, 'page' => 3, 'per_page' => 50,
        ])->assertOk()
            ->assertJsonPath('matched', 104)->assertJsonPath('groups.0.selected_count', 104)
            ->assertJsonPath('selected_amounts', [
                ['currency' => 'RON', 'amount' => '247.50000000'],
                ['currency' => 'EUR', 'amount' => '12.50000000'],
            ])
            ->assertJsonCount(5, 'candidates.data')->assertJsonPath('candidates.data.0.uuid', $uuid(101))
            ->assertJsonPath('candidates.data.4.selected', true)->json('preview_token');

        $request = ['dry_run' => false, 'preview_token' => $preview];
        $this->postJson(self::RETROACTIVE, $request + ['selection' => ['rule_ids' => [$incomingRule]]])
            ->assertUnprocessable()->assertJsonValidationErrors('preview_token');
        Transaction::whereKey($uuid(2))->update(['classification_source' => 'manual']);
        $this->postJson(self::RETROACTIVE, $request + ['selection' => $selection])->assertConflict();
        $this->assertSame(0, Transaction::where('tx_type', 'transfer')->count());

        $fresh = $this->postJson(self::RETROACTIVE, ['selection' => $selection])
            ->assertOk()->assertJsonPath('matched', 103)->json('preview_token');
        $this->postJson(self::RETROACTIVE, ['dry_run' => false, 'preview_token' => $fresh, 'selection' => $selection])
            ->assertOk()->assertJsonPath('updated', 103);
        $this->assertDatabaseHas('transactions', ['uuid' => $uuid(1), 'tx_type' => 'credit']);
        $this->assertDatabaseHas('transactions', ['uuid' => $uuid(2), 'tx_type' => 'credit', 'classification_source' => 'manual']);
        $this->assertDatabaseHas('transactions', ['uuid' => $uuid(107), 'tx_type' => 'debit', 'category_id' => null]);
    }

    private function rule(array $overrides = []): array
    {
        return $overrides + [
            'provider' => 'ing', 'direction' => 'incoming', 'counterparty' => 'Client Test', 'tx_type' => 'transfer',
        ];
    }

    private function upload(string $provider = 'ing', string $csv = self::STATEMENT): TestResponse
    {
        return $this->post('/api/finance/import', [
            'provider' => $provider,
            'file' => UploadedFile::fake()->createWithContent('statement.csv', $csv),
        ], ['Accept' => 'application/json']);
    }

    private function user(string $name): User
    {
        return User::create(['username' => $name, 'pin' => '1234']);
    }
}
