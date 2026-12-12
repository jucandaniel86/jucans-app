<?php

namespace App\Payments\Repositories;

use App\Models\Transaction;
use App\Models\User;
use Illuminate\Support\Arr;
use Illuminate\Validation\ValidationException;

class TransactionService
{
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
        ]));
    }

    public function updateTransaction(Transaction $transaction, array $data): Transaction
    {
        if (array_key_exists('amount_ron', $data)) {
            $this->validateDecimal('amount_ron', $data['amount_ron'], 14, 2, nullable: true);
        }

        $transaction->fill(Arr::only($data, ['to', 'tx_type', 'transaction_date', 'amount_ron', 'merchant_id', 'category_id']));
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
