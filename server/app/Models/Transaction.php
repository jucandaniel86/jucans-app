<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

class Transaction extends Model
{
    use HasUuids;
    use SoftDeletes;

    protected $primaryKey = 'uuid';

    protected $fillable = [
        'user_id',
        'original_tx_id',
        'provider',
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
    ];

    protected $casts = [
        'user_id' => 'integer',
        'transaction_date' => 'immutable_datetime',
        'amount' => 'decimal:8',
        'exchange_rate' => 'decimal:10',
        'amount_ron' => 'decimal:2',
        'details' => 'array',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function merchant(): BelongsTo
    {
        return $this->belongsTo(FinanceMerchant::class, 'merchant_id');
    }

    public function category(): BelongsTo
    {
        return $this->belongsTo(FinanceCategory::class, 'category_id');
    }

    public function shoppingList(): BelongsTo
    {
        return $this->belongsTo(ShoppingList::class);
    }
}
