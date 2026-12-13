<?php

namespace App\Payments\Services;

use App\Models\User;
use App\Payments\Repositories\TransactionQueries;
use App\Payments\Resources\FinanceMerchantResource;
use Brick\Math\BigDecimal;
use Brick\Math\RoundingMode;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

class FinanceStatisticsService
{
    private const MONTHS_IN_HISTORY = 12;

    public function __construct(private readonly TransactionQueries $queries) {}

    public function getStatistics(User $user, string $month): array
    {
        $selected = CarbonImmutable::createFromFormat('!Y-m', $month, 'UTC');
        $previous = $selected->subMonth();
        $first = $selected->subMonths(self::MONTHS_IN_HISTORY - 1);
        $end = $selected->addMonth();
        $until = $end->toDateTimeString();
        $trend = $this->monthlyTrend($user, $first, $end);

        $current = $trend[$month];
        $prior = $trend[$previous->format('Y-m')];
        $merchants = $this->queries->merchantStatistics($user, $previous->toDateTimeString(), $until)->groupBy('month');

        return [
            'summary' => $current['summary'],
            'categories' => $this->compareCategories($current, $prior),
            'merchants' => $this->compareMerchants($merchants->get($month, collect()), $merchants->get($prior['month'], collect())),
            'previous_month' => $prior['summary'],
            'monthly_trend' => array_values($trend),
            'data_quality' => $this->dataQuality($this->queries->statisticsDataQuality($user, $selected->toDateTimeString(), $until)),
        ];
    }

    public function getHistory(User $user, string $month): array
    {
        $selected = CarbonImmutable::createFromFormat('!Y-m', $month, 'UTC');
        $first = $selected->subMonths(self::MONTHS_IN_HISTORY - 1);
        $end = $selected->addMonth();
        $currentMonth = CarbonImmutable::now('UTC')->format('Y-m');
        $trend = $this->monthlyTrend($user, $first, $end);
        $recordedMonths = $this->queries
            ->monthsWithTransactions($user, $first->toDateTimeString(), $end->toDateTimeString())
            ->flip();

        $months = [];
        foreach ($trend as $key => $entry) {
            $months[] = [
                'month' => $key,
                'is_incomplete' => $key >= $currentMonth,
                'has_transactions' => $recordedMonths->has($key),
                'summary' => $entry['summary'],
                'categories' => array_values(array_filter(
                    $entry['categories'],
                    fn (array $category) => $category['expense_group'] === 'living',
                )),
            ];
        }

        return ['months' => $months];
    }

    private function monthlyTrend(User $user, CarbonImmutable $first, CarbonImmutable $end): array
    {
        $monthlyRows = $this->queries
            ->monthlyStatistics($user, $first->toDateTimeString(), $end->toDateTimeString())
            ->groupBy('month');
        $trend = [];
        for ($date = $first; $date < $end; $date = $date->addMonth()) {
            $key = $date->format('Y-m');
            $trend[$key] = ['month' => $key] + $this->summarizeMonth($monthlyRows->get($key, collect()));
        }

        return $trend;
    }

    private function summarizeMonth(Collection $rows): array
    {
        $summary = array_fill_keys([
            'income', ...TransactionQueries::INCOME_FIELDS, 'incoming_family_transfers',
            ...array_values(TransactionQueries::EXPENSE_FIELDS),
            'unclassified_expenses', ...TransactionQueries::LOAN_FIELDS, 'unclassified_refunds', 'cash_withdrawals',
        ], BigDecimal::zero());
        $categories = [];

        foreach ($rows as $row) {
            $amount = $this->money($row->amount_ron);
            $field = $row->summary_field;
            if ($field === 'unclassified_refunds') {
                $summary[$field] = $summary[$field]->minus($amount);

                continue;
            }
            $summary[$field] = $summary[$field]->plus($amount);

            if ($field === 'cash_withdrawals') {
                continue;
            }

            // A fee in a non-fee category stays in the fee summary without inflating that category.
            if ($row->id === null || $row->tx_type === 'credit' || ($row->tx_type === 'fee' && $row->expense_group !== 'fee')) {
                continue;
            }

            $category = $categories[$row->id] ?? [
                'id' => (int) $row->id,
                'name' => $row->name,
                'icon' => $row->icon,
                'color' => $row->color,
                'expense_group' => $row->expense_group,
                'amount_ron' => '0.00',
                'transaction_count' => 0,
            ];
            $category['amount_ron'] = (string) $amount->plus($category['amount_ron']);
            $category['transaction_count'] += (int) $row->transaction_count;
            $categories[$row->id] = $category;
        }

        $summary['income'] = array_reduce(
            TransactionQueries::INCOME_FIELDS,
            fn (BigDecimal $total, string $field) => $total->plus($summary[$field]),
            BigDecimal::zero(),
        );
        $summary['loan_repayments'] = $summary['regular_loan_repayments']->plus($summary['early_loan_repayments']);
        $summary['total_expenses'] = array_reduce(
            TransactionQueries::TOTAL_EXPENSE_FIELDS,
            fn (BigDecimal $total, string $field) => $total->plus($summary[$field]),
            BigDecimal::zero(),
        );
        $summary['total_outflow'] = $summary['total_expenses']->plus($summary['family_transfers'])->plus($summary['cash_withdrawals']);
        $summary['total_inflows'] = $summary['income']->plus($summary['incoming_family_transfers'])
            ->plus($summary['unclassified_refunds']);
        $summary['monthly_surplus'] = $summary['total_inflows']->minus($summary['total_outflow']);
        $summary['net_cash_flow'] = $summary['monthly_surplus'];
        $summary['saving_capacity'] = $summary['monthly_surplus']->plus($summary['early_loan_repayments']);
        $savingCapacityPercentage = $summary['income']->isZero()
            ? null
            : $this->percent($summary['saving_capacity'], $summary['income']);

        return [
            'summary' => array_map(fn (BigDecimal $value) => (string) $value->toScale(2), $summary)
                + ['saving_capacity_percentage' => $savingCapacityPercentage],
            'categories' => $this->sortByAmount($categories),
        ];
    }

    private function compareCategories(array $current, array $prior): array
    {
        $currentCategories = array_column($current['categories'], null, 'id');
        $priorCategories = array_column($prior['categories'], null, 'id');
        $categories = [];

        foreach ($currentCategories + $priorCategories as $id => $category) {
            $amount = $this->money($currentCategories[$id]['amount_ron'] ?? '0.00');
            $previous = $this->money($priorCategories[$id]['amount_ron'] ?? '0.00');
            $groupTotal = $this->money($current['summary'][TransactionQueries::EXPENSE_FIELDS[$category['expense_group']]]);
            $category['amount_ron'] = (string) $amount;
            $category['transaction_count'] = $currentCategories[$id]['transaction_count'] ?? 0;
            $category['percentage_within_group'] = $groupTotal->isZero() ? '0.00' : $this->percent($amount, $groupTotal);
            $category['previous_month_amount_ron'] = (string) $previous;
            $category['percentage_change'] = $previous->isZero() ? null : $this->percent($amount->minus($previous), $previous->abs());
            $categories[] = $category;
        }

        return $this->sortByAmount($categories);
    }

    private function compareMerchants(Collection $current, Collection $prior): array
    {
        $current = $current->keyBy('id')->all();
        $prior = $prior->keyBy('id')->all();
        $merchants = [];

        foreach ($current + $prior as $id => $row) {
            $amount = $this->money($current[$id]->amount_ron ?? '0.00');
            $count = (int) ($current[$id]->transaction_count ?? 0);
            $merchants[] = [
                'id' => (int) $row->id,
                'name' => $row->name,
                'logo' => FinanceMerchantResource::logoUrl($row->logo),
                'category_id' => (int) $row->category_id,
                'amount_ron' => (string) $amount,
                'transaction_count' => $count,
                'average_amount_ron' => $count === 0 ? null : (string) $amount->dividedBy($count, 2, RoundingMode::HALF_UP),
                'previous_month_amount_ron' => (string) $this->money($prior[$id]->amount_ron ?? '0.00'),
            ];
        }

        return $this->sortByAmount($merchants);
    }

    private function dataQuality(Collection $rows): array
    {
        $providers = ['ing' => 0, 'nexo' => 0];
        $missing = [];
        $unclassifiedCount = 0;
        $unclassifiedAmount = $this->money('0');

        foreach ($rows as $row) {
            $providers[$row->provider] += (int) $row->transaction_count;
            $unclassifiedCount += (int) $row->unclassified_count;
            $unclassifiedAmount = $unclassifiedAmount->plus($this->money($row->unclassified_amount ?? '0'));

            if ((int) $row->missing_count > 0) {
                $key = $row->tx_type.':'.$row->currency;
                $missing[$key] ??= ['tx_type' => $row->tx_type, 'currency' => $row->currency, 'transaction_count' => 0];
                $missing[$key]['transaction_count'] += (int) $row->missing_count;
            }
        }

        ksort($missing);

        return [
            'unclassified_debits' => ['transaction_count' => $unclassifiedCount, 'amount_ron' => (string) $unclassifiedAmount],
            'missing_amount_ron' => array_values($missing),
            'transactions_by_provider' => $providers,
        ];
    }

    private function sortByAmount(array $rows): array
    {
        usort($rows, fn (array $left, array $right) => $this->money($right['amount_ron'])->compareTo($left['amount_ron'])
            ?: $left['id'] <=> $right['id']);

        return $rows;
    }

    private function money(mixed $value): BigDecimal
    {
        return BigDecimal::of((string) $value)->toScale(2, RoundingMode::HALF_UP);
    }

    private function percent(BigDecimal $value, BigDecimal $base): string
    {
        return (string) $value->multipliedBy(100)->dividedBy($base, 2, RoundingMode::HALF_UP);
    }
}
