<?php

use App\Http\Controllers\Api\NoteController;
use App\Http\Controllers\Api\ProjectCustomFieldController;
use App\Http\Controllers\Api\ProjectCustomFieldOptionController;
use App\Http\Controllers\Api\ProjectNoteTypeController;
use App\Http\Controllers\Api\ProjectNoteTypeFieldController;


  use App\Http\Controllers\Api\Admin\AuthorController;
  use App\Http\Controllers\Api\Admin\AdminIngredientController;
  use App\Http\Controllers\Api\Admin\MeditationController;
  use App\Http\Controllers\Api\Admin\RecipeIngredientReviewController;
  use App\Http\Controllers\Api\Admin\ShoppingCategoryController;
  use App\Http\Controllers\Api\{AuthController,
    DietController,
    FoodConfigController,
    FoodTagController,
    IngredientAliasController,
    IngredientController,
    IngredientResolverController,
    RecipeController,
    ShoppingListController,
    ShoppingListSharingController
  };
  use Illuminate\Support\Facades\Route;
  use App\Http\Controllers\Api\ProjectCategoryController;
  use App\Http\Controllers\Api\ProjectController;
  use App\Http\Controllers\Api\ProjectImportController;
  use App\Http\Controllers\Api\ProjectCollaboratorController;
  use App\Http\Controllers\Api\ProjectTaskController;
  use App\Http\Controllers\Api\ProjectTaskExecutionController;
  use App\Http\Controllers\Api\ProjectTaskScheduleController;
  use App\Http\Controllers\Api\ProjectProgressNoteController;
  use App\Http\Controllers\Api\ProjectTaskEvaluationController;
  use App\Http\Controllers\Api\ProjectNoteTemplateController;
  use App\Http\Controllers\Api\ProjectProgressController;
  use App\Http\Controllers\Api\ProjectDailyTasksController;
  use App\Http\Controllers\Api\ProjectChartController;
  use App\Http\Controllers\Api\FinanceController;
  use App\Http\Controllers\Api\FinanceClassificationRuleController;
  use App\Http\Controllers\Api\FinanceCatalogController;
  use App\Http\Controllers\Api\FinanceStatisticsController;
  use App\Http\Controllers\Api\FinanceHistoryController;

  Route::post('/auth/login', [AuthController::class, 'login']);

  Route::middleware('auth:sanctum')->group(function () {
    Route::get('/note-categories', [NoteController::class, 'categories']);
    Route::get('/notes', [NoteController::class, 'index']);
    Route::post('/notes', [NoteController::class, 'store']);
    Route::patch('/notes/{note}', [NoteController::class, 'update'])->whereNumber('note');
    Route::delete('/notes/{note}', [NoteController::class, 'destroy'])->whereNumber('note');

    Route::get('/finance/transactions', [FinanceController::class, 'index']);
    Route::get('/finance/transactions/{uuid}', [FinanceController::class, 'show'])->whereUuid('uuid');
    Route::get('/finance/transactions/{uuid}/shopping-list-suggestions', [FinanceController::class, 'shoppingListSuggestions'])->whereUuid('uuid');
    Route::patch('/finance/transactions/{uuid}', [FinanceController::class, 'update'])->whereUuid('uuid');
    Route::delete('/finance/transactions/{uuid}', [FinanceController::class, 'destroy'])->whereUuid('uuid');
    Route::post('/finance/import', [FinanceController::class, 'store']);
    Route::post('/finance/transactions/classify', [FinanceController::class, 'classify']);
    Route::get('/finance/classification-rules', [FinanceClassificationRuleController::class, 'index']);
    Route::post('/finance/classification-rules', [FinanceClassificationRuleController::class, 'store']);
    Route::delete('/finance/classification-rules/{rule}', [FinanceClassificationRuleController::class, 'destroy'])->whereNumber('rule');
    Route::post('/finance/classification-rules/retroactive', [FinanceClassificationRuleController::class, 'retroactive']);
    Route::get('/finance/catalog', [FinanceCatalogController::class, 'index'])->name('finance.catalog');
    Route::get('/finance/statistics', FinanceStatisticsController::class);
    Route::get('/finance/history', FinanceHistoryController::class);
    Route::get('/project-categories', [ProjectCategoryController::class, 'index']);
    Route::get('/projects/daily-tasks', ProjectDailyTasksController::class);
    Route::get('/projects/favorites', [ProjectController::class, 'favorites']);
    Route::get('/projects', [ProjectController::class, 'index']);
    Route::post('/projects', [ProjectController::class, 'store']);
    Route::post('/projects/import/preview', [ProjectImportController::class, 'preview']);
    Route::post('/projects/import', [ProjectImportController::class, 'store']);
    Route::get('/projects/{project}', [ProjectController::class, 'show'])->whereNumber('project');
    Route::patch('/projects/{project}', [ProjectController::class, 'update'])->whereNumber('project');
    Route::patch('/projects/{project}/status', [ProjectController::class, 'status'])->whereNumber('project');
    Route::post('/projects/{project}/favorite', [ProjectController::class, 'addFavorite'])->whereNumber('project');
    Route::delete('/projects/{project}/favorite', [ProjectController::class, 'removeFavorite'])->whereNumber('project');
    Route::prefix('projects/{project}')->whereNumber('project')->scopeBindings()->group(function () {
      Route::get('/charts/data', [ProjectChartController::class, 'data']);
      Route::get('/charts', [ProjectChartController::class, 'index']);
      Route::post('/charts', [ProjectChartController::class, 'store']);
      Route::patch('/charts/{chart}', [ProjectChartController::class, 'update'])->whereNumber('chart');
      Route::delete('/charts/{chart}', [ProjectChartController::class, 'destroy'])->whereNumber('chart');
      Route::get('/custom-fields/{field}/series', \App\Http\Controllers\Api\ProjectCustomFieldSeriesController::class)->whereNumber('field');
      Route::get('/custom-fields', [ProjectCustomFieldController::class, 'index']);
      Route::post('/custom-fields', [ProjectCustomFieldController::class, 'store']);
      Route::get('/custom-fields/{field}', [ProjectCustomFieldController::class, 'show'])->whereNumber('field');
      Route::patch('/custom-fields/{field}', [ProjectCustomFieldController::class, 'update'])->whereNumber('field');
      Route::post('/custom-fields/{field}/archive', [ProjectCustomFieldController::class, 'archive'])->whereNumber('field');
      Route::post('/custom-fields/{field}/restore', [ProjectCustomFieldController::class, 'restore'])->whereNumber('field');
      Route::get('/note-types', [ProjectNoteTypeController::class, 'index']);
      Route::post('/note-types', [ProjectNoteTypeController::class, 'store']);
      Route::get('/note-types/{type}', [ProjectNoteTypeController::class, 'show'])->whereNumber('type');
      Route::patch('/note-types/{type}', [ProjectNoteTypeController::class, 'update'])->whereNumber('type');
      Route::post('/note-types/{type}/archive', [ProjectNoteTypeController::class, 'archive'])->whereNumber('type');
      Route::post('/note-types/{type}/restore', [ProjectNoteTypeController::class, 'restore'])->whereNumber('type');
      Route::post('/note-types/{type}/set-default', [ProjectNoteTypeController::class, 'setDefault'])->whereNumber('type');
      Route::get('/custom-fields/{field}/options', [ProjectCustomFieldOptionController::class, 'index'])->whereNumber('field');
      Route::post('/custom-fields/{field}/options', [ProjectCustomFieldOptionController::class, 'store'])->whereNumber('field');
      Route::post('/custom-fields/{field}/options/reorder', [ProjectCustomFieldOptionController::class, 'reorder'])->whereNumber('field');
      Route::patch('/custom-fields/{field}/options/{option}', [ProjectCustomFieldOptionController::class, 'update'])->whereNumber('field')->whereNumber('option');
      Route::post('/custom-fields/{field}/options/{option}/archive', [ProjectCustomFieldOptionController::class, 'archive'])->whereNumber('field')->whereNumber('option');
      Route::post('/custom-fields/{field}/options/{option}/restore', [ProjectCustomFieldOptionController::class, 'restore'])->whereNumber('field')->whereNumber('option');
      Route::get('/note-types/{type}/fields', [ProjectNoteTypeFieldController::class, 'index'])->whereNumber('type');
      Route::post('/note-types/{type}/fields', [ProjectNoteTypeFieldController::class, 'store'])->whereNumber('type');
      Route::post('/note-types/{type}/fields/create', [ProjectNoteTypeFieldController::class, 'create'])->whereNumber('type')->name('project-note-type-fields.create');
      Route::post('/note-types/{type}/fields/reorder', [ProjectNoteTypeFieldController::class, 'reorder'])->whereNumber('type');
      Route::patch('/note-types/{type}/fields/{field}', [ProjectNoteTypeFieldController::class, 'update'])->whereNumber('field')->whereNumber('type');
      Route::delete('/note-types/{type}/fields/{field}', [ProjectNoteTypeFieldController::class, 'destroy'])->whereNumber('field')->whereNumber('type');
      Route::get('/progress/summary', [ProjectProgressController::class, 'summary']);
      Route::get('/progress/timeline', [ProjectProgressController::class, 'timeline']);
      Route::get('/progress/tasks/{task}', [ProjectProgressController::class, 'task'])->whereNumber('task');
      Route::post('/note-template/preview', [ProjectNoteTemplateController::class, 'preview']);
      Route::get('/notes/trash', [ProjectProgressNoteController::class, 'trash']);
      Route::get('/notes', [ProjectProgressNoteController::class, 'index']);
      Route::post('/notes', [ProjectProgressNoteController::class, 'store']);
      Route::get('/notes/{note}', [ProjectProgressNoteController::class, 'show'])->whereNumber('note');
      Route::patch('/notes/{note}', [ProjectProgressNoteController::class, 'update'])->whereNumber('note');
      Route::delete('/notes/{note}', [ProjectProgressNoteController::class, 'destroy'])->whereNumber('note');
      Route::post('/notes/{note}/restore', [ProjectProgressNoteController::class, 'restore'])->whereNumber('note')->withTrashed();
      Route::get('/shareable-users', [ProjectCollaboratorController::class, 'shareableUsers']);
      Route::get('/collaborators', [ProjectCollaboratorController::class, 'index']);
      Route::post('/collaborators', [ProjectCollaboratorController::class, 'store']);
      Route::patch('/collaborators/{collaborator}', [ProjectCollaboratorController::class, 'update'])->whereNumber('collaborator');
      Route::delete('/collaborators/{collaborator}', [ProjectCollaboratorController::class, 'destroy'])->whereNumber('collaborator');
      Route::put('/collaborators/{collaborator}/tasks', [ProjectCollaboratorController::class, 'grants'])->whereNumber('collaborator');
      Route::get('/tasks/{task}/reviews', [\App\Http\Controllers\Api\ProjectTaskReviewController::class, 'index'])->whereNumber('task');
      Route::get('/task-calendar', [\App\Http\Controllers\Api\ProjectTaskCalendarController::class, 'index']);
      Route::get('/tasks/deleted', [ProjectTaskController::class, 'deleted']);
      Route::get('/tasks', [ProjectTaskController::class, 'index']);
      Route::post('/tasks', [ProjectTaskController::class, 'store']);
      Route::post('/tasks/import/preview', [ProjectImportController::class, 'previewTasks']);
      Route::post('/tasks/import', [ProjectImportController::class, 'storeTasks']);
      Route::get('/tasks/{task}', [ProjectTaskController::class, 'show'])->whereNumber('task');
      Route::patch('/tasks/{task}', [ProjectTaskController::class, 'update'])->whereNumber('task');
      Route::delete('/tasks/{task}', [ProjectTaskController::class, 'destroy'])->whereNumber('task');
      Route::post('/tasks/{task}/restore', [ProjectTaskController::class, 'restore'])->whereNumber('task')->withTrashed();
      Route::prefix('tasks/{task}')->whereNumber('task')->group(function () {
        Route::get('/evaluations', [ProjectTaskEvaluationController::class, 'index']);
        Route::post('/evaluations', [ProjectTaskEvaluationController::class, 'store']);
        Route::get('/evaluations/{evaluation}', [ProjectTaskEvaluationController::class, 'show'])->whereNumber('evaluation');
        Route::patch('/evaluations/{evaluation}', [ProjectTaskEvaluationController::class, 'update'])->whereNumber('evaluation');
        Route::delete('/evaluations/{evaluation}', [ProjectTaskEvaluationController::class, 'destroy'])->whereNumber('evaluation');
        Route::get('/evaluations/{evaluation}/revisions', [ProjectTaskEvaluationController::class, 'revisions'])->whereNumber('evaluation');
        Route::post('/schedule', [ProjectTaskScheduleController::class, 'store']);
        Route::patch('/schedule', [ProjectTaskScheduleController::class, 'update']);
        Route::get('/schedule', [ProjectTaskScheduleController::class, 'show']);
        Route::get('/schedule-versions', [ProjectTaskScheduleController::class, 'index']);
        Route::get('/occurrences', [ProjectTaskExecutionController::class, 'index']);
        Route::get('/execution-history', [ProjectTaskExecutionController::class, 'history']);
        Route::post('/complete', [ProjectTaskExecutionController::class, 'complete']);
        Route::get('/occurrences/{occurrenceKey}', [ProjectTaskExecutionController::class, 'show']);
        Route::post('/occurrences/{occurrenceKey}/done', [ProjectTaskExecutionController::class, 'done']);
        Route::post('/occurrences/{occurrenceKey}/undo', [ProjectTaskExecutionController::class, 'undo']);
        Route::post('/occurrences/{occurrenceKey}/skip', [ProjectTaskExecutionController::class, 'skip']);
      });
    });
    Route::get('/auth/me', [AuthController::class, 'me']);
    Route::patch('/auth/avatar', [AuthController::class, 'updateAvatar']);
    Route::post('/auth/logout', [AuthController::class, 'logout']);

    Route::get('/config/food', FoodConfigController::class);
    Route::get('/food-tags', [FoodTagController::class, 'index']);
    Route::post('/food-tags', [FoodTagController::class, 'store'])->middleware('admin');
    Route::patch('/food-tags/{foodTag}', [FoodTagController::class, 'update'])->middleware('admin');
    Route::post('/ingredients/resolve', IngredientResolverController::class);
    Route::get('/ingredients/search', [IngredientController::class, 'search']);
    Route::post('/ingredients/aliases', [IngredientAliasController::class, 'store'])->middleware('admin');
    Route::get('/authors', [AuthorController::class, 'index']);
    Route::apiResource('recipes', RecipeController::class)->only(['index', 'show']);
    Route::post('/recipes/{recipe}/open', [RecipeController::class, 'open']);
    Route::post('/recipes/{recipe}/favorite', [RecipeController::class, 'addFavorite']);
    Route::delete('/recipes/{recipe}/favorite', [RecipeController::class, 'removeFavorite']);
    Route::apiResource('recipes', RecipeController::class)
      ->only(['store', 'update', 'destroy'])->middleware('admin');
    Route::get('/shopping-items/suggestions', [\App\Http\Controllers\Api\ShoppingItemSuggestionController::class, 'index']);
    Route::get('/shopping-categories', [ShoppingCategoryController::class, 'index']);
    Route::get('/shopping-lists/active', [ShoppingListController::class, 'active']);
    Route::get('/shopping-lists/open', [ShoppingListController::class, 'open']);
    Route::get('/shopping-lists/shareable-users', [ShoppingListSharingController::class, 'shareableUsers']);
    Route::get('/shopping-lists', [ShoppingListController::class, 'index']);
    Route::post('/shopping-lists/active/close', [ShoppingListController::class, 'close']);
    Route::get('/shopping-lists/{shoppingList}', [ShoppingListController::class, 'show']);
    Route::post('/shopping-lists', [ShoppingListController::class, 'store']);
    Route::post('/shopping-lists/{shoppingList}/expense', \App\Http\Controllers\Api\ShoppingListExpenseController::class)->whereNumber('shoppingList');
    Route::post('/shopping-lists/{shoppingList}/close', [ShoppingListController::class, 'closeList'])->whereNumber('shoppingList');
    Route::get('/shopping-lists/{shoppingList}/export', [ShoppingListController::class, 'export'])->whereNumber('shoppingList');
    Route::post('/shopping-lists/{shoppingList}/recipes/{recipe}', [ShoppingListController::class, 'addRecipeToList'])->whereNumber('shoppingList');
    Route::post('/shopping-lists/{shoppingList}/items', [ShoppingListController::class, 'storeListItem'])->whereNumber('shoppingList');
    Route::patch('/shopping-lists/{shoppingList}/items/{item}', [ShoppingListController::class, 'updateListItem'])->whereNumber('shoppingList');
    Route::delete('/shopping-lists/{shoppingList}/items/{item}', [ShoppingListController::class, 'destroyListItem'])->whereNumber('shoppingList');
    Route::post('/shopping-lists/active/recipes/{recipe}', [ShoppingListController::class, 'addRecipe']);
    Route::delete('/shopping-lists/{shoppingList}/recipes/{recipe}', [ShoppingListController::class, 'removeRecipe']);
    Route::post('/shopping-lists/active/items', [ShoppingListController::class, 'storeItem']);
    Route::patch('/shopping-lists/active/items/{item}', [ShoppingListController::class, 'updateItem']);
    Route::patch('/shopping-lists/{shoppingList}/visibility', [ShoppingListSharingController::class, 'visibility']);
    Route::get('/shopping-lists/{shoppingList}/users', [ShoppingListSharingController::class, 'index']);
    Route::post('/shopping-lists/{shoppingList}/users', [ShoppingListSharingController::class, 'store']);
    Route::delete('/shopping-lists/{shoppingList}/users/{user}', [ShoppingListSharingController::class, 'destroy']);

    // Used by Recipes filters as well as the admin-only Diets screens.
    Route::get('/diets/daily-structures', [DietController::class, 'dailyStructures']);
    Route::prefix('diets')->middleware('admin')->group(function () {
      Route::get('/', [DietController::class, 'index']);
      Route::post('/', [DietController::class, 'store']);

      #daily structure
      Route::post('/{diet}/daily-structure', [DietController::class, 'addDailyStructure']);
      Route::patch('/{diet}/daily-structure/{item}/order', [DietController::class, 'changeDailyStructureOrder']);
      Route::delete('/{diet}/daily-structure/{item}', [DietController::class, 'deleteDailyStructure']);

      #show
      Route::get('/{diet}', [DietController::class, 'show']);

      #sources
      Route::post('/{diet}/sources', [DietController::class, 'addDietSource']);
      Route::patch('/{diet}/sources/{sourceId}', [DietController::class, 'updateDietSource']);
      Route::delete('/{diet}/sources/{sourceId}', [DietController::class, 'deleteDietSource']);

      #recipes
      Route::post('/{diet}/recipes', [DietController::class, 'addDietRecipe']);
      Route::patch('/{diet}/recipes/{recipeId}', [DietController::class, 'updateDietRecipe']);
      Route::delete('/{diet}/recipes/{recipeId}', [DietController::class, 'deleteDietRecipe']);

      #ingredients
      Route::post('/{diet}/ingredients', [DietController::class, 'addDietIngredient',]);
      Route::patch('/{diet}/ingredients/{ingredientId}', [DietController::class, 'updateDietIngredient',]);
      Route::delete('/{diet}/ingredients/{ingredientId}', [DietController::class, 'deleteDietIngredient',]);
    });

    Route::prefix('admin')->middleware('admin')->group(function () {
      Route::post('/finance/categories', [FinanceCatalogController::class, 'storeCategory']);
      Route::patch('/finance/categories/{category}', [FinanceCatalogController::class, 'updateCategory'])->whereNumber('category');
      Route::post('/finance/merchants', [FinanceCatalogController::class, 'storeMerchant'])->name('finance.merchants.store');
      Route::patch('/finance/merchants/{merchant}', [FinanceCatalogController::class, 'updateMerchant'])->whereNumber('merchant')->name('finance.merchants.update');
      Route::get('/meditations', [MeditationController::class, 'index']);
      Route::apiResource('authors', AuthorController::class);
      Route::get('/ingredients', [AdminIngredientController::class, 'index']);
      Route::patch('/ingredients/{ingredient}', [AdminIngredientController::class, 'update']);
      Route::post('/ingredients/{source}/merge-preview', [AdminIngredientController::class, 'mergePreview']);
      Route::post('/ingredients/{source}/merge', [AdminIngredientController::class, 'merge']);
      Route::get('/recipe-ingredient-reviews', [RecipeIngredientReviewController::class, 'index']);
      Route::get('/shopping-categories', [ShoppingCategoryController::class, 'index']);
    });
  });
