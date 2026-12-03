<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('project_import_requests', function (Blueprint $table) {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->char('request_id', 36)->charset('ascii')->collation('ascii_bin');
            $table->char('payload_hash', 64)->charset('ascii')->collation('ascii_bin');
            $table->foreignId('project_id')->nullable()->constrained()->nullOnDelete();
            $table->index('project_id');
            $table->json('task_ids')->nullable();
            $table->dateTime('created_at', 6);
            $table->primary(['user_id', 'request_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('project_import_requests');
    }
};
