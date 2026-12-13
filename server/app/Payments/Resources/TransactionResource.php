<?php

namespace App\Payments\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class TransactionResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'uuid' => $this->uuid,
            'user_id' => $this->user_id,
            'original_tx_id' => $this->original_tx_id,
            'provider' => $this->provider,
            'tx_type' => $this->tx_type,
            'transaction_date' => $this->transaction_date->toISOString(),
            'amount' => $this->amount,
            'currency' => $this->currency,
            'exchange_rate' => $this->exchange_rate,
            'amount_ron' => $this->amount_ron,
            'to' => $this->to,
            'details' => $this->details,
            'merchant_id' => $this->merchant_id === null ? null : (int) $this->merchant_id,
            'category_id' => $this->category_id === null ? null : (int) $this->category_id,
            'merchant' => $this->whenLoaded('merchant', fn () => new FinanceMerchantResource($this->merchant), null),
            'category' => $this->whenLoaded('category', fn () => new FinanceCategoryResource($this->category), null),
            'shopping_list_id' => $this->whenLoaded('shoppingList', fn ($list) => (int) $list->id),
            'shopping_list' => $this->whenLoaded('shoppingList', fn ($list) => new TransactionShoppingListResource($list)),
            'created_at' => $this->created_at?->toISOString(),
            'updated_at' => $this->updated_at?->toISOString(),
        ];
    }
}
