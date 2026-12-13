<?php

namespace Tests\Feature;

use App\Models\ShoppingList;
use App\Models\User;
use App\Payments\Repositories\TransactionQueries;
use App\Payments\Repositories\TransactionService;
use App\Payments\Resources\TransactionResource;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Tests\TestCase;

class TransactionFoundationTest extends TestCase
{
    use RefreshDatabase;

    public function test_it_persists_and_serializes_a_normalized_transaction(): void
    {
        $user = $this->createUser('owner');
        $details = [
            'direction' => 'outgoing',
            'source' => ['currency' => 'EUR', 'amount' => '12.34567891'],
            'destination' => ['currency' => 'RON'],
        ];

        $transaction = (new TransactionService)->saveTransaction($user, $this->row([
            'tx_type' => 'exchange',
            'currency' => 'EUR',
            'exchange_rate' => '4.9751234567',
            'amount_ron' => '61.42',
            'to' => 'Destination wallet',
            'details' => $details,
        ]))->fresh();

        $this->assertTrue(Str::isUuid($transaction->uuid));
        $this->assertTrue($transaction->user->is($user));

        $response = (new TransactionResource($transaction))->toArray(new Request);
        $this->assertSame('2026-12-10T12:30:00.000000Z', $response['transaction_date']);
        $this->assertSame('12.34567891', $response['amount']);
        $this->assertSame('4.9751234567', $response['exchange_rate']);
        $this->assertSame('61.42', $response['amount_ron']);
        $this->assertSame('Destination wallet', $response['to']);
        $this->assertSame($details, $response['details']);
    }

    public function test_shopping_list_link_preserves_existing_rows_and_is_cleared_on_list_deletion(): void
    {
        $migration = require database_path('migrations/2026_12_12_000003_add_shopping_list_id_to_transactions_table.php');
        $migration->down();

        $user = $this->createUser('owner');
        $list = ShoppingList::create(['created_by' => $user->id, 'name' => 'Groceries']);
        $transaction = (new TransactionService)->saveTransaction($user, $this->row());

        $migration->up();

        $transaction->refresh();
        $this->assertNull($transaction->shopping_list_id);
        $this->assertSame('Groceries', $list->fresh()->name);
        $transaction->shoppingList()->associate($list)->save();
        $this->assertTrue($transaction->fresh()->shoppingList->is($list));
        $this->assertSame([$transaction->uuid], $list->transactions()->get()->modelKeys());

        $list->delete();

        $this->assertDatabaseHas('transactions', [
            'uuid' => $transaction->uuid,
            'shopping_list_id' => null,
            'original_tx_id' => $transaction->original_tx_id,
        ]);
    }

    public function test_it_skips_repeated_imports_and_the_database_rejects_duplicate_rows(): void
    {
        $user = $this->createUser('owner');
        $service = new TransactionService;
        $first = $service->saveTransaction($user, $this->row());

        $duplicate = $service->saveTransaction($user, $this->row(['amount' => '88.88']));

        $this->assertTrue($duplicate->is($first));
        $this->assertFalse($duplicate->wasRecentlyCreated);
        $this->assertSame('12.34567891', $duplicate->fresh()->amount);
        $this->assertDatabaseCount('transactions', 1);

        $this->expectException(UniqueConstraintViolationException::class);

        $first->replicate([$first->getKeyName()])->save();
    }

    public function test_ownership_comes_from_the_user_context_and_queries_are_scoped(): void
    {
        $user = $this->createUser('owner');
        $otherUser = $this->createUser('other');
        $service = new TransactionService;
        $queries = new TransactionQueries;

        $own = $service->saveTransaction($user, $this->row(['user_id' => $otherUser->id]));
        $other = $service->saveTransaction($otherUser, $this->row());
        $otherProvider = $service->saveTransaction($user, $this->row(['provider' => 'nexo']));

        $this->assertSame($user->id, $own->user_id);
        $this->assertEqualsCanonicalizing(
            [$own->uuid, $otherProvider->uuid],
            $queries->getTransactions($user)->getCollection()->modelKeys(),
        );
        $this->assertSame([$other->uuid], $queries->getTransactions($otherUser)->getCollection()->modelKeys());
    }

    public function test_it_filters_inclusive_dates_provider_and_type_then_paginates_newest_first(): void
    {
        $user = $this->createUser('owner');
        $service = new TransactionService;
        $queries = new TransactionQueries;
        $older = $service->saveTransaction($user, $this->row([
            'original_tx_id' => 'old', 'transaction_date' => '2026-12-04 00:00:00',
        ]));
        $newer = $service->saveTransaction($user, $this->row([
            'original_tx_id' => 'new', 'transaction_date' => '2026-12-06 23:59:59',
        ]));
        $service->saveTransaction($user, $this->row(['original_tx_id' => 'after']));
        $service->saveTransaction($user, $this->row([
            'original_tx_id' => 'before', 'transaction_date' => '2026-12-03 23:59:59',
        ]));
        $service->saveTransaction($user, $this->row([
            'original_tx_id' => 'different-provider', 'transaction_date' => '2026-12-05 12:00:00', 'provider' => 'nexo',
        ]));
        $service->saveTransaction($user, $this->row([
            'original_tx_id' => 'different-type', 'transaction_date' => '2026-12-05 12:00:00', 'tx_type' => 'credit',
        ]));

        $firstPage = $queries->getTransactions($user, '2026-12-04', '2026-12-06', 'ing', 'debit', perPage: 1, page: 1);
        $secondPage = $queries->getTransactions($user, '2026-12-04', '2026-12-06', 'ing', 'debit', perPage: 1, page: 2);

        $this->assertSame(2, $firstPage->total());
        $this->assertSame([$newer->uuid], $firstPage->getCollection()->modelKeys());
        $this->assertSame([$older->uuid], $secondPage->getCollection()->modelKeys());
    }

    public function test_it_rejects_negative_zero_excess_precision_and_float_amounts(): void
    {
        $user = $this->createUser('owner');
        $service = new TransactionService;

        foreach (['-1.00', '0.00', '0.000000001', 1.25] as $amount) {
            try {
                $service->saveTransaction($user, $this->row(['amount' => $amount]));
                $this->fail('Invalid amount was accepted.');
            } catch (ValidationException $exception) {
                $this->assertArrayHasKey('amount', $exception->errors());
            }
        }

        $this->assertDatabaseCount('transactions', 0);
    }

    private function createUser(string $username): User
    {
        return User::create(['username' => $username, 'pin' => '1234']);
    }

    private function row(array $overrides = []): array
    {
        return array_replace([
            'original_tx_id' => 'external-id',
            'provider' => 'ing',
            'tx_type' => 'debit',
            'transaction_date' => '2026-12-10 12:30:00',
            'amount' => '12.34567891',
            'currency' => 'RON',
        ], $overrides);
    }
}
