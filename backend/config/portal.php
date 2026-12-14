<?php

// Nama variabel .env: PRESENSI_URL / PRESENSI_TOKEN (dipakai branch gabby). Nama lama dari branch stya
// (PRESENSI_API_URL / PRESENSI_PORTAL_TOKEN) tetap dibaca supaya .env yang sudah ada tidak perlu diubah.
$src = fn (string $app) => [
    'url' => rtrim((string) (env("{$app}_URL") ?: env("{$app}_API_URL", '')), '/'),
    'token' => (string) (env("{$app}_TOKEN") ?: env("{$app}_PORTAL_TOKEN", '')),
    'env' => "{$app}_URL, {$app}_TOKEN",
];

return [
    'cache_ttl' => (int) env('PORTAL_SUMMARY_CACHE_SECONDS', 300),
    'stale_ttl' => (int) env('PORTAL_SUMMARY_STALE_SECONDS', 60 * 60 * 24 * 30),
    'http_timeout' => (int) env('PORTAL_HTTP_TIMEOUT', 10),
    'token_days' => (int) env('PORTAL_TOKEN_DAYS', 7),

    // Sumber bawaan: dipasang dari kode, alamat dan token dari .env. Tidak bisa diubah lewat tampilan.
    // Tanpa URL atau token: memakai data contoh (resources/portal/samples).
    'builtin' => [
        'presensi' => ['name' => 'E-Presensi', 'note' => 'Express + MySQL, VPS (PM2)', 'pack' => 'deploy/presensi-portal-endpoint', 'periods' => []] + $src('PRESENSI'),
        'marketing' => ['name' => 'Sistem Marketing', 'note' => 'Laravel, cPanel', 'pack' => 'deploy/marketing-portal-endpoint', 'periods' => ['semua', 'tahun', 'bulan']] + $src('MARKETING'),
        'quotation' => ['name' => 'Quotation', 'note' => 'Laravel, cPanel', 'pack' => 'deploy/quotation-portal-endpoint', 'periods' => []] + $src('QUOTATION'),
    ],

    // Divisi dan akses awal. Sesudah admin menyimpan di halaman Pengguna & akses, nilainya ada di tabel portal_settings.
    'defaults' => [
        'divisions' => ['HRD GA', 'Finance', 'Operasional'],
        'access' => ['presensi' => ['HRD GA'], 'marketing' => ['Finance'], 'quotation' => ['Finance']],
    ],

    // Jenis sumber data. "skmi" = endpoint ringkasan aplikasi perusahaan (kontrak docs/kontrak-endpoint.md).
    'source_types' => [
        'skmi' => 'Aplikasi SKMI (endpoint ringkasan)',
        'json_api' => 'API web (JSON)',
        'google_sheet' => 'Google Sheets',
        'csv_url' => 'CSV dari URL',
    ],
];
