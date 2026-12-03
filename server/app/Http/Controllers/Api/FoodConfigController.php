<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Author;
use App\Models\DailyStructure;
use App\Models\FoodTag;
use App\Models\Recipe;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class FoodConfigController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        $config = config('food');

        if ($request->boolean('recipe_filters')) {
            $userId = $request->boolean('favorites_only') ? $request->user()->id : null;
            $recipes = Recipe::query();
            if ($userId !== null) {
                $recipes->favoritedBy($userId);
            }

            $config['recipe_filters'] = [
                'recipes_count' => $recipes->count(),
                'tags' => $this->countedOptions(FoodTag::query()->orderBy('normalized_name'), $userId),
                'daily_structures' => $this->countedOptions(DailyStructure::query(), $userId),
                'authors' => $this->countedOptions(Author::query()->orderBy('name'), $userId),
            ];
        }

        return response()->json($config);
    }

    private function countedOptions(Builder $query, ?int $userId): Collection
    {
        // Recipe associations are unique per option, so relationship counts count each recipe once.
        return $query->select(['id', 'name'])
            ->withCount(['recipes' => function (Builder $recipes) use ($userId): void {
                if ($userId !== null) {
                    $recipes->favoritedBy($userId);
                }
            }])
            ->withCasts(['recipes_count' => 'integer'])
            ->orderBy('id')
            ->get();
    }
}
