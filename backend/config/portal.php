<?php

return [
    'cache_ttl' => (int) env('PORTAL_SUMMARY_CACHE_SECONDS', 300),
    'stale_ttl' => (int) env('PORTAL_SUMMARY_STALE_SECONDS', 60 * 60 * 24 * 30),

    'sources' => [
        'presensi' => [
            'label' => 'E-Presensi',
            'url' => rtrim((string) env('PRESENSI_API_URL', ''), '/'),
            'token' => (string) env('PRESENSI_PORTAL_TOKEN', ''),
            'divisions' => ['HRD GA'],
            'supports_periode' => false,
        ],
        'marketing' => [
            'label' => 'Sistem Marketing',
            'url' => rtrim((string) env('MARKETING_API_URL', ''), '/'),
            'token' => (string) env('MARKETING_PORTAL_TOKEN', ''),
            'divisions' => ['Finance'],
            'supports_periode' => true,
        ],
        'quotation' => [
            'label' => 'Quotation',
            'url' => rtrim((string) env('QUOTATION_API_URL', ''), '/'),
            'token' => (string) env('QUOTATION_PORTAL_TOKEN', ''),
            'divisions' => ['Finance'],
            'supports_periode' => false,
        ],
    ],
];
