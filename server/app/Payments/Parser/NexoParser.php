<?php

namespace App\Payments\Parser;

use App\Payments\Interfaces\ParserInterface;
use App\Payments\Resources\ParserResource;
use Brick\Math\BigDecimal;
use DateTimeImmutable;
use DateTimeZone;
use InvalidArgumentException;

class NexoParser implements ParserInterface
{
    private const HEADERS = [
        'Transaction', 'Type', 'Input Currency', 'Input Amount', 'Output Currency',
        'Output Amount', 'USD Equivalent', 'Fee', 'Fee Currency', 'Details', 'Date / Time (UTC)',
    ];

    private const CARD_SETTLEMENT = 'Credit Card Fiatx Exchange To Withdraw';

    private const CARD_PURCHASE = 'Nexo Card Purchase';

    private const CARD_FEE = 'Nexo Card Transaction Fee';

    private const CARD_WITHDRAWAL = 'Credit Card Withdrawal Credit';

    private const WITHDRAWAL = 'Exchange To Withdraw';

    private const SETTLEMENT_DAYS = 5 * 86400;

    public function parse(string $csv): ParserResource
    {
        if (! mb_check_encoding($csv, 'UTF-8')) {
            return new ParserResource('nexo', [], ['The Nexo export must be UTF-8.']);
        }

        [$records, $errors, $rejected, $pending] = $this->readRecords($csv);
        $parents = $this->linkTechnicalRecords($records);
        $linked = [];
        foreach ($parents as $id => $parent) {
            while (isset($parents[$parent])) {
                $parent = $parents[$parent];
            }
            $linked[$parent][] = $records[$id];
        }

        $transactions = [];
        $consolidated = 0;
        $unsupported = [];
        foreach ($records as $id => $record) {
            if (isset($parents[$id])) {
                continue;
            }

            $reason = $this->unsupportedReason($record, $linked[$id] ?? []);
            if ($reason !== null) {
                $unsupported[] = "CSV record {$record['row']}: {$reason}";
            } else {
                try {
                    $transactions[] = $this->normalize($record, $linked[$id] ?? []);
                    $consolidated += count($linked[$id] ?? []);

                    continue;
                } catch (InvalidArgumentException $exception) {
                    $errors[] = "CSV record {$record['row']}: {$exception->getMessage()}";
                }
            }
            foreach ($linked[$id] ?? [] as $child) {
                $unsupported[] = "CSV record {$child['row']}: {$child['type']} could not be attached to an importable transaction.";
            }
        }

        return new ParserResource('nexo', $transactions, $errors, $consolidated, $rejected, $pending, $unsupported);
    }

    private function readRecords(string $csv): array
    {
        $stream = fopen('php://temp', 'w+');
        fwrite($stream, str_starts_with($csv, "\xEF\xBB\xBF") ? substr($csv, 3) : $csv);
        rewind($stream);
        $records = $seen = $errors = $rejected = $pending = [];

        try {
            $columns = array_map(fn ($value) => trim((string) $value), fgetcsv($stream, escape: '') ?: []);
            if (array_diff(self::HEADERS, $columns) || count($columns) !== count(array_unique($columns))) {
                return [[], ['The Nexo transaction header is missing required columns or contains duplicates.'], [], []];
            }

            $number = 1;
            while (($row = fgetcsv($stream, escape: '')) !== false) {
                $number++;
                $row = array_map(fn ($value) => trim((string) $value), $row);
                if (! array_filter($row, fn ($value) => $value !== '')) {
                    continue;
                }

                try {
                    if (count($row) !== count($columns)) {
                        throw new InvalidArgumentException('Column count does not match the Nexo header.');
                    }

                    $row = array_combine($columns, $row);
                    $id = $row['Transaction'];
                    if ($id === '' || strlen($id) > 255) {
                        throw new InvalidArgumentException('Invalid Nexo transaction ID.');
                    }

                    $key = strtolower($id);
                    if (isset($seen[$key])) {
                        unset($records[$key]);
                        throw new InvalidArgumentException("Duplicate Nexo transaction ID (also in record {$seen[$key]}).");
                    }

                    $seen[$key] = $number;
                    [$status, $description] = array_pad(explode(' / ', $row['Details'], 2), 2, '');
                    $status = strtolower(trim($status));
                    if ($status === 'pending') {
                        $pending[] = "CSV record {$number}: Transaction status is pending.";
                    } elseif (in_array($status, ['rejected', 'declined', 'cancelled', 'canceled', 'failed', 'reversed'], true)) {
                        $rejected[] = "CSV record {$number}: Transaction status is {$status}.";
                    } elseif (in_array($status, ['approved', 'completed'], true)) {
                        $records[$key] = $this->readRecord($row, $number, $status, $description);
                    } else {
                        throw new InvalidArgumentException('Unknown Nexo transaction status.');
                    }
                } catch (InvalidArgumentException $exception) {
                    $errors[] = "CSV record {$number}: {$exception->getMessage()}";
                }
            }
        } finally {
            fclose($stream);
        }

        return [$records, $errors, $rejected, $pending];
    }

    private function readRecord(array $row, int $number, string $status, string $description): array
    {
        $date = $row['Date / Time (UTC)'];
        if (! preg_match('/\A[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}\z/', $date)) {
            throw new InvalidArgumentException('Invalid Nexo UTC timestamp.');
        }

        $timestamp = DateTimeImmutable::createFromFormat('!Y-m-d H:i:s', $date, new DateTimeZone('UTC'));
        if ($timestamp === false || $timestamp->format('Y-m-d H:i:s') !== $date || substr($date, 0, 4) < '1000') {
            throw new InvalidArgumentException('Invalid Nexo UTC timestamp.');
        }

        return [
            'row' => $number,
            'id' => $row['Transaction'],
            'type' => $row['Type'],
            'date' => $date,
            'time' => $timestamp->getTimestamp(),
            'status' => $status,
            'description' => $description,
            'credit_line' => $row['Credit Line'] ?? '',
            'usd_equivalent' => $row['USD Equivalent'],
            'in' => $this->leg($row['Input Currency'], $row['Input Amount']),
            'out' => $this->leg($row['Output Currency'], $row['Output Amount']),
            'fee' => $this->leg($row['Fee Currency'], $row['Fee'], optional: true),
        ];
    }

    private function leg(string $code, string $value, bool $optional = false): ?array
    {
        if ($optional && in_array($value, ['', '-'], true)) {
            return null;
        }

        $amount = ltrim($value, '+-');
        if (! preg_match('/\A[+-]?[0-9]+(?:\.[0-9]+)?\z/', $value)
            || ! preg_match('/\A[A-Z0-9]{1,10}\z/i', $code)) {
            throw new InvalidArgumentException('Invalid Nexo currency or decimal amount.');
        }

        [$whole, $fraction] = array_pad(explode('.', $amount, 2), 2, '');
        $whole = ltrim($whole, '0') ?: '0';
        $fraction = rtrim($fraction, '0');
        if (strlen($whole) > 16 || strlen($fraction) > 8) {
            throw new InvalidArgumentException('A Nexo amount exceeds transaction precision.');
        }

        $currency = strtoupper($code);

        return [
            'code' => $code,
            'currency' => match ($currency) {
                'EURX' => 'EUR',
                'USDX', 'XUSD' => 'USD',
                'GBPX' => 'GBP',
                default => $currency,
            },
            'amount' => $whole.($fraction === '' ? '' : '.'.$fraction),
        ];
    }

    private function linkTechnicalRecords(array $records): array
    {
        $byType = [];
        foreach ($records as $id => $record) {
            $byType[$record['type']][$id] = $record;
        }

        $purchases = $byType[self::CARD_PURCHASE] ?? [];
        $settlements = $byType[self::CARD_SETTLEMENT] ?? [];
        $withdrawals = $byType[self::WITHDRAWAL] ?? [];
        $exchanges = $byType['Exchange'] ?? [];
        $cardExchanges = array_filter($exchanges, fn ($row) => $this->isCardExchange($row));
        $withdrawalExchanges = $byType['Exchange Credit'] ?? [];
        $withdrawalConversions = array_filter($withdrawalExchanges, fn ($row) => $row['in']['currency'] !== $row['out']['currency']);
        $withdrawalPayments = array_diff_key($withdrawalExchanges, $withdrawalConversions);

        $fees = [];
        foreach ($byType[self::CARD_FEE] ?? [] as $fee) {
            $fees[$fee['date']][$fee['out']['currency']][] = $fee['out']['amount'];
        }

        $output = fn ($row) => $this->legKey($row['out']);
        $input = fn ($row) => $this->legKey($row['in']);
        $date = fn ($row) => $row['date'];
        $repaymentOperation = fn ($row) => str_starts_with(strtolower($row['description']), 'crypto repayment');
        $liquidations = array_filter($byType['Exchange Liquidation'] ?? [], $repaymentOperation);
        $sellOrders = array_filter($byType['Manual Sell Order'] ?? [], $repaymentOperation);
        $repayments = array_filter($byType['Manual Repayment'] ?? [], $repaymentOperation);
        $sales = $this->matchUnique($sellOrders, $liquidations, $input, $input,
            fn ($child, $parent) => $child['credit_line'] === $parent['credit_line'] && $this->follows($parent, $child, 5));
        $payments = $this->matchUnique($repayments, $liquidations, $input, $output,
            fn ($child, $parent) => $child['credit_line'] === $parent['credit_line'] && $child['time'] === $parent['time']);
        $completeRepayments = array_intersect($sales, $payments) + array_intersect($payments, $sales);

        return $this->matchUnique($settlements, $purchases, $date, $date, function ($child, $parent) use ($fees, $output, $input) {
            if ($input($child) !== $output($child) || $parent['out']['currency'] !== $child['out']['currency']) {
                return false;
            }

            if ($output($parent) === $output($child)) {
                return true;
            }

            $matches = 0;
            foreach ($fees[$parent['date']][$parent['out']['currency']] ?? [] as $fee) {
                if (BigDecimal::of($parent['out']['amount'])->plus($fee)->isEqualTo($child['out']['amount'])) {
                    $matches++;
                }
            }

            return $matches === 1;
        }) + $this->matchUnique($cardExchanges, $settlements, $output, $output,
            fn ($child, $parent) => $this->follows($child, $parent, 5))
            + $this->matchUnique($byType['Exchange Deposited On'] ?? [], $exchanges, $input, $output,
                fn ($child, $parent) => $child['time'] === $parent['time'] && $input($child) === $output($child))
            + $this->matchUnique($byType['Withdraw Exchanged'] ?? [], $settlements + $withdrawals, $output, $output,
                fn ($child, $parent) => $input($child) === $output($child)
                    && $this->follows($child, $parent, $parent['type'] === self::WITHDRAWAL ? 3600 : self::SETTLEMENT_DAYS))
            + $this->matchUnique($withdrawalConversions, $byType[self::CARD_WITHDRAWAL] ?? [], $input, $output,
                fn ($child, $parent) => $child['time'] === $parent['time'] && $child['description'] === $parent['description'])
            + $this->matchUnique($withdrawalPayments, $withdrawalConversions, $input, $output,
                fn ($child, $parent) => $input($child) === $output($child) && $child['description'] === $parent['description']
                    && $this->follows($child, $parent, self::SETTLEMENT_DAYS))
            + $completeRepayments;
    }

    private function matchUnique(array $children, array $parents, callable $childKey, callable $parentKey, callable $matches): array
    {
        $index = $candidates = $counts = [];
        foreach ($parents as $id => $parent) {
            $index[$parentKey($parent)][$id] = $parent;
        }

        foreach ($children as $id => $child) {
            foreach ($index[$childKey($child)] ?? [] as $parentId => $parent) {
                if ($matches($child, $parent)) {
                    $candidates[$id][] = $parentId;
                    $counts[$parentId] = ($counts[$parentId] ?? 0) + 1;
                }
            }
        }

        $links = [];
        foreach ($candidates as $id => $ids) {
            if (count($ids) === 1 && $counts[$ids[0]] === 1) {
                $links[$id] = $ids[0];
            }
        }

        return $links;
    }

    private function follows(array $child, array $parent, int $seconds): bool
    {
        $delay = $child['time'] - $parent['time'];

        return $delay >= 0 && $delay <= $seconds;
    }

    private function legKey(array $leg): string
    {
        return $leg['currency'].':'.$leg['amount'];
    }

    private function isCardExchange(array $row): bool
    {
        return str_starts_with($row['description'], 'Nexo Card / Exchange ');
    }

    private function unsupportedReason(array $row, array $linked): ?string
    {
        $type = $row['type'];
        if (in_array($type, [self::CARD_SETTLEMENT, 'Withdraw Exchanged', 'Exchange Deposited On', 'Exchange Credit'], true)
            || ($type === 'Exchange' && $this->isCardExchange($row))) {
            return "Unmatched or ambiguous technical record: {$type}.";
        }

        if ($type === 'Interest' && ($row['credit_line'] !== ''
            || ! preg_match('/\A(?:interest (?:received|earned|payout)|(?:received|earned|savings) interest)\b/i', $row['description']))) {
            return 'Interest is not confirmed as received.';
        }

        if (in_array($type, ['Manual Repayment', 'Manual Sell Order'], true)
            || ($type === 'Exchange Liquidation' && count($linked) !== 2)) {
            return "Unmatched or ambiguous crypto repayment record: {$type}.";
        }

        return in_array($type, [self::CARD_PURCHASE, self::CARD_FEE, 'Cashback', 'Interest', 'Exchange',
            'Top up Crypto', 'Transfer In', 'Transfer Out', self::WITHDRAWAL, self::CARD_WITHDRAWAL, 'Exchange Liquidation'], true)
            ? null : "Unsupported transaction type: {$type}.";
    }

    private function normalize(array $row, array $linked): array
    {
        $type = $row['type'];
        [$kind, $direction, $leg] = match ($type) {
            self::CARD_PURCHASE => ['debit', 'outgoing', 'out'],
            self::CARD_FEE => ['fee', 'outgoing', 'out'],
            'Cashback', 'Interest' => ['credit', 'incoming', 'out'],
            'Exchange', 'Exchange Liquidation' => ['exchange', 'outgoing', 'in'],
            'Top up Crypto', 'Transfer In' => ['transfer', 'incoming', 'out'],
            'Transfer Out' => ['transfer', 'outgoing', 'in'],
            self::WITHDRAWAL, self::CARD_WITHDRAWAL => ['transfer', 'outgoing', 'out'],
            default => throw new InvalidArgumentException("Unsupported transaction type: {$type}."),
        };

        $principal = $row[$leg];
        if ($type === self::CARD_WITHDRAWAL) {
            foreach ($linked as $child) {
                if ($child['type'] === 'Exchange Credit' && $this->legKey($child['in']) === $this->legKey($child['out'])) {
                    $principal = $child['out'];
                    break;
                }
            }
        }

        if ($principal['amount'] === '0') {
            throw new InvalidArgumentException('Transaction principal must be positive.');
        }

        $ron = match (true) {
            $principal['currency'] === 'RON' => $principal,
            $row['in']['currency'] === 'RON' => $row['in'],
            $row['out']['currency'] === 'RON' => $row['out'],
            default => null,
        };
        if ($ron !== null && ($ron['amount'] === '0' || ! preg_match('/\A[0-9]{1,14}(?:\.[0-9]{1,2})?\z/', $ron['amount']))) {
            throw new InvalidArgumentException('The exact amount in RON exceeds transaction precision.');
        }

        $merchant = $type === self::CARD_PURCHASE ? trim(explode('|', $row['description'], 2)[0]) : '';
        $details = $this->recordDetails($row) + ['direction' => $direction];
        if ($merchant !== '') {
            $details['merchant'] = $merchant;
        }
        if ($linked !== []) {
            $details['linked_transactions'] = array_map(
                fn ($child) => ['original_tx_id' => $child['id']] + $this->recordDetails($child),
                $linked,
            );
        }
        if ($ron !== null) {
            $details['exchange'] = ['source' => 'nexo_csv', 'effective_date' => substr($row['date'], 0, 10), 'estimated' => false];
        }

        return [
            'original_tx_id' => $row['id'],
            'provider' => 'nexo',
            'tx_type' => $kind,
            'transaction_date' => $row['date'],
            'amount' => $principal['amount'],
            'currency' => $principal['currency'],
            'exchange_rate' => $principal['currency'] === 'RON' ? '1' : null,
            'amount_ron' => $ron['amount'] ?? null,
            'to' => $merchant === '' ? null : mb_substr($merchant, 0, 255),
            'details' => $details,
        ];
    }

    private function recordDetails(array $row): array
    {
        return array_filter([
            'original_type' => $row['type'],
            'status' => $row['status'],
            'description' => $row['description'],
            'timestamp_utc' => str_replace(' ', 'T', $row['date']).'Z',
            'input_currency' => $row['in']['code'],
            'input_amount' => $row['in']['amount'],
            'output_currency' => $row['out']['code'],
            'output_amount' => $row['out']['amount'],
            'usd_equivalent' => $row['usd_equivalent'],
            'fee_currency' => $row['fee']['code'] ?? null,
            'fee_amount' => $row['fee']['amount'] ?? null,
            'credit_line' => $row['credit_line'],
        ], fn ($value) => $value !== null && $value !== '');
    }
}
