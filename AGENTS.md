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
| E-Presensi | `D:\Magang\absen\epresensi\server` (Express + MySQL) | VPS, PM2 | `GET /api/portal/summary` written and tested locally; deploy pack in `deploy/` |
| Sistem Marketing | Laravel; local copy `D:\Magang\sistem-marketing\backend` (server copy is not a git repo) | cPanel, API `https://api-marketing.cakralab.my.id` | LIVE since 2026-12-14 (`routes/portal.php`) |
| Quotation | Laravel, repo `sistem-quotation` (deployed by git pull + config/route cache) | cPanel, API `https://api-sistemquotation.cakralab.my.id` | Installed on server 2026-12-14 (`routes/portal.php`), but that API subdomain has no public DNS record, so it is unreachable from outside. Commit `routes/portal.php` + the require line to the quotation repo, else a git-pull deploy may conflict |
| Portal backend | `backend/` (Laravel + MySQL) | cPanel | Auth, per-account spaces in MySQL, and `/api/summary/{source}` proxy with 5m cache + stale fallback + division check |

Next tasks in order:
1. Deploy both packs in `deploy/` and verify the numbers against each app's own admin dashboard with real data.
2. Quotation: get DNS for the quotation API subdomain fixed, then set QUOTATION_URL/TOKEN in `frontend/.env.local`.
3. Portal backend (Laravel, `backend/`): real login (hashed passwords), per-account layouts in MySQL instead of localStorage, proxy that calls each endpoint with its token, cache 5 minutes, filter by division.
4. Frontend: replace `loadSummary()` in `frontend/src/connectors.js` with a fetch to the portal backend; show loading and error states.

## Hard rules

- Integration is read-only and aggregate-only. Endpoints never return personal data (names of customers, photos, phone, location). Exception: sales names in `top_marketing`.
- Every endpoint checks header `X-Portal-Token` against `PORTAL_TOKEN` in that app's `.env`, constant-time compare, min 32 chars, 401 otherwise. Tokens never in git or chat.
- Do not modify the other apps' repos beyond adding the summary route unless the user asks. Develop and test locally first; never edit production servers directly. Ship as an upload pack in `deploy/` with a `CARA-PASANG.txt` (backup, replace, env, restart, curl test, rollback).
- Counting rules must match the source app's own dashboard, not be reinvented. Presensi: `src/utils/dayCount.ts` (present beats leave, `[TELAT]`/`[LEMBUR]` are not leave, rejected ignored, late = clock-in after office `late_deadline`, default 10:00). Marketing: omset = deal/finish/close, realisasi = finish only, laba = omset - HPP - overhead - komisi - approved expenses.
- Access per division lives in `SOURCE_ACCESS` (`frontend/src/connectors.js`): presensi -> HRD GA, marketing -> Finance, admin sees all. The backend must enforce the same, not only the UI.
- Survive app updates: in each app the endpoint lives in its own file (presensi: `server/src/portal.js` + one `require` line in `index.js`; marketing: `routes/portal.php` + one `require` line at the end of `routes/api.php` + `services.portal.token` in `config/services.php`, read via config() so `config:cache` works). Any update pack for those apps must keep that file and line. The portal backend must keep the last good payload and show it with its `updated_at` plus a "data lama" note when an endpoint fails or returns an unexpected shape; one broken source must never break the page.
- Never commit `D:\Magang\absen\epresensi\cpanel\mailbox-credentials.txt` or any `.env`.

## Frontend facts

- React 19 + Vite, `react-grid-layout` 2.4 (v2 API: `gridConfig`, `dragConfig`, `resizeConfig`, `verticalCompactor`, `useContainerWidth`).
- 24-column grid (`COLS` in `graphics.jsx`), vertical compaction, no empty space. Phone keeps the laptop layout (scaled gutters), never stack to one column; user rejected that.
- State in localStorage key `skmi-portal-v1`; session user id in sessionStorage `uid`. Seed users in `seed.js` (plaintext demo passwords, prototype only).
- Live data (dev): `vite.config.js` proxies `/sources/<app>` to `<APP>_URL/api/portal/summary` and adds `X-Portal-Token` from `<APP>_TOKEN` in `frontend/.env.local` (gitignored; template `.env.example`). `getSummary()` caches 5 min per source; card footer shows state: live, `data contoh` (source not configured), `data lama` (source down, last good payload from localStorage), or an error. Marketing API base is `https://api-marketing.cakralab.my.id` (not `marketing.`, that is the SPA).
- Adding a data source field: (1) add it to that app's `routes/portal.php` / `src/portal.js` and deploy, (2) add it to the contract, (3) add one `METRICS` entry. The card picker is two steps: source app, then data.
- Metric catalog `METRICS` in `connectors.js`: `kind` is number | currency | percent | ratio | list | bars. Adding a metric = one entry there plus the field in the contract.
- Files: `App.jsx` (app, canvas, blocks, inspector, dialogs), `graphics.jsx` (icons, swatches, templates, row layouts), `seed.js`, `connectors.js`, `index.css`.

## Design rules (user preferences)

- Style: PCM Piping tokens. Nunito Sans body, Montserrat headings, blue `#1d4ed8` / `#1e40af` / navy.
- No emoji. No browser `alert`/`confirm` (use the in-app Dialog). No "AI look": no sparkle icons, eyebrow labels, blur blobs, template marketing copy.
- Motion and hover on interactive elements. Brand name is "SKMI Group".

## Verify

`cd frontend && npm run build` must pass. Check UI changes in a real browser at desktop and phone width. For endpoints, curl with and without the token (expect 401 without).

## Docs

Project notes are also kept in the user's Obsidian vault, folder `08 Portal Internal`.

## Server access

Server access details (host, user, key) are kept outside this repo; ask the user. Production: back up, show the plan, and get the user's OK before changing anything.
