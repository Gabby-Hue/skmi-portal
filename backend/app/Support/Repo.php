<?php

namespace App\Support;

use App\Models\User;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Str;
use Throwable;

class Repo
{
    /** Sumber bawaan (E-Presensi, Marketing, Quotation) lalu sumber tambahan. Semuanya diatur dari halaman Sumber data. */
    public static function sources(): array
    {
        $stored = [];
        foreach (Store::read('sources') as $s) $stored[$s['id']] = $s;

        $out = [];
        foreach (config('portal.presets') as $id => $p) {
            $s = ($stored[$id] ?? []) + [
                'id' => $id, 'name' => $p['name'], 'url' => '', 'web_url' => '', 'token' => null, 'headers' => [],
                'data_path' => null, 'refresh_minutes' => 5, 'enabled' => true,
            ];
            // Jenis tetap endpoint ringkasan SKMI; keterangan dan periode dari preset.
            $out[] = ['type' => 'skmi', 'builtin' => true, 'note' => $p['note'], 'pack' => $p['pack'], 'periods' => $p['periods']] + $s;
            unset($stored[$id]);
        }

        return array_merge($out, array_values($stored));
    }

    public static function settings(): array
    {
        return Store::read('settings') + [
            'divisions' => [],
            'access' => [],
            'user_shared_menus' => [],
            'user_shared_submenus' => [],
            'user_admin_menus' => [],
            'user_admin_submenus' => [],
            'user_hidden_menus' => [],
        ];
    }

    /** Hanya sumber global (untuk halaman Sumber data admin). */
    public static function globalSources(): array
    {
        return array_values(array_filter(self::sources(), fn ($s) => empty($s['owner_id'])));
    }

    /** Sumber pribadi milik satu akun. */
    public static function personalSources(int $userId): array
    {
        return array_values(array_filter(self::sources(), fn ($s) => (int) ($s['owner_id'] ?? 0) === $userId));
    }

    public static function findSource(string $id): ?array
    {
        foreach (self::sources() as $s) if ($s['id'] === $id) return $s;
        return null;
    }

    /** Aturan akses: sumber pribadi hanya untuk pemiliknya; sumber global mengikuti admin/divisi. */
    public static function canSee(User $user, array $source): bool
    {
        if (! empty($source['owner_id'])) {
            return (int) $source['owner_id'] === (int) $user->id;
        }
        if ($user->is_admin) return true;
        if (! ($source['enabled'] ?? true)) return false;
        return in_array($user->division, self::settings()['access'][$source['id']] ?? [], true);
    }

    /** "summary" untuk endpoint ringkasan SKMI, "rows" untuk tabel (sheet, CSV, API). */
    public static function kind(array $s): string
    {
        return ($s['type'] ?? '') === 'skmi' ? 'summary' : 'rows';
    }

    /** Sumber tanpa rahasia: token dan nilai header tidak pernah dikirim ke browser. */
    public static function publicSource(array $s, bool $admin): array
    {
        $authMode = (string) ($s['auth_mode'] ?? 'public');
        $editable = ($s['type'] ?? '') === 'google_sheet'
            && in_array($authMode, ['oauth', 'service_account'], true)
            && ! empty($s['allow_edit']);

        $out = [
            'id' => $s['id'], 'name' => $s['name'], 'type' => $s['type'], 'kind' => self::kind($s),
            'enabled' => (bool) ($s['enabled'] ?? true), 'builtin' => (bool) ($s['builtin'] ?? false),
            'owner_id' => ! empty($s['owner_id']) ? (int) $s['owner_id'] : null,
            'auth_mode' => $authMode,
            'editable' => $editable,
            'periods' => $s['periods'] ?? [],
            'web_url' => ($s['web_url'] ?? '') !== '' ? $s['web_url'] : (($s['type'] ?? '') === 'google_sheet' ? ($s['url'] ?? '') : ''),
        ];
        if (! $admin) return $out;

        return $out + [
            'url' => $s['url'] ?? '',
            'sheet_name' => $s['sheet_name'] ?? '',
            'header_row' => max(1, (int) ($s['header_row'] ?? 1)),
            'allow_edit' => ! empty($s['allow_edit']),
            'csv_text' => $s['csv_text'] ?? '',
            'has_token' => ! empty($s['token']),
            'headers' => array_map(fn ($h) => ['name' => $h['name'], 'has_value' => ($h['value'] ?? '') !== ''], $s['headers'] ?? []),
            'data_path' => $s['data_path'] ?? null,
            'refresh_minutes' => (int) ($s['refresh_minutes'] ?? 5),
            'note' => $s['note'] ?? null,
            'pack' => $s['pack'] ?? null,
            'access' => self::settings()['access'][$s['id']] ?? [],
            'status' => \App\Services\SourceFetcher::status($s['id']),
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
