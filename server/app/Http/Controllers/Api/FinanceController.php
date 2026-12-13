<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\FinanceMerchant;
use App\Models\ShoppingList;
use App\Models\Transaction;
use App\Models\User;
use App\Payments\Parser\INGParser;
use App\Payments\Parser\NexoParser;
use App\Payments\Repositories\TransactionQueries;
use App\Payments\Repositories\TransactionService;
use App\Payments\Resources\TransactionResource;
use App\Payments\Resources\TransactionShoppingListResource;
use App\Payments\Services\Exchange\ExchangeService;
use App\Payments\Services\MerchantClassificationService;
use App\Payments\Services\PersonalClassificationService;
use Brick\Math\BigDecimal;
use Brick\Math\RoundingMode;
use ErrorException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use PDOException;
use Symfony\Component\HttpFoundation\File\Exception\FileException;

class FinanceController extends Controller
{
    private const TYPES = ['credit', 'debit', 'exchange', 'transfer', 'fee', 'refund'];

    public function index(Request $request, TransactionQueries $queries): AnonymousResourceCollection
    {
        $filters = $request->validate([
            'start_date' => ['sometimes', 'required', 'date_format:Y-m-d'],
            'end_date' => ['sometimes', 'required', 'date_format:Y-m-d', Rule::when($request->filled('start_date'), 'after_or_equal:start_date')],
            'provider' => ['sometimes', 'required', Rule::in(['ing', 'nexo'])],
            'tx_type' => ['sometimes', 'required', Rule::in(self::TYPES)],
            'show_fees' => ['sometimes', 'required', 'boolean'],
            'page' => ['sometimes', 'required', 'integer', 'min:1'],
            'per_page' => ['sometimes', 'required', 'integer', 'min:1', 'max:100'],
            'category_id' => ['sometimes', 'required', 'integer', 'min:1'],
            'merchant_id' => ['sometimes', 'required', 'integer', 'min:1'],
            'summary_metric' => ['sometimes', 'required', Rule::in(TransactionQueries::SUMMARY_METRICS)],
        ]);

        return TransactionResource::collection($queries->getTransactions(
            user: $request->user(),
            startDate: $filters['start_date'] ?? null,
            endDate: $filters['end_date'] ?? null,
            provider: $filters['provider'] ?? null,
            txType: $filters['tx_type'] ?? null,
            perPage: (int) ($filters['per_page'] ?? 15),
            page: (int) ($filters['page'] ?? 1),
            showFees: (bool) ($filters['show_fees'] ?? (($filters['tx_type'] ?? null) === 'fee')),
            categoryId: isset($filters['category_id']) ? (int) $filters['category_id'] : null,
            merchantId: isset($filters['merchant_id']) ? (int) $filters['merchant_id'] : null,
            summaryMetric: $filters['summary_metric'] ?? null,
        )->appends($filters));
    }

    public function show(Request $request, string $uuid, TransactionQueries $queries): TransactionResource
    {
        return $this->transactionDetails($queries->findTransaction($request->user(), $uuid), $request->user());
    }

    public function shoppingListSuggestions(Request $request, string $uuid, TransactionQueries $queries): AnonymousResourceCollection
    {
        $user = $request->user();
        $transaction = $queries->findTransaction($user, $uuid, []);
        $pagination = $request->validate([
            'page' => ['sometimes', 'required', 'integer', 'min:1'],
            'per_page' => ['sometimes', 'required', 'integer', 'min:1', 'max:100'],
        ]);
        $bookingDay = $transaction->transaction_date->startOfDay();

        return TransactionShoppingListResource::collection(ShoppingList::query()->useWritePdo()
            ->eligibleForFinance($user)
            ->orderByRaw('CASE WHEN closed_at >= ? AND closed_at < ? THEN 0 ELSE 1 END', [
                $bookingDay->subDays(3)->toDateTimeString(),
                $bookingDay->addDays(4)->toDateTimeString(),
            ])
            ->orderByDesc('closed_at')->orderByDesc('id')
            ->paginate((int) ($pagination['per_page'] ?? 15), ['id', 'name', 'closed_at'])
            ->appends($pagination));
    }

    public function update(Request $request, string $uuid, TransactionQueries $queries, TransactionService $transactions): TransactionResource
    {
        $user = $request->user();
        $transaction = $queries->findTransaction($user, $uuid, []);
        $data = $request->validate([
            'to' => ['sometimes', 'nullable', 'string', 'max:255'],
            'tx_type' => ['sometimes', 'required', Rule::in(self::TYPES)],
            'transaction_date' => ['sometimes', 'required', 'date_format:Y-m-d,Y-m-d H:i:s,Y-m-d\TH:i:s\Z,Y-m-d\TH:i:s.u\Z'],
            'amount_ron' => ['sometimes', 'nullable', 'string'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'merchant_id' => ['sometimes', 'nullable', 'integer', 'exists:finance_merchants,id'],
            'category_id' => ['sometimes', 'nullable', 'integer', 'exists:finance_categories,id'],
            'shopping_list_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'uuid' => ['missing'],
            'user_id' => ['missing'],
            'provider' => ['missing'],
            'original_tx_id' => ['missing'],
            'details' => ['missing'],
        ]);

        if (isset($data['merchant_id']) && ! array_key_exists('category_id', $data)) {
            $data['category_id'] = FinanceMerchant::query()->findOrFail($data['merchant_id'])->category_id;
        }

        $updated = DB::transaction(function () use ($transaction, $data, $user, $transactions): Transaction {
            if (isset($data['shopping_list_id'])) {
                // Sharing changes lock this same row. Check membership after acquiring the lock.
                $list = ShoppingList::query()->lockForUpdate()->find($data['shopping_list_id'], ['id']);
                if (! $list || ! ShoppingList::query()->eligibleForFinance($user)->whereKey($list->id)->exists()) {
                    throw ValidationException::withMessages(['shopping_list_id' => 'Choose a completed shopping list you own or participate in.']);
                }
            }
            if (array_key_exists('shopping_list_id', $data)) {
                $transaction->shoppingList()->associate($data['shopping_list_id']);
            }

            return $transactions->updateTransaction($transaction, $data);
        });

        return $this->transactionDetails($updated, $user);
    }

    public function destroy(Request $request, string $uuid, TransactionQueries $queries, TransactionService $transactions): Response
    {
        $transactions->deleteTransaction($queries->findTransaction($request->user(), $uuid));

        return response()->noContent();
    }

    public function classify(Request $request, MerchantClassificationService $classification): JsonResponse
    {
        return response()->json($classification->classifyExisting($request->user()));
    }

    public function store(
        Request $request,
        INGParser $ing,
        NexoParser $nexo,
        TransactionService $transactions,
        ExchangeService $exchange,
        MerchantClassificationService $classification,
        PersonalClassificationService $personalClassification,
    ): JsonResponse {
        $upload = $request->validate([
            'provider' => ['required', Rule::in(['ing', 'nexo'])],
            'file' => ['required', 'file', 'extensions:csv', 'mimetypes:text/plain,text/csv,application/csv,application/vnd.ms-excel', 'max:5120'],
        ]);

        try {
            $csv = $upload['file']->getContent();
        } catch (FileException|ErrorException) {
            throw ValidationException::withMessages(['file' => 'The uploaded CSV could not be read.']);
        }

        $isNexo = $upload['provider'] === 'nexo';
        $parsed = ($isNexo ? $nexo : $ing)->parse($csv);
        $errors = $parsed->errors;
        $imported = 0;
        $duplicates = 0;
        $latestImportedMonth = null;
        $user = $request->user();
        $missingConversions = [];
        $rates = $isNexo ? $this->nexoRates($user, $parsed->transactions, $exchange) : [];
        $rules = $personalClassification->loadRules($user, $upload['provider']);

        foreach ($parsed->transactions as $index => $data) {
            $number = $index + 1;
            try {
                if ($isNexo) {
                    $data = $this->withRon($data, $rates, $exchange);
                }
                $data += $classification->match($data['to'] ?? null, $data['details']['merchant'] ?? null);
                if ($rules !== [] && ($data['merchant_id'] ?? null) === null && ($data['category_id'] ?? null) === null) {
                    $match = $personalClassification->match($rules, $data['provider'], $data['to'] ?? null, $data['details'] ?? []);
                    if ($match && ($match['tx_type'] !== $data['tx_type'] || $match['category_id'] !== null
                        || TransactionService::isIngCashWithdrawal($data))) {
                        $data = array_replace($data, $match, ['classification_source' => 'rule']);
                    }
                }
                $transaction = $transactions->saveTransaction($user, $data);
            } catch (ValidationException $exception) {
                $errors[] = "Transaction {$number}: ".$exception->validator->errors()->first();

                continue;
            } catch (PDOException $exception) {
                // Query exceptions can contain statement data in their bindings.
                Log::warning('Finance import transaction could not be saved.', ['code' => $exception->getCode()]);
                $errors[] = "Transaction {$number}: database save failed.";

                continue;
            }

            if ($transaction->wasRecentlyCreated) {
                $imported++;
                $latestImportedMonth = max($latestImportedMonth, $transaction->transaction_date->format('Y-m'));
                if ($isNexo && $data['amount_ron'] === null) {
                    $missingConversions[] = [
                        'original_tx_id' => $data['original_tx_id'],
                        'currency' => $data['currency'],
                        'transaction_date' => $data['transaction_date'],
                    ];
                }
            } else {
                $duplicates++;
            }
        }

        $summary = [
            'parsed' => count($parsed->transactions),
            'imported' => $imported,
            'duplicates' => $duplicates,
            'errors' => $errors,
            'latest_imported_month' => $latestImportedMonth,
        ];
        if ($isNexo) {
            $summary['parsing_errors'] = $parsed->errors;
            $summary['consolidated'] = $parsed->consolidated;
            $summary['missing_conversions'] = $missingConversions;
            $summary['rejected'] = $parsed->rejected;
            $summary['pending'] = $parsed->pending;
            $summary['unsupported'] = $parsed->unsupported;
        }

        return response()->json($summary);
    }

    private function transactionDetails(Transaction $transaction, User $user): TransactionResource
    {
        return new TransactionResource($transaction->load([
            'shoppingList' => fn ($query) => $query->useWritePdo()->eligibleForFinance($user)
                ->select('id', 'name', 'closed_at'),
        ]));
    }

    private function nexoRates(User $user, array $rows, ExchangeService $exchange): array
    {
        $needsRate = array_filter($rows, fn ($row) => $row['amount_ron'] === null);
        $existing = [];
        try {
            foreach (array_chunk(array_column($needsRate, 'original_tx_id'), 500) as $ids) {
                $stored = Transaction::withTrashed()->useWritePdo()->whereBelongsTo($user)
                    ->where('provider', 'nexo')->whereIn('original_tx_id', $ids)->pluck('original_tx_id');
                foreach ($stored as $id) {
                    $existing[strtolower($id)] = true;
                }
            }
        } catch (PDOException) {
            // The import loop reports database failures per transaction.
            return [];
        }

        $dates = [];
        foreach ($needsRate as $row) {
            if (! isset($existing[strtolower($row['original_tx_id'])])) {
                $dates[$row['currency']][] = substr($row['transaction_date'], 0, 10);
            }
        }

        return $exchange->getRates($dates);
    }

    private function withRon(array $data, array $rates, ExchangeService $exchange): array
    {
        if ($data['amount_ron'] !== null) {
            if ($data['exchange_rate'] === null) {
                $rate = BigDecimal::of($data['amount_ron'])->dividedBy($data['amount'], 10, RoundingMode::HALF_UP);
                if ($rate->isPositive() && $rate->isLessThan('10000000000')) {
                    $data['exchange_rate'] = (string) $rate;
                }
            }

            return $data;
        }

        $date = substr($data['transaction_date'], 0, 10);
        $rate = $exchange->getRate($rates, $data['currency'], $date);
        if ($rate !== null && ($ron = $exchange->convert($data['amount'], $rate['rate'])) !== null) {
            $data['amount_ron'] = $ron;
            $data['exchange_rate'] = $rate['rate'];
            $data['details']['exchange'] = ['source' => 'frankfurter_ecb', 'effective_date' => $rate['date'], 'estimated' => true];
        }

        return $data;
    }
}
