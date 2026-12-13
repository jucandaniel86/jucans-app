<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\FinanceCategory;
use App\Models\FinanceClassificationRule;
use App\Payments\Services\PersonalClassificationService;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class FinanceClassificationRuleController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        return response()->json(FinanceClassificationRule::query()->whereBelongsTo($request->user())
            ->orderBy('id')->paginate(50));
    }

    public function store(Request $request, PersonalClassificationService $classification): JsonResponse
    {
        $data = $request->validate([
            'user_id' => ['missing'],
            'provider' => ['required', Rule::in(['ing', 'nexo'])],
            'direction' => ['required', Rule::in(PersonalClassificationService::DIRECTIONS)],
            'counterparty' => ['required', 'string', 'max:255'],
            'tx_type' => ['required', Rule::in(['credit', 'debit', 'exchange', 'transfer', 'fee'])],
            'category_id' => ['sometimes', 'nullable', 'integer', 'exists:finance_categories,id'],
        ]);
        $counterparty = $classification->normalizeCounterparty($data['counterparty']);
        if ($counterparty === null || mb_strlen($counterparty) > 255) {
            throw ValidationException::withMessages(['counterparty' => 'Enter a counterparty name or full phone number.']);
        }

        $category = isset($data['category_id']) ? FinanceCategory::find($data['category_id']) : null;
        if (! $classification->targetsValid($data['direction'], $data['tx_type'], (bool) $category?->is_income, $category?->expense_group)) {
            throw ValidationException::withMessages(['tx_type' => 'Choose a transaction type compatible with the direction and category.']);
        }

        $data['counterparty'] = $counterparty;
        $user = $request->user();
        $rule = DB::transaction(function () use ($user, $data) {
            // Serialize rule creation for this owner, including requests from other clients.
            $user->newQuery()->whereKey($user->getKey())->lockForUpdate()->firstOrFail();
            $matches = FinanceClassificationRule::query()->whereBelongsTo($user)
                ->where('provider', $data['provider'])->where('direction', $data['direction'])
                ->where('counterparty', $data['counterparty'])->get()
                ->filter(fn ($row) => $row->counterparty === $data['counterparty']);
            $categoryId = isset($data['category_id']) ? (int) $data['category_id'] : null;
            abort_if($matches->contains(fn ($row) => $row->tx_type !== $data['tx_type']
                || ($row->category_id === null ? null : (int) $row->category_id) !== $categoryId),
                409, 'A rule with a different classification already exists for this counterparty.');

            if ($existing = $matches->first()) {
                return $existing;
            }

            $rule = new FinanceClassificationRule($data);
            $rule->user()->associate($user);
            $rule->save();

            return $rule;
        });

        return response()->json(['data' => $rule], $rule->wasRecentlyCreated ? 201 : 200);
    }

    public function destroy(Request $request, int $rule): Response
    {
        FinanceClassificationRule::query()->whereBelongsTo($request->user())->findOrFail($rule)->delete();

        return response()->noContent();
    }

    public function retroactive(Request $request, PersonalClassificationService $classification): JsonResponse
    {
        $data = $request->validate([
            'user_id' => ['missing'],
            'dry_run' => ['sometimes', 'required', 'boolean'],
            'preview_token' => ['sometimes', 'required', 'string', 'max:2048'],
            'reviewed_legacy_uuids' => ['sometimes', 'array', 'max:200'],
            'reviewed_legacy_uuids.*' => ['required', 'uuid', 'distinct'],
            'rule_id' => ['sometimes', 'integer', 'min:1'],
            'page' => ['sometimes', 'integer', 'min:1', 'max:100000000'],
            'per_page' => ['sometimes', 'integer', 'between:1,100'],
            'selection' => ['sometimes', 'array:rule_ids,include_uuids,exclude_uuids'],
            'selection.rule_ids' => ['sometimes', 'array', 'max:5000'],
            'selection.rule_ids.*' => ['required', 'integer', 'min:1', 'distinct'],
            'selection.include_uuids' => ['sometimes', 'array', 'max:5000'],
            'selection.include_uuids.*' => ['required', 'uuid', 'distinct'],
            'selection.exclude_uuids' => ['sometimes', 'array', 'max:5000'],
            'selection.exclude_uuids.*' => ['required', 'uuid', 'distinct'],
        ]);
        $user = $request->user();
        $dryRun = (bool) ($data['dry_run'] ?? true);
        $reviewed = array_map('strtolower', $data['reviewed_legacy_uuids'] ?? []);
        sort($reviewed);
        $scope = ['user_id' => $user->getKey(), 'reviewed' => hash('sha256', implode(',', $reviewed))];
        $selection = null;
        if (array_key_exists('selection', $data)) {
            $selection = [
                'rule_ids' => array_map('intval', $data['selection']['rule_ids'] ?? []),
                'include_uuids' => array_map('strtolower', $data['selection']['include_uuids'] ?? []),
                'exclude_uuids' => array_map('strtolower', $data['selection']['exclude_uuids'] ?? []),
            ];
            foreach ($selection as &$values) {
                sort($values);
            }
            unset($values);
            $scope['selection'] = hash('sha256', json_encode($selection, JSON_THROW_ON_ERROR));
        }

        if ($dryRun) {
            $result = $classification->retroactive(
                $user, false, $reviewed, $selection,
                isset($data['rule_id']) ? (int) $data['rule_id'] : null,
                (int) ($data['page'] ?? 1), (int) ($data['per_page'] ?? 25),
            );
            $result['preview_token'] = Crypt::encryptString(json_encode($scope + [
                'fingerprint' => $result['fingerprint'],
                'expires_at' => now()->addMinutes(15)->timestamp,
            ], JSON_THROW_ON_ERROR));
        } else {
            try {
                $preview = json_decode(Crypt::decryptString($data['preview_token'] ?? ''), true);
            } catch (DecryptException) {
                $preview = null;
            }
            if (($preview['user_id'] ?? null) !== $scope['user_id']
                || ($preview['reviewed'] ?? null) !== $scope['reviewed']
                || ($preview['selection'] ?? null) !== ($scope['selection'] ?? null)
                || ($preview['expires_at'] ?? 0) <= now()->timestamp) {
                throw ValidationException::withMessages(['preview_token' => 'Run a new preview before applying these rules.']);
            }

            $result = DB::transaction(function () use ($classification, $user, $reviewed, $selection, $preview) {
                $result = $classification->retroactive($user, true, $reviewed, $selection);
                abort_if($result['fingerprint'] !== $preview['fingerprint'] || $result['updated'] !== $result['matched'],
                    409, 'The matching transactions changed. Run a new preview before applying.');

                return $result;
            });
        }

        unset($result['fingerprint']);

        return response()->json(['dry_run' => $dryRun] + $result);
    }
}
