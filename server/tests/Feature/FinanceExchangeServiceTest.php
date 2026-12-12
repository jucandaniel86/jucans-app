<?php

namespace Tests\Feature;

use App\Payments\Services\Exchange\ExchangeService;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class FinanceExchangeServiceTest extends TestCase
{
    public function test_it_batches_ecb_rates_and_reuses_cached_effective_dates(): void
    {
        Http::preventStrayRequests();
        Http::fake([
            'https://api.frankfurter.dev/v2/providers/ecb/rates.csv*' => Http::response(
                "date,base,quote,rate\n2025-11-07,EUR,RON,5.08550\n2025-11-10,EUR,RON,5.0791\n",
                200,
                ['Content-Type' => 'text/csv'],
            ),
        ]);
        $service = new ExchangeService;
        $dates = ['EUR' => ['2025-11-10', '2025-11-08', '2025-11-09', '2025-11-07', '2025-11-09']];
        $rates = $service->getRates($dates);

        $friday = ['rate' => '5.08550', 'date' => '2025-11-07'];
        $this->assertSame($friday, $service->getRate($rates, 'EUR', '2025-11-07'));
        $this->assertSame($friday, $service->getRate($rates, 'EUR', '2025-11-08'));
        $this->assertSame($friday, $service->getRate($rates, 'EUR', '2025-11-09'));
        $this->assertSame(['rate' => '5.0791', 'date' => '2025-11-10'], $service->getRate($rates, 'EUR', '2025-11-10'));
        $this->assertEquals($rates, $service->getRates($dates));
        Http::assertSentCount(1);
        Http::assertSent(function (Request $request) {
            parse_str(parse_url($request->url(), PHP_URL_QUERY), $query);

            return $query === ['base' => 'EUR', 'quotes' => 'RON', 'from' => '2025-10-28', 'to' => '2025-11-10'];
        });
    }

    public function test_it_leaves_rates_missing_on_http_and_connection_failures(): void
    {
        Http::preventStrayRequests();
        Http::fake(fn () => Http::response('Service unavailable', 503));
        $service = new ExchangeService;
        $dates = ['EUR' => ['2025-11-09']];

        $this->assertSame([], $service->getRates($dates));

        Http::fake(function () {
            throw new ConnectionException('Connection failed.');
        });
        $this->assertSame([], $service->getRates($dates));
    }

    public function test_it_skips_crypto_and_converts_with_exact_decimal_rounding(): void
    {
        Http::fake();
        $service = new ExchangeService;

        $this->assertSame([], $service->getRates(['BTC' => ['2025-11-09'], 'USDT' => ['2025-11-09']]));
        Http::assertNothingSent();
        $this->assertSame('50.86', $service->convert('10.00', '5.08550'));
        $this->assertSame('1.01', $service->convert('1.005', '1'));
        $this->assertNull($service->convert('0.00000001', '0.002'));
        $this->assertNull($service->convert('99999999999999.99', '2'));
    }
}
