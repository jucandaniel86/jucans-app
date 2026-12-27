<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Note;
use App\Models\NoteCategory;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

class NoteController extends Controller
{
    private const RELATIONS = ['author:id,username', 'category'];

    public function index(): JsonResponse
    {
        $notes = Note::with(self::RELATIONS)->latest()->orderByDesc('id')->get();

        return response()->json(['data' => $notes]);
    }

    public function categories(): JsonResponse
    {
        return response()->json(['data' => NoteCategory::orderBy('title')->get()]);
    }

    public function store(Request $request): JsonResponse
    {
        $note = new Note($this->validated($request));
        $note->author()->associate($request->user());
        $note->save();

        return response()->json(['data' => $note->refresh()->load(self::RELATIONS)], 201);
    }

    public function update(Request $request, Note $note): JsonResponse
    {
        $note->update($this->validated($request));

        return response()->json(['data' => $note->load(self::RELATIONS)]);
    }

    public function destroy(Note $note): Response
    {
        $note->delete();

        return response()->noContent();
    }

    private function validated(Request $request): array
    {
        return $request->validate([
            'title' => ['nullable', 'string', 'max:255'],
            'content' => ['required', 'string', 'regex:/\S/u'],
            'category_id' => ['nullable', 'integer', 'exists:note_categories,id'],
        ]);
    }
}
