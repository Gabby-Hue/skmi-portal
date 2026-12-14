<?php

namespace App\Http\Middleware;

use App\Models\PortalToken;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class PortalAuth
{
    public function handle(Request $request, Closure $next): Response
    {
        $plain = $request->bearerToken();
        if (! $plain) {
            return response()->json(['error' => 'Silakan masuk terlebih dahulu.'], 401);
        }

        $token = PortalToken::with('user')
            ->where('token_hash', hash('sha256', $plain))
            ->where(function ($q) {
                $q->whereNull('expires_at')->orWhere('expires_at', '>', now());
            })
            ->first();

        if (! $token || ! $token->user) {
            return response()->json(['error' => 'Sesi tidak valid atau sudah kedaluwarsa.'], 401);
        }

        $token->forceFill(['last_used_at' => now()])->saveQuietly();
        $request->attributes->set('portal_user', $token->user);
        $request->attributes->set('portal_token', $token);

        return $next($request);
    }
}
