<?php

namespace App\Support;

use Illuminate\Support\Facades\Hash;

/** Isi awal saat file penyimpanan belum ada. Akun demo sama dengan prototipe frontend. */
class DefaultData
{
    public static function get(string $name): array
    {
        return match ($name) {
            'users' => self::users(),
            'sources' => self::sources(),
            'settings' => [
                'divisions' => ['HRD GA', 'Finance', 'Operasional', 'Marketing'],
                'access' => ['presensi' => ['HRD GA'], 'marketing' => ['Finance'], 'quotation' => ['Finance']],
            ],
            default => [],
        };
    }

    private static function users(): array
    {
        $u = fn ($id, $name, $username, $division, $admin = false) => [
            'id' => $id, 'name' => $name, 'username' => $username,
            'password' => Hash::make($username), 'division' => $division, 'admin' => $admin,
        ];

        // Id sama dengan prototipe supaya susunan menu di browser tetap terpakai.
        return [
            $u('u1', 'Admin', 'admin', 'Semua divisi', true),
            $u('u2', 'Rina', 'hrd', 'HRD GA'),
            $u('u3', 'Budi', 'finance', 'Finance'),
            $u('u5', 'Dewi', 'finance2', 'Finance'),
            $u('u6', 'Agus', 'finance3', 'Finance'),
            $u('u4', 'Sari', 'ops', 'Operasional'),
        ];
    }

    /** Sumber tambahan dari halaman Sumber data; sumber bawaan ada di config/portal.php. */
    private static function sources(): array
    {
        return [];
    }
}
