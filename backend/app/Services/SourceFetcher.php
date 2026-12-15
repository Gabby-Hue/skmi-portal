<?php

namespace App\Services;

use App\Support\Repo;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use RuntimeException;
use Throwable;

/**
 * Mengambil data sebuah sumber lalu menyimpannya di cache sesuai interval sumber itu.
 * - skmi: endpoint ringkasan aplikasi SKMI (header X-Portal-Token), hasil berupa objek ringkasan.
 *   Selama alamat belum diisi, sumber bawaan memakai data contoh (ditandai sample).
 * - google_sheet / csv_url / json_api: hasil berupa tabel (columns + rows).
 * Kalau sumber sedang gagal, data terakhir yang berhasil tetap dipakai (ditandai stale).
 *
 * Hasil: ['kind' => summary|rows, 'data' => ?array, 'columns' => [...], 'rows' => [...],
 *         'sample' => bool, 'fetched_at' => ISO8601, 'stale' => bool, 'error' => ?string]
 */
class SourceFetcher
{
    public function rows(array $source, bool $force = false, ?string $periode = null): array
    {
        $source['periode'] = $periode;
        $key = $this->cacheKey($source).($periode ? ':'.$periode : '');
        // Data terakhir yang berhasil hanya berlaku untuk alamat yang sama (ganti alamat = mulai dari nol).
        $lastGoodKey = 'portal:src:last:'.$source['id'].':'.md5((string) ($source['url'] ?? '')).($periode ? ':'.$periode : '');

        if ($force) {
            Cache::forget($key);
        }

        $cached = Cache::get($key);
        if (is_array($cached)) {
            return $cached;
        }

        try {
            $result = $this->fetch($source);
        } catch (Throwable $e) {
            self::setStatus($source['id'], false, $e->getMessage());
            $last = Cache::get($lastGoodKey);
            if (is_array($last)) {
                return ['stale' => true, 'error' => $e->getMessage()] + $last;
            }
            throw new RuntimeException('Gagal mengambil data "'.$source['name'].'": '.$e->getMessage(), 0, $e);
        }

        $ttl = max(1, (int) ($source['refresh_minutes'] ?? 15)) * 60;
        Cache::put($key, $result, $ttl);
        // Data contoh bukan "data terakhir yang berhasil" dan bukan tanda tersambung.
        if (! ($result['sample'] ?? false)) {
            Cache::forever($lastGoodKey, $result);
            self::setStatus($source['id'], true);
        }

        return $result;
    }

    /** Hasil pengambilan terakhir dari sumber asli, untuk label status di halaman Sumber data. */
    public static function status(string $id): ?array
    {
        return Cache::get('portal:src:status:'.$id);
    }

    private static function setStatus(string $id, bool $ok, ?string $error = null): void
    {
        Cache::forever('portal:src:status:'.$id, ['ok' => $ok, 'error' => $error, 'at' => now()->toIso8601String()]);
    }

    public static function clearStatus(string $id): void
    {
        Cache::forget('portal:src:status:'.$id);
    }

    public function forget(array $source): void
    {
        Cache::forget($this->cacheKey($source));
    }

    /** Ambil langsung tanpa cache (untuk tombol "Tes koneksi"). */
    public function fetch(array $source): array
    {
        try {
            return $this->fetchRaw($source);
        } catch (\Illuminate\Http\Client\ConnectionException $e) {
            throw new RuntimeException(self::connectionMessage($e->getMessage(), (string) ($source['url'] ?? '')), 0, $e);
        }
    }

    /** Pesan cURL diterjemahkan supaya admin tahu apa yang harus dibereskan. */
    private static function connectionMessage(string $msg, string $url): string
    {
        $host = (string) parse_url($url, PHP_URL_HOST);

        return match (true) {
            str_contains($msg, 'cURL error 6') => "Alamat {$host} tidak ditemukan di internet. DNS subdomain ini belum diatur, atau alamatnya salah ketik.",
            str_contains($msg, 'cURL error 28') => "Server {$host} tidak menjawab (waktu habis). Cek apakah aplikasinya sedang jalan.",
            str_contains($msg, 'cURL error 7') => "Tidak bisa terhubung ke {$host}. Server mati atau port ditutup.",
            str_contains($msg, 'cURL error 60'), str_contains($msg, 'cURL error 35') => "Sertifikat HTTPS {$host} bermasalah. Pasang ulang SSL di hosting.",
            default => 'Tidak bisa terhubung: '.$msg,
        };
    }

    private function fetchRaw(array $source): array
    {
        if (($source['type'] ?? '') === 'skmi') {
            $sample = trim((string) ($source['url'] ?? '')) === '';
            if ($sample && ! ($source['builtin'] ?? false)) {
                throw new RuntimeException('Alamat endpoint belum diisi');
            }
            $data = $sample ? $this->fromSample($source['id']) : $this->fromSkmi($source);

            return [
                'kind' => 'summary', 'data' => $data, 'columns' => [], 'rows' => [], 'sample' => $sample,
                'fetched_at' => now()->toIso8601String(), 'stale' => false, 'error' => null,
            ];
        }

        $rows = match ($source['type'] ?? '') {
            'google_sheet' => $this->fromCsv($this->googleSheetCsvUrl((string) $source['url'])),
            'csv_url' => $this->fromCsv((string) $source['url']),
            'json_api' => $this->fromJsonApi($source),
            default => throw new RuntimeException('Jenis sumber tidak dikenal'),
        };

        return [
            'kind' => 'rows',
            'data' => null,
            'sample' => false,
            'columns' => $this->columnsOf($rows),
            'rows' => $rows,
            'fetched_at' => now()->toIso8601String(),
            'stale' => false,
            'error' => null,
        ];
    }

    private function cacheKey(array $source): string
    {
        // Konfigurasi ikut di-hash supaya mengubah URL langsung memakai data baru.
        $sig = md5(json_encode([$source['type'] ?? null, $source['url'] ?? null, $source['token'] ?? null, $source['data_path'] ?? null, $source['headers'] ?? []]));

        return 'portal:src:'.$source['id'].':'.$sig;
    }

    private function fromSample(string $name): array
    {
        $path = resource_path("portal/samples/{$name}.json");
        if (! preg_match('/^[a-z0-9_-]+$/', $name) || ! is_file($path)) {
            throw new RuntimeException('Alamat endpoint belum diisi');
        }

        return json_decode(file_get_contents($path), true) ?? [];
    }

    /** Endpoint ringkasan aplikasi SKMI: GET + X-Portal-Token, balasan objek JSON (lihat docs/kontrak-endpoint.md). */
    private function fromSkmi(array $source): array
    {
        $url = self::summaryUrl((string) $source['url']);
        $this->assertHttpUrl($url);
        $token = Repo::decrypt($source['token'] ?? null);
        if ($token === '') {
            throw new RuntimeException('Token portal belum diisi');
        }

        $query = ! empty($source['periode']) ? ['periode' => $source['periode']] : [];
        $res = Http::timeout(config('portal.http_timeout'))->acceptJson()->withHeaders(['X-Portal-Token' => $token])->get($url, $query);
        if ($res->status() === 401) {
            throw new RuntimeException('Token ditolak (401). Samakan dengan PORTAL_TOKEN di aplikasi sumber.');
        }
        if ($res->status() === 404) {
            throw new RuntimeException('Server bisa dihubungi, tapi endpoint /api/portal/summary belum dipasang di aplikasi ini (HTTP 404). Pasang paket di folder deploy/ aplikasi itu.');
        }
        if (! $res->successful()) {
            throw new RuntimeException('Server membalas HTTP '.$res->status());
        }
        $json = $res->json();
        if (! is_array($json) || array_is_list($json) || empty($json['updated_at'])) {
            throw new RuntimeException('Balasan bukan ringkasan yang dikenali (tidak ada updated_at)');
        }

        return $json;
    }

    /**
     * Terima link Google Sheets biasa (".../spreadsheets/d/{ID}/edit#gid=123")
     * atau link "Publikasikan ke web" (output=csv). Sheet harus dibagikan
     * "Siapa saja yang memiliki link" atau dipublikasikan.
     */
    public function googleSheetCsvUrl(string $url): string
    {
        if (str_contains($url, 'output=csv') || str_contains($url, 'format=csv')) {
            return $url;
        }
        if (! preg_match('#/spreadsheets/d/([a-zA-Z0-9_-]+)#', $url, $m)) {
            throw new RuntimeException('Link Google Sheets tidak dikenali');
        }
        $gid = preg_match('/[#&?]gid=(\d+)/', $url, $g) ? $g[1] : '0';

        return "https://docs.google.com/spreadsheets/d/{$m[1]}/export?format=csv&gid={$gid}";
    }

    private function fromCsv(string $url): array
    {
        $this->assertHttpUrl($url);
        $res = Http::timeout(config('portal.http_timeout'))->get($url);
        if (! $res->successful()) {
            throw new RuntimeException('Server membalas HTTP '.$res->status());
        }
        $body = $res->body();
        if (stripos(ltrim($body), '<!doctype html') === 0 || stripos(ltrim($body), '<html') === 0) {
            throw new RuntimeException('Yang didapat halaman HTML, bukan CSV. Pastikan file dibagikan "Siapa saja yang memiliki link".');
        }

        return $this->parseCsv($body);
    }

    public function parseCsv(string $body): array
    {
        $body = preg_replace('/^\xEF\xBB\xBF/', '', $body); // buang BOM
        $fp = fopen('php://temp', 'r+');
        fwrite($fp, $body);
        rewind($fp);

        $first = fgets($fp);
        $delimiter = substr_count((string) $first, ';') > substr_count((string) $first, ',') ? ';' : ',';
        rewind($fp);

        $header = null;
        $rows = [];
        while (($cells = fgetcsv($fp, 0, $delimiter, '"', '')) !== false) {
            if ($cells === [null]) {
                continue; // baris kosong
            }
            if ($header === null) {
                $header = $this->uniqueHeaders($cells);
                continue;
            }
            $row = [];
            foreach ($header as $i => $col) {
                $row[$col] = isset($cells[$i]) ? trim((string) $cells[$i]) : '';
            }
            if (implode('', $row) !== '') {
                $rows[] = $row;
            }
        }
        fclose($fp);

        return $rows;
    }

    private function fromJsonApi(array $source): array
    {
        $url = (string) $source['url'];
        $this->assertHttpUrl($url);

        $headers = [];
        foreach (($source['headers'] ?? []) as $h) {
            if (! empty($h['name'])) {
                $headers[$h['name']] = Repo::decrypt($h['value'] ?? null);
            }
        }

        $res = Http::timeout(config('portal.http_timeout'))
            ->acceptJson()
            ->withHeaders($headers)
            ->get($url);

        if (! $res->successful()) {
            throw new RuntimeException('Server membalas HTTP '.$res->status());
        }

        $json = $res->json();
        if (! empty($source['data_path'])) {
            $json = data_get($json, $source['data_path']);
        } elseif (is_array($json) && isset($json['data']) && is_array($json['data']) && array_is_list($json['data'])) {
            $json = $json['data']; // pola umum Laravel: { data: [...] }
        }

        if (! is_array($json) || ! array_is_list($json)) {
            throw new RuntimeException('Respons bukan daftar data. Isi "Lokasi data" (contoh: data.items).');
        }

        return $this->normalizeRows($json);
    }

    /** Hanya ambil nilai sederhana; objek bertingkat diratakan jadi "induk.anak". */
    private function normalizeRows(array $items): array
    {
        $rows = [];
        foreach ($items as $item) {
            if (! is_array($item)) {
                continue;
            }
            $rows[] = $this->flatten($item);
        }

        return $rows;
    }

    private function flatten(array $item, string $prefix = ''): array
    {
        $out = [];
        foreach ($item as $k => $v) {
            $key = $prefix.$k;
            if (is_array($v)) {
                if (array_is_list($v)) {
                    $out[$key] = implode(', ', array_filter($v, 'is_scalar'));
                } else {
                    $out += $this->flatten($v, $key.'.');
                }
            } else {
                $out[$key] = $v;
            }
        }

        return $out;
    }

    private function columnsOf(array $rows): array
    {
        $cols = [];
        foreach (array_slice($rows, 0, 50) as $row) {
            foreach (array_keys($row) as $k) {
                $cols[$k] = true;
            }
        }

        return array_map('strval', array_keys($cols));
    }

    private function uniqueHeaders(array $cells): array
    {
        $seen = [];
        $out = [];
        foreach ($cells as $i => $c) {
            $name = trim((string) $c);
            if ($name === '') {
                $name = 'kolom_'.($i + 1);
            }
            $base = $name;
            $n = 2;
            while (isset($seen[$name])) {
                $name = $base.'_'.$n++;
            }
            $seen[$name] = true;
            $out[] = $name;
        }

        return $out;
    }

    /** Admin boleh mengisi alamat dasar aplikasi saja (https://api-x.domain); jalur ringkasan ditambahkan otomatis. */
    public static function summaryUrl(string $url): string
    {
        $url = trim($url);
        $path = (string) parse_url($url, PHP_URL_PATH);

        return $path === '' || $path === '/' ? rtrim($url, '/').'/api/portal/summary' : $url;
    }

    private function assertHttpUrl(string $url): void
    {
        $scheme = strtolower((string) parse_url($url, PHP_URL_SCHEME));
        if (! in_array($scheme, ['http', 'https'], true)) {
            throw new RuntimeException('URL harus diawali http:// atau https://');
        }
        if (config('portal.allow_private_urls')) {
            return;
        }
        $host = strtolower(trim((string) parse_url($url, PHP_URL_HOST), '[]'));
        // Nama host diterjemahkan dulu ke IP, supaya nama yang mengarah ke jaringan internal juga tertolak.
        $ips = filter_var($host, FILTER_VALIDATE_IP) ? [$host] : (gethostbynamel($host) ?: []);
        $internal = $host === 'localhost' || str_ends_with($host, '.localhost') || str_ends_with($host, '.local')
            || array_filter($ips, fn ($ip) => ! filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE));
        if ($internal) {
            throw new RuntimeException('Alamat jaringan internal tidak diizinkan. Pakai alamat publik aplikasinya.');
        }
    }
}
