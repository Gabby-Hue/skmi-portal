<?php

namespace App\Services;

use App\Support\Repo;
use App\Support\Store;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Integrasi Google Sheets API v4 & Google OAuth 2.0 per akun + Service Account.
 * Semua token dan secret disimpan terenkripsi di tabel portal_settings memakai APP_KEY.
 */
class GoogleSheetsService
{
    public const SCOPES = 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/userinfo.email';

    public function config(): array
    {
        $saved = Store::read('google_config');
        $clientId = trim((string) ($saved['client_id'] ?? env('GOOGLE_CLIENT_ID', '')));
        $clientSecret = Repo::decrypt($saved['client_secret'] ?? null);
        if ($clientSecret === '') {
            $clientSecret = trim((string) env('GOOGLE_CLIENT_SECRET', ''));
        }

        $saRaw = Repo::decrypt($saved['service_account_json'] ?? null);
        $sa = $saRaw !== '' ? json_decode($saRaw, true) : null;
        if (! is_array($sa) || empty($sa['client_email']) || empty($sa['private_key'])) {
            $sa = null;
        }

        return [
            'client_id' => $clientId,
            'client_secret' => $clientSecret,
            'service_account' => $sa,
            'service_account_email' => $sa['client_email'] ?? ($saved['service_account_email'] ?? null),
        ];
    }

    public function publicConfig(): array
    {
        $cfg = $this->config();

        return [
            'oauth_ready' => $cfg['client_id'] !== '' && $cfg['client_secret'] !== '',
            'client_id' => $cfg['client_id'],
            'has_client_secret' => $cfg['client_secret'] !== '',
            'service_account_ready' => $cfg['service_account'] !== null,
            'service_account_email' => $cfg['service_account_email'] ?: null,
        ];
    }

    public function saveConfig(array $input): array
    {
        $existing = Store::read('google_config');
        $clientId = array_key_exists('client_id', $input) ? trim((string) $input['client_id']) : (string) ($existing['client_id'] ?? '');

        $clientSecret = $existing['client_secret'] ?? null;
        if (! empty($input['clear_client_secret'])) {
            $clientSecret = null;
        } elseif (! empty($input['client_secret'])) {
            $clientSecret = Repo::encrypt(trim((string) $input['client_secret']));
        }

        $saJson = $existing['service_account_json'] ?? null;
        $saEmail = $existing['service_account_email'] ?? null;
        if (! empty($input['clear_service_account'])) {
            $saJson = null;
            $saEmail = null;
        } elseif (! empty($input['service_account_json'])) {
            $raw = trim((string) $input['service_account_json']);
            $parsed = json_decode($raw, true);
            if (! is_array($parsed) || empty($parsed['client_email']) || empty($parsed['private_key'])) {
                throw new RuntimeException('File JSON Service Account tidak valid (harus memiliki client_email dan private_key).');
            }
            $saJson = Repo::encrypt($raw);
            $saEmail = (string) $parsed['client_email'];
        }

        Store::update('google_config', fn () => [[
            'client_id' => $clientId,
            'client_secret' => $clientSecret,
            'service_account_json' => $saJson,
            'service_account_email' => $saEmail,
        ], true]);

        if ($saEmail) {
            Cache::forget('portal:google_token:sa:'.md5($saEmail));
        }

        return $this->publicConfig();
    }

    public function userStatus(int $userId): array
    {
        $acc = Store::read('google_accounts')[(string) $userId] ?? null;
        $pub = $this->publicConfig();

        return [
            'connected' => is_array($acc) && ! empty($acc['refresh_token']),
            'email' => $acc['email'] ?? null,
            'connected_at' => $acc['connected_at'] ?? null,
            'oauth_ready' => $pub['oauth_ready'],
            'service_account_ready' => $pub['service_account_ready'],
            'service_account_email' => $pub['service_account_email'],
        ];
    }

    public function authUrl(int $userId, string $redirectUri): string
    {
        $cfg = $this->config();
        if ($cfg['client_id'] === '' || $cfg['client_secret'] === '') {
            throw new RuntimeException('Integrasi Google OAuth belum diatur oleh admin di halaman Sumber data.');
        }

        $state = bin2hex(random_bytes(20));
        Cache::put('portal:google_oauth_state:'.$state, [
            'user_id' => $userId,
            'redirect_uri' => $redirectUri,
        ], now()->addMinutes(10));

        return 'https://accounts.google.com/o/oauth2/v2/auth?'.http_build_query([
            'client_id' => $cfg['client_id'],
            'redirect_uri' => $redirectUri,
            'response_type' => 'code',
            'scope' => self::SCOPES,
            'access_type' => 'offline',
            'prompt' => 'consent',
            'include_granted_scopes' => 'true',
            'state' => $state,
        ]);
    }

    public function handleCallback(string $state, string $code): array
    {
        $ctx = Cache::pull('portal:google_oauth_state:'.$state);
        if (! is_array($ctx) || empty($ctx['user_id']) || empty($ctx['redirect_uri'])) {
            throw new RuntimeException('Sesi login Google sudah kedaluwarsa. Silakan ulangi dari portal.');
        }

        $cfg = $this->config();
        if ($cfg['client_id'] === '' || $cfg['client_secret'] === '') {
            throw new RuntimeException('Konfigurasi Google OAuth tidak lengkap.');
        }

        $res = Http::timeout(config('portal.http_timeout'))
            ->asForm()
            ->post('https://oauth2.googleapis.com/token', [
                'code' => $code,
                'client_id' => $cfg['client_id'],
                'client_secret' => $cfg['client_secret'],
                'redirect_uri' => $ctx['redirect_uri'],
                'grant_type' => 'authorization_code',
            ]);

        if (! $res->successful()) {
            throw new RuntimeException('Gagal menukar kode OAuth Google (HTTP '.$res->status().').');
        }

        $tok = $res->json();
        $accessToken = (string) ($tok['access_token'] ?? '');
        if ($accessToken === '') {
            throw new RuntimeException('Google tidak mengembalikan access token.');
        }

        $info = Http::timeout(config('portal.http_timeout'))
            ->withToken($accessToken)
            ->get('https://www.googleapis.com/oauth2/v2/userinfo');
        $email = $info->successful() ? (string) ($info->json('email') ?? '') : '';

        $userId = (int) $ctx['user_id'];
        $refresh = (string) ($tok['refresh_token'] ?? '');
        $ttl = max(60, (int) ($tok['expires_in'] ?? 3600) - 120);
        Cache::put('portal:google_token:user:'.$userId, $accessToken, $ttl);

        Store::update('google_accounts', function (array $all) use ($userId, $refresh, $email) {
            $old = $all[(string) $userId] ?? [];
            $encRefresh = $refresh !== '' ? Repo::encrypt($refresh) : ($old['refresh_token'] ?? null);
            if (! $encRefresh) {
                throw new RuntimeException('Google tidak memberikan refresh token. Cabut akses aplikasi di akun Google lalu sambungkan ulang.');
            }
            $all[(string) $userId] = [
                'email' => $email !== '' ? $email : ($old['email'] ?? ''),
                'refresh_token' => $encRefresh,
                'connected_at' => now()->toIso8601String(),
            ];

            return [$all, true];
        });

        return ['user_id' => $userId, 'email' => $email];
    }

    public function disconnectUser(int $userId): void
    {
        Cache::forget('portal:google_token:user:'.$userId);
        Store::update('google_accounts', function (array $all) use ($userId) {
            unset($all[(string) $userId]);

            return [$all, true];
        });
    }

    public function tokenForUser(int $userId): string
    {
        $cacheKey = 'portal:google_token:user:'.$userId;
        $cached = Cache::get($cacheKey);
        if (is_string($cached) && $cached !== '') {
            return $cached;
        }

        $acc = Store::read('google_accounts')[(string) $userId] ?? null;
        $refresh = Repo::decrypt($acc['refresh_token'] ?? null);
        if ($refresh === '') {
            throw new RuntimeException('Akun Google belum dihubungkan. Buka menu Spreadsheet Saya untuk menghubungkan Google.');
        }

        $cfg = $this->config();
        if ($cfg['client_id'] === '' || $cfg['client_secret'] === '') {
            throw new RuntimeException('Konfigurasi Google OAuth di portal belum lengkap.');
        }

        $res = Http::timeout(config('portal.http_timeout'))
            ->asForm()
            ->post('https://oauth2.googleapis.com/token', [
                'client_id' => $cfg['client_id'],
                'client_secret' => $cfg['client_secret'],
                'refresh_token' => $refresh,
                'grant_type' => 'refresh_token',
            ]);

        if (! $res->successful()) {
            throw new RuntimeException('Token Google kedaluwarsa atau dicabut. Hubungkan ulang akun Google Anda.');
        }

        $accessToken = (string) ($res->json('access_token') ?? '');
        if ($accessToken === '') {
            throw new RuntimeException('Gagal menyegarkan token Google.');
        }

        $ttl = max(60, (int) ($res->json('expires_in') ?? 3600) - 120);
        Cache::put($cacheKey, $accessToken, $ttl);

        return $accessToken;
    }

    public function tokenForServiceAccount(): string
    {
        $cfg = $this->config();
        $sa = $cfg['service_account'];
        if (! $sa) {
            throw new RuntimeException('Service Account Google belum diatur oleh admin di halaman Sumber data.');
        }

        $cacheKey = 'portal:google_token:sa:'.md5((string) $sa['client_email']);
        $cached = Cache::get($cacheKey);
        if (is_string($cached) && $cached !== '') {
            return $cached;
        }

        $now = time();
        $tokenUri = (string) ($sa['token_uri'] ?? 'https://oauth2.googleapis.com/token');
        $header = self::b64Url(json_encode(['alg' => 'RS256', 'typ' => 'JWT']));
        $claim = self::b64Url(json_encode([
            'iss' => $sa['client_email'],
            'scope' => 'https://www.googleapis.com/auth/spreadsheets',
            'aud' => $tokenUri,
            'iat' => $now,
            'exp' => $now + 3600,
        ]));
        $input = $header.'.'.$claim;

        $sig = '';
        if (! openssl_sign($input, $sig, (string) $sa['private_key'], OPENSSL_ALGO_SHA256)) {
            throw new RuntimeException('Gagal menandatangani token Service Account (periksa private_key JSON).');
        }

        $res = Http::timeout(config('portal.http_timeout'))
            ->asForm()
            ->post($tokenUri, [
                'grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer',
                'assertion' => $input.'.'.self::b64Url($sig),
            ]);

        if (! $res->successful()) {
            throw new RuntimeException('Autentikasi Service Account Google gagal (HTTP '.$res->status().').');
        }

        $accessToken = (string) ($res->json('access_token') ?? '');
        if ($accessToken === '') {
            throw new RuntimeException('Service Account tidak mengembalikan access token.');
        }

        $ttl = max(60, (int) ($res->json('expires_in') ?? 3600) - 120);
        Cache::put($cacheKey, $accessToken, $ttl);

        return $accessToken;
    }

    public static function extractSpreadsheetId(string $url): string
    {
        if (! preg_match('#/spreadsheets/d/([a-zA-Z0-9_-]+)#', $url, $m)) {
            throw new RuntimeException('Link Google Sheets tidak dikenali.');
        }

        return $m[1];
    }

    public static function extractGid(string $url): ?int
    {
        return preg_match('/[#&?]gid=(\d+)/', $url, $g) ? (int) $g[1] : null;
    }

    public function spreadsheetMeta(string $token, string $spreadsheetId): array
    {
        $res = Http::timeout(config('portal.http_timeout'))
            ->withToken($token)
            ->get("https://sheets.googleapis.com/v4/spreadsheets/{$spreadsheetId}", [
                'fields' => 'properties.title,sheets.properties(sheetId,title)',
            ]);

        if ($res->status() === 401) {
            throw new RuntimeException('Sesi akses Google tidak valid atau dicabut.');
        }
        if ($res->status() === 403) {
            throw new RuntimeException('Tidak punya izin membuka Google Sheets ini. Pastikan sheet dibagikan ke akun yang dipakai.');
        }
        if ($res->status() === 404) {
            throw new RuntimeException('Google Sheets tidak ditemukan. Periksa ulang linknya.');
        }
        if (! $res->successful()) {
            throw new RuntimeException('Google Sheets API membalas HTTP '.$res->status().'.');
        }

        $json = $res->json() ?? [];
        $tabs = [];
        foreach ($json['sheets'] ?? [] as $s) {
            $p = $s['properties'] ?? [];
            if (isset($p['title'])) {
                $tabs[] = ['sheetId' => (int) ($p['sheetId'] ?? 0), 'title' => (string) $p['title']];
            }
        }

        return [
            'title' => (string) ($json['properties']['title'] ?? ''),
            'tabs' => $tabs,
        ];
    }

    public function fetchValues(string $token, string $spreadsheetId, ?string $sheetName = null, ?int $gid = null): array
    {
        $meta = $this->spreadsheetMeta($token, $spreadsheetId);
        $tabs = $meta['tabs'];
        if (! $tabs) {
            throw new RuntimeException('Spreadsheet tidak memiliki tab.');
        }

        $chosen = $tabs[0];
        if ($sheetName !== null && trim($sheetName) !== '') {
            $want = mb_strtolower(trim($sheetName));
            $found = null;
            foreach ($tabs as $t) {
                if (mb_strtolower(trim($t['title'])) === $want) {
                    $found = $t;
                    break;
                }
            }
            if (! $found) {
                $avail = implode(', ', array_column($tabs, 'title'));
                throw new RuntimeException("Tab \"{$sheetName}\" tidak ditemukan. Tab tersedia: {$avail}");
            }
            $chosen = $found;
        } elseif ($gid !== null) {
            foreach ($tabs as $t) {
                if ($t['sheetId'] === $gid) {
                    $chosen = $t;
                    break;
                }
            }
        }

        $range = self::quoteSheetName($chosen['title']);
        $res = Http::timeout(config('portal.http_timeout'))
            ->withToken($token)
            ->get("https://sheets.googleapis.com/v4/spreadsheets/{$spreadsheetId}/values/".rawurlencode($range), [
                'valueRenderOption' => 'FORMATTED_VALUE',
            ]);

        if (! $res->successful()) {
            throw new RuntimeException('Gagal membaca isi tab "'.$chosen['title'].'" (HTTP '.$res->status().').');
        }

        return [
            'title' => $meta['title'],
            'tab' => $chosen['title'],
            'tabs' => $tabs,
            'values' => $res->json('values') ?? [],
        ];
    }

    public function updateCell(string $token, string $spreadsheetId, string $tabTitle, int $rowNumber1Based, int $colIndex0Based, string $value): void
    {
        if ($rowNumber1Based < 1 || $colIndex0Based < 0) {
            throw new RuntimeException('Posisi sel tidak valid.');
        }
        $range = self::quoteSheetName($tabTitle).'!'.self::colLetters($colIndex0Based).$rowNumber1Based;
        $res = Http::timeout(config('portal.http_timeout'))
            ->withToken($token)
            ->put("https://sheets.googleapis.com/v4/spreadsheets/{$spreadsheetId}/values/".rawurlencode($range).'?valueInputOption=USER_ENTERED', [
                'range' => $range,
                'majorDimension' => 'ROWS',
                'values' => [[$value]],
            ]);

        if ($res->status() === 403) {
            throw new RuntimeException('Izin hanya-baca di Google Sheets ini. Beri akses Editor untuk mengubah isi sel.');
        }
        if (! $res->successful()) {
            throw new RuntimeException('Gagal menyimpan perubahan ke Google Sheets (HTTP '.$res->status().').');
        }
    }

    public static function colLetters(int $index): string
    {
        $n = $index + 1;
        $out = '';
        while ($n > 0) {
            $rem = ($n - 1) % 26;
            $out = chr(65 + $rem).$out;
            $n = intdiv($n - 1, 26);
        }

        return $out;
    }

    private static function quoteSheetName(string $name): string
    {
        return "'".str_replace("'", "''", $name)."'";
    }

    private static function b64Url(string $data): string
    {
        return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
    }
}
