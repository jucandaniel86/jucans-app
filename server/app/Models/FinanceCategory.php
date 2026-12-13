<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class FinanceCategory extends Model
{
    public const EARLY_LOAN_REPAYMENTS = 'Early Loan Repayments';

    public const CASH_WITHDRAWALS = 'Cash Withdrawals';

    public const EXPENSE_GROUPS = ['living', 'loan', 'tax', 'family', 'fee'];

    public const ICONS = [
        'cart', 'food', 'bolt', 'home', 'heart', 'car', 'shirt',
        'play', 'repeat', 'code', 'book', 'bag', 'percent', 'tag',
    ];

    protected $attributes = ['expense_group' => 'living', 'is_income' => false];

    protected $casts = ['is_income' => 'boolean'];

    protected $fillable = ['name', 'icon', 'color', 'expense_group'];
}
