<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\GoogleSheetsService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Throwable;

class GoogleAuthController extends Controller
{
    public function status(Request $request, GoogleSheetsService $google): JsonResponse
    {
        /** @var User $me */
        $me = $request->attributes->get('portal_user');

        return response()->json(
            $google->userStatus($me->id) + ['redirect_uri' => $this->redirectUri($request)]
        );
    }

    public function connect(Request $request, GoogleSheetsService $google): JsonResponse
    {
        /** @var User $me */
        $me = $request->attributes->get('portal_user');
        $redirectUri = $this->redirectUri($request);

        try {
            $url = $google->authUrl($me->id, $redirectUri);
        } catch (Throwable $e) {
            return response()->json(['error' => $e->getMessage()], 422);
        }

        return response()->json(['auth_url' => $url, 'redirect_uri' => $redirectUri]);
    }

    public function callback(Request $request, GoogleSheetsService $google): Response
    {
        if ($request->filled('error')) {
            return $this->popupResponse(false, 'Login Google dibatalkan: '.(string) $request->query('error'));
        }

        $state = (string) $request->query('state', '');
        $code = (string) $request->query('code', '');
        if ($state === '' || $code === '') {
            return $this->popupResponse(false, 'Parameter OAuth Google tidak lengkap.');
        }

        try {
            $res = $google->handleCallback($state, $code);

            return $this->popupResponse(true, 'Akun Google '.($res['email'] ?: '').' berhasil dihubungkan.', $res['email'] ?? '');
        } catch (Throwable $e) {
            return $this->popupResponse(false, $e->getMessage());
        }
    }

    public function disconnect(Request $request, GoogleSheetsService $google): JsonResponse
    {
        /** @var User $me */
        $me = $request->attributes->get('portal_user');
        $google->disconnectUser($me->id);

        return response()->json($google->userStatus($me->id));
    }

    public function getConfig(Request $request, GoogleSheetsService $google): JsonResponse
    {
        return response()->json(
            $google->publicConfig() + ['redirect_uri' => $this->redirectUri($request)]
        );
    }

    public function saveConfig(Request $request, GoogleSheetsService $google): JsonResponse
    {
        $data = $request->validate([
            'client_id' => ['nullable', 'string', 'max:300'],
            'client_secret' => ['nullable', 'string', 'max:300'],
            'clear_client_secret' => ['nullable', 'boolean'],
            'service_account_json' => ['nullable', 'string', 'max:20000'],
            'clear_service_account' => ['nullable', 'boolean'],
        ]);

        try {
            $cfg = $google->saveConfig($data);
        } catch (Throwable $e) {
            return response()->json(['error' => $e->getMessage()], 422);
        }

        return response()->json($cfg + ['redirect_uri' => $this->redirectUri($request)]);
    }

    private function redirectUri(Request $request): string
    {
        $configured = trim((string) env('GOOGLE_REDIRECT_URI', ''));
        if ($configured !== '') {
            return $configured;
        }

        return $request->getSchemeAndHttpHost().'/api/google/callback';
    }

    private function popupResponse(bool $ok, string $message, string $email = ''): Response
    {
        $payload = json_encode([
            'type' => 'skmi-google-oauth',
            'ok' => $ok,
            'message' => $message,
            'email' => $email,
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        $safeMsg = e($message);
        $title = $ok ? 'Google Terhubung' : 'Gagal Menghubungkan Google';

        $html = <<<HTML
<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>{$title}</title>
  <style>
    body{font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#1e293b;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px}
    .card{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:24px;max-width:420px;text-align:center;box-shadow:0 10px 25px rgba(15,23,42,.08)}
    h1{font-size:18px;margin:0 0 8px;color:#30419b}
    p{font-size:14px;line-height:1.5;margin:0 0 16px;color:#475569}
    button{background:#30419b;color:#fff;border:0;border-radius:10px;padding:10px 18px;font-weight:600;cursor:pointer}
  </style>
</head>
<body>
  <div class="card">
    <h1>{$title}</h1>
    <p>{$safeMsg}</p>
    <button onclick="window.close()">Tutup Jendela</button>
  </div>
  <script>
    try {
      if (window.opener) {
        window.opener.postMessage({$payload}, '*');
        setTimeout(function(){ window.close(); }, 900);
      }
    } catch (e) {}
  </script>
</body>
</html>
HTML;

        return response($html, $ok ? 200 : 422)->header('Content-Type', 'text/html; charset=utf-8');
    }
}
