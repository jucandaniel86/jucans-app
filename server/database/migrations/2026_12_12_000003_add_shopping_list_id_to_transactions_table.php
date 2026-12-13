<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $sqlite = DB::connection()->getDriverName() === 'sqlite';
        if ($sqlite) {
            // SQLite adds foreign keys to existing tables through inline column definitions.
            DB::statement('ALTER TABLE transactions ADD COLUMN shopping_list_id INTEGER REFERENCES shopping_lists(id) ON DELETE SET NULL');
        }

        Schema::table('transactions', function (Blueprint $table) use ($sqlite) {
            if (! $sqlite) {
                $table->foreignId('shopping_list_id')->nullable();
            }
            $table->index('shopping_list_id');
            if (! $sqlite) {
                $table->foreign('shopping_list_id')->references('id')->on('shopping_lists')->nullOnDelete();
            }
        });
    }

    public function down(): void
    {
        $sqlite = DB::connection()->getDriverName() === 'sqlite';
        Schema::table('transactions', function (Blueprint $table) use ($sqlite) {
            if (! $sqlite) {
                $table->dropForeign(['shopping_list_id']);
            }
            $table->dropIndex(['shopping_list_id']);
            $table->dropColumn('shopping_list_id');
        });
    }
};
