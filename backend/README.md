# Backend portal SKMI Group

Laravel 12. Database: SQLite di laptop (otomatis), MySQL di cPanel.

Isinya:
- Login akun portal (password di-hash, token di tabel `portal_tokens`, berlaku 7 hari).
- Susunan menu per akun (`portal_spaces`). Admin bisa membaca portal akun lain, tidak bisa mengubahnya.
- Pengguna, divisi, dan akses data per divisi (halaman Pengguna & akses).
- Sumber data:
  - Semua diatur admin di halaman Sumber data, disimpan di tabel `portal_settings`. Token dan nilai header disimpan terenkripsi dengan `APP_KEY`, tidak pernah dikirim ke browser.
  - E-Presensi, Sistem Marketing, Quotation selalu ada (bisa diubah dan dinonaktifkan, tidak bisa dihapus). Cukup isi alamat dasar API-nya dan token; tanpa alamat dipakai data contoh (`resources/portal/samples`).
  - Tambahan: Google Sheets, CSV, API JSON, atau aplikasi SKMI lain. Alamat jaringan internal ditolak (kecuali `PORTAL_ALLOW_PRIVATE_URLS=true` di laptop).
- Proxy ke tiap aplikasi dengan cache 5 menit. Data terakhir yang berhasil tetap ditampilkan (ditandai "data lama") kalau sumber sedang gagal.

## Menjalankan di laptop

Dari folder root repo: `npm start` (atau klik dua kali `mulai.bat`). Skrip menyiapkan `.env`, SQLite, migrasi, akun demo, lalu menyalakan backend (http://127.0.0.1:8010) dan frontend (http://localhost:5181).

Manual:

```
cp .env.example .env
php artisan key:generate
php artisan migrate --seed --seeder=PortalSeeder
php artisan serve --port=8010
```

Tes: `php artisan test`.

## API

| Method | Path | Siapa |
|---|---|---|
| POST | `/api/login`, `/api/logout` | semua |
| GET | `/api/me`, `/api/meta` (sumber yang boleh dilihat) | login |
| GET, PUT | `/api/spaces`, `/api/spaces/{userId}` (admin, baca saja) | login |
| GET | `/api/sources/{id}/data?periode=&refresh=1` | login, dicek akses divisi |
| GET, POST, PUT, DELETE | `/api/sources`, `/api/sources/test`, `/api/sources/{id}/refresh` | admin |
| GET, POST, PUT, DELETE | `/api/users`, `PUT /api/access` | admin |

## Pasang di cPanel

1. Buat database MySQL, isi `DB_*` di `.env` (`DB_CONNECTION=mysql`), `APP_ENV=production`, `APP_DEBUG=false`, `FRONTEND_URL` = alamat portal.
2. Sesudah terpasang, login admin dan sambungkan tiap aplikasi di halaman Sumber data. Jangan ganti `APP_KEY` sesudahnya, karena token tersimpan terenkripsi dengannya.
3. `composer install --no-dev`, `php artisan migrate --force`, `php artisan db:seed --class=PortalSeeder --force` (sekali, membuat akun awal; segera ganti password-nya), `php artisan config:cache`.
4. Frontend: build dengan `VITE_API_BASE_URL` = alamat backend ini.
