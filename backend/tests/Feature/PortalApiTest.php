<?php

namespace Tests\Feature;

use App\Models\User;
use Database\Seeders\PortalSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PortalApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PortalSeeder::class);
    }

    private function loginAs(string $username, string $password): string
    {
        $res = $this->postJson('/api/login', [
            'username' => $username,
            'password' => $password,
        ]);
        $res->assertStatus(200);

        return $res->json('token');
    }

    public function test_login_memakai_password_hash_dan_logout_cabut_token(): void
    {
        $finance = User::where('username', 'finance')->firstOrFail();
        $this->assertNotSame('finance', $finance->password);
        $this->assertTrue(Hash::check('finance', $finance->password));

        $this->postJson('/api/login', ['username' => 'finance', 'password' => 'salah'])->assertStatus(401);

        $token = $this->loginAs('finance', 'finance');
        $this->getJson('/api/me', ['Authorization' => 'Bearer '.$token])
            ->assertStatus(200)
            ->assertJsonPath('user.username', 'finance')
            ->assertJsonPath('user.division', 'Finance');

        $this->postJson('/api/logout', [], ['Authorization' => 'Bearer '.$token])->assertStatus(200);
        $this->getJson('/api/me', ['Authorization' => 'Bearer '.$token])->assertStatus(401);
    }

    public function test_akses_space_terisolasi_per_akun_dan_admin_baca_saja(): void
    {
        $hrd = User::where('username', 'hrd')->firstOrFail();
        $finance = User::where('username', 'finance')->firstOrFail();

        $finToken = $this->loginAs('finance', 'finance');
        $this->getJson('/api/users', ['Authorization' => 'Bearer '.$finToken])->assertStatus(403);
        $this->getJson('/api/spaces/'.$hrd->id, ['Authorization' => 'Bearer '.$finToken])->assertStatus(403);

        $newMenus = [['id' => 'm-baru', 'title' => 'Arsip Finance', 'pages' => [], 'blocks' => []]];
        $this->putJson('/api/spaces', ['menus' => $newMenus], ['Authorization' => 'Bearer '.$finToken])
            ->assertStatus(200)
            ->assertJsonPath('menus.0.title', 'Arsip Finance');

        $adminToken = $this->loginAs('admin', 'admin');
        $this->getJson('/api/users', ['Authorization' => 'Bearer '.$adminToken])->assertStatus(200);
        $this->getJson('/api/spaces/'.$finance->id, ['Authorization' => 'Bearer '.$adminToken])
            ->assertStatus(200)
            ->assertJsonPath('read_only', true)
            ->assertJsonPath('menus.0.title', 'Arsip Finance');

        // HRD mengisi menu pribadinya: tidak boleh muncul di Finance/Ops dan HRD ditolak menulis ke Ruang Bersama
        $hrdToken = $this->loginAs('hrd', 'hrd');
        $opsToken = $this->loginAs('ops', 'ops');
        $hrdMenus = [['id' => 'm-hrd-rahasia', 'title' => 'Catatan HRD', 'pages' => [], 'blocks' => []]];
        $this->putJson('/api/spaces', ['menus' => $hrdMenus], $this->auth($hrdToken))->assertStatus(200);
        $this->putJson('/api/shared-spaces', ['menus' => $hrdMenus], $this->auth($hrdToken))->assertStatus(403);

        $finMenus = $this->getJson('/api/spaces', $this->auth($finToken))->assertOk()->json('menus');
        $opsMenus = $this->getJson('/api/spaces', $this->auth($opsToken))->assertOk()->json('menus');
        $this->assertNotContains('m-hrd-rahasia', array_column($finMenus, 'id'));
        $this->assertNotContains('m-hrd-rahasia', array_column($opsMenus, 'id'));
        $this->assertNotContains('m-hrd-rahasia', array_column($this->getJson('/api/shared-spaces', $this->auth($opsToken))->assertOk()->json('menus'), 'id'));
    }

    private function auth(string $token): array
    {
        return ['Authorization' => 'Bearer '.$token];
    }

    /** Admin mengisi alamat dan token sumber bawaan lewat halaman Sumber data. */
    private function connect(string $id, string $url, string $token): void
    {
        $adm = $this->loginAs('admin', 'admin');
        $this->putJson('/api/sources/'.$id, ['name' => ucfirst($id), 'type' => 'skmi', 'url' => $url, 'token' => $token, 'enabled' => true], $this->auth($adm))->assertOk();
    }

    public function test_data_sumber_cek_divisi_kirim_token_dan_cache_5_menit(): void
    {
        Cache::flush();
        $this->connect('marketing', 'http://marketing.test', '0123456789abcdef0123456789abcdef');
        $this->connect('presensi', 'http://presensi.test', 'fedcba9876543210fedcba9876543210');
        Http::fake([
            'http://marketing.test/api/portal/summary*' => Http::response(['updated_at' => '2026-12-14T10:00:00+07:00', 'omset' => 500000000], 200),
            'http://presensi.test/api/portal/summary*' => Http::response(['updated_at' => '2026-12-14T10:00:00+07:00', 'hadir' => 70], 200),
        ]);

        $hrd = $this->loginAs('hrd', 'hrd');
        $fin = $this->loginAs('finance', 'finance');
        $ops = $this->loginAs('ops', 'ops');
        $adm = $this->loginAs('admin', 'admin');

        // Divisi terlarang ditolak 403 di backend
        $this->getJson('/api/sources/marketing/data', $this->auth($hrd))->assertStatus(403);
        $this->getJson('/api/sources/presensi/data', $this->auth($fin))->assertStatus(403);
        $this->getJson('/api/sources/marketing/data', $this->auth($ops))->assertStatus(403);

        // Finance boleh marketing; admin memakai cache yang sama (HTTP ke marketing tetap 1x)
        $this->getJson('/api/sources/marketing/data', $this->auth($fin))->assertOk()->assertJsonPath('data.omset', 500000000)->assertJsonPath('sample', false);
        $this->getJson('/api/sources/marketing/data', $this->auth($adm))->assertOk()->assertJsonPath('data.omset', 500000000);
        $this->getJson('/api/sources/presensi/data', $this->auth($hrd))->assertOk()->assertJsonPath('data.hadir', 70);

        Http::assertSentCount(2);
        Http::assertSent(fn ($req) => str_starts_with($req->url(), 'http://marketing.test/api/portal/summary')
            && $req->hasHeader('X-Portal-Token', '0123456789abcdef0123456789abcdef'));

        // /api/meta hanya mendaftar sumber yang boleh dilihat
        $this->getJson('/api/meta', $this->auth($hrd))->assertOk()->assertJsonCount(1, 'sources')->assertJsonPath('sources.0.id', 'presensi');
    }

    public function test_periode_dan_data_lama_saat_sumber_gagal(): void
    {
        Cache::flush();
        $this->connect('marketing', 'http://marketing.test', '0123456789abcdef0123456789abcdef');
        $this->connect('quotation', 'http://quotation.test', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
        Http::fake([
            'http://marketing.test/api/portal/summary?periode=bulan' => Http::response(['updated_at' => '2026-12-14T10:00:00+07:00', 'omset' => 250000000], 200),
            'http://quotation.test/api/portal/summary*' => Http::sequence()
                ->push(['updated_at' => '2026-12-14T09:00:00+07:00', 'quotation_bulan_ini' => 12], 200)
                ->push(['error' => 'upstream down'], 500),
        ]);
        $fin = $this->loginAs('finance', 'finance');
        $hrd = $this->loginAs('hrd', 'hrd');

        $this->getJson('/api/sources/quotation/data', $this->auth($hrd))->assertStatus(403);
        $this->getJson('/api/sources/marketing/data?periode=bulan', $this->auth($fin))
            ->assertOk()->assertJsonPath('periode', 'bulan')->assertJsonPath('data.omset', 250000000);

        // Pertama sukses, lalu Segarkan (refresh=1) gagal: tetap tampil data terakhir, ditandai stale
        $this->getJson('/api/sources/quotation/data', $this->auth($fin))->assertOk()->assertJsonPath('data.quotation_bulan_ini', 12);
        $this->getJson('/api/sources/quotation/data?refresh=1', $this->auth($fin))
            ->assertOk()->assertJsonPath('stale', true)->assertJsonPath('data.quotation_bulan_ini', 12);
    }

    public function test_tanpa_url_atau_token_memakai_data_contoh(): void
    {
        Cache::flush();
        Http::fake();
        $fin = $this->loginAs('finance', 'finance');

        $this->getJson('/api/sources/marketing/data', $this->auth($fin))->assertOk()->assertJsonPath('sample', true);
        Http::assertNothingSent();
    }

    public function test_admin_atur_akses_divisi_dan_sumber_bawaan_terkunci(): void
    {
        $adm = $this->loginAs('admin', 'admin');
        $hrd = $this->loginAs('hrd', 'hrd');
        $fin = $this->loginAs('finance', 'finance');

        // Non-admin tidak bisa membuka halaman pengaturan
        $this->getJson('/api/sources', $this->auth($fin))->assertStatus(403);
        $this->putJson('/api/access', [], $this->auth($fin))->assertStatus(403);

        // Beri HRD GA akses marketing
        $this->putJson('/api/access', [
            'divisions' => ['HRD GA', 'Finance', 'Operasional'],
            'access' => ['presensi' => ['HRD GA'], 'marketing' => ['Finance', 'HRD GA'], 'quotation' => ['Finance']],
        ], $this->auth($adm))->assertOk();
        $this->getJson('/api/sources/marketing/data', $this->auth($hrd))->assertOk();

        // Divisi yang masih dipakai tidak bisa dihapus
        $this->putJson('/api/access', ['divisions' => ['Finance', 'Operasional'], 'access' => []], $this->auth($adm))->assertStatus(422);

        // Sumber bawaan bisa diubah dari tampilan, tapi tidak bisa dihapus (dipakai dashboard)
        $this->deleteJson('/api/sources/marketing', [], $this->auth($adm))->assertStatus(422);
    }

    public function test_sumber_tambahan_token_terenkripsi_dan_tidak_dikirim_ke_browser(): void
    {
        $adm = $this->loginAs('admin', 'admin');
        $res = $this->postJson('/api/sources', [
            'name' => 'Rekap Gudang', 'type' => 'json_api', 'url' => 'https://contoh.test/stok',
            'headers' => [['name' => 'Authorization', 'value' => 'Bearer rahasia-sekali-123']],
            'refresh_minutes' => 10, 'enabled' => true,
        ], $this->auth($adm))->assertStatus(201);
        $id = $res->json('source.id');

        $raw = \Illuminate\Support\Facades\DB::table('portal_settings')->where('key', 'sources')->value('value');
        $this->assertStringNotContainsString('rahasia-sekali-123', $raw);
        $this->assertStringNotContainsString('rahasia-sekali-123', $this->getJson('/api/sources', $this->auth($adm))->getContent());
        $this->getJson('/api/sources', $this->auth($adm))->assertJsonFragment(['id' => $id, 'name' => 'Rekap Gudang']);
    }

    public function test_admin_kelola_pengguna(): void
    {
        $adm = $this->loginAs('admin', 'admin');
        $res = $this->postJson('/api/users', ['name' => 'Tono', 'username' => 'tono', 'password' => 'rahasia1', 'division' => 'Operasional'], $this->auth($adm))->assertStatus(201);
        $id = $res->json('user.id');
        $this->assertTrue(Hash::check('rahasia1', User::find($id)->password));

        $tono = $this->loginAs('tono', 'rahasia1');
        $this->getJson('/api/spaces', $this->auth($tono))->assertOk()->assertJsonPath('menus', []);

        // Ganti password: sesi lama keluar
        $this->putJson('/api/users/'.$id, ['password' => 'rahasia2'], $this->auth($adm))->assertOk();
        $this->getJson('/api/me', $this->auth($tono))->assertStatus(401);

        $me = User::where('username', 'admin')->first();
        $this->deleteJson('/api/users/'.$me->id, [], $this->auth($adm))->assertStatus(422);
        $this->deleteJson('/api/users/'.$id, [], $this->auth($adm))->assertOk();
        $this->assertNull(User::find($id));
    }

    public function test_sumber_bawaan_diisi_dari_tampilan_token_terenkripsi(): void
    {
        Cache::flush();
        Http::fake(['https://api-marketing.contoh.id/api/portal/summary*' => Http::response(['updated_at' => '2026-12-14T10:00:00+07:00', 'omset' => 9], 200)]);
        $adm = $this->loginAs('admin', 'admin');

        // Alamat dasar saja; jalur /api/portal/summary ditambahkan otomatis
        $this->putJson('/api/sources/marketing', ['name' => 'Sistem Marketing', 'type' => 'skmi', 'url' => 'https://api-marketing.contoh.id', 'web_url' => 'https://marketing.contoh.id', 'token' => str_repeat('t', 40)], $this->auth($adm))
            ->assertOk()->assertJsonPath('source.has_token', true)->assertJsonPath('source.builtin', true)->assertJsonPath('source.web_url', 'https://marketing.contoh.id')->assertJsonMissingPath('source.token');
        $this->getJson('/api/meta', $this->auth($adm))->assertOk()->assertJsonFragment(['id' => 'marketing', 'web_url' => 'https://marketing.contoh.id']);
        $this->assertStringNotContainsString(str_repeat('t', 40), \Illuminate\Support\Facades\DB::table('portal_settings')->where('key', 'sources')->value('value'));

        $this->getJson('/api/sources/marketing/data', $this->auth($adm))->assertOk()->assertJsonPath('sample', false)->assertJsonPath('data.omset', 9);

        // Ubah nama tanpa mengisi token: token lama tetap dipakai
        $this->putJson('/api/sources/marketing', ['name' => 'Marketing', 'type' => 'skmi', 'url' => 'https://api-marketing.contoh.id'], $this->auth($adm))->assertOk()->assertJsonPath('source.has_token', true);
        // Kosongkan alamat: kembali ke data contoh
        $this->putJson('/api/sources/marketing', ['name' => 'Marketing', 'type' => 'skmi', 'url' => ''], $this->auth($adm))->assertOk();
        $this->getJson('/api/sources/marketing/data', $this->auth($adm))->assertOk()->assertJsonPath('sample', true);
    }

    public function test_alamat_jaringan_internal_ditolak(): void
    {
        $adm = $this->loginAs('admin', 'admin');
        foreach (['http://127.0.0.1:3306/x.csv', 'http://localhost/x.csv', 'http://192.168.1.10/x.csv', 'http://169.254.169.254/latest'] as $url) {
            $this->postJson('/api/sources/test', ['name' => 'x', 'type' => 'csv_url', 'url' => $url], $this->auth($adm))
                ->assertStatus(422)->assertJsonPath('error', 'Alamat jaringan internal tidak diizinkan. Pakai alamat publik aplikasinya.');
        }
    }

    public function test_ruang_bersama_disaring_per_divisi_dan_hanya_admin_bisa_ubah(): void
    {
        $adm = $this->loginAs('admin', 'admin');
        $hrd = $this->loginAs('hrd', 'hrd');
        $fin = $this->loginAs('finance', 'finance');

        $shared = [
            ['id' => 'sh-all', 'title' => 'Drive Umum', 'divisions' => [], 'pages' => [], 'blocks' => []],
            ['id' => 'sh-fin', 'title' => 'Drive Finance', 'divisions' => ['Finance'], 'pages' => [], 'blocks' => []],
        ];

        $this->putJson('/api/shared-spaces', ['menus' => $shared], $this->auth($fin))->assertStatus(403);
        $this->putJson('/api/shared-spaces', ['menus' => $shared], $this->auth($adm))
            ->assertOk()
            ->assertJsonCount(2, 'menus');

        $this->getJson('/api/shared-spaces', $this->auth($hrd))
            ->assertOk()
            ->assertJsonPath('can_edit', false)
            ->assertJsonCount(1, 'menus')
            ->assertJsonPath('menus.0.title', 'Drive Umum');

        $this->getJson('/api/shared-spaces', $this->auth($fin))
            ->assertOk()
            ->assertJsonPath('can_edit', false)
            ->assertJsonCount(2, 'menus');
    }

    public function test_resolve_link_mengambil_nama_folder_drive_dan_tolak_internal(): void
    {
        Http::fake([
            'https://drive.google.com/drive/folders/abc123*' => Http::response(
                '<html><head><title>Dokumen - Google Drive</title></head><body></body></html>',
                200,
                ['Content-Type' => 'text/html; charset=utf-8']
            ),
            'https://drive.google.com/drive/folders/privat99*' => Http::response(
                '<html><head><title>Google Drive: Sign-in</title></head><body></body></html>',
                200,
                ['Content-Type' => 'text/html; charset=utf-8']
            ),
        ]);

        $fin = $this->loginAs('finance', 'finance');

        $this->postJson('/api/links/resolve', ['url' => 'https://drive.google.com/drive/folders/abc123'], $this->auth($fin))
            ->assertOk()
            ->assertJsonPath('title', 'Dokumen')
            ->assertJsonPath('kind', 'folder')
            ->assertJsonPath('resolved', true);

        $this->postJson('/api/links/resolve', ['url' => 'https://drive.google.com/drive/folders/privat99'], $this->auth($fin))
            ->assertOk()
            ->assertJsonPath('title', '')
            ->assertJsonPath('kind', 'folder')
            ->assertJsonPath('resolved', false);

        $this->postJson('/api/links/resolve', ['url' => 'http://127.0.0.1/secret'], $this->auth($fin))
            ->assertStatus(422);
    }

    public function test_sumber_gagal_tidak_memakai_data_contoh_dan_status_jujur(): void
    {
        Cache::flush();
        $adm = $this->loginAs('admin', 'admin');
        // Sebelum disambungkan: data contoh
        $this->getJson('/api/sources/quotation/data', $this->auth($adm))->assertOk()->assertJsonPath('sample', true);

        Http::fake(fn () => throw new \Illuminate\Http\Client\ConnectionException('cURL error 6: Could not resolve host: api-q.contoh.id'));
        $this->putJson('/api/sources/quotation', ['name' => 'Quotation', 'type' => 'skmi', 'url' => 'https://api-q.contoh.id', 'token' => str_repeat('q', 40)], $this->auth($adm))
            ->assertOk()->assertJsonPath('source.status.ok', false);

        // Sesudah disambungkan tapi alamat tidak ditemukan: error yang jelas, bukan data contoh
        $this->getJson('/api/sources/quotation/data', $this->auth($adm))->assertStatus(502)
            ->assertJsonPath('error', 'Gagal mengambil data "Quotation": Alamat api-q.contoh.id tidak ditemukan di internet. DNS subdomain ini belum diatur, atau alamatnya salah ketik.');
        $this->postJson('/api/sources/quotation/refresh', [], $this->auth($adm))->assertStatus(422);
    }

    public function test_admin_atur_akses_menu_per_pengguna(): void
    {
        $adm = $this->loginAs('admin', 'admin');
        $hrdToken = $this->loginAs('hrd', 'hrd');
        $finToken = $this->loginAs('finance', 'finance');

        $hrd = User::where('username', 'hrd')->firstOrFail();
        $adminUser = User::where('username', 'admin')->firstOrFail();

        $shared = [
            ['id' => 'sh-umum', 'title' => 'Drive Umum', 'divisions' => [], 'pages' => [
                ['id' => 'p-u1', 'title' => 'Umum 1', 'blocks' => []],
                ['id' => 'p-u2', 'title' => 'Umum 2', 'blocks' => []],
            ], 'blocks' => []],
            ['id' => 'sh-fin', 'title' => 'Drive Finance', 'divisions' => ['Finance'], 'pages' => [
                ['id' => 'p-f1', 'title' => 'Fin 1', 'blocks' => []],
                ['id' => 'p-f2', 'title' => 'Fin 2', 'blocks' => []],
            ], 'blocks' => []],
            ['id' => 'sh-hrd', 'title' => 'Drive HRD', 'divisions' => ['HRD GA'], 'pages' => [
                ['id' => 'p-h1', 'title' => 'HRD 1', 'blocks' => []],
                ['id' => 'p-h2', 'title' => 'HRD 2', 'blocks' => []],
            ], 'blocks' => []],
        ];
        $this->putJson('/api/shared-spaces', ['menus' => $shared], $this->auth($adm))->assertOk();

        // Sebelum dikustom: HRD melihat sh-umum & sh-hrd, Finance melihat sh-umum & sh-fin
        $this->getJson('/api/shared-spaces', $this->auth($hrdToken))->assertOk()->assertJsonCount(2, 'menus');
        $this->getJson('/api/shared-spaces', $this->auth($finToken))->assertOk()->assertJsonCount(2, 'menus');

        // Non-admin dan target admin ditolak
        $this->putJson('/api/users/'.$hrd->id.'/menus', ['shared_mode' => 'custom', 'shared_menu_ids' => ['sh-fin']], $this->auth($finToken))->assertStatus(403);
        $this->putJson('/api/users/'.$adminUser->id.'/menus', ['shared_mode' => 'custom', 'shared_menu_ids' => []], $this->auth($adm))->assertStatus(422);

        // Ambil salah satu menu pribadi HRD untuk disembunyikan
        $hrdMenus = $this->getJson('/api/spaces', $this->auth($hrdToken))->assertOk()->json('menus');
        $this->assertGreaterThanOrEqual(2, count($hrdMenus));
        $hiddenId = $hrdMenus[0]['id'];
        $visibleId = $hrdMenus[1]['id'];

        // Admin atur custom menu + sub menu untuk HRD:
        // sh-umum hanya p-u1, sh-fin hanya p-f1, + sembunyikan menu pribadi pertama
        $this->putJson('/api/users/'.$hrd->id.'/menus', [
            'shared_mode' => 'custom',
            'shared_menu_ids' => ['sh-umum', 'sh-fin'],
            'shared_submenus' => ['sh-umum' => ['p-u1'], 'sh-fin' => ['p-f1']],
            'hidden_menu_ids' => [$hiddenId],
        ], $this->auth($adm))->assertOk();

        $this->getJson('/api/shared-spaces', $this->auth($hrdToken))
            ->assertOk()
            ->assertJsonCount(2, 'menus')
            ->assertJsonPath('menus.0.id', 'sh-umum')
            ->assertJsonCount(1, 'menus.0.pages')
            ->assertJsonPath('menus.0.pages.0.id', 'p-u1')
            ->assertJsonPath('menus.1.id', 'sh-fin')
            ->assertJsonCount(1, 'menus.1.pages')
            ->assertJsonPath('menus.1.pages.0.id', 'p-f1');

        // Akun Finance hanya melihat sh-hrd dengan semua sub menunya (p-h1 dan p-h2)
        $fin = User::where('username', 'finance')->firstOrFail();
        $this->putJson('/api/users/'.$fin->id.'/menus', [
            'shared_mode' => 'custom',
            'shared_menu_ids' => ['sh-hrd'],
            'shared_submenus' => [],
            'hidden_menu_ids' => [],
        ], $this->auth($adm))->assertOk();
        $this->getJson('/api/shared-spaces', $this->auth($finToken))
            ->assertOk()
            ->assertJsonCount(1, 'menus')
            ->assertJsonPath('menus.0.id', 'sh-hrd')
            ->assertJsonCount(2, 'menus.0.pages');

        // Menu pribadi yang disembunyikan tidak muncul saat HRD membuka /api/spaces
        $afterHide = $this->getJson('/api/spaces', $this->auth($hrdToken))->assertOk()->json('menus');
        $this->assertNotContains($hiddenId, array_column($afterHide, 'id'));
        $this->assertContains($visibleId, array_column($afterHide, 'id'));

        // Saat HRD menyimpan menu yang terlihat, menu yang disembunyikan admin tidak terhapus
        $this->putJson('/api/spaces', ['menus' => $afterHide], $this->auth($hrdToken))->assertOk();
        $this->getJson('/api/spaces/'.$hrd->id, $this->auth($adm))
            ->assertOk()
            ->assertJsonCount(count($hrdMenus), 'menus');

        // Mengubah akses divisi tidak menghapus aturan menu per pengguna
        $this->putJson('/api/access', [
            'divisions' => ['HRD GA', 'Finance', 'Operasional'],
            'access' => ['presensi' => ['HRD GA'], 'marketing' => ['Finance'], 'quotation' => ['Finance']],
        ], $this->auth($adm))->assertOk();
        $this->getJson('/api/users', $this->auth($adm))
            ->assertOk()
            ->assertJsonPath('user_shared_menus.'.$hrd->id.'.0', 'sh-umum')
            ->assertJsonPath('user_shared_submenus.'.$hrd->id.'.sh-fin.0', 'p-f1')
            ->assertJsonPath('user_hidden_menus.'.$hrd->id.'.0', $hiddenId);

        // Kembalikan HRD & Finance ke mode ikuti divisi & tampilkan semua menu pribadi
        $this->putJson('/api/users/'.$fin->id.'/menus', [
            'shared_mode' => 'division',
            'shared_menu_ids' => [],
            'shared_submenus' => [],
            'hidden_menu_ids' => [],
        ], $this->auth($adm))->assertOk();
        $this->putJson('/api/users/'.$hrd->id.'/menus', [
            'shared_mode' => 'division',
            'shared_menu_ids' => [],
            'shared_submenus' => [],
            'hidden_menu_ids' => [],
        ], $this->auth($adm))->assertOk();
        $this->getJson('/api/shared-spaces', $this->auth($hrdToken))->assertOk()->assertJsonCount(2, 'menus');
        $this->getJson('/api/spaces', $this->auth($hrdToken))->assertOk()->assertJsonCount(count($hrdMenus), 'menus');

        // Atur langsung per menu (menu A hanya untuk user tertentu lintas divisi)
        $this->putJson('/api/shared-spaces/sh-fin/access', [
            'divisions' => [],
            'users' => [(string) $hrd->id],
        ], $this->auth($adm))
            ->assertOk()
            ->assertJsonPath('menu.users.0', (string) $hrd->id);
        $hrdShared = $this->getJson('/api/shared-spaces', $this->auth($hrdToken))->assertOk()->json('menus');
        $this->assertContains('sh-fin', array_column($hrdShared, 'id'));
        $finShared = $this->getJson('/api/shared-spaces', $this->auth($finToken))->assertOk()->json('menus');
        $this->assertNotContains('sh-fin', array_column($finShared, 'id'));

        // Menu dari Portal Saya milik admin (dengan sub menu) bisa dibagikan ke user tertentu, sedangkan menu pribadi akun non-admin tidak
        $this->putJson('/api/spaces', ['menus' => [
            ['id' => 'adm-a', 'title' => 'Menu A', 'pages' => [
                ['id' => 'adm-a1', 'title' => 'A.1', 'blocks' => []],
                ['id' => 'adm-a2', 'title' => 'A.2', 'blocks' => []],
            ], 'blocks' => []],
            ['id' => 'adm-b', 'title' => 'Menu B', 'pages' => [
                ['id' => 'adm-b1', 'title' => 'B.1', 'blocks' => []],
            ], 'blocks' => []],
        ]], $this->auth($adm))->assertOk();

        $this->putJson('/api/users/'.$hrd->id.'/menus', [
            'shared_mode' => 'custom',
            'shared_menu_ids' => [],
            'admin_menu_ids' => ['adm-a'],
            'admin_submenus' => ['adm-a' => ['adm-a1']],
        ], $this->auth($adm))->assertOk();

        $this->getJson('/api/shared-spaces', $this->auth($hrdToken))
            ->assertOk()
            ->assertJsonCount(1, 'menus')
            ->assertJsonPath('menus.0.id', 'adm-a')
            ->assertJsonCount(1, 'menus.0.pages')
            ->assertJsonPath('menus.0.pages.0.id', 'adm-a1');
        // Admin tetap tidak melihat duplikasi di /api/shared-spaces
        $admSharedIds = array_column($this->getJson('/api/shared-spaces', $this->auth($adm))->assertOk()->json('menus'), 'id');
        $this->assertNotContains('adm-a', $admSharedIds);
        // Non-admin lain tidak melihat Menu A milik admin
        $finSharedIds = array_column($this->getJson('/api/shared-spaces', $this->auth($finToken))->assertOk()->json('menus'), 'id');
        $this->assertNotContains('adm-a', $finSharedIds);
        // Non-admin tidak masuk ke admin_menus di /api/users
        $adminMenusList = $this->getJson('/api/users', $this->auth($adm))->assertOk()->json('admin_menus');
        $this->assertContains('adm-a', array_column($adminMenusList, 'id'));
        $this->assertNotContains($visibleId, array_column($adminMenusList, 'id'));
    }

    public function test_google_oauth_per_akun_sumber_pribadi_privat_header_row_dan_edit_sel(): void
    {
        Cache::flush();
        $adm = $this->loginAs('admin', 'admin');
        $finToken = $this->loginAs('finance', 'finance');
        $hrdToken = $this->loginAs('hrd', 'hrd');

        // Admin mengatur Google OAuth client; secret tersimpan terenkripsi
        $this->putJson('/api/google/config', [
            'client_id' => 'cid-test-123.apps.googleusercontent.com',
            'client_secret' => 'secret-oauth-999',
        ], $this->auth($adm))->assertOk()->assertJsonPath('oauth_ready', true)->assertJsonPath('has_client_secret', true);

        $rawCfg = \Illuminate\Support\Facades\DB::table('portal_settings')->where('key', 'google_config')->value('value');
        $this->assertStringNotContainsString('secret-oauth-999', $rawCfg);

        // Finance menghubungkan akun Google pribadinya
        $connect = $this->postJson('/api/google/connect', [], $this->auth($finToken))->assertOk();
        parse_str((string) parse_url($connect->json('auth_url'), PHP_URL_QUERY), $q);
        $this->assertSame('cid-test-123.apps.googleusercontent.com', $q['client_id']);

        Http::fake([
            'https://oauth2.googleapis.com/token' => Http::sequence()
                ->push(['access_token' => 'atk-fin-1', 'refresh_token' => 'rtk-fin-secret', 'expires_in' => 3600], 200)
                ->push(['access_token' => 'atk-fin-2', 'expires_in' => 3600], 200),
            'https://www.googleapis.com/oauth2/v2/userinfo' => Http::response(['email' => 'budi@skmi.co.id'], 200),
            'https://sheets.googleapis.com/v4/spreadsheets/sheet123?*' => Http::response([
                'properties' => ['title' => 'Rekap Finance'],
                'sheets' => [
                    ['properties' => ['sheetId' => 0, 'title' => 'Ringkasan']],
                    ['properties' => ['sheetId' => 55, 'title' => 'Penjualan']],
                ],
            ], 200),
            'https://sheets.googleapis.com/v4/spreadsheets/sheet123/values/*' => function ($req) {
                if ($req->method() === 'PUT') {
                    return Http::response(['updatedCells' => 1], 200);
                }

                return Http::response([
                    'values' => [
                        ['LAPORAN PENJUALAN'],
                        [],
                        ['Customer', 'Nilai', 'Status'],
                        ['PT Maju', 'Rp 1.500.000', 'Pending'],
                        ['CV Sukses', 'Rp 2.000.000', 'Lunas'],
                    ],
                ], 200);
            },
        ]);

        $cb = $this->get('/api/google/callback?state='.urlencode($q['state']).'&code=auth-code-1');
        $cb->assertStatus(200);
        $this->assertStringContainsString('budi@skmi.co.id', $cb->getContent());

        $rawAcc = \Illuminate\Support\Facades\DB::table('portal_settings')->where('key', 'google_accounts')->value('value');
        $this->assertStringNotContainsString('rtk-fin-secret', $rawAcc);

        $this->getJson('/api/google/status', $this->auth($finToken))
            ->assertOk()
            ->assertJsonPath('connected', true)
            ->assertJsonPath('email', 'budi@skmi.co.id');
        $this->getJson('/api/google/status', $this->auth($hrdToken))
            ->assertOk()
            ->assertJsonPath('connected', false);

        // Finance menambah sumber Google Sheet privat miliknya sendiri (header di baris 3, tab Penjualan, boleh edit)
        $created = $this->postJson('/api/my-sources', [
            'name' => 'Sheet Pribadi Budi',
            'type' => 'google_sheet',
            'url' => 'https://docs.google.com/spreadsheets/d/sheet123/edit#gid=55',
            'auth_mode' => 'oauth',
            'sheet_name' => 'Penjualan',
            'header_row' => 3,
            'allow_edit' => true,
        ], $this->auth($finToken))->assertStatus(201);
        $srcId = $created->json('source.id');

        // Terisolasi: tidak muncul di /api/sources admin, /api/meta HRD, atau /api/my-sources HRD
        $admSources = $this->getJson('/api/sources', $this->auth($adm))->assertOk()->json('sources');
        $this->assertNotContains($srcId, array_column($admSources, 'id'));
        $hrdMeta = $this->getJson('/api/meta', $this->auth($hrdToken))->assertOk()->json('sources');
        $this->assertNotContains($srcId, array_column($hrdMeta, 'id'));
        $this->getJson('/api/sources/'.$srcId.'/data', $this->auth($hrdToken))->assertStatus(403);
        $this->getJson('/api/sources/'.$srcId.'/data', $this->auth($adm))->assertStatus(403);

        // Finance membaca datanya: header baris 3, row_numbers [4, 5], tabs terbaca
        $this->getJson('/api/sources/'.$srcId.'/data', $this->auth($finToken))
            ->assertOk()
            ->assertJsonPath('active_tab', 'Penjualan')
            ->assertJsonPath('columns.0', 'Customer')
            ->assertJsonPath('rows.0.Customer', 'PT Maju')
            ->assertJsonPath('rows.0.Status', 'Pending')
            ->assertJsonPath('row_numbers.0', 4)
            ->assertJsonPath('row_numbers.1', 5);

        // Edit sel balik ke Google Sheets (baris 4, kolom Status -> Lunas => C4)
        $this->postJson('/api/sources/'.$srcId.'/cell', [
            'row_number' => 4,
            'column' => 'Status',
            'value' => 'Lunas',
        ], $this->auth($finToken))->assertOk();

        Http::assertSent(fn ($req) => $req->method() === 'PUT'
            && str_contains($req->url(), '/values/'.rawurlencode("'Penjualan'!C4"))
            && ($req->data()['values'][0][0] ?? null) === 'Lunas');

        // Putuskan koneksi Google akun Finance
        $this->deleteJson('/api/google/disconnect', [], $this->auth($finToken))
            ->assertOk()
            ->assertJsonPath('connected', false);
    }

    public function test_sumber_pribadi_csv_inline_dengan_header_row(): void
    {
        $hrdToken = $this->loginAs('hrd', 'hrd');
        $created = $this->postJson('/api/my-sources', [
            'name' => 'Rekap Lembur Pribadi',
            'type' => 'csv_inline',
            'header_row' => 2,
            'csv_text' => "REKAP LEMBUR DESEMBER\nNama\tJam\tUang Makan\nRina\t4\tRp 120.000\nDika\t2\tRp 60.000",
        ], $this->auth($hrdToken))->assertStatus(201);

        $id = $created->json('source.id');
        $this->getJson('/api/sources/'.$id.'/data', $this->auth($hrdToken))
            ->assertOk()
            ->assertJsonPath('columns.0', 'Nama')
            ->assertJsonPath('columns.2', 'Uang Makan')
            ->assertJsonPath('rows.0.Nama', 'Rina')
            ->assertJsonPath('rows.1.Uang Makan', 'Rp 60.000');
    }
}
