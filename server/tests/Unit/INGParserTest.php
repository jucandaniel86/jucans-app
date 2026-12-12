<?php

namespace Tests\Unit;

use App\Payments\Parser\INGParser;
use PHPUnit\Framework\TestCase;

class INGParserTest extends TestCase
{
    private const HEADER = ',Data,,,Detalii tranzactie,,,Debit,,Credit';

    public function test_it_reads_booking_blocks_and_preserves_provider_details(): void
    {
        $result = (new INGParser)->parse(file_get_contents(__DIR__.'/../Fixtures/Payments/ing-statement.csv'));

        $this->assertSame('ing', $result->provider);
        $this->assertSame([], $result->errors);
        $this->assertSame(
            ['debit', 'debit', 'credit', 'debit', 'debit', 'exchange', 'transfer', 'transfer', 'fee'],
            array_column($result->transactions, 'tx_type'),
        );
        [$card, , $credit, $supplier, $foreignCard, $exchange, $cash, $internal] = $result->transactions;

        $this->assertSame('2026-11-09 00:00:00', $card['transaction_date']);
        $this->assertSame('1235.6', $card['amount']);
        $this->assertSame($card['amount'], $card['amount_ron']);
        $this->assertSame('RON', $card['currency']);
        $this->assertSame('1', $card['exchange_rate']);
        $this->assertSame('2026-11-08', $card['details']['authorization_date']);
        $this->assertSame('000123', $card['details']['authorization_number']);
        $this->assertSame('Atelier RO Oras Test', $card['details']['terminal']);
        $this->assertSame('Atelier', $card['details']['merchant']);
        $this->assertSame('RO Oras Test', $card['details']['location']);
        $this->assertStringNotContainsString('0000****0000', json_encode($result, JSON_THROW_ON_ERROR));
        $this->assertStringNotContainsString('Client Test', json_encode($result, JSON_THROW_ON_ERROR));

        $this->assertSame('2345.67', $credit['amount']);
        $this->assertSame('0000000000000000000001', $credit['original_tx_id']);
        $this->assertSame($credit['original_tx_id'], $credit['details']['reference']);
        $this->assertSame("Rambursare, factura \"A\"\nPlata partiala", $credit['details']['description']);
        $this->assertSame('incoming', $credit['details']['direction']);
        $this->assertSame('Furnizor extern', $supplier['to']);
        $this->assertSame('destination-fixture', $supplier['details']['destination_account']);
        $this->assertSame("Transfer Home'Bank", $supplier['details']['original_type']);

        $this->assertSame('EUR', $foreignCard['currency']);
        $this->assertSame('30', $foreignCard['amount']);
        $this->assertSame('149.25', $foreignCard['amount_ron']);
        $this->assertSame('4.975', $foreignCard['exchange_rate']);
        $this->assertSame('30', $foreignCard['details']['original_amount']);
        $this->assertSame('EUR', $foreignCard['details']['settlement_currency']);
        $this->assertSame('4.975', $exchange['exchange_rate']);
        $this->assertSame('04217', $exchange['details']['reference']);
        $this->assertSame('foreign-account-fixture', $exchange['details']['source_account']);
        $this->assertSame('incoming', $exchange['details']['direction']);
        $this->assertSame('outgoing', $cash['details']['direction']);
        $this->assertSame('self-account-fixture', $internal['details']['destination_account']);
    }

    public function test_ids_are_stable_across_repeated_and_overlapping_exports(): void
    {
        $parser = new INGParser;
        $csv = file_get_contents(__DIR__.'/../Fixtures/Payments/ing-statement.csv');
        $first = $parser->parse($csv);
        $ids = array_column($first->transactions, 'original_tx_id');

        $this->assertSame($ids, array_column($parser->parse($csv)->transactions, 'original_tx_id'));
        $this->assertSame([
            '6d329e11f431cec69928a699ad13a00c60cfa7262afc0955c9bc472e89c0c1c2',
            'f08271467de80d1a61b3b69432800a57453b4ed8411daaa29bcd3024602fb867',
            '0000000000000000000001',
            '0000000000000000000002',
            '673ac7ae49cb3240a2e05cb3123856a65705067838e47a0e0df7251da88f700d',
            '90ec0e0de8701cd27c9f8ab1fb30d6cd5aafd335e5b7bd6cfb4b5f60eecfb972',
            '7909b2a85727e4552582cca110538004aca1238dd42eb98848b2b0e8c4fef6b4',
            '0000000000000000000003',
            '0000000000000000000004',
        ], $ids);

        $overlapStart = strpos($csv, '9 noiembrie 2026', strpos($csv, 'Numar autorizare: 000123'));
        $overlap = $parser->parse("\xEF\xBB\xBF".self::HEADER."\n".substr($csv, $overlapStart));

        $this->assertSame([], $overlap->errors);
        $this->assertSame(array_slice($ids, 1), array_column($overlap->transactions, 'original_tx_id'));
    }

    public function test_both_annual_layouts_recover_card_descriptors_without_changing_ids(): void
    {
        $parser = new INGParser;
        foreach ([7, 8] as $width) {
            $result = $parser->parse(file_get_contents(__DIR__."/../Fixtures/Payments/ing-annual-{$width}-columns.csv"));
            $this->assertSame([], $result->errors);
            $this->assertSame([
                '4c92c765c52bb5fe409411d81530eab15a7d085cdcf4e3029d79ab50a266cb0b',
                'e606fa921ca5032b54ff6e7a6225f8dd6408a1b81bb1634f00b3ff4230dfd0a0',
                '2f81875cc65f9e072620ae4c13552605131b9060fc990ae58cc537b4d40608f5',
                'd01d92aac0828db54b88671c515e6c69677d4f850e2a959b67407566b8ff44cb',
                '0000000000000000000007',
            ], array_column($result->transactions, 'original_tx_id'));
            $this->assertSame(['debit', 'debit', 'debit', 'debit', 'credit'], array_column($result->transactions, 'tx_type'));
            $this->assertSame(['12.5', '19.75', '25', '27.25', '35.8'], array_column($result->transactions, 'amount_ron'));
            [$pos, $ambiguous, $cardTransfer, $explicit] = $result->transactions;

            $this->assertSame('Atelier', $pos['to']);
            $this->assertSame('Atelier', $pos['details']['merchant']);
            $this->assertSame('Atelier RO Oras Test', $pos['details']['terminal']);
            $this->assertSame('Demo US Shop RO Oras', $ambiguous['to']);
            $this->assertSame($ambiguous['to'], $ambiguous['details']['terminal']);
            $this->assertArrayNotHasKey('merchant', $ambiguous['details']);
            $this->assertSame('Platforma', $cardTransfer['to']);
            $this->assertSame('RO Oras Test', $cardTransfer['details']['location']);
            $this->assertSame('Destinatar explicit', $explicit['to']);
            $this->assertSame('Beneficiar explicit', $explicit['details']['recipient']);
            $this->assertSame('Comerciant explicit', $explicit['details']['merchant']);
            $this->assertSame('Override RO Oras Test', $explicit['details']['terminal']);
        }
    }

    public function test_compact_monthly_header_supports_both_credit_positions(): void
    {
        $csv = <<<'CSV'
            ,Data,,,Detalii tranzactie,,,Debit,Credit
            11 noiembrie 2026,,,Incasare,,,,"91,20",
            ,,,Referinta: 0000000000000000000011,,,,,
            12 noiembrie 2026,,,Incasare,,,,,"92,35"
            ,,,Referinta: 0000000000000000000012,,,,,
            Sold final,,,,"500,00"
            CSV;

        $result = (new INGParser)->parse($csv);
        $this->assertSame([], $result->errors);
        $this->assertSame(['credit', 'credit'], array_column($result->transactions, 'tx_type'));
        $this->assertSame(['91.2', '92.35'], array_column($result->transactions, 'amount_ron'));
    }

    public function test_recognized_layout_with_unreadable_booking_rows_reports_an_error(): void
    {
        $csv = <<<'CSV'
            Data,,,Detalii tranzactie,,Debit,Credit
            ,,9 noiembrie 2026,,Cumparare POS,,,"12,50"
            CSV;

        $result = (new INGParser)->parse($csv);
        $this->assertSame([], $result->transactions);
        $this->assertSame(['No transaction rows could be read from the recognized ING layout.'], $result->errors);
    }

    public function test_invalid_and_ambiguous_blocks_are_reported_while_valid_blocks_survive(): void
    {
        $csv = self::HEADER."\n".<<<'CSV'
            31 februarie 2026,,,Incasare,,,,,"3,20",
            ,,,Referinta: 0000000000000000000001,,,,,,
            10 noiembrie 2026,,,Incasare,,,"3,21",,"3,21",
            10 noiembrie 2026,,,Incasare,,,,,"12.34,56",
            10 noiembrie 2026,,,Cumparare POS,,,"3,23",,,
            ,,,Terminal: Atelier RO Oras Test,,,,,,
            10 noiembrie 2026,,,Incasare,,,,,"3,24",
            ,,,Referinta: 0000000000000000000002,,,,,,
            10 noiembrie 2026,,,Incasare,,,,,"3,25",
            ,,,Referinta: 0000000000000000000002,,,,,,
            10 noiembrie 2026,,,Incasare,,,,,"3,26",
            ,,,Referinta: 0000000000000000000003,,,,,,
            CSV;

        $result = (new INGParser)->parse($csv);

        $this->assertSame(['0000000000000000000003'], array_column($result->transactions, 'original_tx_id'));
        $this->assertCount(5, $result->errors);
        $this->assertStringContainsString('Invalid booking date', $result->errors[0]);
        $this->assertStringContainsString('exactly one debit or credit', $result->errors[1]);
        $this->assertStringContainsString('Invalid booked amount', $result->errors[2]);
        $this->assertStringContainsString('missing reference or dated authorization', $result->errors[3]);
        $this->assertStringContainsString('ambiguous transaction identity', $result->errors[4]);
    }

    public function test_identical_fallback_evidence_is_reported_as_ambiguous(): void
    {
        $block = <<<'CSV'
            9 noiembrie 2026,,,Cumparare POS,,,"1.235,60",,,
            ,,,Terminal: Atelier RO Oras Test,,,,,,
            ,,,Data autorizarii: 08-11-2026,,,,,,
            ,,,Numar autorizare: 000123,,,,,,
            CSV;

        $result = (new INGParser)->parse(self::HEADER."\n".$block."\n".$block);

        $this->assertSame([], $result->transactions);
        $this->assertCount(1, $result->errors);
        $this->assertStringContainsString('ambiguous transaction identity', $result->errors[0]);
    }
}
