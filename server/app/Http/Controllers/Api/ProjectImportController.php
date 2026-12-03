<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\ProjectResource;
use App\Models\Project;
use App\Models\ProjectTask;
use App\Services\ProjectImportService;
use App\Services\ProjectImportValidator;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use JsonException;

class ProjectImportController extends Controller
{
    public function preview(Request $request, ProjectImportValidator $validator): JsonResponse
    {
        Gate::authorize('create', Project::class);

        return response()->json(['data' => $validator->validate($this->document($request))]);
    }

    public function store(Request $request, ProjectImportService $imports): JsonResponse
    {
        Gate::authorize('create', Project::class);
        $choices = $request->validate([
            'category_id' => ['required', 'integer', 'min:1'],
            'icon' => ['required', Rule::in(['folder', 'heart', 'leaf', 'wallet', 'star', 'target', 'software'])],
        ]);
        [$project, $taskIds, $created] = $imports->confirm(
            $request->user(), $this->document($request), (int) $choices['category_id'], $choices['icon'], $this->key($request),
        );

        return (new ProjectResource($project))->additional(['task_ids' => $taskIds])
            ->response()->setStatusCode($created ? 201 : 200);
    }

    public function previewTasks(Request $request, Project $project, ProjectImportValidator $validator): JsonResponse
    {
        Gate::authorize('create', [ProjectTask::class, $project]);

        return response()->json(['data' => $validator->validateTasks($this->document($request), $project)]);
    }

    public function storeTasks(Request $request, Project $project, ProjectImportService $imports): JsonResponse
    {
        Gate::authorize('create', [ProjectTask::class, $project]);
        [, $taskIds, $created] = $imports->confirmTasks($request->user(), $project, $this->document($request), $this->key($request));

        return response()->json(['task_ids' => $taskIds], $created ? 201 : 200);
    }

    private function key(Request $request): string
    {
        $key = strtolower((string) $request->header('Idempotency-Key'));
        Validator::make(['idempotency_key' => $key], [
            'idempotency_key' => ['required', 'regex:/\A(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\z/'],
        ])->validate();

        return $key;
    }

    private function document(Request $request): mixed
    {
        // Preserve JSON object/array distinctions, including {} versus [].
        try {
            return json_decode($request->getContent(), flags: JSON_THROW_ON_ERROR)->document ?? null;
        } catch (JsonException) {
            throw ValidationException::withMessages(['document' => 'Introdu un document JSON valid.']);
        }
    }
}
