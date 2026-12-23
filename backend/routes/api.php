<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\LinkController;
use App\Http\Controllers\Api\SourceController;
use App\Http\Controllers\Api\SpaceController;
use App\Http\Controllers\Api\UserController;
use App\Http\Middleware\AdminOnly;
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
    Route::get('/meta', [AuthController::class, 'meta']);

    // Susunan menu per akun. Admin boleh membaca milik akun lain (baca saja).
    Route::get('/spaces/{userId?}', [SpaceController::class, 'show'])->whereNumber('userId');
    Route::put('/spaces', [SpaceController::class, 'update']);

    // Ruang bersama (folder Drive & halaman standar divisi/perusahaan).
    Route::get('/shared-spaces', [SpaceController::class, 'sharedIndex']);

    // Deteksi nama folder/dokumen dari URL Drive/web.
    Route::post('/links/resolve', [LinkController::class, 'resolve'])->middleware('throttle:60,1');

    // Data satu sumber untuk blok Data aplikasi; akses divisi dicek di backend. ?periode= dan ?refresh=1.
    Route::get('/sources/{id}/data', [SourceController::class, 'data'])->middleware('throttle:120,1');

    Route::middleware(AdminOnly::class)->group(function () {
        Route::put('/shared-spaces', [SpaceController::class, 'sharedUpdate']);
        Route::put('/shared-spaces/{id}/access', [UserController::class, 'sharedMenuAccess']);
        Route::get('/sources', [SourceController::class, 'index']);
        Route::post('/sources', [SourceController::class, 'store']);
        Route::post('/sources/test', [SourceController::class, 'test'])->middleware('throttle:20,1');
        Route::put('/sources/{id}', [SourceController::class, 'update']);
        Route::delete('/sources/{id}', [SourceController::class, 'destroy']);
        Route::post('/sources/{id}/refresh', [SourceController::class, 'refresh'])->middleware('throttle:20,1');

        Route::get('/users', [UserController::class, 'index']);
        Route::post('/users', [UserController::class, 'store']);
        Route::put('/users/{id}', [UserController::class, 'update']);
        Route::put('/users/{id}/menus', [UserController::class, 'menuAccess']);
        Route::delete('/users/{id}', [UserController::class, 'destroy']);
        Route::put('/access', [UserController::class, 'access']);
    });
});
