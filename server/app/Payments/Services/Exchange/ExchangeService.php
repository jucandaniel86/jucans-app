<?php

namespace App\Payments\Services\Exchange;

use Brick\Math\BigDecimal;
use Brick\Math\RoundingMode;
use Carbon\CarbonImmutable;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

class ExchangeService
{
    private const ENDPOINT = 'https://api.frankfurter.dev/v2/providers/ecb/rates.csv';

    private const LOOKBACK_DAYS = 10;

    // ECB reference currencies, including historical fiat currencies.
    private const CURRENCIES = [
        'AUD', 'BGN', 'BRL', 'CAD', 'CHF', 'CNY', 'CZK', 'DKK', 'EUR', 'GBP', 'HKD',
        'HRK', 'HUF', 'IDR', 'ILS', 'INR', 'ISK', 'JPY', 'KRW', 'MXN', 'MYR', 'NOK',
        'NZD', 'PHP', 'PLN', 'RUB', 'SEK', 'SGD', 'THB', 'TRY', 'USD', 'ZAR',
    ];

    /**
     * @param  array<string, list<string>>  $datesByCurrency  ISO calendar dates, keyed by source currency.
     * @return array<string, array<string, array{rate: string, date: string}>>
     */
    public function getRates(array $datesByCurrency): array
    {
        $rates = [];
        $today = now('UTC')->toDateString();

        foreach (array_intersect_key($datesByCurrency, array_flip(self::CURRENCIES)) as $currency => $dates) {
            $keys = [];
            foreach ($dates as $date) {
                if ($date <= $today) {
                    $keys[$date] = "finance:ecb:{$currency}:RON:{$date}";
                }
            }

            if ($keys === []) {
                continue;
            }

            $cached = Cache::many(array_values($keys));
            $missing = [];
            foreach ($keys as $date => $key) {
                if (isset($cached[$key])) {
                    $rates[$currency][$date] = $cached[$key];
                } else {
                    $missing[$date] = $key;
                }
            }

            if ($missing === []) {
                continue;
            }

            ksort($missing);
            $from = CarbonImmutable::parse(array_key_first($missing), 'UTC')->subDays(self::LOOKBACK_DAYS)->toDateString();
            $series = $this->fetchRates($currency, $from, array_key_last($missing));
            $effective = null;
            foreach ($missing as $date => $key) {
                while (($effectiveDate = key($series)) !== null && $effectiveDate <= $date) {
                    $effective = ['rate' => current($series), 'date' => $effectiveDate];
                    next($series);
                }

                if ($effective === null || $effective['date'] < CarbonImmutable::parse($date, 'UTC')->subDays(self::LOOKBACK_DAYS)->toDateString()) {
                    continue;
                }

                $rates[$currency][$date] = $effective;
                Cache::put($key, $effective, $date === $today ? now()->addHour() : now()->addDays(30));
            }
        }

        return $rates;
    }

    /** @return array{rate: string, date: string}|null */
    public function getRate(array $rates, string $currency, string $date): ?array
    {
        return $rates[$currency][$date] ?? null;
    }

    public function convert(string $amount, string $rate): ?string
    {
        $converted = BigDecimal::of($amount)->multipliedBy($rate)->toScale(2, RoundingMode::HALF_UP);

        // The transaction table accepts positive DECIMAL(16, 2) values.
        return $converted->isPositive() && $converted->isLessThan('100000000000000') ? (string) $converted : null;
    }

    private function fetchRates(string $currency, string $from, string $to): array
    {
        try {
            $response = Http::accept('text/csv')->connectTimeout(3)->timeout(8)->get(self::ENDPOINT, [
                'base' => $currency,
                'quotes' => 'RON',
                'from' => $from,
                'to' => $to,
            ]);
        } catch (ConnectionException) {
            return [];
        }

        if (! $response->successful()) {
            return [];
        }

        // The CSV response keeps the provider's decimal text intact.
        $lines = preg_split('/\R/', trim($response->body()));
        if (str_getcsv(array_shift($lines), escape: '') !== ['date', 'base', 'quote', 'rate']) {
            return [];
        }

        $rates = [];
        foreach ($lines as $line) {
            $row = str_getcsv($line, escape: '');
            if (count($row) !== 4) {
                continue;
            }

            [$date, $base, $quote, $rate] = $row;
            if ($base !== $currency || $quote !== 'RON' || $date < $from || $date > $to
                || ! preg_match('/\A[0-9]{4}-[0-9]{2}-[0-9]{2}\z/', $date)
                || ! preg_match('/\A[0-9]{1,10}(?:\.[0-9]{1,10})?\z/', $rate)
                || trim($rate, '0.') === '') {
                continue;
            }

            $rates[$date] = $rate;
        }
        ksort($rates);

        return $rates;
    }
}
