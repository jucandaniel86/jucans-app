<?php

namespace App\Http\Requests\Recipe;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class ListRecipesRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'search' => ['nullable', 'string', 'max:255'],
            'tags' => ['nullable', 'array'],
            'tags.*' => ['integer', 'distinct', 'exists:food_tags,id'],
            'author_id' => ['nullable', 'integer', 'exists:authors,id'],
            'daily_structure' => ['nullable', 'integer', 'exists:daily_structures,id'],
            'sort' => ['nullable', 'string', Rule::in([
                'orders_desc', 'orders_asc', 'views_desc', 'views_asc',
                'name_asc', 'name_desc', 'recent', 'favorites_first', 'newest', 'name',
            ])],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:50'],
            'favorites_only' => ['sometimes', 'boolean'],
            'random' => ['nullable', 'boolean'],
            'exclude' => ['nullable', 'integer', 'exists:recipes,id'],
        ];
    }

    protected function prepareForValidation(): void
    {
        $tags = $this->input('tags');

        if (is_string($tags)) {
            $tags = array_values(array_filter(explode(',', $tags), fn (string $tag) => $tag !== ''));
        }

        $favoritesOnly = $this->input('favorites_only');
        if ($favoritesOnly === 'true' || $favoritesOnly === 'false') {
            $this->merge(['favorites_only' => $favoritesOnly === 'true']);
        }

        $this->merge([
            'search' => trim((string) $this->input('search', '')) ?: null,
            'tags' => $tags,
            'random' => $this->boolean('random'),
        ]);
    }
}
