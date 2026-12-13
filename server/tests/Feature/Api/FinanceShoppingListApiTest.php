<?php

namespace Tests\Feature\Api;

use App\Models\ShoppingList;
use App\Models\Transaction;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class FinanceShoppingListApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_it_links_and_unlinks_an_owned_list_even_outside_the_suggestion_window(): void
    {
        $user = $this->user('owner');
        Sanctum::actingAs($user);
        $url = $this->transactionUrl($user);
        $list = $this->list($user, ['closed_at' => '2026-10-01 20:00:00']);
        $summary = ['id' => $list->id, 'name' => $list->name, 'closed_at' => '2026-10-01T20:00:00.000000Z'];

        $this->getJson($url)->assertOk()->assertJsonPath('data.shopping_list', null);
        $this->patchJson($url, ['shopping_list_id' => $list->id, 'notes' => 'Receipt'])
            ->assertOk()->assertJsonPath('data.shopping_list_id', $list->id)
            ->assertJsonPath('data.shopping_list', $summary)->assertJsonPath('data.details.notes', 'Receipt')
            ->assertJsonPath('data.amount_ron', '20.00');
        $this->getJson($url)->assertOk()->assertJsonPath('data.shopping_list', $summary);
        $this->getJson('/api/finance/transactions')->assertOk()->assertJsonMissingPath('data.0.shopping_list');
        $this->patchJson($url, ['to' => 'Updated'])->assertOk()->assertJsonPath('data.shopping_list_id', $list->id);
        $this->patchJson($url, ['shopping_list_id' => null])->assertOk()
            ->assertJsonPath('data.shopping_list_id', null)->assertJsonPath('data.shopping_list', null);
        $this->assertDatabaseCount('transactions', 1);
        $this->assertDatabaseCount('project_progress_notes', 0);
    }

    public function test_it_requires_transaction_ownership_and_a_closed_owned_or_participating_list(): void
    {
        $owner = $this->user('owner');
        $member = $this->user('member');
        $url = $this->transactionUrl($member);
        $public = $this->list($owner, ['visibility' => 'public']);
        $shared = $this->list($owner, ['visibility' => 'shared']);
        $shared->users()->attach($member);
        $private = $this->list($owner);
        $private->users()->attach($member);
        $open = $this->list($member, ['status' => 'open', 'closed_at' => null]);

        $this->getJson($url.'/shopping-list-suggestions')->assertUnauthorized();
        Sanctum::actingAs($owner);
        $this->getJson($url)->assertNotFound();
        $this->getJson($url.'/shopping-list-suggestions')->assertNotFound();
        $this->patchJson($url, ['shopping_list_id' => $public->id])->assertNotFound();
        Sanctum::actingAs($member);
        foreach ([$public->id, $private->id, $open->id, 99999] as $id) {
            $this->patchJson($url, ['shopping_list_id' => $id])->assertUnprocessable()
                ->assertJsonValidationErrors('shopping_list_id');
        }
        $this->patchJson($url, ['shopping_list_id' => $shared->id])->assertOk()
            ->assertJsonPath('data.shopping_list.id', $shared->id);
        $public->users()->attach($member);
        $this->patchJson($url, ['shopping_list_id' => $public->id])->assertOk()
            ->assertJsonPath('data.shopping_list.id', $public->id);
    }

    public function test_suggestions_prioritize_the_full_three_day_window_and_paginate_eligible_history(): void
    {
        $user = $this->user('owner');
        $other = $this->user('other');
        Sanctum::actingAs($user);
        $url = $this->transactionUrl($user).'/shopping-list-suggestions';
        $first = $this->list($other, ['closed_at' => '2026-11-18 23:59:59', 'visibility' => 'shared']);
        $first->users()->attach($user);
        $second = $this->list($user, ['closed_at' => '2026-11-12 00:00:00']);
        $later = $this->list($user, ['closed_at' => '2026-11-19 00:00:00']);
        $earlier = $this->list($user, ['closed_at' => '2026-11-11 23:59:59']);
        $undated = $this->list($user, ['closed_at' => null]);
        $this->list($other, ['visibility' => 'public']);
        $this->list($user, ['status' => 'open', 'closed_at' => null]);

        DB::enableQueryLog();
        DB::flushQueryLog();
        $response = $this->getJson($url.'?per_page=2');
        $queries = DB::getQueryLog();
        DB::disableQueryLog();
        $this->assertCount(3, $queries);

        $response->assertOk()->assertJsonPath('meta.total', 5);
        $this->assertSame([$first->id, $second->id], array_column($response->json('data'), 'id'));
        $next = $this->getJson($url.'?per_page=2&page=2')->assertOk();
        $this->assertSame([$later->id, $earlier->id], array_column($next->json('data'), 'id'));
        $this->getJson($url.'?per_page=2&page=3')->assertOk()->assertJsonPath('data.0.id', $undated->id);
        $this->getJson($url.'?per_page=101')->assertUnprocessable()->assertJsonValidationErrors('per_page');
    }

    public function test_revoked_access_hides_the_link_from_details_and_blocks_relinking(): void
    {
        $owner = $this->user('owner');
        $member = $this->user('member');
        Sanctum::actingAs($member);
        $url = $this->transactionUrl($member);
        $list = $this->list($owner, ['visibility' => 'shared']);
        $list->users()->attach($member);
        $this->patchJson($url, ['shopping_list_id' => $list->id])->assertOk();
        $list->users()->detach($member);

        $this->getJson($url)->assertOk()->assertJsonPath('data.shopping_list_id', null)
            ->assertJsonPath('data.shopping_list', null);
        $this->getJson($url.'/shopping-list-suggestions')->assertOk()->assertJsonCount(0, 'data');
        $this->patchJson($url, ['shopping_list_id' => $list->id])->assertUnprocessable();
        $this->patchJson($url, ['notes' => 'Updated'])->assertOk()->assertJsonPath('data.shopping_list', null);
        $this->assertDatabaseHas('transactions', ['shopping_list_id' => $list->id]);
        $this->patchJson($url, ['shopping_list_id' => null])->assertOk()->assertJsonPath('data.shopping_list', null);
        $this->assertDatabaseHas('transactions', ['shopping_list_id' => null]);
    }

    private function user(string $username): User
    {
        return User::create(['username' => $username, 'pin' => '1234']);
    }

    private function list(User $owner, array $attributes = []): ShoppingList
    {
        return ShoppingList::create($attributes + [
            'created_by' => $owner->id, 'name' => 'Groceries', 'status' => 'closed', 'closed_at' => '2026-11-15 17:00:00',
        ]);
    }

    private function transactionUrl(User $user): string
    {
        $row = Transaction::create([
            'user_id' => $user->id, 'original_tx_id' => 'booking-1', 'provider' => 'ing', 'tx_type' => 'debit',
            'transaction_date' => '2026-11-15 23:30:00', 'amount' => '20.00', 'amount_ron' => '20.00', 'currency' => 'RON',
        ]);

        return '/api/finance/transactions/'.$row->uuid;
    }
}
