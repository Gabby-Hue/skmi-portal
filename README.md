# SKMI Group Portal

Portal internal SKMI Group: satu tempat untuk navigasi dokumen perusahaan (pengganti menelusuri Google Drive) dan memantau data dari aplikasi perusahaan.

- Menu dan sub menu bebas diatur, tiap halaman berupa kanvas grid (seperti Canva / Google Sites).
- Login per akun. Layout, menu, dan sub menu milik masing-masing akun; akun lain tidak bisa melihat, walau satu divisi. Admin bisa melihat portal akun lain (baca saja).
- Blok "Data aplikasi" menampilkan angka dari ekosistem perusahaan sesuai hak akses divisi.

## Scope saat ini

Target fase ini: **dashboard portal menampilkan data dari 3 ekosistem**.

| Ekosistem | Stack | Hosting | Endpoint ringkasan | Status |
|---|---|---|---|---|
| E-Presensi | Express + MySQL | VPS (PM2 + Nginx) | `GET /api/portal/summary` | Live di VPS |
| Sistem Marketing | Laravel + MySQL | cPanel (marketing.cakralab.my.id) | `GET /api/portal/summary` | Live di server |
| Quotation | Laravel + MySQL | cPanel | `GET /api/portal/summary` | Terpasang di server; subdomain API belum punya DNS publik |
| Backend portal | Laravel 12 (`backend/`) | cPanel | memanggil 3 endpoint di atas + sumber tambahan | Selesai di lokal, belum dipasang |

Selesai berarti: login sebagai HRD melihat data presensi asli, Finance melihat data marketing dan quotation asli, admin melihat semuanya, tanpa data contoh.

Di luar scope fase ini: menulis data balik ke aplikasi lain, notifikasi, single sign-on.

## Struktur

```
frontend/   React 19 + Vite, portal (susunan menu masih di localStorage)
backend/    Laravel 12: login, pengguna & akses, sumber data, proxy ke endpoint (lihat backend/README.md)
docs/       kontrak-endpoint.md: format JSON tiap endpoint ringkasan
deploy/     paket siap upload per aplikasi + CARA-PASANG.txt
```

## Menjalankan

```
cd backend
cp .env.example .env        # isi MARKETING_URL/TOKEN dst. bila ingin data asli
php artisan key:generate
php artisan serve --port=8010

cd frontend
npm install
npm run dev -- --port 5181
```

Akun demo: `admin/admin`, `hrd/hrd`, `finance/finance`, `finance2/finance2`, `finance3/finance3`, `ops/ops`.

## Dokumen terkait

- `docs/kontrak-endpoint.md`: kontrak JSON dan aturan keamanan endpoint.
- `AGENTS.md`: konteks lengkap untuk AI agent / developer baru.
