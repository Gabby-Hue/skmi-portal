<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\SourceController;
use App\Http\Controllers\Api\UserController;
use App\Http\Middleware\AdminOnly;
use App\Http\Middleware\TokenAuth;
use Illuminate\Support\Facades\Route;

Route::post('/login', [AuthController::class, 'login'])->middleware('throttle:10,1');

Route::middleware(TokenAuth::class)->group(function () {
    Route::get('/me', [AuthController::class, 'me']);
    Route::post('/logout', [AuthController::class, 'logout']);
    Route::get('/meta', [AuthController::class, 'meta']);
    Route::get('/sources/{id}/data', [SourceController::class, 'data'])->middleware('throttle:120,1');

    Route::middleware(AdminOnly::class)->group(function () {
        Route::get('/sources', [SourceController::class, 'index']);
        Route::post('/sources', [SourceController::class, 'store']);
        Route::post('/sources/test', [SourceController::class, 'test'])->middleware('throttle:20,1');
        Route::put('/sources/{id}', [SourceController::class, 'update']);
        Route::delete('/sources/{id}', [SourceController::class, 'destroy']);
        Route::post('/sources/{id}/refresh', [SourceController::class, 'refresh'])->middleware('throttle:20,1');

        Route::get('/users', [UserController::class, 'index']);
        Route::post('/users', [UserController::class, 'store']);
        Route::put('/users/{id}', [UserController::class, 'update']);
        Route::delete('/users/{id}', [UserController::class, 'destroy']);
        Route::put('/access', [UserController::class, 'access']);
    });
});
