<?php

namespace App\Http\Controllers\Api;

use App\Enums\ProjectStatus;
use App\Http\Controllers\Controller;
use App\Http\Requests\Project\ChangeProjectStatusRequest;
use App\Http\Requests\Project\ListProjectsRequest;
use App\Http\Requests\Project\StoreProjectRequest;
use App\Http\Requests\Project\UpdateProjectRequest;
use App\Http\Resources\ProjectResource;
use App\Models\Project;
use App\Services\ProjectService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;

class ProjectController extends Controller
{
    public function __construct(private readonly ProjectService $projects) {}

    public function index(ListProjectsRequest $request): AnonymousResourceCollection
    {
        $validated = $request->validated();
        $status = $validated['status'] ?? 'active';
        $query = $this->listing($request)->withExists(Project::favoriteStatus($request->user()->id));

        if ($status === 'inactive') {
            $query->whereIn('projects.status', ['completed', 'archived']);
        } elseif ($status !== 'all') {
            $query->where('projects.status', $status);
        }
        if (isset($validated['category_id'])) {
            $query->where('projects.category_id', $validated['category_id']);
        }
        if (isset($validated['search'])) {
            $search = strtr($validated['search'], ['!' => '!!', '%' => '!%', '_' => '!_']);
            $query->whereRaw("projects.name LIKE ? ESCAPE '!'", ['%'.$search.'%']);
        }
        if ($request->boolean('shopping_only')) {
            $query->where('projects.status', 'active')
                ->whereHas('noteTypes', fn ($types) => $types->shoppingConfigured());
        }

        return ProjectResource::collection($query->paginate($validated['per_page'] ?? 20)->withQueryString());
    }

    private function listing(Request $request): Builder
    {
        return Project::query()->accessibleTo($request->user())
            ->select('projects.*')
            ->join('project_categories', 'projects.category_id', '=', 'project_categories.id')
            ->with(['category', 'owner:id,username,avatar'])
            ->orderBy('project_categories.sort_order')->orderBy('project_categories.id')
            ->orderByDesc('projects.last_activity_at')->orderByDesc('projects.id');
    }

    public function favorites(Request $request): AnonymousResourceCollection
    {
        Gate::authorize('viewAny', Project::class);
        $userId = $request->user()->id;

        return ProjectResource::collection($this->listing($request)
            ->where('projects.status', ProjectStatus::ACTIVE->value)
            ->whereHas('favoritedBy', fn (Builder $users) => $users->whereKey($userId))
            ->selectRaw('1 AS is_favorite')->get());
    }

    public function addFavorite(Request $request, Project $project): ProjectResource
    {
        return $this->setFavorite($request, $project, true);
    }

    public function removeFavorite(Request $request, Project $project): ProjectResource
    {
        return $this->setFavorite($request, $project, false);
    }

    private function setFavorite(Request $request, Project $project, bool $favorite): ProjectResource
    {
        return DB::transaction(function () use ($request, $project, $favorite) {
            $project = Project::query()->accessibleTo($request->user())
                ->whereKey($project->id)->lockForUpdate()->firstOrFail();
            Gate::authorize('view', $project);
            $keys = ['user_id' => $request->user()->id, 'project_id' => $project->id];
            $relation = DB::table('project_favorites');
            if ($favorite) {
                $relation->upsert($keys, ['user_id', 'project_id'], ['project_id']);
            } else {
                $relation->where($keys)->delete();
            }

            return new ProjectResource($project->load(['category', 'owner:id,username,avatar'])
                ->setAttribute('is_favorite', $favorite));
        });
    }

    public function store(StoreProjectRequest $request): JsonResponse
    {
        return (new ProjectResource($this->projects->create($request->user(), $request->validated())))
            ->response()->setStatusCode(201);
    }

    public function show(Request $request, Project $project): ProjectResource
    {
        $project = Project::query()->accessibleTo($request->user())
            ->withExists(Project::favoriteStatus($request->user()->id))->whereKey($project->id)->firstOrFail();
        Gate::authorize('view', $project);

        return new ProjectResource($project->load(['category', 'owner:id,username,avatar', 'statusPeriods']));
    }

    public function update(UpdateProjectRequest $request, Project $project): ProjectResource
    {
        return new ProjectResource($this->projects->update($request->user(), $project, $request->validated())
            ->loadExists(Project::favoriteStatus($request->user()->id)));
    }

    public function status(ChangeProjectStatusRequest $request, Project $project): ProjectResource
    {
        return new ProjectResource($this->projects->changeStatus(
            $request->user(), $project, ProjectStatus::from($request->validated('status'))
        )->loadExists(Project::favoriteStatus($request->user()->id)));
    }
}
