<?php

namespace Tests\Feature;

use App\Models\User;
use App\Payments\Parser\INGParser;
use App\Payments\Repositories\TransactionService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class INGImportTest extends TestCase
{
    use RefreshDatabase;

    public function test_parsed_rows_are_accepted_by_the_service_and_repeated_imports_are_skipped(): void
    {
        $user = User::create(['username' => 'ing-fixture', 'pin' => '1234']);
        $parser = new INGParser;
        $service = new TransactionService;
        $csv = file_get_contents(__DIR__.'/../Fixtures/Payments/ing-statement.csv');
        $first = $parser->parse($csv);
        $this->assertSame([], $first->errors);

        $ids = [];
        foreach ($first->transactions as $data) {
            $transaction = $service->saveTransaction($user, $data);
            $this->assertTrue($transaction->wasRecentlyCreated);
            $ids[$data['original_tx_id']] = $transaction->uuid;
        }

        foreach ($parser->parse($csv)->transactions as $data) {
            $transaction = $service->saveTransaction($user, $data);
            $this->assertFalse($transaction->wasRecentlyCreated);
            $this->assertSame($ids[$data['original_tx_id']], $transaction->uuid);
        }

        $this->assertDatabaseCount('transactions', 9);
    }

    public function test_pos_terminal_fallback_preserves_the_original_id_and_existing_recipient(): void
    {
        $csv = <<<'CSV'
            ,Data,,,Detalii tranzactie,,,Debit,,Credit
            9 noiembrie 2026,,,Cumparare POS,,,"12,50",,,
            ,,,Terminal: Atelier Demo,,,,,,
            ,,,Data autorizarii: 08-11-2026,,,,,,
            ,,,Numar autorizare: 000123,,,,,,
            9 noiembrie 2026,,,Retragere numerar,,,"20,00",,,
            ,,,Terminal: ATM Demo,,,,,,
            ,,,Data autorizarii: 08-11-2026,,,,,,
            ,,,Numar autorizare: 000124,,,,,,
            CSV;
        $parser = new INGParser;
        $result = $parser->parse($csv);
        $this->assertSame([], $result->errors);
        [$purchase, $withdrawal] = $result->transactions;
        $this->assertSame('Atelier Demo', $purchase['to']);
        $this->assertSame('bc464c3e5cbb8abf2a07a7b565248b8fff71886937f47abfd98a5e0394ac6485', $purchase['original_tx_id']);
        $this->assertSame([
            'original_type' => 'Cumparare POS',
            'authorization_number' => '000123',
            'authorization_date' => '2026-11-08',
            'terminal' => 'Atelier Demo',
            'direction' => 'outgoing',
        ], $purchase['details']);
        $this->assertNull($withdrawal['to']);

        $user = User::create(['username' => 'ing-pos-fixture', 'pin' => '1234']);
        $service = new TransactionService;
        $existing = $service->saveTransaction($user, ['to' => 'Manually corrected recipient'] + $purchase);
        $duplicate = $service->saveTransaction($user, $parser->parse($csv)->transactions[0]);

        $this->assertFalse($duplicate->wasRecentlyCreated);
        $this->assertTrue($duplicate->is($existing));
        $this->assertSame('Manually corrected recipient', $duplicate->to);
        $this->assertDatabaseCount('transactions', 1);
    }

    public function test_annual_reimports_keep_existing_uuids_and_soft_deleted_rows(): void
    {
        $user = User::create(['username' => 'ing-annual-fixture', 'pin' => '1234']);
        $parser = new INGParser;
        $service = new TransactionService;
        $path = __DIR__.'/../Fixtures/Payments';
        $first = $parser->parse(file_get_contents($path.'/ing-annual-7-columns.csv'));
        $this->assertSame([], $first->errors);
        $existing = [];
        foreach ($first->transactions as $data) {
            $oldDetails = array_diff_key($data['details'], array_flip(['terminal', 'merchant', 'location']));
            $transaction = $service->saveTransaction($user, ['to' => null, 'details' => $oldDetails] + $data);
            $existing[$data['original_tx_id']] = $transaction;
        }

        $deleted = $existing[$first->transactions[0]['original_tx_id']];
        $deleted->delete();
        foreach ([7, 8] as $width) {
            $result = $parser->parse(file_get_contents($path."/ing-annual-{$width}-columns.csv"));
            $this->assertSame([], $result->errors);
            foreach ($result->transactions as $data) {
                $duplicate = $service->saveTransaction($user, $data);
                $this->assertFalse($duplicate->wasRecentlyCreated);
                $this->assertTrue($duplicate->is($existing[$data['original_tx_id']]));
                $this->assertNull($duplicate->to);
            }
        }

        $this->assertDatabaseCount('transactions', 5);
        $this->assertSoftDeleted($deleted);
    }
}
