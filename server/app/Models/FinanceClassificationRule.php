<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class FinanceClassificationRule extends Model
{
    protected $fillable = ['provider', 'direction', 'counterparty', 'tx_type', 'category_id'];

    protected $casts = ['category_id' => 'integer'];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
