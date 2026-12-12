<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class FinanceCategory extends Model
{
    public const EXPENSE_GROUPS = ['living', 'loan', 'tax', 'family', 'fee'];

    public const ICONS = [
        'cart', 'food', 'bolt', 'home', 'heart', 'car', 'shirt',
        'play', 'repeat', 'code', 'book', 'bag', 'percent', 'tag',
    ];

    protected $attributes = ['expense_group' => 'living'];

    protected $fillable = ['name', 'icon', 'color', 'expense_group'];
}
