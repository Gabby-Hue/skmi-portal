<?php

return [
    'cache_ttl' => (int) env('PORTAL_SUMMARY_CACHE_SECONDS', 300),
    'stale_ttl' => (int) env('PORTAL_SUMMARY_STALE_SECONDS', 60 * 60 * 24 * 30),
    'http_timeout' => (int) env('PORTAL_HTTP_TIMEOUT', 10),
    'token_days' => (int) env('PORTAL_TOKEN_DAYS', 7),

    // Aplikasi perusahaan yang selalu ada di halaman Sumber data (metriknya sudah dikenal frontend).
    // Alamat dan token diisi admin lewat tampilan (disimpan terenkripsi di portal_settings), bukan di .env.
    // Selama alamatnya kosong, kartu memakai data contoh (resources/portal/samples).
    'presets' => [
        'presensi' => ['name' => 'E-Presensi', 'note' => 'Express + MySQL, VPS (PM2)', 'pack' => 'deploy/presensi-portal-endpoint', 'periods' => []],
        'marketing' => ['name' => 'Sistem Marketing', 'note' => 'Laravel, cPanel', 'pack' => 'deploy/marketing-portal-endpoint', 'periods' => ['semua', 'tahun', 'bulan']],
        'quotation' => ['name' => 'Quotation', 'note' => 'Laravel, cPanel', 'pack' => 'deploy/quotation-portal-endpoint', 'periods' => []],
    ],

    // Tolak alamat lokal/jaringan internal (localhost, 127.x, 10.x, 192.168.x, ...) supaya backend tidak bisa
    // dipakai membuka layanan di dalam server. Nyalakan hanya di laptop untuk menguji dengan server tiruan.
    'allow_private_urls' => (bool) env('PORTAL_ALLOW_PRIVATE_URLS', false),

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
        'csv_inline' => 'CSV / Tabel tempel',
    ],
];
