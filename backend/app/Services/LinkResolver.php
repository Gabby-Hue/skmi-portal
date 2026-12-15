<?php

namespace App\Services;

use Illuminate\Support\Facades\Http;
use RuntimeException;
use Throwable;

/**
 * Mengambil nama folder/dokumen dari URL (khususnya Google Drive/Docs/Sheets atau halaman web publik)
 * agar ketika user menempelkan link Drive, nama folder otomatis ikut terisi di portal.
 */
class LinkResolver
{
    private const GENERIC_TITLES = [
        'google drive',
        'google drive: sign-in',
        'meet google drive',
        'sign in - google accounts',
        'masuk - akun google',
        'google docs',
        'google dokumen',
        'google sheets',
        'google spreadsheet',
        'google slides',
        'google forms',
        'you need access',
        'anda memerlukan akses',
        'request access',
        'minta akses',
        'access denied',
        'error 404',
        '404 not found',
        'page not found',
    ];

    public function __construct(private SourceFetcher $fetcher) {}

    public function resolve(string $rawUrl): array
    {
        $url = trim($rawUrl);
        if ($url !== '' && ! preg_match('#^[a-zA-Z][a-zA-Z0-9+.-]*://#', $url)) {
            $url = 'https://'.$url;
        }

        $this->fetcher->assertHttpUrl($url);
        $kind = self::inferKind($url);

        try {
            $res = Http::timeout(5)
                ->withHeaders([
                    'Accept' => 'text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8',
                    'Accept-Language' => 'id,en;q=0.9',
                    'User-Agent' => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
                ])
                ->get($url);
        } catch (Throwable $e) {
            return [
                'url' => $url,
                'title' => '',
                'kind' => $kind,
                'resolved' => false,
                'hint' => 'Alamat tidak dapat diakses dari server. Isi nama secara manual.',
            ];
        }

        if (! $res->successful()) {
            return [
                'url' => $url,
                'title' => '',
                'kind' => $kind,
                'resolved' => false,
                'hint' => 'Link membalas HTTP '.$res->status().' (mungkin privat). Isi nama secara manual.',
            ];
        }

        $ct = strtolower((string) $res->header('Content-Type', ''));
        if (str_contains($ct, 'application/pdf')) {
            $kind = 'pdf';
            $cd = (string) $res->header('Content-Disposition', '');
            $pdfName = self::filenameFromDisposition($cd) ?: self::filenameFromPath($url);

            return [
                'url' => $url,
                'title' => $pdfName,
                'kind' => $kind,
                'resolved' => $pdfName !== '',
                'hint' => $pdfName === '' ? 'Nama PDF tidak ditemukan di header; isi nama secara manual.' : null,
            ];
        }

        $html = substr((string) $res->body(), 0, 65536);
        $rawTitle = self::extractTitle($html);
        $clean = self::cleanTitle($rawTitle);

        if ($clean === '') {
            return [
                'url' => $url,
                'title' => '',
                'kind' => $kind,
                'resolved' => false,
                'hint' => 'Folder/file bersifat privat atau memerlukan login Google. Ubah akses ke "Siapa saja yang memiliki link" agar terbaca otomatis, atau isi nama manual.',
            ];
        }

        if ($kind === 'link' && str_contains(strtolower($rawTitle), 'google drive')) {
            $kind = 'folder';
        }

        return [
            'url' => $url,
            'title' => $clean,
            'kind' => $kind,
            'resolved' => true,
            'hint' => null,
        ];
    }

    public static function inferKind(string $url): string
    {
        $low = strtolower($url);
        if (str_contains($low, 'drive.google.com/drive') && str_contains($low, '/folders/')) {
            return 'folder';
        }
        if (str_contains($low, 'docs.google.com/spreadsheets')) {
            return 'sheet';
        }
        if (str_contains($low, 'docs.google.com/document') || str_contains($low, 'docs.google.com/forms')) {
            return 'doc';
        }
        if (str_contains($low, 'docs.google.com/presentation')) {
            return 'slide';
        }
        $path = strtolower((string) parse_url($low, PHP_URL_PATH));
        if (str_ends_with($path, '.pdf')) {
            return 'pdf';
        }
        if (str_contains($low, 'drive.google.com/file')) {
            return 'doc';
        }

        return 'link';
    }

    private static function extractTitle(string $html): string
    {
        if (preg_match('/<meta[^>]+property=["\']og:title["\'][^>]+content=["\']([^"\']+)["\']/i', $html, $m)
            || preg_match('/<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:title["\']/i', $html, $m)) {
            $t = trim(html_entity_decode($m[1], ENT_QUOTES | ENT_HTML5, 'UTF-8'));
            if ($t !== '') {
                return $t;
            }
        }
        if (preg_match('/<title[^>]*>(.*?)<\/title>/is', $html, $m)) {
            return trim(preg_replace('/\s+/', ' ', html_entity_decode($m[1], ENT_QUOTES | ENT_HTML5, 'UTF-8')));
        }

        return '';
    }

    private static function cleanTitle(string $raw): string
    {
        if ($raw === '') {
            return '';
        }
        $stripped = preg_replace('/\s*[-–—]\s*Google\s+(Drive|Docs|Dokumen|Sheets|Spreadsheet|Slides|Forms|Accounts)\s*$/iu', '', $raw);
        $clean = trim((string) $stripped);
        $low = mb_strtolower($clean, 'UTF-8');
        foreach (self::GENERIC_TITLES as $bad) {
            if ($low === $bad || str_starts_with($low, 'meet google drive')) {
                return '';
            }
        }
        if (mb_strlen($clean, 'UTF-8') > 120) {
            $clean = mb_substr($clean, 0, 120, 'UTF-8');
        }

        return $clean;
    }

    private static function filenameFromDisposition(string $cd): string
    {
        if (preg_match('/filename\*?=(?:UTF-8\'\')?"?([^";]+)"?/i', $cd, $m)) {
            return trim(urldecode($m[1]));
        }

        return '';
    }

    private static function filenameFromPath(string $url): string
    {
        $path = (string) parse_url($url, PHP_URL_PATH);
        $base = basename($path);

        return $base !== '' && str_contains($base, '.') ? urldecode($base) : '';
    }
}
