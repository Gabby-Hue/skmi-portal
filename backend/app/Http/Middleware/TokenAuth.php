<?php

namespace App\Http\Middleware;

use App\Support\Repo;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Symfony\Component\HttpFoundation\Response;

/**
 * Login berbasis token tanpa database: token disimpan (dalam bentuk hash)
 * di cache file dan dikirim frontend lewat header "Authorization: Bearer ...".
 */
class TokenAuth
{
    public function handle(Request $request, Closure $next): Response
    {
        $token = $request->bearerToken();
        $userId = $token ? Cache::get(self::key($token)) : null;
        $user = $userId ? Repo::findUser($userId) : null;

        if (! $user) {
            return response()->json(['message' => 'Sesi berakhir, silakan login lagi.'], 401);
        }

        $request->attributes->set('portal_user', $user);

        return $next($request);
    }

    public static function key(string $token): string
    {
        return 'portal:token:'.hash('sha256', $token);
    }
}
