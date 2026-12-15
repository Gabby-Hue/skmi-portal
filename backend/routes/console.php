<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Vault token tim (scripts/env-vault.mjs). Rahasia lewat stdin/stdout, tidak pernah lewat argumen.
Artisan::command('portal:vault-export', function () {
    $out = [];
    foreach (\App\Support\Repo::sources() as $s) {
        if (($s['type'] ?? '') === 'skmi' && ! empty($s['url']) && ! empty($s['token'])) {
            $out[$s['id']] = ['url' => $s['url'], 'token' => \App\Support\Repo::decrypt($s['token'])];
        }
    }
    $this->line(json_encode($out, JSON_UNESCAPED_SLASHES));
})->purpose('Cetak URL + token sumber SKMI (untuk env:lock)');

Artisan::command('portal:vault-import', function () {
    $in = json_decode(stream_get_contents(STDIN), true);
    if (! is_array($in)) { $this->error('Isi vault tidak valid.'); return 1; }
    $presets = array_keys(config('portal.presets'));
    \App\Support\Store::update('sources', function (array $sources) use ($in, $presets) {
        $n = 0;
        foreach ($in as $id => $v) {
            if (! in_array($id, $presets, true) || empty($v['url']) || empty($v['token'])) continue;
            $data = ['url' => $v['url'], 'token' => \App\Support\Repo::encrypt($v['token'])];
            $i = array_search($id, array_column($sources, 'id'), true);
            if ($i === false) $sources[] = ['id' => $id] + $data; else $sources[$i] = array_merge($sources[$i], $data);
            $n++;
        }
        return [$sources, $n];
    });
    $this->info('Sumber tersambung dari vault: '.implode(', ', array_keys($in)));
})->purpose('Isi URL + token sumber bawaan dari stdin (untuk env:unlock)');
