<?php

namespace App\Support;

use RuntimeException;

/**
 * Penyimpanan sederhana berbasis file JSON (pengganti database).
 * Setiap "tabel" adalah satu file: storage/app/portal/{nama}.json.
 * Penulisan memakai flock supaya dua permintaan bersamaan tidak saling menimpa.
 */
class JsonStore
{
    public static function path(string $name): string
    {
        if (! preg_match('/^[a-z0-9_-]+$/', $name)) {
            throw new RuntimeException("Nama penyimpanan tidak valid: {$name}");
        }

        return storage_path('app/'.config('portal.storage_dir').'/'.$name.'.json');
    }

    public static function read(string $name): array
    {
        $path = self::path($name);

        if (! is_file($path)) {
            $data = DefaultData::get($name);
            self::write($name, $data);

            return $data;
        }

        $raw = file_get_contents($path);
        $data = json_decode($raw === false ? '' : $raw, true);

        return is_array($data) ? $data : [];
    }

    public static function write(string $name, array $data): void
    {
        $path = self::path($name);
        self::ensureDir(dirname($path));
        file_put_contents($path, self::encode($data), LOCK_EX);
    }

    /**
     * Baca-ubah-tulis secara atomik. $fn menerima data lama dan
     * mengembalikan [dataBaru, hasil]; hasil dikembalikan ke pemanggil.
     */
    public static function update(string $name, callable $fn): mixed
    {
        self::read($name); // pastikan file ada (dengan data awal)
        $path = self::path($name);

        $fp = fopen($path, 'c+');
        if ($fp === false) {
            throw new RuntimeException("Tidak bisa membuka {$path}");
        }

        try {
            flock($fp, LOCK_EX);
            $raw = stream_get_contents($fp);
            $data = json_decode($raw === false ? '' : $raw, true);
            [$newData, $result] = $fn(is_array($data) ? $data : []);

            ftruncate($fp, 0);
            rewind($fp);
            fwrite($fp, self::encode($newData));
            fflush($fp);

            return $result;
        } finally {
            flock($fp, LOCK_UN);
            fclose($fp);
        }
    }

    private static function encode(array $data): string
    {
        return json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }

    private static function ensureDir(string $dir): void
    {
        if (! is_dir($dir)) {
            mkdir($dir, 0775, true);
        }
    }
}
