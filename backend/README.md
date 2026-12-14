# Backend portal SKMI Group

Laravel 12 tanpa database: data di `storage/app/portal/*.json` (users, sources, settings).
Token sumber data dan nilai header disimpan terenkripsi dengan `APP_KEY`; tidak pernah dikirim ke browser.

## Jalankan lokal

```
cp .env.example .env
php artisan key:generate
php artisan serve --port=8010
```

Frontend (`../frontend`, `npm run dev`) meneruskan `/api` ke port 8010.
Akun awal sama dengan akun demo (admin/admin, hrd/hrd, finance/finance, ...). Ganti password setelah dipasang.

## API

| Method | Path | Siapa |
|---|---|---|
| POST | /api/login | publik (10x/menit) |
| GET | /api/me, /api/meta | login |
| GET | /api/sources/{id}/data | login, dicek akses divisi |
| GET/POST/PUT/DELETE | /api/sources, /api/sources/test, /api/sources/{id}/refresh | admin |
| GET/POST/PUT/DELETE | /api/users | admin |
| PUT | /api/access | admin |

Jenis sumber: `skmi` (endpoint ringkasan aplikasi SKMI, header `X-Portal-Token`), `json_api`, `google_sheet`, `csv_url`.
Sumber bawaan E-Presensi dan Sistem Marketing memakai data contoh (`resources/portal/samples`) selama alamatnya kosong.
Hasil disimpan di cache sesuai "Segarkan tiap (menit)"; bila sumber gagal, data terakhir dipakai dan ditandai.

## Produksi

`APP_DEBUG=false`, isi `PORTAL_FRONTEND_ORIGINS` dengan alamat frontend, `APP_KEY` jangan diganti setelah token disimpan
(token lama tidak bisa dibuka lagi). Folder `storage/app/portal` harus bisa ditulis dan ikut dibackup.
