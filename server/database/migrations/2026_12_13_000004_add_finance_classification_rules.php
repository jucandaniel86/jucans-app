<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('finance_classification_rules', function (Blueprint $table) {
            $table->engine = 'InnoDB';
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->enum('provider', ['ing', 'nexo']);
            $table->enum('direction', ['incoming', 'outgoing']);
            $table->string('counterparty');
            $table->enum('tx_type', ['credit', 'debit', 'exchange', 'transfer', 'fee']);
            $table->foreignId('category_id')->nullable()->constrained('finance_categories')->cascadeOnDelete();
            $table->timestamps();

            $table->index(['user_id', 'provider'], 'finance_rules_user_provider_index');
            $table->index('category_id', 'finance_rules_category_index');
        });

        Schema::table('transactions', function (Blueprint $table) {
            // NULL leaves the classification history of pre-existing rows unspecified.
            $table->enum('classification_source', ['import', 'manual', 'rule'])->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('transactions', fn (Blueprint $table) => $table->dropColumn('classification_source'));
        Schema::dropIfExists('finance_classification_rules');
    }
};
