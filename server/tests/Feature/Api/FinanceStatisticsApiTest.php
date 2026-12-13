<?php

namespace Tests\Feature\Api;

use App\Models\FinanceCategory;
use App\Models\FinanceMerchant;
use App\Models\Transaction;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class FinanceStatisticsApiTest extends TestCase
{
    use RefreshDatabase;

    private const ENDPOINT = '/api/finance/statistics?month=2026-11';

    public function test_statistics_require_authentication_and_a_valid_month(): void
    {
        $this->getJson(self::ENDPOINT)->assertUnauthorized();
        Sanctum::actingAs($this->user('owner'));
        foreach (['/api/finance/statistics', '/api/finance/statistics?month=2026-13', '/api/finance/statistics?month=2026-11-01'] as $url) {
            $this->getJson($url)->assertUnprocessable()->assertJsonValidationErrors('month');
        }
    }

    public function test_statistics_group_expenses_and_compare_full_calendar_months(): void
    {
        $user = $this->user('owner');
        $other = $this->user('other');
        Sanctum::actingAs($user);
        $groceries = $this->category('Groceries');
        $dining = $this->category('Dining');
        $loan = FinanceCategory::where('name', 'Loan Repayments')->firstOrFail();
        $earlyLoan = FinanceCategory::where('name', FinanceCategory::EARLY_LOAN_REPAYMENTS)->firstOrFail();
        $tax = $this->category('Taxes & Duties', 'tax');
        $family = FinanceCategory::where('name', 'Family Transfers')->firstOrFail();
        $fees = $this->category('Bank Fees', 'fee');
        $old = $this->category('Previous only');
        $market = $this->merchant('Market', $groceries);
        $oldMerchant = $this->merchant('Previous merchant', $old);

        $this->transaction($user, 'credit', '400.30', category: $groceries, merchant: $market);
        $this->transaction($user, 'credit', '0.70');
        $this->transaction($user, 'credit', '35', category: $family);
        $this->transaction($user, 'debit', '-80.25', category: $groceries, merchant: $market);
        $this->transaction($user, 'debit', '19.75', category: $groceries, merchant: $market);
        $this->transaction($user, 'debit', '25', category: $dining);
        $regularPayment = $this->transaction($user, 'debit', '50', category: $loan);
        $earlyPayment = $this->transaction($user, 'debit', '-25', category: $earlyLoan);
        $this->transaction($user, 'debit', '20', category: $tax);
        $this->transaction($user, 'debit', '40', category: $family);
        $this->transaction($user, 'debit', '4', category: $fees);
        $this->transaction($user, 'fee', '3.25', category: $fees);
        $this->transaction($user, 'fee', '2.75', category: $groceries, merchant: $market);
        $this->transaction($user, 'fee', '1');
        $this->transaction($user, 'debit', '10');
        $this->transaction($user, 'exchange', '999', category: $groceries, merchant: $market);
        $this->transaction($user, 'transfer', '888', category: $family);
        $this->transaction($user, 'debit', null, currency: 'EUR');
        $this->transaction($user, 'debit', null, category: $groceries, merchant: $market, currency: 'EUR', provider: 'nexo');
        $this->transaction($user, 'credit', null, currency: 'USD', provider: 'nexo');
        $this->transaction($user, 'exchange', null, currency: 'BTC', provider: 'nexo');

        $this->transaction($user, 'debit', '40', '2026-10-31 23:59:59', $groceries, $market);
        $this->transaction($user, 'credit', '200', '2026-10-10 12:00:00');
        $this->transaction($user, 'debit', '50', '2026-10-10 12:00:00', $old, $oldMerchant);
        $this->transaction($user, 'debit', '9', '2026-10-10 12:00:00', $family);
        $this->transaction($user, 'credit', '12', '2026-10-10 12:00:00', $family);
        $this->transaction($user, 'credit', '2.25', '2025-12-01 00:00:00');
        $this->transaction($user, 'credit', '999', '2025-11-30 23:59:59');
        $this->transaction($user, 'debit', '1000', '2026-12-01 00:00:00', $groceries);
        $this->transaction($user, 'debit', '1000', category: $groceries, merchant: $market)->delete();
        $this->transaction($other, 'debit', '1000', category: $groceries, merchant: $market);

        DB::flushQueryLog();
        DB::enableQueryLog();
        $response = $this->getJson(self::ENDPOINT)->assertOk();
        $queries = DB::getQueryLog();
        DB::disableQueryLog();
        $this->assertCount(3, $queries);

        $response->assertJsonPath('summary', [
            'income' => '401.00',
            'salary_income' => '0.00',
            'social_benefits_income' => '0.00',
            'other_income' => '0.00',
            'unclassified_income' => '401.00',
            'incoming_family_transfers' => '35.00',
            'living_expenses' => '125.00',
            'loan_repayments' => '75.00',
            'taxes' => '20.00',
            'family_transfers' => '40.00',
            'bank_fees' => '11.00',
            'unclassified_expenses' => '10.00',
            'regular_loan_repayments' => '50.00',
            'early_loan_repayments' => '25.00',
            'unclassified_refunds' => '0.00',
            'cash_withdrawals' => '0.00',
            'total_expenses' => '241.00',
            'total_outflow' => '281.00',
            'total_inflows' => '436.00',
            'monthly_surplus' => '155.00',
            'net_cash_flow' => '155.00',
            'saving_capacity' => '180.00',
            'saving_capacity_percentage' => '44.89',
        ])->assertJsonPath('previous_month.total_expenses', '90.00')
            ->assertJsonPath('previous_month.incoming_family_transfers', '12.00')
            ->assertJsonPath('previous_month.total_outflow', '99.00')
            ->assertJsonPath('previous_month.net_cash_flow', '113.00')
            ->assertJsonPath('previous_month.early_loan_repayments', '0.00')
            ->assertJsonPath('monthly_trend.11.summary.incoming_family_transfers', '35.00');

        $transactions = '/api/finance/transactions?start_date=2026-11-01&end_date=2026-11-30&show_fees=0';
        foreach (['income' => 2, 'incoming_family_transfers' => 1, 'living_expenses' => 3, 'loan_repayments' => 2,
            'regular_loan_repayments' => 1, 'early_loan_repayments' => 1, 'taxes' => 1,
            'family_transfers' => 1, 'bank_fees' => 4, 'unclassified_expenses' => 1,
            'total_expenses' => 11, 'total_outflow' => 12] as $metric => $count) {
            $rows = $this->getJson($transactions.'&summary_metric='.$metric)
                ->assertOk()->assertJsonCount($count, 'data')->json('data');
            $total = '0.00';
            foreach ($rows as $row) {
                $this->assertNotNull($row['amount_ron']);
                $amount = $row['tx_type'] === 'credit' ? $row['amount_ron'] : ltrim($row['amount_ron'], '-');
                $total = bcadd($total, $amount, 2);
            }
            $this->assertCount($count, array_unique(array_column($rows, 'uuid')));
            $this->assertSame($response->json('summary.'.$metric), $total, $metric);
        }
        foreach (['regular_loan_repayments' => $regularPayment, 'early_loan_repayments' => $earlyPayment] as $metric => $payment) {
            $this->getJson($transactions.'&summary_metric='.$metric)
                ->assertOk()->assertJsonPath('data.0.uuid', $payment->uuid);
            $this->getJson($transactions.'&category_id='.$payment->category_id)
                ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.uuid', $payment->uuid);
        }
        $this->getJson($transactions.'&summary_metric=net_cash_flow')->assertUnprocessable()
            ->assertJsonValidationErrors('summary_metric');
        $next = $this->getJson($transactions.'&summary_metric=bank_fees&per_page=1')
            ->assertOk()->assertJsonPath('meta.total', 4)->json('links.next');
        $this->assertStringContainsString('summary_metric=bank_fees', $next);

        $categories = array_column($response->json('categories'), null, 'id');
        $this->assertSame([
            'id' => $groceries->id, 'name' => 'Groceries', 'icon' => 'cart', 'color' => '#27806A', 'expense_group' => 'living',
            'amount_ron' => '100.00', 'transaction_count' => 2, 'percentage_within_group' => '80.00',
            'previous_month_amount_ron' => '40.00', 'percentage_change' => '150.00',
        ], $categories[$groceries->id]);
        $this->assertSame('7.25', $categories[$fees->id]['amount_ron']);
        $this->assertSame('65.91', $categories[$fees->id]['percentage_within_group']);
        $this->assertSame('66.67', $categories[$loan->id]['percentage_within_group']);
        $this->assertSame('33.33', $categories[$earlyLoan->id]['percentage_within_group']);
        $this->assertNull($categories[$dining->id]['percentage_change']);
        $this->assertSame('-100.00', $categories[$old->id]['percentage_change']);

        $merchants = array_column($response->json('merchants'), null, 'id');
        $this->assertSame([
            'id' => $market->id, 'name' => 'Market', 'logo' => null, 'category_id' => $groceries->id,
            'amount_ron' => '102.75', 'transaction_count' => 3, 'average_amount_ron' => '34.25',
            'previous_month_amount_ron' => '40.00',
        ], $merchants[$market->id]);
        $this->assertSame('50.00', $merchants[$oldMerchant->id]['previous_month_amount_ron']);
        $this->assertNull($merchants[$oldMerchant->id]['average_amount_ron']);

        $response->assertJsonCount(12, 'monthly_trend')
            ->assertJsonPath('monthly_trend.0.month', '2025-12')
            ->assertJsonPath('monthly_trend.0.summary.income', '2.25')
            ->assertJsonPath('monthly_trend.1.month', '2026-01')
            ->assertJsonPath('monthly_trend.1.summary.total_outflow', '0.00')
            ->assertJsonPath('monthly_trend.1.categories', [])
            ->assertJsonPath('monthly_trend.10.summary', $response->json('previous_month'))
            ->assertJsonPath('monthly_trend.11.month', '2026-11')
            ->assertJsonPath('monthly_trend.11.summary', $response->json('summary'))
            ->assertJsonPath('monthly_trend.11.categories.0.amount_ron', '100.00')
            ->assertJsonPath('data_quality.unclassified_debits', ['transaction_count' => 2, 'amount_ron' => '10.00'])
            ->assertJsonPath('data_quality.missing_amount_ron', [
                ['tx_type' => 'credit', 'currency' => 'USD', 'transaction_count' => 1],
                ['tx_type' => 'debit', 'currency' => 'EUR', 'transaction_count' => 2],
                ['tx_type' => 'exchange', 'currency' => 'BTC', 'transaction_count' => 1],
            ])->assertJsonPath('data_quality.transactions_by_provider', ['ing' => 18, 'nexo' => 3]);
    }

    public function test_income_breakdown_reconciles_with_cash_flow_and_drill_down(): void
    {
        $user = $this->user('owner');
        Sanctum::actingAs($user);
        $categories = FinanceCategory::all()->keyBy('name');
        $salary = $categories['Salary'];
        $family = $categories['Family Transfers'];
        $early = $categories[FinanceCategory::EARLY_LOAN_REPAYMENTS];

        $income = [
            'salary_income' => $this->transaction($user, 'credit', '30', category: $salary, provider: 'nexo'),
            'social_benefits_income' => $this->transaction($user, 'credit', '20', category: $categories['Social Benefits']),
            'other_income' => $this->transaction($user, 'credit', '10', category: $categories['Other Income']),
            'unclassified_income' => $this->transaction($user, 'credit', '40'),
        ];
        $this->transaction($user, 'credit', '25', category: $family);
        $this->transaction($user, 'debit', '35', category: $family);
        $this->transaction($user, 'debit', '60', category: $categories['Loan Repayments']);
        $this->transaction($user, 'debit', '-70', category: $early);
        $this->transaction($user, 'transfer', '900', category: $salary);
        $this->transaction($user, 'credit', null, category: $salary, currency: 'BTC');
        $this->transaction($user, 'credit', '999', category: $salary)->delete();
        $this->transaction($this->user('other'), 'credit', '999', category: $salary);

        $previousDate = '2026-10-10 12:00:00';
        $this->transaction($user, 'credit', '15', $previousDate, $family);
        $this->transaction($user, 'debit', '25', $previousDate, $early);
        $this->transaction($user, 'debit', '20', $previousDate, $this->category('Groceries'));

        $response = $this->getJson(self::ENDPOINT)->assertOk()
            ->assertJsonPath('summary.income', '100.00')
            ->assertJsonPath('summary.incoming_family_transfers', '25.00')
            ->assertJsonPath('summary.family_transfers', '35.00')
            ->assertJsonPath('summary.total_inflows', '125.00')
            ->assertJsonPath('summary.total_outflow', '165.00')
            ->assertJsonPath('summary.monthly_surplus', '-40.00')
            ->assertJsonPath('summary.net_cash_flow', '-40.00')
            ->assertJsonPath('summary.saving_capacity', '30.00')
            ->assertJsonPath('summary.saving_capacity_percentage', '30.00')
            ->assertJsonPath('previous_month.income', '0.00')
            ->assertJsonPath('previous_month.total_inflows', '15.00')
            ->assertJsonPath('previous_month.monthly_surplus', '-30.00')
            ->assertJsonPath('previous_month.saving_capacity', '-5.00')
            ->assertJsonPath('previous_month.saving_capacity_percentage', null)
            ->assertJsonPath('monthly_trend.0.summary.saving_capacity_percentage', null);
        $response->assertJsonPath('monthly_trend.10.summary', $response->json('previous_month'))
            ->assertJsonPath('monthly_trend.11.summary', $response->json('summary'));

        $transactions = '/api/finance/transactions?start_date=2026-11-01&end_date=2026-11-30&summary_metric=';
        $total = '0.00';
        foreach ($income as $metric => $transaction) {
            $amount = $response->json('summary.'.$metric);
            $this->assertSame($transaction->amount_ron, $amount);
            $total = bcadd($total, $amount, 2);
            $this->getJson($transactions.$metric)->assertOk()->assertJsonCount(1, 'data')
                ->assertJsonPath('data.0.uuid', $transaction->uuid);
        }
        $this->assertSame($response->json('summary.income'), $total);
        $rows = $this->getJson($transactions.'income')->assertOk()->assertJsonCount(4, 'data')->json('data');
        $this->assertEqualsCanonicalizing(array_column($rows, 'uuid'), array_column(array_values($income), 'uuid'));
    }

    public function test_refunds_reduce_net_expenses_in_the_booking_month_and_reconcile_drill_downs(): void
    {
        $user = $this->user('owner');
        Sanctum::actingAs($user);
        $groceries = $this->category('Groceries');
        $transport = $this->category('Transport');
        $market = $this->merchant('Market', $groceries);
        $early = FinanceCategory::where('name', FinanceCategory::EARLY_LOAN_REPAYMENTS)->firstOrFail();
        $family = FinanceCategory::where('name', 'Family Transfers')->firstOrFail();
        $salary = FinanceCategory::where('name', 'Salary')->firstOrFail();

        $this->transaction($user, 'credit', '1000', category: $salary);
        $this->transaction($user, 'credit', '100', category: $family);
        $purchase = $this->transaction($user, 'debit', '100', category: $groceries, merchant: $market);
        $refund = $this->transaction($user, 'refund', '30', category: $groceries, merchant: $market);
        $this->transaction($user, 'refund', '15', category: $transport);
        $this->transaction($user, 'debit', '50', category: $early);
        $this->transaction($user, 'refund', '10', category: $early);
        $this->transaction($user, 'debit', '40', category: $family);
        $this->transaction($user, 'refund', '5', category: $family);
        $unclassified = $this->transaction($user, 'refund', '20', merchant: $market);
        $this->transaction($user, 'refund', null, category: $groceries, currency: 'EUR');
        $this->transaction($user, 'refund', '500', category: $groceries)->delete();
        $this->transaction($this->user('other'), 'refund', '500', category: $groceries);
        $previous = '2026-10-10 12:00:00';
        $this->transaction($user, 'debit', '80', $previous, $groceries, $market);
        $this->transaction($user, 'refund', '10', $previous, $groceries, $market);
        $this->transaction($user, 'refund', '5', $previous, $transport);

        $response = $this->getJson(self::ENDPOINT)->assertOk()
            ->assertJsonPath('summary.income', '1000.00')
            ->assertJsonPath('summary.salary_income', '1000.00')
            ->assertJsonPath('summary.incoming_family_transfers', '100.00')
            ->assertJsonPath('summary.family_transfers', '35.00')
            ->assertJsonPath('summary.living_expenses', '55.00')
            ->assertJsonPath('summary.unclassified_refunds', '20.00')
            ->assertJsonPath('summary.early_loan_repayments', '40.00')
            ->assertJsonPath('summary.total_expenses', '95.00')
            ->assertJsonPath('summary.total_outflow', '130.00')
            ->assertJsonPath('summary.total_inflows', '1120.00')
            ->assertJsonPath('summary.net_cash_flow', '990.00')
            ->assertJsonPath('summary.monthly_surplus', '990.00')
            ->assertJsonPath('summary.saving_capacity', '1030.00')
            ->assertJsonPath('previous_month.living_expenses', '65.00')
            ->assertJsonPath('monthly_trend.11.summary.living_expenses', '55.00')
            ->assertJsonPath('data_quality.missing_amount_ron.0.tx_type', 'refund');

        $categories = array_column($response->json('categories'), null, 'id');
        $this->assertSame('70.00', $categories[$groceries->id]['amount_ron']);
        $this->assertSame('70.00', $categories[$groceries->id]['previous_month_amount_ron']);
        $this->assertSame('0.00', $categories[$groceries->id]['percentage_change']);
        $this->assertSame('-15.00', $categories[$transport->id]['amount_ron']);
        $this->assertSame('-200.00', $categories[$transport->id]['percentage_change']);
        $trend = array_column($response->json('monthly_trend.11.categories'), 'amount_ron', 'id');
        $this->assertSame('-15.00', $trend[$transport->id]);
        $response->assertJsonPath('merchants.0.amount_ron', '70.00')
            ->assertJsonPath('merchants.0.previous_month_amount_ron', '70.00');

        $query = '/api/finance/transactions?start_date=2026-11-01&end_date=2026-11-30&summary_metric=';
        $purchaseAndRefund = [$purchase->uuid, $refund->uuid];
        foreach (['category_expenses&category_id='.$groceries->id, 'merchant_expenses&merchant_id='.$market->id] as $filter) {
            $rows = $this->getJson($query.$filter)->assertOk()->assertJsonCount(2, 'data')->json('data');
            $this->assertEqualsCanonicalizing($purchaseAndRefund, array_column($rows, 'uuid'));
        }
        $this->getJson($query.'income')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson($query.'unclassified_refunds')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.uuid', $unclassified->uuid);
    }

    public function test_cash_withdrawals_are_outflows_without_counting_as_expenses(): void
    {
        $user = $this->user('owner');
        Sanctum::actingAs($user);
        $cash = FinanceCategory::where('name', FinanceCategory::CASH_WITHDRAWALS)->firstOrFail();
        $family = FinanceCategory::where('name', 'Family Transfers')->firstOrFail();
        $early = FinanceCategory::where('name', FinanceCategory::EARLY_LOAN_REPAYMENTS)->firstOrFail();
        $groceries = $this->category('Groceries');
        $this->transaction($user, 'credit', '500');
        $this->transaction($user, 'debit', '100', category: $groceries);
        $this->transaction($user, 'debit', '20', category: $family);
        $this->transaction($user, 'debit', '30', category: $early);
        $withdrawal = $this->transaction($user, 'debit', '50', category: $cash);
        $this->transaction($user, 'transfer', '900', category: $cash);
        $this->transaction($user, 'debit', null, category: $cash);
        $this->transaction($user, 'debit', '900', category: $cash)->delete();
        $this->transaction($this->user('other'), 'debit', '900', category: $cash);
        $this->transaction($user, 'debit', '40', '2026-10-10 12:00:00', $cash);

        DB::flushQueryLog();
        DB::enableQueryLog();
        $response = $this->getJson(self::ENDPOINT)->assertOk();
        $queries = DB::getQueryLog();
        DB::disableQueryLog();
        $this->assertCount(3, $queries);
        $response->assertJsonPath('summary.cash_withdrawals', '50.00')
            ->assertJsonPath('summary.living_expenses', '100.00')
            ->assertJsonPath('summary.total_expenses', '130.00')
            ->assertJsonPath('summary.total_outflow', '200.00')
            ->assertJsonPath('summary.monthly_surplus', '300.00')
            ->assertJsonPath('summary.saving_capacity', '330.00')
            ->assertJsonPath('previous_month.cash_withdrawals', '40.00')
            ->assertJsonPath('previous_month.total_expenses', '0.00')
            ->assertJsonPath('previous_month.total_outflow', '40.00')
            ->assertJsonPath('monthly_trend.10.summary.cash_withdrawals', '40.00')
            ->assertJsonPath('monthly_trend.11.summary.cash_withdrawals', '50.00');
        $this->assertNotContains($cash->id, array_column($response->json('categories'), 'id'));
        $this->assertNotContains($cash->id, array_column($response->json('monthly_trend.11.categories'), 'id'));
        $query = '/api/finance/transactions?start_date=2026-11-01&end_date=2026-11-30&summary_metric=';
        $this->getJson($query.'cash_withdrawals')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.uuid', $withdrawal->uuid);
        $outflow = $this->getJson($query.'total_outflow')->assertOk()->assertJsonCount(4, 'data')->json('data');
        $this->assertContains($withdrawal->uuid, array_column($outflow, 'uuid'));
        $expenses = $this->getJson($query.'total_expenses')->assertOk()->assertJsonCount(2, 'data')->json('data');
        $this->assertNotContains($withdrawal->uuid, array_column($expenses, 'uuid'));
    }

    public function test_family_category_migration_reuses_the_existing_category(): void
    {
        $family = FinanceCategory::where('name', 'Family Transfers')->firstOrFail();
        $family->update(['expense_group' => 'living', 'color' => '#123456']);
        $migration = require database_path('migrations/2026_12_13_000002_ensure_family_transfers_category.php');
        $migration->up();
        $migration->up();

        $this->assertSame(1, FinanceCategory::where('name', 'Family Transfers')->count());
        $this->assertDatabaseHas('finance_categories', [
            'id' => $family->id, 'name' => 'Family Transfers', 'expense_group' => 'family', 'color' => '#123456',
        ]);
    }

    public function test_expense_group_migration_and_category_administration(): void
    {
        $migration = require database_path('migrations/2026_12_12_000001_add_expense_group_to_finance_categories_table.php');
        $migration->down();
        $names = ['Loan Repayments', 'Taxes & Duties', 'Family Transfers', 'Bank Fees', 'Groceries'];
        foreach ($names as $name) {
            DB::table('finance_categories')->insertOrIgnore(['name' => $name, 'icon' => 'cart', 'color' => '#27806A']);
        }
        $migration->up();
        $this->assertEquals([
            'Loan Repayments' => 'loan', 'Taxes & Duties' => 'tax', 'Family Transfers' => 'family',
            'Bank Fees' => 'fee', 'Groceries' => 'living',
        ], DB::table('finance_categories')->whereIn('name', $names)->pluck('expense_group', 'name')->all());

        Sanctum::actingAs($this->user('admin', true));
        $url = '/api/admin/finance/categories';
        $data = ['name' => 'Local taxes', 'icon' => 'tag', 'color' => '#123456'];
        $this->postJson($url, $data + ['expense_group' => 'bad'])->assertUnprocessable()->assertJsonValidationErrors('expense_group');
        $id = $this->postJson($url, $data + ['expense_group' => 'tax'])->assertCreated()->assertJsonPath('data.expense_group', 'tax')->json('data.id');
        $this->patchJson($url.'/'.$id, $data + ['expense_group' => 'fee'])->assertOk()->assertJsonPath('data.expense_group', 'fee');
        $this->patchJson($url.'/'.$id, $data)->assertOk()->assertJsonPath('data.expense_group', 'fee');
        $this->postJson($url, ['name' => 'New living category'] + $data)->assertCreated()->assertJsonPath('data.expense_group', 'living');
        $catalog = $this->getJson('/api/finance/catalog')->assertOk()->json('categories');
        $this->assertSame('fee', array_column($catalog, 'expense_group', 'id')[$id]);
    }

    private function user(string $name, bool $admin = false): User
    {
        return User::create(['username' => $name, 'pin' => '1234', 'is_admin' => $admin]);
    }

    private function category(string $name, string $group = 'living'): FinanceCategory
    {
        return FinanceCategory::create(['name' => $name, 'icon' => 'cart', 'color' => '#27806A', 'expense_group' => $group]);
    }

    private function merchant(string $name, FinanceCategory $category): FinanceMerchant
    {
        return FinanceMerchant::create(['name' => $name, 'category_id' => $category->id, 'aliases' => []]);
    }

    private function transaction(
        User $user,
        string $type,
        ?string $amount,
        string $date = '2026-11-01 00:00:00',
        ?FinanceCategory $category = null,
        ?FinanceMerchant $merchant = null,
        string $currency = 'RON',
        string $provider = 'ing',
    ): Transaction {
        return Transaction::create([
            'user_id' => $user->id, 'original_tx_id' => fake()->unique()->uuid(), 'provider' => $provider,
            'tx_type' => $type, 'transaction_date' => $date, 'amount' => '1', 'currency' => $currency,
            'amount_ron' => $amount, 'category_id' => $category?->id, 'merchant_id' => $merchant?->id,
        ]);
    }
}
