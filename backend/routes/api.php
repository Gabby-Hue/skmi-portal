<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\SpaceController;
use App\Http\Controllers\Api\SummaryController;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;

Route::get('/health', function () {
    try {
        DB::connection()->getPdo();

        return response()->json(['ok' => true, 'db' => true, 'time' => now('Asia/Jakarta')->toIso8601String()]);
    } catch (\Throwable $e) {
        return response()->json(['ok' => false, 'db' => false], 500);
    }
});

Route::post('/login', [AuthController::class, 'login'])->middleware('throttle:20,1');

Route::middleware('portal.auth')->group(function () {
    Route::post('/logout', [AuthController::class, 'logout']);
    Route::get('/me', [AuthController::class, 'me']);
    Route::get('/users', [AuthController::class, 'users']);

    Route::get('/spaces/{userId?}', [SpaceController::class, 'show'])->whereNumber('userId');
    Route::put('/spaces', [SpaceController::class, 'update']);

    Route::get('/summary/{source}', [SummaryController::class, 'show']);
});
