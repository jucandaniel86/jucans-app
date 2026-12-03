<?php

namespace Tests\Feature\Api;

use App\Models\Project;
use App\Models\ProjectCategory;
use App\Models\ProjectTaskScheduleVersion;
use App\Models\User;
use App\Services\ProjectService;
use App\Services\ProjectSharingService;
use Database\Seeders\ProjectCategorySeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ProjectImportApiTest extends TestCase
{
    use RefreshDatabase;

    private ProjectCategory $category;

    private array $headers;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(ProjectCategorySeeder::class);
        $this->category = ProjectCategory::orderByDesc('id')->firstOrFail();
        $this->headers = ['Idempotency-Key' => (string) Str::uuid()];
    }

    private function arnold(): object
    {
        return json_decode(file_get_contents(base_path('docs/examples/arnold-project-import.json')), flags: JSON_THROW_ON_ERROR);
    }

    private function confirm(object $document, array $overrides = [])
    {
        return $this->postJson('/api/projects/import', [
            'document' => $document, 'category_id' => $this->category->id, 'icon' => 'heart', ...$overrides,
        ], $this->headers);
    }

    private function authenticate(): void
    {
        Sanctum::actingAs(User::create(['username' => 'project-importer', 'pin' => '1234']));
    }

    public function test_preview_is_authenticated_and_has_no_side_effects_and_arnold_accepts_a_zero_intensity_review(): void
    {
        $document = $this->arnold();
        $this->postJson('/api/projects/import/preview', ['document' => $document])->assertUnauthorized();
        $this->confirm($document)->assertUnauthorized();
        $this->authenticate();
        $this->postJson('/api/projects/import/preview', ['document' => $document])->assertOk()
            ->assertJsonPath('data.project_name', 'Arnold')
            ->assertJsonPath('data.settings.general.default_execution_type', 'one_time')
            ->assertJsonPath('data.settings.default_note.name', 'Observație Arnold')
            ->assertJsonPath('data.tasks', []);
        $this->assertDatabaseCount('projects', 0);
        $this->assertDatabaseCount('project_import_requests', 0);
        $this->assertDatabaseCount('project_note_types', 0);

        $response = $this->confirm($document)->assertCreated()
            ->assertJsonPath('data.category_id', $this->category->id)
            ->assertJsonPath('data.category.name', $this->category->name)
            ->assertJsonPath('data.icon', 'heart')
            ->assertJsonPath('task_ids', []);
        $project = Project::findOrFail($response->json('data.id'));

        $base = "/api/projects/{$project->id}";
        $typeId = $this->getJson("$base/note-types")->assertOk()
            ->assertJsonPath('data.0.name', 'Observație Arnold')
            ->assertJsonPath('data.0.is_default', true)->json('data.0.id');
        $fields = collect($this->getJson("$base/note-types/$typeId/fields")->assertOk()->json('data'));
        $this->assertSame(array_column($document->settings->default_note->fields, 'key'), $fields->pluck('field.key')->all());
        $this->assertSame(['ora', 'intensitate'], $fields->where('required', true)->pluck('field.key')->values()->all());
        $byKey = $fields->keyBy('field.key');
        $options = $this->getJson("$base/custom-fields/{$byKey['pozitie']['field_id']}/options")->assertOk()->json('data');
        $this->assertSame(array_column($document->settings->default_note->fields[2]->options, 'label'), array_column($options, 'label'));

        $review = $this->postJson("$base/notes", [
            'title' => 'Observație', 'content' => 'Observație fără durere', 'note_type_id' => $typeId,
            'noted_at' => '2026-11-28',
            'values' => [
                ['field_id' => $byKey['ora']['field_id'], 'value' => '09:30'],
                ['field_id' => $byKey['intensitate']['field_id'], 'value' => 0],
            ],
        ])->assertCreated();
        $this->assertSame('0.000000', collect($review->json('data.values'))->firstWhere('field_id', $byKey['intensitate']['field_id'])['value']);
        $this->assertDatabaseCount('project_tasks', 0);

        $this->confirm($document)->assertOk()->assertJsonPath('data.id', $project->id);
        $this->confirm($document, ['icon' => 'star'])->assertConflict();
        $this->assertDatabaseCount('projects', 1);
        $this->assertDatabaseCount('project_import_requests', 1);
    }

    public function test_preview_and_confirm_enforce_nested_field_rules_and_inherited_recurrence(): void
    {
        $this->authenticate();
        $document = $this->arnold();
        $document->settings->default_note->fields[1]->options = [];
        $path = 'settings.default_note.fields.1.options';
        $this->postJson('/api/projects/import/preview', ['document' => $document])->assertUnprocessable()
            ->assertJsonValidationErrors($path);
        $this->confirm($document)->assertUnprocessable()->assertJsonValidationErrors($path);

        $document = $this->arnold();
        unset($document->settings->default_note);
        $document->settings->general->default_execution_type = 'recurring';
        $document->tasks = [(object) ['title' => 'Recurent']];
        $this->confirm($document)->assertUnprocessable()->assertJsonValidationErrors('tasks.0.schedule');
        $document->tasks[0]->schedule = (object) ['recurrence_type' => 'every_n_days'];
        $this->confirm($document)->assertUnprocessable()->assertJsonValidationErrors('tasks.0.schedule.interval_days');

        $document->tasks[0]->schedule->interval_days = 2;
        $document->tasks[] = (object) ['title' => 'Individual', 'execution_type' => 'one_time', 'due_time' => '12:00'];
        $this->confirm($document)->assertUnprocessable()->assertJsonValidationErrors('tasks.1.due_time');
        $document->tasks[1]->due_date = '2026-11-29';
        $this->assertDatabaseCount('projects', 0);
        $this->assertDatabaseCount('project_import_requests', 0);

        $response = $this->confirm($document)->assertCreated();
        $this->assertCount(2, $response->json('task_ids'));
        $this->assertDatabaseCount('project_note_types', 0);
        $this->assertDatabaseHas('project_task_schedule_versions', ['task_id' => $response->json('task_ids.0'), 'interval_days' => 2]);
        $this->assertDatabaseHas('project_tasks', [
            'id' => $response->json('task_ids.1'), 'status' => 'active', 'review_mode' => 'single',
            'priority' => 'medium', 'show_in_daily_widget' => true, 'due_time' => '12:00:00',
        ]);
    }

    public function test_failure_after_writes_rolls_back_the_whole_import_and_releases_the_key(): void
    {
        $this->authenticate();
        $document = $this->arnold();
        $document->tasks = [(object) [
            'title' => 'Recurent', 'execution_type' => 'recurring', 'schedule' => (object) ['recurrence_type' => 'daily'],
        ]];
        $fail = true;
        ProjectTaskScheduleVersion::creating(function () use (&$fail) {
            if ($fail) {
                throw ValidationException::withMessages(['recurrence_type' => 'Injected late failure']);
            }
        });

        $this->confirm($document)->assertUnprocessable()->assertJsonValidationErrors('tasks.0.schedule.recurrence_type');
        foreach (['projects', 'project_status_periods', 'project_note_types', 'project_custom_fields', 'project_note_type_fields', 'project_custom_field_options', 'project_tasks', 'project_task_schedule_versions', 'project_import_requests'] as $table) {
            $this->assertDatabaseCount($table, 0);
        }
        $fail = false;
        $this->confirm($document)->assertCreated();
        $this->assertDatabaseCount('projects', 1);
    }

    public function test_confirmation_survives_a_deleted_project(): void
    {
        $this->authenticate();
        $document = $this->arnold();
        unset($document->settings->default_note);
        $id = $this->confirm($document)->assertCreated()->json('data.id');
        $project = Project::findOrFail($id);
        $project->statusPeriods()->delete();
        $project->delete();

        $this->confirm($document)->assertGone();
        $this->assertDatabaseCount('projects', 0);
        $this->assertDatabaseCount('project_import_requests', 1);
        $this->assertNull(DB::table('project_import_requests')->value('project_id'));
    }

    public function test_rc_rivals_preview_and_confirm_use_the_open_project_and_replay_the_same_undated_tasks(): void
    {
        $this->authenticate();
        $project = $this->project('RC Rivals');
        $other = $this->project('Alt proiect');
        $document = $this->rcRivals();
        $base = "/api/projects/{$project->id}/tasks/import";
        $this->postJson("/api/projects/{$other->id}/tasks/import/preview", ['document' => $document])->assertOk()
            ->assertJsonPath('data.project_name', 'RC Rivals')
            ->assertJsonPath('data.destination.name', 'Alt proiect')
            ->assertJsonPath('data.destination.id', $other->id);
        $this->postJson("$base/preview", ['document' => $document])->assertOk()
            ->assertJsonPath('data.tasks.0.execution_type', 'one_time')
            ->assertJsonPath('data.tasks.2.title', 'Mobile Build Validation');
        $this->assertDatabaseCount('project_import_requests', 0);
        $this->assertDatabaseCount('project_tasks', 0);
        $this->assertEquals($project->last_activity_at, $project->fresh()->last_activity_at);

        $ids = $this->postJson($base, ['document' => $document], $this->headers)->assertCreated()->json('task_ids');
        $this->assertCount(3, $ids);
        foreach ($document->tasks as $index => $task) {
            $this->assertDatabaseHas('project_tasks', [
                'id' => $ids[$index], 'project_id' => $project->id, 'title' => $task->title,
                'description' => $task->description, 'execution_type' => 'one_time', 'priority' => 'high',
                'review_mode' => 'single', 'scheduled_date' => null, 'due_date' => null,
            ]);
        }
        $this->getJson("/api/projects/{$project->id}/tasks")->assertOk()->assertJsonCount(3, 'data');
        $this->postJson($base, ['document' => $document], $this->headers)->assertOk()->assertJsonPath('task_ids', $ids);
        $this->postJson("/api/projects/{$other->id}/tasks/import", ['document' => $document], $this->headers)->assertConflict();
        $this->assertDatabaseCount('project_tasks', 3);
        $this->assertDatabaseCount('project_import_requests', 1);
        $this->assertDatabaseCount('projects', 2);
    }

    public function test_tasks_import_revalidates_inherited_execution_and_rolls_back_after_schedule_failure(): void
    {
        $this->authenticate();
        $project = $this->project('RC Rivals', 'recurring');
        $base = "/api/projects/{$project->id}/tasks/import";
        $document = $this->rcRivals();
        $document->tasks = [$document->tasks[0], (object) ['title' => 'Test recurent']];
        $this->postJson("$base/preview", ['document' => $document])->assertUnprocessable()
            ->assertJsonValidationErrors('tasks.1.schedule');
        $this->postJson($base, ['document' => $document], $this->headers)->assertUnprocessable()
            ->assertJsonValidationErrors('tasks.1.schedule');
        $this->assertDatabaseCount('project_tasks', 0);
        $this->assertDatabaseCount('project_import_requests', 0);

        $document->tasks[1]->schedule = (object) [
            'recurrence_type' => 'weekdays', 'weekdays' => [1, 5], 'start_date' => '2026-11-30', 'scheduled_time' => '18:30',
        ];
        $this->postJson("$base/preview", ['document' => $document])->assertOk()
            ->assertJsonPath('data.tasks.1.execution_type', 'recurring')
            ->assertJsonPath('data.tasks.1.schedule.weekdays', [1, 5]);
        $project->update(['default_execution_type' => 'persistent']);
        $this->postJson($base, ['document' => $document], $this->headers)->assertUnprocessable()
            ->assertJsonValidationErrors('tasks.1.schedule');
        $project->update(['default_execution_type' => 'recurring']);

        $fail = true;
        ProjectTaskScheduleVersion::creating(function () use (&$fail) {
            if ($fail) {
                throw ValidationException::withMessages(['recurrence_type' => 'Injected late failure']);
            }
        });
        $this->postJson($base, ['document' => $document], $this->headers)->assertUnprocessable()
            ->assertJsonValidationErrors('tasks.1.schedule.recurrence_type');
        $this->assertEquals($project->last_activity_at, $project->fresh()->last_activity_at);
        $this->assertDatabaseCount('project_tasks', 0);
        $this->assertDatabaseCount('project_task_schedule_versions', 0);
        $this->assertDatabaseCount('project_import_requests', 0);

        $fail = false;
        $ids = $this->postJson($base, ['document' => $document], $this->headers)->assertCreated()->json('task_ids');
        $this->assertDatabaseHas('project_task_schedule_versions', [
            'task_id' => $ids[1], 'recurrence_type' => 'weekdays', 'start_date' => '2026-11-30', 'scheduled_time' => '18:30:00',
        ]);
    }

    public function test_tasks_import_rechecks_access_and_allows_a_collaborator_to_schedule_their_new_task(): void
    {
        $this->authenticate();
        $owner = auth()->user();
        $project = $this->project('RC Rivals');
        $base = "/api/projects/{$project->id}/tasks/import";
        $document = $this->rcRivals();
        $document->tasks = [(object) [
            'title' => 'Test recurent', 'execution_type' => 'recurring', 'schedule' => (object) ['recurrence_type' => 'daily'],
        ]];
        $collaborator = User::create(['username' => 'task-import-collaborator', 'pin' => '1234']);
        Sanctum::actingAs($collaborator);
        $this->postJson("$base/preview", ['document' => $document])->assertForbidden();
        $this->postJson($base, ['document' => $document], $this->headers)->assertForbidden();

        $member = app(ProjectSharingService::class)->add($owner, $project, [
            'user_id' => $collaborator->id, 'sharing_mode' => 'selected_tasks',
        ]);
        $this->postJson("$base/preview", ['document' => $document])->assertOk();
        app(ProjectSharingService::class)->remove($owner, $project, $member);
        $this->postJson($base, ['document' => $document], $this->headers)->assertForbidden();
        $this->assertDatabaseCount('project_tasks', 0);
        $this->assertDatabaseCount('project_import_requests', 0);

        app(ProjectSharingService::class)->add($owner, $project, ['user_id' => $collaborator->id, 'sharing_mode' => 'selected_tasks']);
        $ids = $this->postJson($base, ['document' => $document], $this->headers)->assertCreated()->json('task_ids');
        $this->assertDatabaseHas('project_tasks', ['id' => $ids[0], 'created_by' => $collaborator->id]);
        $this->assertDatabaseHas('project_task_schedule_versions', ['task_id' => $ids[0], 'recurrence_type' => 'daily']);
        $project->forceFill(['status' => 'archived'])->save();
        $this->postJson($base, ['document' => $document], $this->headers)->assertForbidden();
    }

    public function test_task_import_rejects_empty_batches_and_project_documents(): void
    {
        $this->authenticate();
        $project = $this->project('RC Rivals');
        $base = "/api/projects/{$project->id}/tasks/import";
        $this->postJson("$base/preview", ['document' => $this->arnold()])->assertUnprocessable()
            ->assertJsonValidationErrors('import_type');
        $document = $this->rcRivals();
        $document->tasks = [];
        $this->postJson("$base/preview", ['document' => $document])->assertUnprocessable()
            ->assertJsonValidationErrors('tasks');
    }

    private function project(string $name, string $execution = 'one_time'): Project
    {
        return app(ProjectService::class)->create(auth()->user(), [
            'name' => $name, 'category_id' => $this->category->id, 'default_execution_type' => $execution,
        ]);
    }

    private function rcRivals(): object
    {
        return json_decode(file_get_contents(base_path('docs/examples/rc-rivals-task-import.json')), flags: JSON_THROW_ON_ERROR);
    }
}
