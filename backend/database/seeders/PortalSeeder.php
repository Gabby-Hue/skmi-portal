<?php

namespace Database\Seeders;

use App\Models\PortalSpace;
use App\Models\User;
use Illuminate\Database\Seeder;

class PortalSeeder extends Seeder
{
    private const DRIVE = 'https://drive.google.com';

    public function run(): void
    {
        $counter = 0;
        $b = function (string $type, int $x, int $y, int $w, int $h, array $data) use (&$counter): array {
            $counter++;

            return array_merge([
                'id' => 'b'.$counter,
                'type' => $type,
                'x' => $x * 2,
                'y' => $y * 2,
                'w' => $w * 2,
                'h' => $h * 2,
            ], $data);
        };
        $page = function (string $title, array $blocks) use (&$counter): array {
            $counter++;

            return ['id' => 'p'.$counter, 'title' => $title, 'blocks' => $blocks];
        };
        $menu = function (string $title, array $pages, ?array $blocks = null) use (&$counter, $b): array {
            $counter++;

            return [
                'id' => 'm'.$counter,
                'title' => $title,
                'pages' => $pages,
                'blocks' => $blocks ?? [$b('shortcuts', 0, 0, 12, 3, ['title' => 'Sub menu '.$title])],
            ];
        };

        $hrdMenus = fn () => [
            $menu('HRD GA', [
                $page('Dashboard Presensi', [
                    $b('data', 0, 0, 3, 3, ['title' => 'Hadir hari ini', 'metric' => 'presensi.hadir']),
                    $b('data', 3, 0, 3, 3, ['title' => 'Terlambat hari ini', 'metric' => 'presensi.terlambat']),
                    $b('data', 6, 0, 3, 3, ['title' => 'Izin / sakit hari ini', 'metric' => 'presensi.izin_sakit']),
                    $b('data', 9, 0, 3, 3, ['title' => 'Belum absen', 'metric' => 'presensi.belum_absen']),
                    $b('data', 0, 3, 7, 5, ['title' => 'Kehadiran 7 hari terakhir', 'metric' => 'presensi.tren']),
                    $b('data', 7, 3, 5, 5, ['title' => 'Kehadiran per departemen', 'metric' => 'presensi.per_departemen']),
                    $b('data', 0, 8, 4, 3, ['title' => 'Pengajuan menunggu persetujuan', 'metric' => 'presensi.persetujuan']),
                ]),
                $page('Legalitas', [
                    $b('text', 0, 0, 4, 4, ['title' => 'Ringkasan', 'body' => "12 dokumen legal aktif.\n1 izin perlu diperpanjang bulan ini.\n\nCek ulang setiap tanggal 1."]),
                    $b('table', 4, 0, 8, 7, ['title' => 'Daftar Izin', 'rows' => [['Dokumen', 'Nomor', 'Berlaku s/d', 'Status'], ['NIB', '9120 0012 3456 7', 'Tidak terbatas', 'Aktif'], ['SIUP', '503/0412/2023', '2027-03-01', 'Aktif'], ['Izin Lingkungan', 'IL/078/2022', '2026-12-31', 'Perpanjang'], ['TDP', '1305 1234 5678', '2028-06-15', 'Aktif'], ['Sertifikat K3', 'K3/221/2024', '2027-08-20', 'Aktif']]]),
                    $b('links', 0, 4, 4, 5, ['title' => 'Folder Drive', 'links' => [['Akta & SK Kemenkumham', self::DRIVE], ['NPWP & NIB', self::DRIVE], ['Izin operasional', self::DRIVE], ['Arsip kontrak vendor', self::DRIVE]]]),
                    $b('timeline', 4, 7, 8, 4, ['title' => 'Jatuh Tempo', 'items' => [['2026-12-31', 'Perpanjangan Izin Lingkungan'], ['2027-03-01', 'Perpanjangan SIUP'], ['2027-08-20', 'Audit ulang K3']]]),
                ]),
                $page('Timeline', [
                    $b('timeline', 0, 0, 6, 7, ['title' => 'Agenda HRD Q1 2027', 'items' => [['2027-01-05', 'Rekap absensi Desember'], ['2027-01-15', 'Perpanjangan kontrak batch 1 (8 orang)'], ['2027-02-01', 'Audit dokumen legal'], ['2027-02-20', 'Training K3 karyawan baru'], ['2027-03-10', 'Evaluasi kinerja kuartal']]]),
                    $b('table', 6, 0, 6, 7, ['title' => 'Rekrutmen Berjalan', 'rows' => [['Posisi', 'Pelamar', 'Tahap'], ['Staff Finance', '24', 'Interview'], ['Drafter Piping', '11', 'Tes teknis'], ['Admin Gudang', '37', 'Seleksi CV']]]),
                ]),
                $page('SL Serial', [
                    $b('text', 0, 0, 12, 2, ['title' => 'Format Nomor', 'body' => 'SL/{nomor urut}/{bulan romawi}/{tahun}. Contoh: SL/014/XII/26']),
                    $b('table', 0, 2, 12, 7, ['title' => 'Register Surat Keluar Desember', 'rows' => [['No', 'Perihal', 'Tujuan', 'Tanggal'], ['SL/011/XII/26', 'Surat tugas proyek', 'Tim lapangan', '2026-12-02'], ['SL/012/XII/26', 'Undangan rapat vendor', 'PT Sinar Baja', '2026-12-05'], ['SL/013/XII/26', 'Pemberitahuan libur', 'Seluruh karyawan', '2026-12-08'], ['SL/014/XII/26', 'Permohonan izin', 'Dinas Lingkungan Hidup', '2026-12-10']]]),
                ]),
            ], [
                $b('shortcuts', 0, 0, 12, 3, ['title' => 'Dokumen HRD GA']),
                $b('text', 0, 3, 4, 4, ['title' => 'Perlu perhatian', 'body' => "Izin Lingkungan berakhir 31 Desember.\nKontrak batch 1 diperpanjang 15 Januari."]),
                $b('timeline', 4, 3, 8, 4, ['title' => 'Minggu ini', 'items' => [['2026-12-12', 'Rapat vendor kebersihan'], ['2026-12-15', 'Kirim berkas perpanjangan izin']]]),
            ]),
            $menu('Karyawan', [
                $page('Data Karyawan', [
                    $b('links', 0, 0, 4, 4, ['title' => 'Spreadsheet', 'links' => [['Master data karyawan', self::DRIVE], ['Rekap cuti 2026', self::DRIVE]]]),
                    $b('text', 4, 0, 8, 4, ['title' => 'Catatan', 'body' => 'Total 86 karyawan aktif. 4 kontrak berakhir Januari 2027.']),
                ]),
            ]),
        ];

        $financeMenus = fn (string $who) => [
            $menu('Finance', [
                $page('Dashboard Quotation', [
                    $b('data', 0, 0, 3, 3, ['title' => 'Quotation bulan ini', 'metric' => 'quotation.bulan_ini']),
                    $b('data', 3, 0, 3, 3, ['title' => 'Quotation sukses', 'metric' => 'quotation.sukses']),
                    $b('data', 6, 0, 3, 3, ['title' => 'Piutang belum lunas', 'metric' => 'quotation.piutang']),
                    $b('data', 9, 0, 3, 3, ['title' => 'Lewat jatuh tempo', 'metric' => 'quotation.lewat_tempo']),
                    $b('data', 0, 3, 7, 5, ['title' => 'Tagihan terbit per bulan', 'metric' => 'quotation.tren']),
                    $b('data', 7, 3, 5, 5, ['title' => 'Umur piutang', 'metric' => 'quotation.umur']),
                    $b('data', 0, 8, 4, 3, ['title' => 'Lunas bulan ini', 'metric' => 'quotation.lunas']),
                    $b('data', 4, 8, 4, 3, ['title' => 'Draft belum dicetak', 'metric' => 'quotation.draft']),
                    $b('data', 8, 8, 4, 3, ['title' => 'Pengajuan invoice menunggu', 'metric' => 'quotation.pengajuan']),
                ]),
                $page('Dashboard Marketing', [
                    $b('data', 0, 0, 3, 3, ['title' => 'Omset', 'metric' => 'marketing.omset']),
                    $b('data', 3, 0, 3, 3, ['title' => 'Capaian target', 'metric' => 'marketing.capaian']),
                    $b('data', 6, 0, 3, 3, ['title' => 'Sudah lunas', 'metric' => 'marketing.realisasi']),
                    $b('data', 9, 0, 3, 3, ['title' => 'Laba bersih', 'metric' => 'marketing.laba']),
                    $b('data', 0, 3, 7, 5, ['title' => 'Omset per bulan', 'metric' => 'marketing.tren']),
                    $b('data', 7, 3, 5, 5, ['title' => 'Performa marketing', 'metric' => 'marketing.top']),
                    $b('data', 0, 8, 4, 3, ['title' => 'Fee menunggu pencairan', 'metric' => 'marketing.fee_menunggu']),
                    $b('data', 4, 8, 4, 3, ['title' => 'Biaya operasional menunggu', 'metric' => 'marketing.biaya_menunggu']),
                    $b('data', 8, 8, 4, 5, ['title' => 'Transaksi per status', 'metric' => 'marketing.transaksi']),
                ]),
                $page('Laporan Bulanan', [
                    $b('text', 0, 0, 3, 3, ['title' => 'Pemasukan Nov', 'body' => 'Rp 1,84 M']),
                    $b('text', 3, 0, 3, 3, ['title' => 'Pengeluaran Nov', 'body' => 'Rp 1,21 M']),
                    $b('text', 6, 0, 3, 3, ['title' => 'Piutang', 'body' => "Rp 412 jt\n6 invoice"]),
                    $b('text', 9, 0, 3, 3, ['title' => 'Closing', 'body' => 'Setiap tanggal 25']),
                    $b('table', 0, 3, 8, 6, ['title' => 'Invoice Belum Lunas', 'rows' => [['Invoice', 'Klien', 'Nilai', 'Jatuh tempo'], ['INV-2611-04', 'PT Arta Mandiri', 'Rp 128 jt', '2026-12-15'], ['INV-2611-07', 'CV Delta Teknik', 'Rp 54 jt', '2026-12-20'], ['INV-2611-09', 'PT Samudra Energi', 'Rp 230 jt', '2027-01-05']]]),
                    $b('links', 8, 3, 4, 6, ['title' => 'File '.$who, 'links' => [['Cashflow 2026', self::DRIVE], ['Laporan laba rugi', self::DRIVE], ['Rekening koran', self::DRIVE]]]),
                ]),
                $page('Pajak', [
                    $b('timeline', 0, 0, 6, 6, ['title' => 'Kalender Pajak', 'items' => [['2026-12-10', 'Setor PPh 21 November'], ['2026-12-15', 'Setor PPh 23'], ['2026-12-31', 'Lapor SPT Masa PPN'], ['2027-03-31', 'SPT Tahunan Badan']]]),
                    $b('links', 6, 0, 6, 3, ['title' => 'Arsip', 'links' => [['Bukti potong 2026', self::DRIVE], ['Faktur pajak', self::DRIVE]]]),
                ]),
            ]),
        ];

        $opsMenus = fn () => [
            $menu('Operasional', [
                $page('SOP', [
                    $b('text', 0, 0, 6, 5, ['title' => 'SOP Penerimaan Barang', 'body' => "1. Cek surat jalan dan PO.\n2. Hitung fisik, cocokkan dengan PO.\n3. Foto barang dan label.\n4. Input ke stok, arsipkan surat jalan."]),
                    $b('text', 6, 0, 6, 5, ['title' => 'SOP Peminjaman Alat', 'body' => "1. Isi form peminjaman.\n2. Persetujuan kepala gudang.\n3. Serah terima dengan checklist kondisi.\n4. Kembali maksimal 3 hari kerja."]),
                    $b('links', 0, 5, 12, 3, ['title' => 'Dokumen SOP lengkap', 'links' => [['Folder SOP gudang', self::DRIVE], ['Form peminjaman alat', self::DRIVE]]]),
                ]),
                $page('Jadwal Proyek', [
                    $b('timeline', 0, 0, 5, 6, ['title' => 'Milestone', 'items' => [['2026-11-20', 'Mobilisasi alat'], ['2026-12-18', 'Fabrikasi spool selesai'], ['2027-01-15', 'Erection area B'], ['2027-02-28', 'Hydrotest']]]),
                    $b('table', 5, 0, 7, 6, ['title' => 'Status Area', 'rows' => [['Area', 'Progres', 'PIC'], ['Area A', '82%', 'Hendra'], ['Area B', '45%', 'Yusuf'], ['Area C', '10%', 'Dimas']]]),
                ]),
            ]),
        ];

        $adminMenus = fn () => [
            $menu('Beranda', [], [
                $b('data', 0, 0, 3, 3, ['title' => 'Hadir hari ini', 'metric' => 'presensi.hadir']),
                $b('data', 3, 0, 3, 3, ['title' => 'Belum absen', 'metric' => 'presensi.belum_absen']),
                $b('data', 6, 0, 3, 3, ['title' => 'Omset', 'metric' => 'marketing.omset']),
                $b('data', 9, 0, 3, 3, ['title' => 'Capaian target', 'metric' => 'marketing.capaian']),
                $b('text', 0, 3, 12, 3, ['title' => 'Selamat datang', 'body' => 'Gunakan pilihan "Lihat portal akun" di sidebar untuk memantau portal tiap karyawan.']),
                $b('table', 0, 6, 7, 6, ['title' => 'Akun Aktif', 'rows' => [['Nama', 'Divisi', 'Menu'], ['Rina', 'HRD GA', '2'], ['Budi', 'Finance', '1'], ['Dewi', 'Finance', '1'], ['Agus', 'Finance', '0'], ['Sari', 'Operasional', '1']]]),
                $b('links', 7, 6, 5, 6, ['title' => 'Pintasan', 'links' => [['Drive perusahaan', self::DRIVE], ['Kalender kantor', 'https://calendar.google.com']]]),
            ]),
        ];

        $accounts = [
            ['name' => 'Admin', 'username' => 'admin', 'password' => 'admin', 'division' => 'Semua divisi', 'is_admin' => true, 'menus' => $adminMenus()],
            ['name' => 'Rina', 'username' => 'hrd', 'password' => 'hrd', 'division' => 'HRD GA', 'is_admin' => false, 'menus' => $hrdMenus()],
            ['name' => 'Budi', 'username' => 'finance', 'password' => 'finance', 'division' => 'Finance', 'is_admin' => false, 'menus' => $financeMenus('Budi')],
            ['name' => 'Dewi', 'username' => 'finance2', 'password' => 'finance2', 'division' => 'Finance', 'is_admin' => false, 'menus' => $financeMenus('Dewi')],
            ['name' => 'Agus', 'username' => 'finance3', 'password' => 'finance3', 'division' => 'Finance', 'is_admin' => false, 'menus' => []],
            ['name' => 'Sari', 'username' => 'ops', 'password' => 'ops', 'division' => 'Operasional', 'is_admin' => false, 'menus' => $opsMenus()],
        ];

        foreach ($accounts as $acc) {
            $user = User::firstOrCreate(
                ['username' => $acc['username']],
                [
                    'name' => $acc['name'],
                    'email' => $acc['username'].'@skmi.local',
                    'division' => $acc['division'],
                    'is_admin' => $acc['is_admin'],
                    'password' => $acc['password'],
                ]
            );

            PortalSpace::firstOrCreate(
                ['user_id' => $user->id],
                ['menus' => $acc['menus']]
            );
        }
    }
}
