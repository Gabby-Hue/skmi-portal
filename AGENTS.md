# AGENTS.md

Context for any coding agent working in this repo. Read this before changing anything. The user writes casual Indonesian; reply in Indonesian, UI copy in Indonesian.

## What this is

SKMI Group internal portal. Two jobs:
1. Navigation: per-account menus > sub menus, each a free canvas of blocks (text, links, table, timeline, image, embed, shortcuts, graphics, templates). Replaces digging through Google Drive.
2. Monitoring: the "Data aplikasi" block shows aggregate numbers from the company's 3 ecosystems.

## Current goal (phase 2)

Show real data from all 3 ecosystems on the portal dashboard:

| Ecosystem | Source repo (local, not in this repo) | Hosting | State |
|---|---|---|---|
| E-Presensi | `D:\Magang\absen\epresensi\server` (Express + MySQL) | VPS, PM2, API `https://api-epresensi.cakralab.my.id` | LIVE since 2026-12-14 (`src/portal.js`) |
| Sistem Marketing | Laravel; local copy `D:\Magang\sistem-marketing\backend` (server copy is not a git repo) | cPanel, API `https://api-marketing.cakralab.my.id` | LIVE since 2026-12-14 (`routes/portal.php`) |
| Quotation ("SKM Surat") | Laravel, repo `sistem-quotation` (deployed by git pull + config/route cache) | cPanel, production API `https://api-quote.skmi.co.id` | Endpoint NOT yet installed on production (2026-12-15: `/api/portal/summary` returns 404); install with `deploy/quotation-portal-endpoint/CARA-PASANG.txt`. The earlier install on `api-sistemquotation.cakralab.my.id` is unreachable (no DNS). Commit `routes/portal.php` + the require line to the quotation repo, else a git-pull deploy may conflict |
| Portal backend | `backend/` (Laravel 13; SQLite locally, MySQL on cPanel) | cPanel | Built locally (branches radit + stya merged): login (hashed, `portal_tokens`), per-account menu layouts (`portal_spaces`), users, divisions and access per division, sources, proxy with 5 min cache + last good payload. All sources are managed by the admin on the Sumber data page and stored in `portal_settings` (tokens and secret headers encrypted with APP_KEY, never sent to the browser). Presets presensi, marketing, quotation always exist (fixed ids, metrics known to the frontend; `config/portal.php` `presets`): admin fills base URL + token ("Sambungkan"), can rename/disable, cannot delete; empty URL = sample data. Extra sources (Google Sheets, CSV, JSON API, other SKMI apps) can be added and deleted. Internal/private URLs are rejected unless `PORTAL_ALLOW_PRIVATE_URLS=true`. Tests: `php artisan test`. |

Next tasks in order:
1. On the Sumber data page, connect E-Presensi and Marketing (base URL + that app's PORTAL_TOKEN; both endpoints are live) and verify the numbers against each app's own admin dashboard.
2. Quotation: install the endpoint on `https://api-quote.skmi.co.id` (pack in `deploy/quotation-portal-endpoint`), then connect Quotation on the Sumber data page.
3. Portal backend: deploy `backend/` to cPanel (see `backend/README.md`).
4. E-Presensi: `portal.js` now also counts multi-day leave (start_date..end_date); redeploy it.

## Hard rules

- Integration is read-only and aggregate-only. Endpoints never return personal data (names of customers, photos, phone, location). Exception: sales names in `top_marketing`.
- Every endpoint checks header `X-Portal-Token` against `PORTAL_TOKEN` in that app's `.env`, constant-time compare, min 32 chars, 401 otherwise. Tokens never in git or chat.
- Do not modify the other apps' repos beyond adding the summary route unless the user asks. Develop and test locally first; never edit production servers directly. Ship as an upload pack in `deploy/` with a `CARA-PASANG.txt` (backup, replace, env, restart, curl test, rollback).
- Counting rules must match the source app's own dashboard, not be reinvented. Presensi: `src/utils/dayCount.ts` (present beats leave, `[TELAT]`/`[LEMBUR]` are not leave, rejected ignored, late = clock-in after office `late_deadline`, default 10:00). Marketing: omset = deal/finish/close, realisasi = finish only, laba = omset - HPP - overhead - komisi - approved expenses.
- Access per division is stored by the portal backend (page Pengguna & akses, `PUT /api/access`); defaults presensi -> HRD GA, marketing and quotation -> Finance, admin sees all. The backend enforces it on `GET /api/sources/{id}/data`.
- Survive app updates: in each app the endpoint lives in its own file (presensi: `server/src/portal.js` + one `require` line in `index.js`; marketing: `routes/portal.php` + one `require` line at the end of `routes/api.php` + `services.portal.token` in `config/services.php`, read via config() so `config:cache` works). Any update pack for those apps must keep that file and line. The portal backend must keep the last good payload and show it with its `updated_at` plus a "data lama" note when an endpoint fails or returns an unexpected shape; one broken source must never break the page.
- Never commit `D:\Magang\absen\epresensi\cpanel\mailbox-credentials.txt` or any `.env`.

## Frontend facts

- React 19 + Vite, `react-grid-layout` 2.4 (v2 API: `gridConfig`, `dragConfig`, `resizeConfig`, `verticalCompactor`, `useContainerWidth`).
- 24-column grid (`COLS` in `graphics.jsx`), vertical compaction, no empty space. Phone keeps the laptop layout (scaled gutters), never stack to one column; user rejected that.
- Login via the portal backend (token in localStorage `skmi-portal-token`). Menu layouts are loaded from `GET /api/spaces` and saved with `PUT /api/spaces` (debounced 400 ms); admin reads other accounts read-only via `/api/spaces/{id}`. Demo accounts and their menus come from `backend/database/seeders/PortalSeeder.php`. Menus and sub menus can have an icon (`icon`, names from `ICON_NAMES` in `graphics.jsx`).
- Live data: the browser calls `/api/sources/<id>/data?periode=` on the portal backend (`frontend/src/api.js`; dev proxy in `vite.config.js` to 127.0.0.1:8010). The backend calls `<base URL>/api/portal/summary` with `X-Portal-Token` (both set on the Sumber data page), caches per source, and keeps the last good payload. Card footer shows live, `data contoh` (no URL/token set), `data lama` (source down), or an error. Marketing API base is `https://api-marketing.cakralab.my.id` (not `marketing.`, that is the SPA).
- Adding a data source field: (1) add it to that app's `routes/portal.php` / `src/portal.js` and deploy, (2) add it to the contract, (3) add one entry in `BUILTIN` (`connectors.js`). Extra sources get metrics automatically (`metricsFor()`). The card picker is two steps: source, then data (plus period for marketing).
- Metric catalog `BUILTIN` in `connectors.js`: `kind` is number | currency | percent | ratio | list | bars.
- Run everything: `npm start` in the repo root (or `mulai.bat`): backend on 8010, frontend on 5181. Backend needs PHP 8.3+; set `PHP_BIN` if `php` on PATH is older.
- Files: `App.jsx` (app, canvas, blocks, inspector, dialogs, icons), `Settings.jsx` (Kelola menu; admin: Sumber data, Pengguna & akses), `api.js` (backend calls), `graphics.jsx` (icons, swatches, templates, row layouts), `seed.js`, `connectors.js`, `index.css`.

## Design rules (user preferences)

- Style: Nunito Sans body, Montserrat headings, Stexo blue `#30419b` (dark `#26347c`), set as `--primary` / `--primary-dark` in `index.css`.
- No emoji. No browser `alert`/`confirm` (use the in-app Dialog). No "AI look": no sparkle icons, eyebrow labels, blur blobs, template marketing copy.
- Motion and hover on interactive elements. Brand name is "SKMI Group".

## Verify

`cd frontend && npm run build` and `cd backend && php artisan test` must pass. Check UI changes in a real browser at desktop and phone width. For endpoints, curl with and without the token (expect 401 without).

## Docs

Project notes are also kept in the user's Obsidian vault, folder `08 Portal Internal`.

## Server access

Server access details (host, user, key) are kept outside this repo; ask the user. Production: back up, show the plan, and get the user's OK before changing anything.
