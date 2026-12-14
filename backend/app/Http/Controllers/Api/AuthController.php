<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Middleware\TokenAuth;
use App\Support\Repo;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class AuthController extends Controller
{
    public function login(Request $request)
    {
        $data = $request->validate([
            'username' => 'required|string|max:100',
            'password' => 'required|string|max:200',
        ]);

        $user = Repo::findUserByUsername($data['username']);
        if (! $user || ! Hash::check($data['password'], $user['password'])) {
            return response()->json(['message' => 'Username atau password salah.'], 422);
        }

        $token = Str::random(64);
        Cache::put(TokenAuth::key($token), $user['id'], now()->addDays(config('portal.token_days')));

        return ['token' => $token, 'user' => Repo::publicUser($user)];
    }

    public function me(Request $request)
    {
        return ['user' => Repo::publicUser($request->attributes->get('portal_user'))];
    }

    public function logout(Request $request)
    {
        Cache::forget(TokenAuth::key((string) $request->bearerToken()));

        return ['ok' => true];
    }

    /** Sumber yang boleh dilihat akun ini (untuk pilihan di blok Data aplikasi). */
    public function meta(Request $request)
    {
        $me = $request->attributes->get('portal_user');
        $sources = array_values(array_filter(Repo::sources(), fn ($s) => Repo::canSee($me, $s) && ($s['enabled'] ?? true)));

        return [
            'source_types' => config('portal.source_types'),
            'sources' => array_map(fn ($s) => Repo::publicSource($s, false), $sources),
        ];
    }
}
