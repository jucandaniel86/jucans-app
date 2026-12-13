<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('finance_categories', function (Blueprint $table) {
            $table->boolean('is_income')->default(false);
        });

        $now = now();
        DB::table('finance_categories')->upsert([
            ['name' => 'Salary', 'icon' => 'bag', 'color' => '#27806A', 'is_income' => true, 'created_at' => $now, 'updated_at' => $now],
            ['name' => 'Social Benefits', 'icon' => 'heart', 'color' => '#356095', 'is_income' => true, 'created_at' => $now, 'updated_at' => $now],
            ['name' => 'Other Income', 'icon' => 'tag', 'color' => '#657389', 'is_income' => true, 'created_at' => $now, 'updated_at' => $now],
        ], ['name'], ['is_income']);
    }

    public function down(): void
    {
        // Keep category rows because existing transactions may reference them.
        Schema::table('finance_categories', fn (Blueprint $table) => $table->dropColumn('is_income'));
    }
};
