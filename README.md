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
| Backend portal | Laravel 13 (`backend/`), SQLite di laptop, MySQL di cPanel | cPanel | memanggil 3 endpoint di atas + sumber tambahan, menyimpan akun dan susunan menu | Selesai di lokal, belum dipasang |

Selesai berarti: login sebagai HRD melihat data presensi asli, Finance melihat data marketing dan quotation asli, admin melihat semuanya, tanpa data contoh.

Di luar scope fase ini: menulis data balik ke aplikasi lain, notifikasi, single sign-on.

## Struktur

```
frontend/   React 19 + Vite, portal (susunan menu masih di localStorage)
backend/    Laravel 12: login, pengguna & akses, sumber data, proxy ke endpoint (lihat backend/README.md)
docs/       kontrak-endpoint.md: format JSON tiap endpoint ringkasan
deploy/     paket siap upload per aplikasi + CARA-PASANG.txt
```

## Menjalankan (tanpa setup manual)

Cukup jalankan satu perintah di folder root (atau klik dua kali `mulai.bat` di Windows):

```
npm start
```

Skrip otomatis menginstal dependency yang belum ada, membuat `.env` + SQLite database lokal kalau belum ada, menjalankan migrasi & data awal, lalu menyalakan backend (`http://127.0.0.1:8010`) dan frontend (`http://localhost:5181`).

Backend butuh PHP 8.3 ke atas. Kalau `php` di PATH lebih lama, tunjuk PHP lain: `PHP_BIN=D:/php84/php.exe npm start`. Untuk data asli, login sebagai admin lalu buka Pengaturan > Sumber data, klik Sambungkan pada tiap aplikasi dan isi alamat API serta tokennya.

Akun demo: `admin/admin`, `hrd/hrd`, `finance/finance`, `finance2/finance2`, `finance3/finance3`, `ops/ops`.

### Sinkronkan token tim via Git (aman untuk repo publik)

Token tidak boleh masuk ke Git dalam bentuk teks biasa. Untuk membagikan token antar laptop lewat Git:
1. Pemegang token menjalankan `npm run env:lock` lalu masukkan **passphrase tim** (dikirim ke rekan lewat chat pribadi, jangan ke Git). Ini membuat `backend/.env.vault` yang terenkripsi AES-256-GCM dan aman di-commit/push.
2. Rekan setelah `git pull` cukup jalankan `npm run env:unlock` dan ketik passphrase tim untuk mengisi token ke `backend/.env` lokalnya.

## Dokumen terkait

- `docs/kontrak-endpoint.md`: kontrak JSON dan aturan keamanan endpoint.
- `AGENTS.md`: konteks lengkap untuk AI agent / developer baru.
