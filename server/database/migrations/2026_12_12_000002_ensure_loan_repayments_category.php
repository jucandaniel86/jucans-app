<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        $now = now();
        DB::table('finance_categories')->upsert([[
            'name' => 'Loan Repayments',
            'icon' => 'repeat',
            'color' => '#315EB7',
            'expense_group' => 'loan',
            'created_at' => $now,
            'updated_at' => $now,
        ]], ['name'], ['expense_group']);
    }

    public function down(): void
    {
        // The reused category and its transaction assignments may predate this migration.
    }
};
