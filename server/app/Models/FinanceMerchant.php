<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class FinanceMerchant extends Model
{
    protected $fillable = ['name', 'category_id', 'aliases', 'logo'];

    protected $casts = ['aliases' => 'array'];

    public function category(): BelongsTo
    {
        return $this->belongsTo(FinanceCategory::class, 'category_id');
    }
}
