<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('cameras', function (Blueprint $table) {
            $table->string('stream_type')->default('hls');
            $table->string('status')->default('online');
            $table->index(['region_id', 'status']);
        });

        DB::table('cameras')->update([
            'stream_type' => DB::raw("CASE WHEN source_type = 'iframe' THEN 'embed' ELSE source_type END"),
            'status' => DB::raw("CASE WHEN is_active = 1 THEN 'online' ELSE 'offline' END"),
        ]);
    }

    public function down(): void
    {
        Schema::table('cameras', function (Blueprint $table) {
            $table->dropIndex(['region_id', 'status']);
            $table->dropColumn(['stream_type', 'status']);
        });
    }
};
