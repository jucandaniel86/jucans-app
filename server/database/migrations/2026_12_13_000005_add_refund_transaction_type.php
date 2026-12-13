<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    private const TYPES = ["'credit'", "'debit'", "'exchange'", "'transfer'", "'fee'"];

    public function up(): void
    {
        $this->changeTypes([...self::TYPES, "'refund'"]);
    }

    public function down(): void
    {
        if (DB::table('transactions')->where('tx_type', 'refund')->exists()) {
            throw new RuntimeException('Refund transactions must be explicitly reclassified before rolling back.');
        }

        $this->changeTypes(self::TYPES);
    }

    private function changeTypes(array $types): void
    {
        $values = implode(', ', $types);
        if (DB::connection()->getDriverName() !== 'sqlite') {
            DB::statement("ALTER TABLE transactions MODIFY COLUMN tx_type ENUM({$values}) NOT NULL");

            return;
        }

        // SQLite adds a populated NOT NULL column with a constant default.
        DB::statement('DROP INDEX transactions_user_id_tx_type_index');
        DB::statement('ALTER TABLE transactions RENAME COLUMN tx_type TO previous_tx_type');
        DB::statement("ALTER TABLE transactions ADD COLUMN tx_type VARCHAR NOT NULL DEFAULT 'credit' CHECK (tx_type IN ({$values}))");
        DB::statement('UPDATE transactions SET tx_type = previous_tx_type');
        DB::statement('ALTER TABLE transactions DROP COLUMN previous_tx_type');
        DB::statement('CREATE INDEX transactions_user_id_tx_type_index ON transactions (user_id, tx_type)');
    }
};
