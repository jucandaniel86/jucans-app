<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('transactions', function (Blueprint $table) {
            $table->engine = 'InnoDB';
            $table->uuid('uuid')->primary();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('original_tx_id');
            $table->enum('provider', ['ing', 'nexo']);
            $table->enum('tx_type', ['credit', 'debit', 'exchange', 'transfer', 'fee']);
            $table->dateTime('transaction_date');
            $table->decimal('amount', 24, 8);
            $table->string('currency', 10);
            $table->decimal('exchange_rate', 20, 10)->nullable();
            $table->decimal('amount_ron', 16, 2)->nullable();
            $table->string('to')->nullable();
            $table->json('details')->nullable();
            $table->timestamps();

            $table->unique(['user_id', 'provider', 'original_tx_id']);
            $table->index(['user_id', 'transaction_date']);
            $table->index(['user_id', 'provider']);
            $table->index(['user_id', 'tx_type']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('transactions');
    }
};
