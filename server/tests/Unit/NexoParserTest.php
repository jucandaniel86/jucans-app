<?php

namespace Tests\Unit;

use App\Payments\Parser\NexoParser;
use PHPUnit\Framework\TestCase;

class NexoParserTest extends TestCase
{
    public function test_it_normalizes_the_export_and_consolidates_only_linked_technical_records(): void
    {
        $csv = file_get_contents(__DIR__.'/../Fixtures/Payments/nexo-statement.csv');
        $result = (new NexoParser)->parse("\xEF\xBB\xBF".$csv);
        $rows = array_column($result->transactions, null, 'original_tx_id');

        $this->assertSame('nexo', $result->provider);
        $this->assertCount(8, $rows);
        $this->assertSame(8, $result->consolidated);
        $this->assertSame([], $result->errors);
        $this->assertStringContainsString('status is rejected', $result->rejected[0]);
        $this->assertStringContainsString('status is pending', $result->pending[0]);
        $this->assertStringContainsString('Interest is not confirmed as received', $result->unsupported[0]);

        $purchase = $rows['DEMO-PURCHASE'];
        $this->assertSame('debit', $purchase['tx_type']);
        $this->assertSame('10', $purchase['amount']);
        $this->assertSame('EUR', $purchase['currency']);
        $this->assertSame('$999.99', $purchase['details']['usd_equivalent']);
        $this->assertSame('Demo Shop, "Example"', $purchase['to']);
        $this->assertSame('approved', $purchase['details']['status']);
        $this->assertSame('2025-11-08 10:00:00', $purchase['transaction_date']);
        $this->assertSame('2025-11-08T10:00:00Z', $purchase['details']['timestamp_utc']);
        $this->assertEqualsCanonicalizing(
            ['DEMO-SETTLE', 'DEMO-CARD-FX', 'DEMO-CARD-CREDIT', 'DEMO-CARD-PAYMENT'],
            array_column($purchase['details']['linked_transactions'], 'original_tx_id'),
        );
        $this->assertArrayNotHasKey('DEMO-CARD-FX', $rows);
        $this->assertSame('fee', $rows['DEMO-FEE']['tx_type']);
        $this->assertSame('0.2', $rows['DEMO-FEE']['amount']);

        $withdrawal = $rows['DEMO-EXTERNAL'];
        $this->assertSame('transfer', $withdrawal['tx_type']);
        $this->assertSame('outgoing', $withdrawal['details']['direction']);
        $this->assertSame('22', $withdrawal['amount']);
        $this->assertSame('2', $withdrawal['details']['fee_amount']);
        $this->assertSame('EURX', $withdrawal['details']['input_currency']);
        $this->assertSame('DEMO-EXTERNAL-PAYMENT', $withdrawal['details']['linked_transactions'][0]['original_tx_id']);
        $this->assertSame('44', $rows['DEMO-ATM']['amount']);
        $this->assertSame('EUR', $rows['DEMO-ATM']['currency']);
        $this->assertCount(2, $rows['DEMO-ATM']['details']['linked_transactions']);

        $this->assertSame('exchange', $rows['DEMO-EXCHANGE']['tx_type']);
        $this->assertSame('0.00040001', $rows['DEMO-EXCHANGE']['amount']);
        $this->assertSame('BTC', $rows['DEMO-EXCHANGE']['currency']);
        $this->assertSame('incoming', $rows['DEMO-CRYPTO']['details']['direction']);
        $this->assertSame('49.5', $rows['DEMO-RON']['amount_ron']);
        $this->assertSame('101.5', $rows['DEMO-EXACT-FX']['amount_ron']);
        $this->assertSame('nexo_csv', $rows['DEMO-EXACT-FX']['details']['exchange']['source']);
    }

    public function test_same_timestamp_is_not_enough_and_ambiguous_matches_keep_separate_purchases(): void
    {
        $csv = <<<'CSV'
            Transaction,Type,Input Currency,Input Amount,Output Currency,Output Amount,USD Equivalent,Fee,Fee Currency,Details,Date / Time (UTC)
            DEMO-ONE,Nexo Card Purchase,USD,-10,EUR,10,$10,-,-,approved / First shop,2025-11-08 10:00:00
            DEMO-TWO,Nexo Card Purchase,USD,-10,EUR,10,$10,-,-,approved / Second shop,2025-11-08 10:00:00
            DEMO-AMBIGUOUS,Credit Card Fiatx Exchange To Withdraw,EURX,-10,EUR,10,$10,-,-,approved / EUR,2025-11-08 10:00:00
            DEMO-UNRELATED,Exchange,BTC,-0.0002,EUR,20,$20,-,-,approved / Nexo Card / Exchange BTC to EUR,2025-11-08 10:00:00
            DEMO-USD,Nexo Card Transaction Fee,xUSD,-1,xUSD,1,$1,-,-,approved / 2.00% Exchange Fee,2025-11-08 10:00:00
            CSV;

        $result = (new NexoParser)->parse($csv);

        $this->assertSame(['DEMO-ONE', 'DEMO-TWO', 'DEMO-USD'], array_column($result->transactions, 'original_tx_id'));
        $this->assertSame(0, $result->consolidated);
        $this->assertCount(2, $result->unsupported);
        $this->assertStringContainsString('ambiguous', $result->unsupported[0]);
        $this->assertSame('USD', $result->transactions[2]['currency']);
        $this->assertSame('xUSD', $result->transactions[2]['details']['output_currency']);
    }

    public function test_it_imports_confirmed_interest_and_consolidates_a_complete_repayment_chain(): void
    {
        $csv = <<<'CSV'
            Transaction,Type,Credit Line,Input Currency,Input Amount,Output Currency,Output Amount,USD Equivalent,Fee,Fee Currency,Details,Date / Time (UTC)
            DEMO-YIELD,Interest,,BTC,0.00000008,BTC,0.00000008,$0.01,-,-,approved / Savings interest received,2025-11-08 10:00:00
            DEMO-SALE,Manual Sell Order,Classic,BTC,-0.00040001,BTC,0,$40,-,-,approved / Crypto Repayment,2025-11-08 10:59:58
            DEMO-LIQUIDATION,Exchange Liquidation,Classic,BTC,0.00040001,xUSD,40,$40,-,-,approved / Crypto repayment / Exchange BTC to xUSD,2025-11-08 11:00:00
            DEMO-REPAYMENT,Manual Repayment,Classic,xUSD,40,xUSD,0,$40,-,-,approved / Crypto Repayment,2025-11-08 11:00:00
            DEMO-INCOMPLETE,Exchange Liquidation,Classic,BTC,0.00050001,xUSD,50,$50,-,-,approved / Crypto repayment / Exchange BTC to xUSD,2025-11-08 12:00:00
            DEMO-INVALID,Interest,,BTC,bad,BTC,0.00000009,$0.01,-,-,approved / Interest received,2025-11-08 12:00:00
            CSV;

        $result = (new NexoParser)->parse($csv);
        $this->assertSame(['DEMO-YIELD', 'DEMO-LIQUIDATION'], array_column($result->transactions, 'original_tx_id'));
        $this->assertSame(['credit', 'exchange'], array_column($result->transactions, 'tx_type'));
        $this->assertSame(['0.00000008', '0.00040001'], array_column($result->transactions, 'amount'));
        $this->assertSame(2, $result->consolidated);
        $this->assertCount(1, $result->unsupported);
        $this->assertCount(1, $result->errors);
    }
}
