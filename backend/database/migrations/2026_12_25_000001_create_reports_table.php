<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('reports', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('region_id')->constrained();
            $table->string('title');
            $table->text('description');
            $table->text('address_text');
            $table->decimal('latitude', 10, 8);
            $table->decimal('longitude', 11, 8);
            $table->string('photo_path')->nullable();
            $table->enum('severity', ['ringan', 'sedang', 'berat']);
            $table->enum('status', ['pending', 'verified', 'resolved', 'rejected', 'expired'])->default('pending');
            $table->unsignedInteger('confirm_count')->default(0);
            $table->unsignedInteger('resolved_vote_count')->default(0);
            $table->timestamp('expires_at')->nullable();
            $table->timestamps();

            $table->index('status');
            $table->index('region_id');
            $table->index('expires_at');
            $table->index(['region_id', 'status', 'expires_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('reports');
    }
};
