<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\LinkResolver;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use RuntimeException;

class LinkController extends Controller
{
    public function resolve(Request $request, LinkResolver $resolver): JsonResponse
    {
        $d = $request->validate([
            'url' => ['required', 'string', 'max:1000'],
        ]);

        try {
            $result = $resolver->resolve($d['url']);
        } catch (RuntimeException $e) {
            return response()->json(['error' => $e->getMessage()], 422);
        }

        return response()->json($result);
    }
}
