<?php

namespace App\Payments\Repositories;

use App\Models\FinanceCategory;
use App\Models\Transaction;
use App\Models\User;
use Illuminate\Support\Arr;
use Illuminate\Validation\ValidationException;

class TransactionService
{
    private ?int $loanCategoryId = null;

    private ?int $cashWithdrawalsCategoryId = null;

    public static function isIngCashWithdrawal(array $data): bool
    {
        return $data['provider'] === 'ing'
            && ($data['details']['original_type'] ?? null) === 'Retragere numerar'
            && ($data['details']['direction'] ?? null) === 'outgoing';
    }

    /**
     * Pass the authenticated user and a normalized row with positive decimal
     * strings or integers for monetary values. Keep transfer and exchange
     * direction and source/destination data in details.
     *
     * Returns the existing transaction unchanged if it has already been imported.
     */
    public function saveTransaction(User $user, array $data): Transaction
    {
        $this->validateDecimal('amount', $data['amount'] ?? null, 16, 8);
        $this->validateDecimal('exchange_rate', $data['exchange_rate'] ?? null, 10, 10, nullable: true);
        $this->validateDecimal('amount_ron', $data['amount_ron'] ?? null, 14, 2, nullable: true);

        if (($data['classification_source'] ?? null) !== 'rule' && self::isIngCashWithdrawal($data)) {
            $data['tx_type'] = 'debit';
            $data['category_id'] = $this->cashWithdrawalsCategoryId ??= FinanceCategory::query()->useWritePdo()
                ->where('name', FinanceCategory::CASH_WITHDRAWALS)->value('id');
        }

        $description = $data['details']['description'] ?? null;
        if (($data['classification_source'] ?? null) !== 'rule'
            && ($data['category_id'] ?? null) === null
            && $data['provider'] === 'ing'
            && $data['tx_type'] === 'debit'
            && ($data['details']['original_type'] ?? null) === "Transfer Home'Bank"
            && is_string($description)
            && preg_match('/^[[:space:]]*rat[aă][[:space:]]+credit([[:space:][:punct:]]|$)/iu', $description) === 1) {
            $data['category_id'] = $this->loanCategoryId ??= FinanceCategory::query()->useWritePdo()
                ->where('name', 'Loan Repayments')->where('expense_group', 'loan')->value('id');
        }

        return Transaction::withTrashed()->useWritePdo()->firstOrCreate([
            'user_id' => $user->getKey(),
            'provider' => $data['provider'],
            'original_tx_id' => $data['original_tx_id'],
        ], Arr::only($data, [
            'tx_type',
            'transaction_date',
            'amount',
            'currency',
            'exchange_rate',
            'amount_ron',
            'to',
            'details',
            'merchant_id',
            'category_id',
            'classification_source',
        ]) + ['classification_source' => 'import']);
    }

    public function updateTransaction(Transaction $transaction, array $data): Transaction
    {
        if (array_key_exists('amount_ron', $data)) {
            $this->validateDecimal('amount_ron', $data['amount_ron'], 14, 2, nullable: true);
        }

        $transaction->fill(Arr::only($data, ['to', 'tx_type', 'transaction_date', 'amount_ron', 'merchant_id', 'category_id']));
        if (Arr::hasAny($data, ['tx_type', 'category_id', 'merchant_id', 'to'])) {
            $transaction->classification_source = 'manual';
        }
        if ($transaction->isDirty('tx_type') && $transaction->tx_type === 'refund'
            && ($transaction->details['direction'] ?? null) === 'outgoing') {
            throw ValidationException::withMessages(['tx_type' => 'Doar tranzacțiile de intrare pot fi retururi.']);
        }
        if ($transaction->isDirty(['tx_type', 'category_id'])
            && $transaction->category_id !== null && $transaction->tx_type !== 'credit') {
            $category = FinanceCategory::query()->find($transaction->category_id);
            if ($category?->is_income) {
                throw ValidationException::withMessages(['category_id' => 'Categoriile de venit pot fi folosite doar pentru încasări.']);
            }
            if ($category?->expense_group === 'family' && $transaction->tx_type === 'transfer') {
                throw ValidationException::withMessages(['tx_type' => 'Pentru transferurile de familie alege Încasare sau Plată.']);
            }
        }

        if (array_key_exists('notes', $data)) {
            $details = $transaction->details ?? [];
            if ($data['notes'] === null) {
                unset($details['notes']);
            } else {
                $details['notes'] = $data['notes'];
            }
            $transaction->details = $details === [] ? null : $details;
        }
        $transaction->save();

        return $transaction->load(['merchant', 'category']);
    }

    public function deleteTransaction(Transaction $transaction): void
    {
        $transaction->delete();
    }

    private function validateDecimal(string $field, mixed $value, int $integerDigits, int $scale, bool $nullable = false): void
    {
        if ($value === null && $nullable) {
            return;
        }

        if ((! is_string($value) && ! is_int($value))
            || ! preg_match("/\A[0-9]{1,{$integerDigits}}(?:\.[0-9]{1,{$scale}})?\z/", (string) $value)
            || trim((string) $value, '0.') === '') {
            throw ValidationException::withMessages([
                $field => "Enter a positive decimal with up to {$integerDigits} integer digits and {$scale} decimal places.",
            ]);
        }
    }
}
