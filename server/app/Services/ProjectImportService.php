<?php

namespace App\Services;

use App\Models\Project;
use App\Models\ProjectCategory;
use App\Models\ProjectTask;
use App\Models\User;
use Closure;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;
use JsonException;
use stdClass;

class ProjectImportService
{
    public function __construct(
        private readonly ProjectImportValidator $validator,
        private readonly ProjectService $projects,
        private readonly ProjectNoteConfigurationService $configuration,
        private readonly ProjectTaskService $tasks,
        private readonly ProjectTaskScheduleService $schedules,
    ) {}

    public function confirm(User $user, mixed $document, int $category, string $icon, string $key): array
    {
        Gate::forUser($user)->authorize('create', Project::class);

        return $this->confirmOnce($user, $document, $key, [$category, $icon], function () use ($user, $document, $category, $icon) {
            $import = $this->validator->validate($document);
            if (ProjectCategory::query()->whereKey($category)->sharedLock()->first() === null) {
                throw ValidationException::withMessages(['category_id' => 'Alege o categorie disponibilă.']);
            }

            $project = $this->projects->create($user, [
                ...$import['settings']['general'],
                'name' => $import['project_name'],
                'category_id' => $category,
                'icon' => $icon,
            ]);
            if (isset($import['settings']['default_note'])) {
                $this->saveNote($user, $project, $import['settings']['default_note']);
            }

            return [$project, $import['tasks']];
        });
    }

    public function confirmTasks(User $user, Project $project, mixed $document, string $key): array
    {
        Gate::forUser($user)->authorize('create', [ProjectTask::class, $project]);

        return $this->confirmOnce($user, $document, $key, ['tasks', $project->id],
            fn (Project $locked) => [$locked, $this->validator->validateTasks($document, $locked)['tasks']],
            $project,
        );
    }

    private function confirmOnce(User $user, mixed $document, string $key, array $scope, Closure $prepare, ?Project $destination = null): array
    {
        try {
            $payload = json_encode([$this->canonicalize($document), ...$scope], JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION);
        } catch (JsonException) {
            throw ValidationException::withMessages(['document' => 'Documentul conține o valoare JSON care nu poate fi importată.']);
        }
        $hash = hash('sha256', $payload);

        return DB::transaction(function () use ($user, $key, $hash, $prepare, $destination) {
            $identity = ['user_id' => $user->id, 'request_id' => $key];
            // A competing upsert waits on this primary key until commit or rollback.
            DB::table('project_import_requests')->upsert(
                [...$identity, 'payload_hash' => $hash, 'created_at' => now('UTC')->format('Y-m-d H:i:s.u')],
                ['user_id', 'request_id'],
                ['request_id'],
            );
            $receipt = DB::table('project_import_requests')->where($identity);
            $record = (clone $receipt)->lockForUpdate()->first();
            abort_unless(hash_equals($record->payload_hash, $hash), 409, 'Cheia de confirmare a fost folosită cu alte date.');

            $locked = null;
            if ($destination !== null) {
                $locked = Project::query()->whereKey($destination->id)->lockForUpdate()->firstOrFail();
                Gate::forUser($user)->authorize('create', [ProjectTask::class, $locked]);
            }

            // A completed confirmation retains its task IDs even if the project is deleted.
            if ($record->task_ids !== null) {
                abort_if($record->project_id === null, 410, 'Importul a fost confirmat, iar proiectul a fost șters.');
                $project = $locked ?? Project::query()->with(['category', 'owner:id,username,avatar'])->find($record->project_id);
                abort_if($project === null, 410, 'Importul a fost confirmat, iar proiectul a fost șters.');
                Gate::forUser($user)->authorize('view', $project);

                return [$project, json_decode($record->task_ids, true, flags: JSON_THROW_ON_ERROR), false];
            }

            [$project, $tasks] = $prepare($locked);
            $taskIds = [];
            foreach ($tasks as $index => $data) {
                $task = $this->validator->at("tasks.$index", fn () => $this->tasks->create($user, $project, Arr::except($data, ['schedule'])));
                if (isset($data['schedule'])) {
                    $this->validator->at("tasks.$index.schedule", fn () => $this->schedules->save($user, $project, $task, $data['schedule'], creating: true));
                }
                $taskIds[] = $task->id;
            }

            $receipt->update(['project_id' => $project->id, 'task_ids' => json_encode($taskIds, JSON_THROW_ON_ERROR)]);

            return [$project->refresh(), $taskIds, true];
        }, 3);
    }

    private function saveNote(User $user, Project $project, array $note): void
    {
        $this->configuration->write($user, $project, function (Project $project) use ($note) {
            $type = $this->validator->at('settings.default_note',
                fn () => $this->configuration->saveType($project, Arr::except($note, ['fields'])));
            foreach ($note['fields'] as $index => $data) {
                $path = "settings.default_note.fields.$index";
                $field = $this->validator->at($path,
                    fn () => $this->configuration->saveField($project, Arr::except($data, ['required', 'options'])));
                foreach ($data['options'] ?? [] as $position => $option) {
                    $this->validator->at("$path.options.$position",
                        fn () => $this->configuration->saveOption($field, [...$option, 'sort_order' => $position]));
                }
                $this->configuration->attach($project, $type, $field, ['required' => $data['required'], 'sort_order' => $index]);
            }
        });
    }

    private function canonicalize(mixed $value): mixed
    {
        if ($value instanceof stdClass) {
            $properties = (array) $value;
            ksort($properties, SORT_STRING);

            return (object) array_map($this->canonicalize(...), $properties);
        }

        return is_array($value) ? array_map($this->canonicalize(...), $value) : $value;
    }
}
