<?php

namespace Tests\Feature\Api;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class NoteApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_notes_are_shared_and_keep_the_original_author(): void
    {
        $this->getJson('/api/notes')->assertUnauthorized();
        $this->getJson('/api/note-categories')->assertUnauthorized();
        $author = User::create(['username' => 'Alice', 'pin' => '1234']);
        $other = User::create(['username' => 'Bob', 'pin' => '5678']);
        Sanctum::actingAs($author);
        $category = DB::table('note_categories')->insertGetId(['title' => 'Home', 'icon' => 'home']);
        $this->getJson('/api/note-categories')->assertJsonPath('data.0.icon', 'home');
        foreach (['', " \t\n", "\u{00a0}"] as $blank) {
            $this->postJson('/api/notes', ['content' => $blank])->assertJsonValidationErrors('content');
        }
        $id = $this->postJson('/api/notes', ['content' => "  a\nb\n", 'author_id' => $other->id])
            ->assertCreated()->assertJsonPath('data.author.username', 'Alice')
            ->assertJsonPath('data.content', "  a\nb\n")->json('data.id');

        Sanctum::actingAs($other);
        $this->travel(1)->minute();
        $this->postJson('/api/notes', ['content' => 'new'])->assertCreated();
        $this->patchJson("/api/notes/$id", ['content' => ' '])->assertJsonValidationErrors('content');
        $this->patchJson("/api/notes/$id", [
            'author_id' => $other->id, 'content' => 'edited', 'category_id' => $category,
        ])->assertOk()->assertJsonPath('data.author_id', $author->id)->assertJsonPath('data.category.icon', 'home');
        $this->getJson('/api/notes')->assertJsonPath('data.0.content', 'new')
            ->assertJsonPath('data.1.content', 'edited')->assertJsonPath('data.1.author.username', 'Alice');
        $this->deleteJson("/api/notes/$id")->assertNoContent();
        $this->assertDatabaseMissing('notes', ['id' => $id]);
    }
}
