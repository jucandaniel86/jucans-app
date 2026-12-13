<?php

use App\Models\FinanceCategory;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        $now = now();
        DB::table('finance_categories')->upsert([[
            'name' => FinanceCategory::CASH_WITHDRAWALS,
            'icon' => 'tag',
            'color' => '#657389',
            'is_income' => false,
            'created_at' => $now,
            'updated_at' => $now,
        ]], ['name'], ['is_income']);
    }

    public function down(): void
    {
        // The reused category and its transaction assignments may predate this migration.
    }
};
