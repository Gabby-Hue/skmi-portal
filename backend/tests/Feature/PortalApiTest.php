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
    }

    public function test_summary_proxy_cek_divisi_kirim_token_dan_cache_5_menit(): void
    {
        Cache::flush();
        config([
            'portal.sources.marketing.url' => 'http://marketing.test',
            'portal.sources.marketing.token' => '0123456789abcdef0123456789abcdef',
            'portal.sources.presensi.url' => 'http://presensi.test',
            'portal.sources.presensi.token' => 'fedcba9876543210fedcba9876543210',
        ]);

        Http::fake([
            'http://marketing.test/api/portal/summary' => Http::response([
                'updated_at' => '2026-12-14T10:00:00+07:00',
                'omset' => 500000000,
            ], 200),
            'http://presensi.test/api/portal/summary' => Http::response([
                'updated_at' => '2026-12-14T10:00:00+07:00',
                'hadir' => 70,
            ], 200),
        ]);

        $hrdToken = $this->loginAs('hrd', 'hrd');
        $finToken = $this->loginAs('finance', 'finance');
        $opsToken = $this->loginAs('ops', 'ops');
        $admToken = $this->loginAs('admin', 'admin');

        // Divisi terlarang ditolak 403 di backend
        $this->getJson('/api/summary/marketing', ['Authorization' => 'Bearer '.$hrdToken])->assertStatus(403);
        $this->getJson('/api/summary/presensi', ['Authorization' => 'Bearer '.$finToken])->assertStatus(403);
        $this->getJson('/api/summary/marketing', ['Authorization' => 'Bearer '.$opsToken])->assertStatus(403);

        // Finance boleh akses marketing -> kirim X-Portal-Token dan cache 5 menit
        $this->getJson('/api/summary/marketing', ['Authorization' => 'Bearer '.$finToken])
            ->assertStatus(200)
            ->assertJsonPath('omset', 500000000);

        // Admin akses marketing -> ambil dari cache (total HTTP ke marketing tetap 1x)
        $this->getJson('/api/summary/marketing', ['Authorization' => 'Bearer '.$admToken])
            ->assertStatus(200)
            ->assertJsonPath('omset', 500000000);

        // HRD akses presensi -> sukses
        $this->getJson('/api/summary/presensi', ['Authorization' => 'Bearer '.$hrdToken])
            ->assertStatus(200)
            ->assertJsonPath('hadir', 70);

        Http::assertSentCount(2);
        Http::assertSent(fn ($req) => $req->url() === 'http://marketing.test/api/portal/summary'
            && $req->hasHeader('X-Portal-Token', '0123456789abcdef0123456789abcdef'));
    }

    public function test_summary_proxy_mendukung_quotation_periode_dan_fallback_data_lama(): void
    {
        Cache::flush();
        config([
            'portal.sources.marketing.url' => 'http://marketing.test',
            'portal.sources.marketing.token' => '0123456789abcdef0123456789abcdef',
            'portal.sources.quotation.url' => 'http://quotation.test',
            'portal.sources.quotation.token' => 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        ]);

        Http::fake([
            'http://marketing.test/api/portal/summary?periode=bulan' => Http::response([
                'updated_at' => '2026-12-14T10:00:00+07:00',
                'omset' => 250000000,
            ], 200),
            'http://quotation.test/api/portal/summary' => Http::sequence()
                ->push(['updated_at' => '2026-12-14T09:00:00+07:00', 'quotation_bulan_ini' => 12], 200)
                ->push(['error' => 'upstream down'], 500),
        ]);

        $finToken = $this->loginAs('finance', 'finance');
        $hrdToken = $this->loginAs('hrd', 'hrd');

        // HRD ditolak akses quotation
        $this->getJson('/api/summary/quotation', ['Authorization' => 'Bearer '.$hrdToken])->assertStatus(403);

        // Marketing menerima ?periode=bulan
        $this->getJson('/api/summary/marketing?periode=bulan', ['Authorization' => 'Bearer '.$finToken])
            ->assertStatus(200)
            ->assertHeader('X-Portal-State', 'live')
            ->assertJsonPath('omset', 250000000);

        // Quotation pertama sukses (live), lalu saat refresh gagal -> kembalikan payload terakhir dengan header lama
        $this->getJson('/api/summary/quotation', ['Authorization' => 'Bearer '.$finToken])
            ->assertStatus(200)
            ->assertHeader('X-Portal-State', 'live')
            ->assertJsonPath('quotation_bulan_ini', 12);

        $this->getJson('/api/summary/quotation?refresh=1', ['Authorization' => 'Bearer '.$finToken])
            ->assertStatus(200)
            ->assertHeader('X-Portal-State', 'lama')
            ->assertJsonPath('quotation_bulan_ini', 12);
    }
}
