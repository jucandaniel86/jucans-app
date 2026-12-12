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
            $table->enum('expense_group', ['living', 'loan', 'tax', 'family', 'fee'])->default('living');
        });

        foreach ([
            'Loan Repayments' => 'loan',
            'Taxes & Duties' => 'tax',
            'Family Transfers' => 'family',
            'Bank Fees' => 'fee',
        ] as $name => $group) {
            DB::table('finance_categories')->where('name', $name)->update(['expense_group' => $group]);
        }
    }

    public function down(): void
    {
        Schema::table('finance_categories', function (Blueprint $table) {
            $table->dropColumn('expense_group');
        });
    }
};
