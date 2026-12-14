<?php

namespace App\Support;

use Illuminate\Support\Facades\DB;

/**
 * Pengaturan portal di tabel portal_settings (satu baris JSON per kunci).
 * update() mengunci barisnya dalam transaksi supaya dua admin yang menyimpan bersamaan tidak saling menimpa.
 */
class Store
{
    public static function read(string $key): array
    {
        $row = DB::table('portal_settings')->where('key', $key)->value('value');

        return $row === null ? self::defaults($key) : (json_decode($row, true) ?: self::defaults($key));
    }

    /** $fn menerima isi lama dan mengembalikan [isi baru, hasil]. */
    public static function update(string $key, callable $fn): mixed
    {
        return DB::transaction(function () use ($key, $fn) {
            $row = DB::table('portal_settings')->where('key', $key)->lockForUpdate()->value('value');
            $old = $row === null ? self::defaults($key) : (json_decode($row, true) ?: self::defaults($key));
            [$new, $result] = $fn($old);
            DB::table('portal_settings')->updateOrInsert(
                ['key' => $key],
                ['value' => json_encode($new, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), 'updated_at' => now(), 'created_at' => now()],
            );

            return $result;
        });
    }

    private static function defaults(string $key): array
    {
        return match ($key) {
            'settings' => config('portal.defaults'),
            default => [],
        };
    }
}
