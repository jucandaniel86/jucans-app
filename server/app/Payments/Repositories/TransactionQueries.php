<?php

namespace App\Payments\Repositories;

use App\Models\Transaction;
use App\Models\User;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class TransactionQueries
{
    public const EXPENSE_FIELDS = [
        'living' => 'living_expenses',
        'loan' => 'loan_repayments',
        'tax' => 'taxes',
        'family' => 'family_transfers',
        'fee' => 'bank_fees',
    ];

    public const TOTAL_EXPENSE_FIELDS = ['living_expenses', 'loan_repayments', 'taxes', 'bank_fees', 'unclassified_expenses'];

    public const SUMMARY_METRICS = ['income', ...self::TOTAL_EXPENSE_FIELDS, 'family_transfers', 'total_expenses', 'total_outflow'];

    /**
     * Date filters are inclusive calendar dates in YYYY-MM-DD format.
     */
    public function getTransactions(
        User $user,
        ?string $startDate = null,
        ?string $endDate = null,
        ?string $provider = null,
        ?string $txType = null,
        int $perPage = 15,
        ?int $page = null,
        bool $showFees = false,
        ?int $categoryId = null,
        ?int $merchantId = null,
        ?string $summaryMetric = null,
    ): LengthAwarePaginator {
        $query = Transaction::with(['merchant', 'category'])->whereBelongsTo($user);

        if ($startDate !== null) {
            $query->where('transaction_date', '>=', Carbon::parse($startDate)->startOfDay());
        }

        if ($endDate !== null) {
            $query->where('transaction_date', '<', Carbon::parse($endDate)->addDay()->startOfDay());
        }

        if ($provider !== null) {
            $query->where('provider', $provider);
        }

        if ($txType !== null) {
            $query->where('tx_type', $txType);
        }

        if ($categoryId !== null) {
            $query->where('category_id', $categoryId);
        }

        if ($merchantId !== null) {
            $query->where('merchant_id', $merchantId);
        }

        if ($summaryMetric !== null) {
            $fields = match ($summaryMetric) {
                'total_expenses' => self::TOTAL_EXPENSE_FIELDS,
                'total_outflow' => [...self::TOTAL_EXPENSE_FIELDS, 'family_transfers'],
                default => [$summaryMetric],
            };
            $this->summaryTransactions($query)->select('transactions.*')
                ->whereIn(DB::raw($this->summaryFieldSql()), $fields);
        } elseif (! $showFees) {
            $query->where('tx_type', '!=', 'fee');
        }

        return $query->orderByDesc('transaction_date')
            ->orderByDesc('uuid')
            ->paginate($perPage, page: $page);
    }

    public function findTransaction(User $user, string $uuid): Transaction
    {
        return Transaction::with(['merchant', 'category'])->whereBelongsTo($user)->findOrFail($uuid);
    }

    public function monthlyStatistics(User $user, string $from, string $until): Collection
    {
        $month = 'SUBSTR(transactions.transaction_date, 1, 7)';

        return $this->summaryTransactions($this->statisticsTransactions($user, $from, $until))
            ->selectRaw("{$month} as month")
            ->selectRaw($this->summaryFieldSql().' AS summary_field')
            ->addSelect('transactions.tx_type', 'category.id', 'category.name', 'category.icon', 'category.color', 'category.expense_group')
            ->selectRaw("SUM(CASE WHEN transactions.tx_type = 'credit' THEN transactions.amount_ron ELSE ABS(transactions.amount_ron) END) as amount_ron")
            ->selectRaw('COUNT(*) as transaction_count')
            ->groupByRaw($month)
            ->groupBy('transactions.tx_type', 'category.id', 'category.name', 'category.icon', 'category.color', 'category.expense_group', 'summary_field')
            ->toBase()->get();
    }

    public function merchantStatistics(User $user, string $from, string $until): Collection
    {
        $month = 'SUBSTR(transactions.transaction_date, 1, 7)';

        return $this->statisticsTransactions($user, $from, $until)
            ->join('finance_merchants as merchant', 'merchant.id', '=', 'transactions.merchant_id')
            ->whereIn('transactions.tx_type', ['debit', 'fee'])
            ->whereNotNull('transactions.amount_ron')
            ->selectRaw("{$month} as month")
            ->addSelect('merchant.id', 'merchant.name', 'merchant.logo', 'merchant.category_id')
            ->selectRaw('SUM(ABS(transactions.amount_ron)) as amount_ron, COUNT(*) as transaction_count')
            ->groupByRaw($month)
            ->groupBy('merchant.id', 'merchant.name', 'merchant.logo', 'merchant.category_id')
            ->toBase()->get();
    }

    public function statisticsDataQuality(User $user, string $from, string $until): Collection
    {
        return $this->statisticsTransactions($user, $from, $until)
            ->select('provider', 'tx_type', 'currency')
            ->selectRaw('COUNT(*) as transaction_count, COUNT(*) - COUNT(amount_ron) as missing_count')
            ->selectRaw("SUM(CASE WHEN tx_type = 'debit' AND category_id IS NULL THEN 1 ELSE 0 END) as unclassified_count")
            ->selectRaw("SUM(CASE WHEN tx_type = 'debit' AND category_id IS NULL THEN ABS(amount_ron) ELSE 0 END) as unclassified_amount")
            ->groupBy('provider', 'tx_type', 'currency')
            ->toBase()->get();
    }

    private function statisticsTransactions(User $user, string $from, string $until): Builder
    {
        return Transaction::query()->whereBelongsTo($user)
            ->where('transactions.transaction_date', '>=', $from)
            ->where('transactions.transaction_date', '<', $until);
    }

    private function summaryTransactions(Builder $query): Builder
    {
        return $query->leftJoin('finance_categories as category', 'category.id', '=', 'transactions.category_id')
            ->whereIn('transactions.tx_type', ['credit', 'debit', 'fee'])
            ->whereNotNull('transactions.amount_ron');
    }

    private function summaryFieldSql(): string
    {
        $debitCases = '';
        foreach (self::EXPENSE_FIELDS as $group => $field) {
            $debitCases .= " WHEN '{$group}' THEN '{$field}'";
        }

        return "CASE transactions.tx_type
            WHEN 'credit' THEN 'income'
            WHEN 'fee' THEN 'bank_fees'
            WHEN 'debit' THEN CASE category.expense_group{$debitCases} ELSE 'unclassified_expenses' END
        END";
    }
}
