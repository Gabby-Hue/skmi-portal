<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\PortalToken;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class AuthController extends Controller
{
    public function login(Request $request): JsonResponse
    {
        $data = $request->validate([
            'username' => ['required', 'string'],
            'password' => ['required', 'string'],
        ]);

        $user = User::where('username', trim($data['username']))->first();
        if (! $user || ! Hash::check($data['password'], $user->password)) {
            return response()->json(['error' => 'Username atau password salah.'], 401);
        }

        $plain = Str::random(64);
        PortalToken::create([
            'user_id' => $user->id,
            'token_hash' => hash('sha256', $plain),
            'expires_at' => now()->addDays(7),
        ]);

        return response()->json([
            'token' => $plain,
            'user' => $user->toPortalArray(),
        ]);
    }

    public function logout(Request $request): JsonResponse
    {
        $token = $request->attributes->get('portal_token');
        if ($token) {
            $token->delete();
        }

        return response()->json(['ok' => true]);
    }

    public function me(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->attributes->get('portal_user');

        return response()->json(['user' => $user->toPortalArray()]);
    }

    public function users(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->attributes->get('portal_user');
        if (! $user->is_admin) {
            return response()->json(['error' => 'Hanya admin yang dapat melihat daftar akun.'], 403);
        }

        return response()->json([
            'users' => User::orderBy('id')->get()->map(fn (User $u) => $u->toPortalArray())->values(),
        ]);
    }
}
