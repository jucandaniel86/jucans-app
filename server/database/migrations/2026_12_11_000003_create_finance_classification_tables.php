<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('finance_categories', function (Blueprint $table) {
            $table->engine = 'InnoDB';
            $table->id();
            $table->string('name')->unique();
            $table->string('icon', 32);
            $table->string('color', 7);
            $table->timestamps();
        });

        Schema::create('finance_merchants', function (Blueprint $table) {
            $table->engine = 'InnoDB';
            $table->id();
            $table->string('name')->unique();
            $table->foreignId('category_id')->constrained('finance_categories')->restrictOnDelete();
            $table->json('aliases');
            $table->string('logo')->nullable();
            $table->timestamps();
        });

        if (DB::connection()->getDriverName() === 'sqlite') {
            // SQLite adds foreign keys to existing tables through inline column definitions.
            DB::statement('ALTER TABLE transactions ADD COLUMN merchant_id INTEGER REFERENCES finance_merchants(id) ON DELETE SET NULL');
            DB::statement('ALTER TABLE transactions ADD COLUMN category_id INTEGER REFERENCES finance_categories(id) ON DELETE SET NULL');
        } else {
            Schema::table('transactions', function (Blueprint $table) {
                $table->foreignId('merchant_id')->nullable()->constrained('finance_merchants')->nullOnDelete();
                $table->foreignId('category_id')->nullable()->constrained('finance_categories')->nullOnDelete();
            });
        }
    }

    public function down(): void
    {
        Schema::table('transactions', function (Blueprint $table) {
            if (DB::connection()->getDriverName() === 'sqlite') {
                $table->dropColumn(['merchant_id', 'category_id']);
            } else {
                $table->dropConstrainedForeignId('merchant_id');
                $table->dropConstrainedForeignId('category_id');
            }
        });

        Schema::dropIfExists('finance_merchants');
        Schema::dropIfExists('finance_categories');
    }
};
