# Kontrak endpoint ringkasan untuk portal SKMI Group

Portal menampilkan angka dari aplikasi lain lewat satu endpoint baca-saja per aplikasi.
Bentuk JSON di bawah sama persis dengan data contoh di `frontend/src/connectors.js`.

## Aturan umum (semua aplikasi)

- `GET /api/portal/summary`
- Header wajib: `X-Portal-Token: <token>`. Token disimpan di `.env` aplikasi (`PORTAL_TOKEN`) dan di `.env` backend portal. Token salah atau kosong: `401`.
- Hanya angka ringkasan. Tidak mengirim nama customer, foto absen, nomor HP, atau data pribadi lain. Pengecualian: nama sales di `top_marketing`, karena itu sudah tampil di dashboard admin marketing.
- Lingkup data: seluruh perusahaan (setara role admin / direktur pusat). Penyaringan per role dilakukan di portal.
- Waktu di `updated_at` memakai format ISO 8601 dengan zona waktu (+07:00).
- Endpoint tidak mengubah data apa pun.

## E-Presensi (Express + MySQL)

Sumber hitungan: `src/utils/dayCount.ts` (`dayStatus`), tab "Hari ini", tab "Persetujuan", dan "Kehadiran per PT" di `AdminDashboard.tsx`.
Hitungan di endpoint harus memakai aturan yang sama: hadir (luring/daring, bukan izin_sakit) mengalahkan izin, sisanya belum absen. Terlambat ditandai `[TELAT]` di alasan.

```json
{
  "updated_at": "2026-12-14T08:45:00+07:00",
  "total_karyawan": 86,
  "hadir": 71,
  "terlambat": 6,
  "izin_sakit": 5,
  "belum_absen": 10,
  "menunggu_persetujuan": 3,
  "daftar_izin": [{ "nama": "Ahmad Fauzi", "departemen": "Operasional", "alasan": "Sakit demam", "status": "Disetujui" }],
  "per_departemen": [{ "nama": "Operasional", "hadir": 32, "total": 36 }],
  "tren_7_hari": [{ "tanggal": "2026-12-14", "hadir": 71 }]
}
```

## Sistem Marketing (Laravel)

Lokasi: `routes/portal.php`. Token dibaca dari `config('services.portal.token')`. Sumber hitungan: `DashboardController@admin` dengan scope admin (semua PT dan cabang), periode bulan berjalan.
Parameter `?periode=semua` (default, sama dengan dashboard admin tanpa filter) | `tahun` | `bulan`. Target untuk semua/tahun = target tahun berjalan.
Definisi sama dengan dashboard: omset = transaksi deal/finish/close, realisasi = finish saja, laba bersih = omset - HPP - overhead - komisi - biaya disetujui.

```json
{
  "updated_at": "2026-12-14T08:40:00+07:00",
  "periode": "semua",
  "omset": 1840000000,
  "realisasi": 1210000000,
  "belum_lunas": 630000000,
  "target_omset": 2500000000,
  "capaian_pct": 73.6,
  "terbayar_pct": 65.8,
  "transaksi_deal": 14,
  "transaksi_finish": 22,
  "sales_total": 25,
  "sales_aktif": 24,
  "transaksi_per_status": { "deal": 14, "finish": 22, "close": 5, "batal": 2 },
  "customer_baru": 37,
  "customer_direct": 30,
  "customer_affiliate": 7,
  "klik_affiliate": 412,
  "aktivitas": 156,
  "fee_total": 96000000,
  "fee_dibayar": 47500000,
  "fee_dibayar_pct": 49.5,
  "fee_menunggu": 48500000,
  "biaya_menunggu": 12300000,
  "biaya_total": 43300000,
  "biaya_pengajuan": 18,
  "biaya_disetujui": 31000000,
  "biaya_klaim_disetujui": 5,
  "biaya_operasional": 38000000,
  "biaya_tak_terduga": 5300000,
  "laba_bersih": 412000000,
  "top_marketing": [{ "nama": "Dimas", "omset": 520000000, "capaian_pct": 104 }],
  "omset_per_cabang": [{ "nama": "Surabaya", "omset": 980000000 }],
  "omset_per_pt": [{ "nama": "PT Contoh", "omset": 1840000000 }],
  "tren_bulanan": [{ "bulan": "Des", "omset": 1840000000, "realisasi": 1210000000 }]
}
```

## Quotation (Laravel)

Lokasi: `routes/portal.php`. Rumus sama dengan `Api\\DashboardController@index` (admin). Uang: rupiah saja. Tidak ada nama klien. Angka di bawah contoh.

```json
{
  "updated_at": "2026-12-14T08:40:00+07:00",
  "quotation_bulan_ini": 18, "nilai_quotation_bulan_ini": 945000000,
  "quotation_sukses": 41, "quotation_sukses_pct": 62.1,
  "draft_quotation": 4, "draft_invoice": 2,
  "piutang": 380000000, "piutang_count": 9, "lewat_tempo": 95000000, "lewat_tempo_count": 3,
  "lunas_bulan_ini": 260000000, "pengajuan_invoice": 2,
  "umur_piutang": { "belum_jatuh_tempo": 285000000, "lewat_1_30": 60000000, "lewat_31_60": 35000000, "lewat_60": 0 },
  "tren_bulanan": [{ "bulan": "Des", "quotation": 0, "tagihan": 390000000, "lunas": 0 }]
}
```

## Akses di portal

| Sumber | Divisi yang boleh melihat |
|---|---|
| E-Presensi | HRD GA, Admin |
| Sistem Marketing | Finance, Admin |
| Quotation | Finance, Admin |

Bawaan seperti di atas; admin mengubahnya di halaman Pengguna & akses. Backend portal yang menerapkan aturan ini.

## Langkah berikutnya

1. Backend portal (Laravel) di `skmi-portal/backend`: login, simpan layout per akun di database, panggil kedua endpoint, cache 5 menit.
2. Tambah endpoint di Sistem Marketing.
3. Tambah endpoint di E-Presensi.
4. Ganti `loadSummary()` di frontend dengan panggilan ke backend portal.
