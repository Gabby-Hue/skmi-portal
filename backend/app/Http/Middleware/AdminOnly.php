<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class AdminOnly
{
    public function handle(Request $request, Closure $next): Response
    {
        if (! $request->attributes->get('portal_user')?->is_admin) {
            return response()->json(['error' => 'Khusus admin.'], 403);
        }

        return $next($request);
    }
}
