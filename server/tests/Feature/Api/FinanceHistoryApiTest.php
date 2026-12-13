<?php

namespace Tests\Feature\Api;

use App\Models\FinanceCategory;
use App\Models\Transaction;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class FinanceHistoryApiTest extends TestCase
{
    use RefreshDatabase;

    private const ENDPOINT = '/api/finance/history';

    public function test_history_requires_authentication_and_a_valid_month(): void
    {
        $this->getJson(self::ENDPOINT.'?month=2026-12')->assertUnauthorized();
        Sanctum::actingAs(User::create(['username' => 'owner', 'pin' => '1234']));
        foreach (['', '?month=2026-13', '?month=2026-12-01'] as $query) {
            $this->getJson(self::ENDPOINT.$query)->assertUnprocessable()->assertJsonValidationErrors('month');
        }
    }

    public function test_history_reuses_statistics_totals_and_distinguishes_empty_months_in_two_queries(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-13 12:00:00', 'UTC'));
        $owner = User::create(['username' => 'owner', 'pin' => '1234']);
        $other = User::create(['username' => 'other', 'pin' => '1234']);
        Sanctum::actingAs($owner);

        $groceries = FinanceCategory::create(['name' => 'Groceries', 'icon' => 'cart', 'color' => '#27806A']);
        $categories = FinanceCategory::all()->keyBy('name');
        $this->transaction($owner, '2026-12-01 00:00:00', 'credit', '5000.25', $categories['Salary']);
        $this->transaction($owner, '2026-12-05 00:00:00', 'credit', '10.05');
        $this->transaction($owner, '2026-12-05 00:00:00', 'debit', '120.25', $groceries);
        $this->transaction($owner, '2026-12-06 00:00:00', 'refund', '20.15', $groceries);
        $this->transaction($owner, '2026-12-07 00:00:00', 'debit', '200.00', $categories['Loan Repayments']);
        $this->transaction($owner, '2026-12-08 00:00:00', 'debit', '300.00', $categories['Early Loan Repayments']);
        $this->transaction($owner, '2026-12-09 00:00:00', 'debit', '40.00', $categories['Cash Withdrawals']);
        $this->transaction($owner, '2026-12-10 00:00:00', 'debit', '30.00', $categories['Family Transfers']);
        $this->transaction($owner, '2026-12-11 00:00:00', 'credit', '15.00', $categories['Family Transfers']);
        $this->transaction($owner, '2026-12-12 00:00:00', 'debit', '10.00');
        $this->transaction($owner, '2026-12-13 00:00:00', 'transfer', '9000.00');
        $this->transaction($other, '2026-12-13 00:00:00', 'credit', '9000.00');

        $this->transaction($owner, '2026-11-30 23:59:59', 'debit', '50.20', $groceries);
        $this->transaction($owner, '2026-10-12 00:00:00', 'transfer', '123.00');
        $this->transaction($owner, '2026-09-10 00:00:00', 'debit', null, $groceries);
        $this->transaction($owner, '2026-08-15 00:00:00', 'credit', '100.00')->delete();
        $this->transaction($other, '2026-08-15 00:00:00', 'credit', '100.00');
        $this->transaction($owner, '2025-12-31 23:59:59', 'credit', '100.00');
        $this->transaction($owner, '2027-01-01 00:00:00', 'credit', '100.00');

        DB::flushQueryLog();
        DB::enableQueryLog();
        $history = $this->getJson(self::ENDPOINT.'?month=2026-12')->assertOk();
        $queries = DB::getQueryLog();
        DB::disableQueryLog();
        $this->assertCount(2, $queries);
        $this->assertSame(['months'], array_keys($history->json()));

        $history->assertJsonCount(12, 'months')
            ->assertJsonPath('months.0.month', '2026-01')
            ->assertJsonPath('months.7.month', '2026-08')
            ->assertJsonPath('months.7.has_transactions', false)
            ->assertJsonPath('months.7.summary.income', '0.00')
            ->assertJsonPath('months.8.has_transactions', true)
            ->assertJsonPath('months.8.summary.total_expenses', '0.00')
            ->assertJsonPath('months.9.has_transactions', true)
            ->assertJsonPath('months.9.summary.total_outflow', '0.00')
            ->assertJsonPath('months.9.summary.saving_capacity_percentage', null)
            ->assertJsonPath('months.10.is_incomplete', false)
            ->assertJsonPath('months.11.month', '2026-12')
            ->assertJsonPath('months.11.is_incomplete', true)
            ->assertJsonPath('months.11.has_transactions', true)
            ->assertJsonPath('months.11.summary.income', '5010.30')
            ->assertJsonPath('months.11.summary.unclassified_income', '10.05')
            ->assertJsonPath('months.11.summary.living_expenses', '100.10')
            ->assertJsonPath('months.11.summary.regular_loan_repayments', '200.00')
            ->assertJsonPath('months.11.summary.early_loan_repayments', '300.00')
            ->assertJsonPath('months.11.summary.cash_withdrawals', '40.00')
            ->assertJsonPath('months.11.summary.incoming_family_transfers', '15.00')
            ->assertJsonPath('months.11.summary.family_transfers', '30.00')
            ->assertJsonPath('months.11.summary.total_expenses', '610.10')
            ->assertJsonPath('months.11.summary.total_outflow', '680.10')
            ->assertJsonPath('months.11.summary.monthly_surplus', '4345.20')
            ->assertJsonPath('months.11.summary.saving_capacity', '4645.20')
            ->assertJsonCount(1, 'months.11.categories')
            ->assertJsonPath('months.11.categories.0.amount_ron', '100.10')
            ->assertJsonMissingPath('months.11.categories.0.previous_month_amount_ron');

        $statistics = $this->getJson('/api/finance/statistics?month=2026-12')->assertOk()->json();
        $this->assertSame($statistics['summary'], $history->json('months.11.summary'));
        $this->assertSame($statistics['previous_month'], $history->json('months.10.summary'));
        foreach ($history->json('months') as $index => $month) {
            $trend = $statistics['monthly_trend'][$index];
            $this->assertSame($trend['month'], $month['month']);
            $this->assertSame($trend['summary'], $month['summary']);
            $this->assertSame(array_values(array_filter(
                $trend['categories'],
                fn (array $category) => $category['expense_group'] === 'living',
            )), $month['categories']);
        }
    }

    private function transaction(
        User $user,
        string $date,
        string $type,
        ?string $amountRon,
        ?FinanceCategory $category = null,
    ): Transaction {
        return Transaction::create([
            'user_id' => $user->id,
            'original_tx_id' => fake()->unique()->uuid(),
            'provider' => 'ing',
            'tx_type' => $type,
            'transaction_date' => $date,
            'amount' => $amountRon ?? '1.00',
            'currency' => $amountRon === null ? 'EUR' : 'RON',
            'amount_ron' => $amountRon,
            'category_id' => $category?->id,
        ]);
    }
}
