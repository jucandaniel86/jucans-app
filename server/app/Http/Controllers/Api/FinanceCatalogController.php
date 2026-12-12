<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\FinanceCategory;
use App\Models\FinanceMerchant;
use App\Payments\Resources\FinanceCategoryResource;
use App\Payments\Resources\FinanceMerchantResource;
use App\Services\RecipeImageStorage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use Illuminate\Validation\Rule;
use Throwable;

class FinanceCatalogController extends Controller
{
    private const LOGOS = 'finance-merchants';

    public function index(): JsonResponse
    {
        return response()->json([
            'categories' => FinanceCategoryResource::collection(FinanceCategory::query()->orderBy('name')->get()),
            'merchants' => FinanceMerchantResource::collection(FinanceMerchant::query()->orderBy('name')->get()),
        ]);
    }

    public function storeCategory(Request $request): FinanceCategoryResource
    {
        return new FinanceCategoryResource(FinanceCategory::create($this->categoryData($request)));
    }

    public function updateCategory(Request $request, FinanceCategory $category): FinanceCategoryResource
    {
        $category->update($this->categoryData($request, $category));

        return new FinanceCategoryResource($category);
    }

    public function storeMerchant(Request $request, RecipeImageStorage $images): FinanceMerchantResource
    {
        return $this->saveMerchant($request, new FinanceMerchant, $images);
    }

    public function updateMerchant(Request $request, FinanceMerchant $merchant, RecipeImageStorage $images): FinanceMerchantResource
    {
        return $this->saveMerchant($request, $merchant, $images);
    }

    private function categoryData(Request $request, ?FinanceCategory $category = null): array
    {
        $name = Rule::unique('finance_categories');
        if ($category) {
            $name->ignore($category);
        }

        return $request->validate([
            'name' => ['required', 'string', 'max:255', $name],
            'icon' => ['required', Rule::in(FinanceCategory::ICONS)],
            'color' => ['required', 'regex:/\A#[0-9a-f]{6}\z/i'],
            'expense_group' => ['sometimes', 'required', Rule::in(FinanceCategory::EXPENSE_GROUPS)],
        ]);
    }

    private function saveMerchant(Request $request, FinanceMerchant $merchant, RecipeImageStorage $images): FinanceMerchantResource
    {
        $name = Rule::unique('finance_merchants');
        if ($merchant->exists) {
            $name->ignore($merchant);
        }

        $data = $request->validate([
            'name' => ['required', 'string', 'max:255', $name],
            'category_id' => ['required', 'integer', 'exists:finance_categories,id'],
            'aliases' => ['sometimes', 'nullable', 'array', 'max:100'],
            'aliases.*' => ['required', 'string', 'max:255', 'regex:/\A[^*]+(?:\*)?\z/u'],
            'logo' => ['sometimes', 'required', 'image', 'mimes:jpg,jpeg,png,webp', 'max:2048', 'dimensions:max_width=2048,max_height=2048'],
            'remove_logo' => ['sometimes', 'boolean'],
        ]);
        $attributes = Arr::only($data, ['name', 'category_id', 'aliases']);
        if (array_key_exists('aliases', $data) || ! $merchant->exists) {
            $attributes['aliases'] = array_values($attributes['aliases'] ?? []);
        }
        $oldLogo = $merchant->logo;
        $logo = $request->hasFile('logo') ? $images->store($request->file('logo'), self::LOGOS) : null;
        if ($logo !== null || $request->boolean('remove_logo')) {
            $attributes['logo'] = $logo;
        }

        try {
            $merchant->fill($attributes)->save();
        } catch (Throwable $exception) {
            $images->deleteOwned($logo, self::LOGOS);
            throw $exception;
        }
        if ($oldLogo !== $merchant->logo) {
            $images->deleteOwned($oldLogo, self::LOGOS);
        }

        return new FinanceMerchantResource($merchant);
    }
}
