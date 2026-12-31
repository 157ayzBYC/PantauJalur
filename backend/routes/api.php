<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\CameraController;
use App\Http\Controllers\Api\ModerationController;
use App\Http\Controllers\Api\ReportController;
use App\Http\Controllers\Api\TagController;
use Illuminate\Support\Facades\Route;

Route::get('tags', [TagController::class, 'index']);
Route::get('cameras', [CameraController::class, 'index']);
Route::get('cameras/{camera}', [CameraController::class, 'show']);
Route::get('reports', [ReportController::class, 'index']);
Route::get('reports/{report}', [ReportController::class, 'show']);
Route::middleware('auth:api')->group(function (): void {
    Route::post('reports', [ReportController::class, 'store']);
    Route::delete('reports/{report}', [ReportController::class, 'destroy']);
    Route::post('reports/{report}/confirm', [ReportController::class, 'confirm']);
    Route::post('reports/{report}/vote', [ReportController::class, 'vote']);
});

Route::prefix('auth')->group(function (): void {
    Route::post('register', [AuthController::class, 'register'])
        ->middleware('throttle:10,1');

    Route::post('login', [AuthController::class, 'login'])
        ->middleware('throttle:5,1');

    Route::middleware('auth:api')->group(function (): void {
        Route::get('me', [AuthController::class, 'me']);
        Route::post('logout', [AuthController::class, 'logout']);
    });
});

Route::middleware(['auth:api', 'role:moderator,admin'])
    ->prefix('moderation')
    ->group(function (): void {
        Route::get('reports', [ModerationController::class, 'reports']);
        Route::patch('reports/{id}/status', [ModerationController::class, 'updateReportStatus']);
        Route::get('ping', fn () => response()->json([
            'success' => true,
            'message' => 'Akses moderasi aktif.',
        ]));
    });

Route::middleware(['auth:api', 'role:moderator,admin'])
    ->prefix('admin')
    ->group(function (): void {
        Route::get('reports/export', [ModerationController::class, 'exportReports']);
    });

Route::middleware(['auth:api', 'role:admin'])->group(function (): void {
    Route::post('cameras', [CameraController::class, 'store']);
    Route::patch('cameras/{camera}', [CameraController::class, 'update']);
    Route::delete('cameras/{camera}', [CameraController::class, 'destroy']);
});

Route::middleware(['auth:api', 'role:admin'])
    ->prefix('moderation')
    ->group(function (): void {
        Route::get('audit-logs', [ModerationController::class, 'auditLogs']);
    });
