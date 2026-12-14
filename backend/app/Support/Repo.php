<?php

namespace App\Support;

use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Str;
use Throwable;

class Repo
{
    public static function users(): array { return JsonStore::read('users'); }
    /** Sumber bawaan (dari config/.env) lalu sumber tambahan (dari halaman Sumber data). */
    public static function sources(): array
    {
        $builtin = [];
        foreach (config('portal.builtin') as $id => $b) {
            $base = rtrim((string) ($b['url'] ?? ''), '/');
            $token = (string) ($b['token'] ?? '');
            $builtin[] = [
                'id' => $id, 'name' => $b['name'], 'type' => 'skmi', 'builtin' => true, 'enabled' => true,
                // Tanpa URL atau token: data contoh.
                'url' => $base !== '' && $token !== '' ? $base.'/api/portal/summary' : '',
                'token_plain' => $token, 'headers' => [], 'data_path' => null, 'refresh_minutes' => 5,
                'note' => $b['note'], 'pack' => $b['pack'], 'env' => $b['env'], 'periods' => $b['periods'],
            ];
        }
        $ids = array_column($builtin, 'id');
        $extra = array_values(array_filter(JsonStore::read('sources'), fn ($s) => ! in_array($s['id'], $ids, true)));

        return array_merge($builtin, $extra);
    }

    public static function storedSources(): array { return JsonStore::read('sources'); }
    public static function settings(): array { return JsonStore::read('settings') + ['divisions' => [], 'access' => []]; }

    public static function findUser(string $id): ?array
    {
        foreach (self::users() as $u) if ($u['id'] === $id) return $u;
        return null;
    }

    public static function findUserByUsername(string $username): ?array
    {
        foreach (self::users() as $u) if (strcasecmp($u['username'], $username) === 0) return $u;
        return null;
    }

    public static function findSource(string $id): ?array
    {
        foreach (self::sources() as $s) if ($s['id'] === $id) return $s;
        return null;
    }

    public static function publicUser(array $u): array
    {
        return ['id' => $u['id'], 'name' => $u['name'], 'username' => $u['username'], 'division' => $u['division'], 'admin' => (bool) ($u['admin'] ?? false)];
    }

    /** Aturan akses: admin melihat semua; selain itu divisi harus dicentang untuk sumber itu. */
    public static function canSee(array $user, array $source): bool
    {
        if (! ($source['enabled'] ?? true)) return (bool) ($user['admin'] ?? false);
        if ($user['admin'] ?? false) return true;
        return in_array($user['division'], self::settings()['access'][$source['id']] ?? [], true);
    }

    /** "summary" untuk endpoint ringkasan SKMI, "rows" untuk tabel (sheet, CSV, API). */
    public static function kind(array $s): string
    {
        return ($s['type'] ?? '') === 'skmi' ? 'summary' : 'rows';
    }

    /** Sumber tanpa rahasia: token dan nilai header tidak pernah dikirim ke browser. */
    public static function publicSource(array $s, bool $admin): array
    {
        $out = [
            'id' => $s['id'], 'name' => $s['name'], 'type' => $s['type'], 'kind' => self::kind($s),
            'enabled' => (bool) ($s['enabled'] ?? true), 'builtin' => (bool) ($s['builtin'] ?? false),
            'periods' => $s['periods'] ?? [],
        ];
        if (! $admin) return $out;

        return $out + [
            'url' => $s['url'] ?? '',
            'has_token' => ! empty($s['token']) || ! empty($s['token_plain']),
            'env' => $s['env'] ?? null,
            'headers' => array_map(fn ($h) => ['name' => $h['name'], 'has_value' => ($h['value'] ?? '') !== ''], $s['headers'] ?? []),
            'data_path' => $s['data_path'] ?? null,
            'refresh_minutes' => (int) ($s['refresh_minutes'] ?? 5),
            'note' => $s['note'] ?? null,
            'pack' => $s['pack'] ?? null,
            'access' => self::settings()['access'][$s['id']] ?? [],
        ];
    }

    public static function encrypt(?string $v): ?string { return $v === null || $v === '' ? null : Crypt::encryptString($v); }

    public static function decrypt(?string $v): string
    {
        if (! $v) return '';
        try { return Crypt::decryptString($v); } catch (Throwable) { return ''; }
    }

    public static function newId(string $prefix): string { return $prefix.'_'.Str::lower(Str::random(8)); }
}
