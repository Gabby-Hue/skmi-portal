<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class SummaryController extends Controller
{
    public function show(Request $request, string $source): JsonResponse
    {
        $cfg = config("portal.sources.{$source}");
        if (! is_array($cfg)) {
            return response()->json(['error' => 'Sumber data tidak dikenal.'], 404);
        }

        /** @var User $me */
        $me = $request->attributes->get('portal_user');
        if (! $me->canSeeSource($source)) {
            return response()->json(['error' => 'Anda tidak punya akses ke data '.$cfg['label'].'.'], 403);
        }

        if ($cfg['url'] === '' || $cfg['token'] === '') {
            return response()->json(['error' => 'Sumber data '.$cfg['label'].' belum terhubung.'], 503);
        }

        $periode = null;
        if (! empty($cfg['supports_periode']) && $request->filled('periode')) {
            $reqPeriode = strtolower((string) $request->query('periode'));
            if (in_array($reqPeriode, ['semua', 'tahun', 'bulan'], true)) {
                $periode = $reqPeriode;
            }
        }

        $suffix = $periode ? "_{$periode}" : '';
        $cacheKey = "portal_summary_{$source}{$suffix}";
        $staleKey = "portal_summary_last_{$source}{$suffix}";

        if (! $request->boolean('refresh')) {
            $cached = Cache::get($cacheKey);
            if (is_object($cached)) {
                return response()->json($cached)->header('X-Portal-State', 'live');
            }
        }

        try {
            $query = $periode ? ['periode' => $periode] : [];
            $response = Http::timeout(8)
                ->acceptJson()
                ->withHeaders(['X-Portal-Token' => $cfg['token']])
                ->get($cfg['url'].'/api/portal/summary', $query);

            // Decode as stdClass so empty JSON objects (e.g. transaksi_per_status: {}) are preserved.
            $payload = json_decode($response->body(), false);
            if (! $response->successful() || ! is_object($payload) || empty($payload->updated_at)) {
                Log::warning("Portal summary {$source} HTTP {$response->status()}");

                return $this->staleOrError($staleKey, 'Gagal mengambil data '.$cfg['label'].'.');
            }

            $ttl = max(1, (int) config('portal.cache_ttl', 300));
            $staleTtl = max($ttl, (int) config('portal.stale_ttl', 60 * 60 * 24 * 30));
            Cache::put($cacheKey, $payload, now()->addSeconds($ttl));
            Cache::put($staleKey, $payload, now()->addSeconds($staleTtl));

            return response()->json($payload)->header('X-Portal-State', 'live');
        } catch (\Throwable $e) {
            Log::error("Portal summary {$source} error: ".$e->getMessage());

            return $this->staleOrError($staleKey, 'Tidak dapat terhubung ke '.$cfg['label'].'.');
        }
    }

    private function staleOrError(string $staleKey, string $message): JsonResponse
    {
        $last = Cache::get($staleKey);
        if (is_object($last)) {
            return response()->json($last)->header('X-Portal-State', 'lama');
        }

        return response()->json(['error' => $message], 502);
    }
}
