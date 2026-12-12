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
        $loan = $this->category('Loan Repayments', 'loan');
        $tax = $this->category('Taxes & Duties', 'tax');
        $family = $this->category('Family Transfers', 'family');
        $fees = $this->category('Bank Fees', 'fee');
        $old = $this->category('Previous only');
        $market = $this->merchant('Market', $groceries);
        $oldMerchant = $this->merchant('Previous merchant', $old);

        $this->transaction($user, 'credit', '400.30', category: $groceries, merchant: $market);
        $this->transaction($user, 'credit', '0.70');
        $this->transaction($user, 'debit', '-80.25', category: $groceries, merchant: $market);
        $this->transaction($user, 'debit', '19.75', category: $groceries, merchant: $market);
        $this->transaction($user, 'debit', '25', category: $dining);
        $this->transaction($user, 'debit', '50', category: $loan);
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
            'living_expenses' => '125.00',
            'loan_repayments' => '50.00',
            'taxes' => '20.00',
            'family_transfers' => '40.00',
            'bank_fees' => '11.00',
            'unclassified_expenses' => '10.00',
            'total_expenses' => '216.00',
            'total_outflow' => '256.00',
            'net_cash_flow' => '145.00',
        ])->assertJsonPath('previous_month.total_expenses', '90.00')
            ->assertJsonPath('previous_month.total_outflow', '99.00')
            ->assertJsonPath('previous_month.net_cash_flow', '101.00');

        $transactions = '/api/finance/transactions?start_date=2026-11-01&end_date=2026-11-30&show_fees=0';
        foreach (['income' => 2, 'living_expenses' => 3, 'loan_repayments' => 1, 'taxes' => 1,
            'family_transfers' => 1, 'bank_fees' => 4, 'unclassified_expenses' => 1,
            'total_expenses' => 10, 'total_outflow' => 11] as $metric => $count) {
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
            ])->assertJsonPath('data_quality.transactions_by_provider', ['ing' => 16, 'nexo' => 3]);
    }

    public function test_expense_group_migration_and_category_administration(): void
    {
        $migration = require database_path('migrations/2026_12_12_000001_add_expense_group_to_finance_categories_table.php');
        $migration->down();
        foreach (['Loan Repayments', 'Taxes & Duties', 'Family Transfers', 'Bank Fees', 'Groceries'] as $name) {
            DB::table('finance_categories')->insert(['name' => $name, 'icon' => 'cart', 'color' => '#27806A']);
        }
        $migration->up();
        $this->assertEquals([
            'Loan Repayments' => 'loan', 'Taxes & Duties' => 'tax', 'Family Transfers' => 'family',
            'Bank Fees' => 'fee', 'Groceries' => 'living',
        ], DB::table('finance_categories')->pluck('expense_group', 'name')->all());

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
