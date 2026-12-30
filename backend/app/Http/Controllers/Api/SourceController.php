<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\GoogleSheetsService;
use App\Services\SourceFetcher;
use App\Support\Repo;
use App\Support\Store;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Throwable;

class SourceController extends Controller
{
    private const PERSONAL_TYPES = ['google_sheet', 'csv_url', 'csv_inline'];
    /** Data satu sumber untuk blok Data aplikasi. Akses divisi dicek di sini, bukan hanya di layar. */
    public function data(Request $request, string $id, SourceFetcher $fetcher)
    {
        $me = $request->attributes->get('portal_user');
        $source = Repo::findSource($id);
        if (! $source || ! Repo::canSee($me, $source)) {
            return response()->json(['error' => 'Anda tidak punya akses ke sumber ini.'], 403);
        }
        if (! ($source['enabled'] ?? true)) {
            return response()->json(['error' => 'Sumber data sedang nonaktif.'], 409);
        }

        // Periode hanya untuk sumber yang mendukungnya (marketing: semua | tahun | bulan).
        $periode = (string) $request->query('periode', '');
        $periods = $source['periods'] ?? [];
        $periode = $periods ? (in_array($periode, $periods, true) ? $periode : $periods[0]) : null;

        try {
            // ?refresh=1 (tombol Segarkan): ambil ulang dari sumber, lewati cache.
            $res = $fetcher->rows($source, $request->boolean('refresh'), $periode);
        } catch (Throwable $e) {
            return response()->json(['error' => $e->getMessage()], 502);
        }

        return ['source' => Repo::publicSource($source, false), 'periode' => $periode] + self::limit($res, 500);
    }

    // ----- Khusus admin -----

    public function index()
    {
        return ['sources' => array_map(fn ($s) => Repo::publicSource($s, true), Repo::globalSources()), 'types' => config('portal.source_types')];
    }

    // ----- Sumber pribadi per akun -----

    public function myIndex(Request $request, GoogleSheetsService $google)
    {
        /** @var User $me */
        $me = $request->attributes->get('portal_user');
        $types = array_intersect_key(config('portal.source_types'), array_flip(self::PERSONAL_TYPES));

        return [
            'sources' => array_map(fn ($s) => Repo::publicSource($s, true), Repo::personalSources($me->id)),
            'google' => $google->userStatus($me->id),
            'types' => $types,
        ];
    }

    public function myStore(Request $request, SourceFetcher $fetcher)
    {
        /** @var User $me */
        $me = $request->attributes->get('portal_user');
        $data = $this->validated($request, null, true, $me->id);
        $source = Store::update('sources', function (array $sources) use ($data) {
            $s = ['id' => Repo::newId('psrc'), 'builtin' => false] + $data;
            $sources[] = $s;

            return [$sources, $s];
        });
        $this->check(Repo::findSource($source['id']), $fetcher);

        return response()->json(['source' => Repo::publicSource(Repo::findSource($source['id']), true)], 201);
    }

    public function myUpdate(Request $request, string $id, SourceFetcher $fetcher)
    {
        /** @var User $me */
        $me = $request->attributes->get('portal_user');
        $old = Repo::findSource($id);
        abort_if(! $old || (int) ($old['owner_id'] ?? 0) !== $me->id, 404, 'Sumber data pribadi tidak ditemukan.');
        $data = $this->validated($request, $old, true, $me->id);

        Store::update('sources', function (array $sources) use ($id, $data) {
            foreach ($sources as &$s) {
                if ($s['id'] === $id) {
                    $s = array_merge($s, $data);

                    return [$sources, true];
                }
            }

            return [$sources, false];
        });
        $fetcher->forget($old);
        SourceFetcher::clearStatus($id);
        $this->check(Repo::findSource($id), $fetcher);

        return ['source' => Repo::publicSource(Repo::findSource($id), true)];
    }

    public function myDestroy(Request $request, string $id, SourceFetcher $fetcher)
    {
        /** @var User $me */
        $me = $request->attributes->get('portal_user');
        $s = Repo::findSource($id);
        abort_if(! $s || (int) ($s['owner_id'] ?? 0) !== $me->id, 404, 'Sumber data pribadi tidak ditemukan.');
        $fetcher->forget($s);
        SourceFetcher::clearStatus($id);

        Store::update('sources', fn ($all) => [array_values(array_filter($all, fn ($x) => $x['id'] !== $id)), true]);

        return ['ok' => true];
    }

    public function myTest(Request $request, SourceFetcher $fetcher)
    {
        /** @var User $me */
        $me = $request->attributes->get('portal_user');
        $old = $request->filled('id') ? Repo::findSource((string) $request->input('id')) : null;
        if ($old && (int) ($old['owner_id'] ?? 0) !== $me->id) {
            return response()->json(['error' => 'Anda tidak punya akses ke sumber ini.'], 403);
        }
        $data = $this->validated($request, $old, true, $me->id) + ['id' => $old['id'] ?? 'test', 'builtin' => false];

        try {
            $res = $fetcher->fetch($data);
        } catch (Throwable $e) {
            return response()->json(['error' => $e->getMessage()], 422);
        }

        return self::limit($res, 5) + ['total_rows' => count($res['rows'])];
    }

    public function myRefresh(Request $request, string $id, SourceFetcher $fetcher)
    {
        /** @var User $me */
        $me = $request->attributes->get('portal_user');
        $source = Repo::findSource($id);
        abort_if(! $source || (int) ($source['owner_id'] ?? 0) !== $me->id, 404, 'Sumber data pribadi tidak ditemukan.');

        try {
            $res = $fetcher->rows($source, true);
        } catch (Throwable $e) {
            return response()->json(['error' => $e->getMessage()], 422);
        }
        if ($res['stale'] ?? false) {
            return response()->json(['error' => $res['error']], 422);
        }

        return ['fetched_at' => $res['fetched_at'], 'sample' => $res['sample'] ?? false, 'total_rows' => count($res['rows'])];
    }

    public function updateCell(Request $request, string $id, SourceFetcher $fetcher)
    {
        /** @var User $me */
        $me = $request->attributes->get('portal_user');
        $source = Repo::findSource($id);
        if (! $source || ! Repo::canSee($me, $source)) {
            return response()->json(['error' => 'Anda tidak punya akses ke sumber ini.'], 403);
        }

        $d = $request->validate([
            'row_number' => ['required', 'integer', 'min:1', 'max:100000'],
            'column' => ['required', 'string', 'max:200'],
            'value' => ['nullable', 'string', 'max:5000'],
        ]);

        try {
            $res = $fetcher->updateGoogleCell($source, $me->id, (int) $d['row_number'], (string) $d['column'], (string) ($d['value'] ?? ''));
        } catch (Throwable $e) {
            return response()->json(['error' => $e->getMessage()], 422);
        }

        return ['source' => Repo::publicSource($source, false), 'periode' => null] + self::limit($res, 500);
    }

    public function store(Request $request, SourceFetcher $fetcher)
    {
        $data = $this->validated($request);
        $source = Store::update('sources', function (array $sources) use ($data) {
            $s = ['id' => Repo::newId('src'), 'builtin' => false] + $data;
            $sources[] = $s;

            return [$sources, $s];
        });
        $this->check(Repo::findSource($source['id']), $fetcher);

        return response()->json(['source' => Repo::publicSource(Repo::findSource($source['id']), true)], 201);
    }

    public function update(Request $request, string $id, SourceFetcher $fetcher)
    {
        $old = Repo::findSource($id);
        abort_if(! $old || ! empty($old['owner_id']), 404, 'Sumber data tidak ditemukan.');
        $data = $this->validated($request, $old);

        Store::update('sources', function (array $sources) use ($id, $data) {
            foreach ($sources as &$s) {
                if ($s['id'] === $id) {
                    $s = array_merge($s, $data);

                    return [$sources, true];
                }
            }
            // Sumber bawaan yang baru pertama kali diisi belum punya baris tersimpan.
            $sources[] = ['id' => $id] + $data;

            return [$sources, true];
        });
        $fetcher->forget($old);
        SourceFetcher::clearStatus($id);
        $this->check(Repo::findSource($id), $fetcher);

        return ['source' => Repo::publicSource(Repo::findSource($id), true)];
    }

    /** Sesudah disimpan, langsung dicoba sekali supaya label status menunjukkan keadaan sebenarnya. */
    private function check(array $source, SourceFetcher $fetcher): void
    {
        $emptyInput = ($source['type'] ?? '') === 'csv_inline'
            ? trim((string) ($source['csv_text'] ?? '')) === ''
            : trim((string) ($source['url'] ?? '')) === '';
        if (! ($source['enabled'] ?? true) || $emptyInput) {
            return;
        }
        try {
            $fetcher->rows($source, true);
        } catch (Throwable) {
            // status gagal sudah dicatat oleh fetcher
        }
    }

    public function destroy(string $id)
    {
        $s = Repo::findSource($id);
        abort_if(! $s || ! empty($s['owner_id']), 404, 'Sumber data tidak ditemukan.');
        abort_if($s['builtin'] ?? false, 422, 'Sumber bawaan tidak bisa dihapus karena dipakai dashboard. Kosongkan alamatnya atau nonaktifkan.');

        Store::update('sources', fn ($all) => [array_values(array_filter($all, fn ($x) => $x['id'] !== $id)), true]);
        Store::update('settings', function ($st) use ($id) {
            unset($st['access'][$id]);

            return [$st, true];
        });

        return ['ok' => true];
    }

    /** Tes koneksi tanpa menyimpan. Untuk sumber yang sudah ada, token lama dipakai bila kolom token dikosongkan. */
    public function test(Request $request, SourceFetcher $fetcher)
    {
        $old = $request->filled('id') ? Repo::findSource((string) $request->input('id')) : null;
        $data = $this->validated($request, $old) + ['id' => $old['id'] ?? 'test', 'builtin' => $old['builtin'] ?? false];

        try {
            $res = $fetcher->fetch($data);
        } catch (Throwable $e) {
            return response()->json(['error' => $e->getMessage()], 422);
        }

        return self::limit($res, 5) + ['total_rows' => count($res['rows'])];
    }

    public function refresh(string $id, SourceFetcher $fetcher)
    {
        $source = Repo::findSource($id);
        abort_if(! $source || ! empty($source['owner_id']), 404, 'Sumber data tidak ditemukan.');
        try {
            $res = $fetcher->rows($source, true);
        } catch (Throwable $e) {
            return response()->json(['error' => $e->getMessage()], 422);
        }
        if ($res['stale'] ?? false) {
            return response()->json(['error' => $res['error']], 422);
        }

        return ['fetched_at' => $res['fetched_at'], 'sample' => $res['sample'] ?? false, 'total_rows' => count($res['rows'])];
    }

    private static function limit(array $res, int $n): array
    {
        $out = ['rows' => array_slice($res['rows'], 0, $n)] + $res;
        if (isset($res['row_numbers']) && is_array($res['row_numbers'])) {
            $out['row_numbers'] = array_slice($res['row_numbers'], 0, $n);
        }

        return $out;
    }

    /** Token dan nilai header disimpan terenkripsi. Kolom rahasia yang dikosongkan = pakai nilai lama. */
    private function validated(Request $request, ?array $old = null, bool $personal = false, ?int $ownerId = null): array
    {
        $allowedTypes = $personal ? self::PERSONAL_TYPES : array_keys(config('portal.source_types'));
        $reqType = (string) $request->input('type', $old['type'] ?? 'google_sheet');
        $needsUrl = ! ($old['builtin'] ?? false) && $reqType !== 'csv_inline';

        $d = $request->validate([
            'name' => ['required', 'string', 'max:80'],
            'type' => ['required', Rule::in($allowedTypes)],
            'url' => [$needsUrl ? 'required' : 'nullable', 'nullable', 'url:http,https', 'max:1000'],
            'web_url' => ['nullable', 'url:http,https', 'max:1000'],
            'auth_mode' => ['nullable', Rule::in(['public', 'oauth', 'service_account'])],
            'sheet_name' => ['nullable', 'string', 'max:120'],
            'header_row' => ['nullable', 'integer', 'min:1', 'max:50'],
            'allow_edit' => ['nullable', 'boolean'],
            'csv_text' => [$reqType === 'csv_inline' ? 'required' : 'nullable', 'nullable', 'string', 'max:500000'],
            'token' => ['nullable', 'string', 'max:500'],
            'clear_token' => ['nullable', 'boolean'],
            'headers' => ['nullable', 'array', 'max:10'],
            'headers.*.name' => ['required', 'string', 'max:100', 'regex:/^[A-Za-z0-9-]+$/'],
            'headers.*.value' => ['nullable', 'string', 'max:1000'],
            'data_path' => ['nullable', 'string', 'max:200', 'regex:/^[A-Za-z0-9_.-]*$/'],
            'refresh_minutes' => ['nullable', 'integer', 'min:1', 'max:1440'],
            'enabled' => ['nullable', 'boolean'],
        ]);

        if ($old['builtin'] ?? false) {
            $d['type'] = 'skmi'; // sumber bawaan tetap endpoint ringkasan
        }

        $oldHeaders = [];
        foreach ($old['headers'] ?? [] as $h) $oldHeaders[strtolower($h['name'])] = $h['value'] ?? null;
        $headers = [];
        foreach ($d['headers'] ?? [] as $h) {
            $v = (string) ($h['value'] ?? '');
            $headers[] = ['name' => $h['name'], 'value' => $v !== '' ? Repo::encrypt($v) : ($oldHeaders[strtolower($h['name'])] ?? null)];
        }

        $token = ! empty($d['clear_token']) ? null : (($d['token'] ?? '') !== '' ? Repo::encrypt($d['token']) : ($old['token'] ?? null));
        $authMode = $d['type'] === 'google_sheet' ? (string) ($d['auth_mode'] ?? ($personal ? 'oauth' : 'public')) : 'public';
        if (! $personal && $authMode === 'oauth') {
            $authMode = 'service_account';
        }

        return [
            'name' => trim($d['name']),
            'type' => $d['type'],
            'owner_id' => $personal ? $ownerId : null,
            'oauth_user_id' => ($d['type'] === 'google_sheet' && $authMode === 'oauth') ? $ownerId : null,
            'auth_mode' => $authMode,
            'sheet_name' => in_array($d['type'], ['google_sheet'], true) ? trim((string) ($d['sheet_name'] ?? '')) : '',
            'header_row' => in_array($d['type'], ['google_sheet', 'csv_url', 'csv_inline'], true) ? max(1, (int) ($d['header_row'] ?? 1)) : 1,
            'allow_edit' => ($d['type'] === 'google_sheet' && in_array($authMode, ['oauth', 'service_account'], true)) ? (bool) ($d['allow_edit'] ?? false) : false,
            'csv_text' => $d['type'] === 'csv_inline' ? (string) ($d['csv_text'] ?? '') : '',
            'url' => $d['type'] === 'csv_inline' ? '' : trim((string) ($d['url'] ?? '')),
            'web_url' => trim((string) ($d['web_url'] ?? '')),
            'token' => $d['type'] === 'skmi' ? $token : null,
            'headers' => $d['type'] === 'json_api' ? $headers : [],
            'data_path' => $d['type'] === 'json_api' ? ($d['data_path'] ?? null) : null,
            'refresh_minutes' => (int) ($d['refresh_minutes'] ?? 5),
            'enabled' => (bool) ($d['enabled'] ?? true),
        ];
    }
}
