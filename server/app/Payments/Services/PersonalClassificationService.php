<?php

namespace App\Payments\Services;

use App\Models\FinanceClassificationRule;
use App\Models\Transaction;
use App\Models\User;
use Brick\Math\BigDecimal;

class PersonalClassificationService
{
    public const DIRECTIONS = ['incoming', 'outgoing'];

    public function normalizeCounterparty(string $value): ?string
    {
        $normalized = preg_replace('/\s+/u', ' ', $value);
        if ($normalized === null) {
            return null;
        }
        $value = trim($normalized);
        if (preg_match('/\A\+?[0-9() .-]+\z/', $value)) {
            $digits = preg_replace('/[^0-9]/', '', $value);
            if (! str_starts_with($value, '+') && str_starts_with($digits, '00')) {
                $digits = substr($digits, 2);
            }

            return preg_match('/\A[0-9]{7,15}\z/', $digits) ? $digits : null;
        }

        return preg_match('/\p{L}/u', $value) ? mb_strtolower($value, 'UTF-8') : null;
    }

    public function targetsValid(string $direction, string $type, bool $income, ?string $expenseGroup): bool
    {
        return ! ($type === 'credit' && $direction !== 'incoming')
            && ! (in_array($type, ['debit', 'fee'], true) && $direction !== 'outgoing')
            && ! ($income && $type !== 'credit')
            && ! ($expenseGroup === 'family' && ! in_array($type, ['credit', 'debit'], true));
    }

    public function loadRules(User $user, ?string $provider = null): array
    {
        $rules = FinanceClassificationRule::query()->useWritePdo()->whereBelongsTo($user)
            ->leftJoin('finance_categories as category', 'category.id', '=', 'finance_classification_rules.category_id')
            ->when($provider !== null, fn ($query) => $query->where('provider', $provider))
            ->orderBy('finance_classification_rules.id')
            ->get([
                'finance_classification_rules.id', 'provider', 'direction', 'counterparty', 'tx_type', 'category_id',
                'category.name as category_name', 'category.is_income', 'category.expense_group',
            ]);

        $index = [];
        foreach ($rules as $rule) {
            if ($this->targetsValid($rule->direction, $rule->tx_type, (bool) $rule->is_income, $rule->expense_group)) {
                $key = $rule->tx_type.':'.$rule->category_id;
                $index[$rule->provider][$rule->direction][$rule->counterparty][$key] ??= [
                    'id' => (int) $rule->id,
                    'provider' => $rule->provider,
                    'direction' => $rule->direction,
                    'counterparty' => $rule->counterparty,
                    'tx_type' => $rule->tx_type,
                    'category_id' => $rule->category_id,
                    'category_name' => $rule->category_name,
                ];
            }
        }

        return $index;
    }

    /** Returns null for no match and an empty array for conflicting targets. */
    public function match(array $rules, string $provider, ?string $recipient, array $details): ?array
    {
        $match = $this->matchRule($rules, $provider, $recipient, $details);

        return $match ? $this->classification($match) : $match;
    }

    private function matchRule(array $rules, string $provider, ?string $recipient, array $details): ?array
    {
        $direction = $details['direction'] ?? null;
        if (! in_array($direction, self::DIRECTIONS, true) || ! isset($rules[$provider][$direction])) {
            return null;
        }

        $values = $direction === 'incoming'
            ? [$details['sender'] ?? null, $details['counterparty_phone'] ?? null]
            : [$recipient, $details['recipient'] ?? null, $details['counterparty_phone'] ?? null];
        if ($provider === 'nexo' && in_array($details['original_type'] ?? null, ['Transfer In', 'Transfer Out', 'Top up Crypto'], true)) {
            $values[] = $details['description'] ?? null;
        }

        $matches = [];
        foreach ($values as $value) {
            if (is_string($value) && ($key = $this->normalizeCounterparty($value)) !== null) {
                foreach ($rules[$provider][$direction][$key] ?? [] as $target => $rule) {
                    // Equivalent rules have one outcome. Attribute each row to one stable group.
                    if (! isset($matches[$target]) || $rule['id'] < $matches[$target]['id']) {
                        $matches[$target] = $rule + ['original_counterparty' => $value];
                    }
                }
            }
        }

        return match (count($matches)) {
            0 => null,
            1 => reset($matches),
            default => [],
        };
    }

    private function classification(array $rule): array
    {
        return ['tx_type' => $rule['tx_type'], 'category_id' => $rule['category_id']];
    }

    public function retroactive(
        User $user,
        bool $apply,
        array $reviewedLegacyUuids,
        ?array $selection,
        ?int $ruleId = null,
        int $page = 1,
        int $perPage = 25,
    ): array {
        $rules = $this->loadRules($user);
        $result = ['matched' => 0, 'updated' => 0, 'conflicts' => 0, 'legacy_needs_review' => 0, 'legacy_sample_uuids' => [], 'totals' => []];
        $groups = [];
        $candidates = ['rule_id' => $ruleId, 'page' => $page, 'per_page' => $perPage, 'total' => 0, 'data' => []];
        $fingerprint = hash_init('sha256');
        $reviewed = array_fill_keys(array_map('strtolower', $reviewedLegacyUuids), true);
        $selectedRules = array_fill_keys($selection['rule_ids'] ?? [], true);
        $included = array_fill_keys($selection['include_uuids'] ?? [], true);
        $excluded = array_fill_keys($selection['exclude_uuids'] ?? [], true);
        $unclassified = Transaction::query()->useWritePdo()->whereBelongsTo($user)
            ->whereIn('provider', array_keys($rules))
            ->whereNull('category_id')->whereNull('merchant_id')
            ->where(fn ($query) => $query->where('classification_source', 'import')->orWhereNull('classification_source'));

        (clone $unclassified)->select([
            'uuid', 'provider', 'to', 'details', 'tx_type', 'classification_source', 'amount', 'amount_ron', 'currency', 'transaction_date',
        ])->chunkById(200, function ($rows) use (
            $rules, $reviewed, $selection, $selectedRules, $included, $excluded, $apply, $unclassified, $fingerprint,
            &$groups, &$candidates, &$result,
        ) {
            $updates = [];
            foreach ($rows as $row) {
                $match = $this->matchRule($rules, $row->provider, $row->to, $row->details ?? []);
                if ($match === null) {
                    continue;
                }
                if ($match === []) {
                    $result['conflicts']++;

                    continue;
                }
                if ($row->tx_type === $match['tx_type'] && $match['category_id'] === null) {
                    continue;
                }
                $legacy = $row->classification_source === null;
                $uuid = strtolower($row->uuid);
                $groupId = $match['id'];
                $selected = $selection === null
                    ? ! $legacy || isset($reviewed[$uuid])
                    : ! isset($excluded[$uuid]) && (isset($selectedRules[$groupId]) || isset($included[$uuid]));

                if (! $apply) {
                    $this->addToGroup($groups, $candidates, $row, $match, $selected, $legacy);
                }

                if ($legacy && ! $selected) {
                    $result['legacy_needs_review']++;
                    if ($selection === null && count($result['legacy_sample_uuids']) < 100) {
                        $result['legacy_sample_uuids'][] = $row->uuid;
                    }
                }
                if (! $selected) {
                    continue;
                }

                $result['matched']++;
                $this->addToTotals($result['totals'], $row, $match);
                $target = $match['tx_type'].':'.$match['category_id'];
                hash_update($fingerprint, json_encode([
                    $row->uuid, $row->tx_type, $row->classification_source, $target, $groupId,
                    $match['counterparty'], $match['original_counterparty'], $match['direction'],
                    $row->currency, $row->amount, $row->amount_ron, $row->transaction_date,
                ], JSON_THROW_ON_ERROR)."\n");
                if ($apply) {
                    $updates[$target]['values'] = $this->classification($match);
                    $updates[$target]['uuids'][] = $row->uuid;
                }
            }

            if ($apply) {
                foreach ($updates as $update) {
                    // Recheck manual classifications and soft deletion at write time.
                    $result['updated'] += (clone $unclassified)->whereIn('uuid', $update['uuids'])
                        ->update($update['values'] + ['classification_source' => 'rule']);
                }
            }
        }, 'uuid');

        $result['totals'] = array_values($result['totals']);

        if (! $apply) {
            $amounts = [];
            foreach ($result['totals'] as $total) {
                $currency = $total['currency'];
                $amount = $amounts[$currency]['amount'] ?? '0.00000000';
                $amounts[$currency] = ['currency' => $currency, 'amount' => (string) BigDecimal::of($amount)->plus($total['amount'])];
            }
            $result['selected_amounts'] = array_values($amounts);
            foreach ($groups as &$group) {
                $group['totals'] = array_values($group['totals']);
            }
            unset($group);
            $result['groups'] = array_values($groups);
            $candidates['total'] = $groups[$candidates['rule_id']]['count'] ?? 0;
            $result['candidates'] = $candidates;
        }

        return $result + ['fingerprint' => hash_final($fingerprint)];
    }

    private function addToGroup(
        array &$groups,
        array &$candidates,
        Transaction $row,
        array $match,
        bool $selected,
        bool $legacy,
    ): void {
        $id = $match['id'];
        $proposed = $this->classification($match) + ['category_name' => $match['category_name']];
        $groups[$id] ??= [
            'id' => $id,
            'provider' => $row->provider,
            'direction' => $match['direction'],
            'counterparty' => $match['counterparty'],
            'proposed' => $proposed,
            'count' => 0,
            'selected_count' => 0,
            'totals' => [],
        ];
        $group = &$groups[$id];
        $index = $group['count']++;
        $group['selected_count'] += (int) $selected;
        $this->addToTotals($group['totals'], $row, $match);

        $candidates['rule_id'] ??= $id;
        $offset = ($candidates['page'] - 1) * $candidates['per_page'];
        if ($candidates['rule_id'] === $id && $index >= $offset && $index < $offset + $candidates['per_page']) {
            $candidates['data'][] = [
                'uuid' => $row->uuid,
                'transaction_date' => $row->transaction_date->toISOString(),
                'counterparty' => $match['original_counterparty'],
                'provider' => $row->provider,
                'direction' => $match['direction'],
                'amount' => $row->amount,
                'currency' => $row->currency,
                'current' => ['tx_type' => $row->tx_type, 'category_id' => null, 'category_name' => null],
                'proposed' => $proposed,
                'legacy' => $legacy,
                'selected' => $selected,
            ];
        }
    }

    private function addToTotals(array &$totals, Transaction $row, array $match): void
    {
        $direction = $row->details['direction'];
        $key = implode(':', [$row->provider, $direction, $row->currency, $match['tx_type'], $match['category_id']]);
        $total = $totals[$key] ?? $this->classification($match) + [
            'provider' => $row->provider,
            'direction' => $direction,
            'currency' => $row->currency,
            'count' => 0,
            'amount' => '0.00000000',
            'amount_ron' => null,
            'missing_amount_ron' => 0,
        ];
        $total['count']++;
        $total['amount'] = (string) BigDecimal::of($total['amount'])->plus($row->amount);
        if ($row->amount_ron === null) {
            $total['missing_amount_ron']++;
        } else {
            $total['amount_ron'] = (string) BigDecimal::of($total['amount_ron'] ?? '0.00')->plus($row->amount_ron);
        }
        $totals[$key] = $total;
    }
}
