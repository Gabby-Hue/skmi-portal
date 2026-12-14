<?php

return [
    'storage_dir' => 'portal',
    'token_days' => (int) env('PORTAL_TOKEN_DAYS', 7),
    'http_timeout' => (int) env('PORTAL_HTTP_TIMEOUT', 15),
    'frontend_origins' => array_filter(array_map('trim', explode(',', (string) env('PORTAL_FRONTEND_ORIGINS', 'http://localhost:5181')))),

    // Sumber bawaan: dipasang dari kode, alamat dan token dari .env (nama variabel sama dengan
    // frontend/.env.example di branch gabby). Tidak bisa diubah lewat tampilan; tanpa URL/token memakai data contoh.
    'builtin' => [
        'presensi' => ['name' => 'E-Presensi', 'url' => env('PRESENSI_URL'), 'token' => env('PRESENSI_TOKEN'), 'env' => 'PRESENSI_URL, PRESENSI_TOKEN', 'note' => 'Express + MySQL, VPS (PM2)', 'pack' => 'deploy/presensi-portal-endpoint', 'periods' => []],
        'marketing' => ['name' => 'Sistem Marketing', 'url' => env('MARKETING_URL'), 'token' => env('MARKETING_TOKEN'), 'env' => 'MARKETING_URL, MARKETING_TOKEN', 'note' => 'Laravel, cPanel', 'pack' => 'deploy/marketing-portal-endpoint', 'periods' => ['semua', 'tahun', 'bulan']],
        'quotation' => ['name' => 'Quotation', 'url' => env('QUOTATION_URL'), 'token' => env('QUOTATION_TOKEN'), 'env' => 'QUOTATION_URL, QUOTATION_TOKEN', 'note' => 'Laravel, cPanel', 'pack' => 'deploy/quotation-portal-endpoint', 'periods' => []],
    ],

    // Jenis sumber data. "skmi" = endpoint ringkasan aplikasi perusahaan (kontrak docs/kontrak-endpoint.md).
    'source_types' => [
        'skmi' => 'Aplikasi SKMI (endpoint ringkasan)',
        'json_api' => 'API web (JSON)',
        'google_sheet' => 'Google Sheets',
        'csv_url' => 'CSV dari URL',
    ],
];
