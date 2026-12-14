// Data aplikasi: metric catalog + sample payloads.
// The payload shapes are the contract for GET /api/portal/summary on each app (see ../docs/kontrak-endpoint.md).
// MOCK below is shown only when a source is not configured in .env.local (see .env.example).

// Who may see which source. Division names match the portal accounts.
export const SOURCE_ACCESS = {
  presensi: ['HRD GA'],
  marketing: ['Finance'],
}
export const canSee = (user, source) => user.admin || SOURCE_ACCESS[source]?.includes(user.division)

export const SOURCES = { presensi: 'E-Presensi', marketing: 'Sistem Marketing' }

// Metrics picked from the existing admin dashboards:
// presensi: AdminDashboard "Hari ini" (dayStatus: hadir / izin-sakit / belum absen), tab Persetujuan, Kehadiran per PT, Grafik.
// marketing: DashboardController@admin (omset, realisasi, target & capaian, status transaksi, fee, biaya, laba bersih, performa per marketing).
export const METRICS = {
  'presensi.hadir': { source: 'presensi', label: 'Hadir hari ini', kind: 'ratio', get: d => [d.hadir, d.total_karyawan] },
  'presensi.terlambat': { source: 'presensi', label: 'Terlambat hari ini', kind: 'number', get: d => d.terlambat },
  'presensi.izin_sakit': { source: 'presensi', label: 'Izin / sakit hari ini', kind: 'number', get: d => d.izin_sakit },
  'presensi.belum_absen': { source: 'presensi', label: 'Belum absen', kind: 'number', get: d => d.belum_absen },
  'presensi.persetujuan': { source: 'presensi', label: 'Pengajuan menunggu persetujuan', kind: 'number', get: d => d.menunggu_persetujuan },
  'presensi.per_departemen': { source: 'presensi', label: 'Kehadiran per departemen', kind: 'list', cols: ['Departemen', 'Hadir', 'Total'], get: d => d.per_departemen.map(r => [r.nama, r.hadir, r.total]) },
  'presensi.tren': { source: 'presensi', label: 'Kehadiran 7 hari terakhir', kind: 'bars', get: d => d.tren_7_hari.map(r => [r.tanggal.slice(5), r.hadir]) },

  'marketing.omset': { source: 'marketing', label: 'Omset bulan ini', kind: 'currency', get: d => d.omset },
  'marketing.capaian': { source: 'marketing', label: 'Capaian target', kind: 'percent', get: d => d.capaian_pct, sub: d => `Target ${rupiah(d.target_omset)}` },
  'marketing.realisasi': { source: 'marketing', label: 'Sudah lunas', kind: 'currency', get: d => d.realisasi, sub: d => `Belum lunas ${rupiah(d.belum_lunas)}` },
  'marketing.transaksi': { source: 'marketing', label: 'Transaksi per status', kind: 'list', cols: ['Status', 'Jumlah'], get: d => Object.entries(d.transaksi_per_status) },
  'marketing.customer_baru': { source: 'marketing', label: 'Customer baru bulan ini', kind: 'number', get: d => d.customer_baru },
  'marketing.fee_menunggu': { source: 'marketing', label: 'Fee menunggu pencairan', kind: 'currency', get: d => d.fee_menunggu },
  'marketing.biaya_menunggu': { source: 'marketing', label: 'Biaya operasional menunggu', kind: 'currency', get: d => d.biaya_menunggu },
  'marketing.laba': { source: 'marketing', label: 'Laba bersih bulan ini', kind: 'currency', get: d => d.laba_bersih },
  'marketing.top': { source: 'marketing', label: 'Performa marketing', kind: 'list', cols: ['Nama', 'Omset', 'Capaian'], get: d => d.top_marketing.map(r => [r.nama, rupiah(r.omset), r.capaian_pct + '%']) },
  'marketing.tren': { source: 'marketing', label: 'Omset per bulan', kind: 'bars', get: d => d.tren_bulanan.map(r => [r.bulan, r.omset]) },
}

export const rupiah = n => 'Rp ' + (n >= 1e9 ? (n / 1e9).toFixed(2).replace('.', ',') + ' M' : n >= 1e6 ? Math.round(n / 1e6) + ' jt' : Math.round(n).toLocaleString('id-ID'))

// Fictional sample data in the exact contract shape.
const MOCK = {
  presensi: {
    updated_at: '2026-12-14T08:45:00+07:00',
    total_karyawan: 86, hadir: 71, terlambat: 6, izin_sakit: 5, belum_absen: 10, menunggu_persetujuan: 3,
    per_departemen: [{ nama: 'Operasional', hadir: 32, total: 36 }, { nama: 'Marketing', hadir: 18, total: 22 }, { nama: 'Finance', hadir: 9, total: 10 }, { nama: 'HRD GA', hadir: 12, total: 18 }],
    tren_7_hari: [['2026-12-08', 79], ['2026-12-09', 81], ['2026-12-10', 77], ['2026-12-11', 80], ['2026-12-12', 74], ['2026-12-13', 40], ['2026-12-14', 71]].map(([tanggal, hadir]) => ({ tanggal, hadir })),
  },
  marketing: {
    updated_at: '2026-12-14T08:40:00+07:00',
    omset: 1_840_000_000, realisasi: 1_210_000_000, belum_lunas: 630_000_000, target_omset: 2_500_000_000, capaian_pct: 73.6,
    transaksi_per_status: { deal: 14, finish: 22, close: 5, batal: 2 }, customer_baru: 37,
    fee_menunggu: 48_500_000, biaya_menunggu: 12_300_000, laba_bersih: 412_000_000,
    top_marketing: [{ nama: 'Dimas', omset: 520_000_000, capaian_pct: 104 }, { nama: 'Putri', omset: 410_000_000, capaian_pct: 82 }, { nama: 'Yoga', omset: 260_000_000, capaian_pct: 52 }],
    tren_bulanan: ['Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'].map((bulan, i) => ({ bulan, omset: [1.2, 1.5, 1.1, 1.9, 2.1, 1.84][i] * 1e9 })),
  },
}

// Real data via /sources/<app> (vite proxy). The last good payload is kept so one broken source still shows numbers.
// Not configured (proxy missing -> 404 from vite) falls back to the sample data, labelled as such.
const cache = {}
export async function loadSummary(source) {
  const key = 'summary-' + source
  try {
    const r = await fetch('/sources/' + source)
    const ok = r.ok && (r.headers.get('content-type') || '').includes('json')
    // No proxy for this source: vite answers with index.html (200) or 404.
    if (!ok && (r.status === 404 || r.ok)) return { data: MOCK[source], state: 'contoh' }
    if (!ok) throw new Error('HTTP ' + r.status)
    const data = await r.json()
    if (!data.updated_at) throw new Error('bentuk data tidak sesuai')
    localStorage.setItem(key, JSON.stringify(data))
    return { data, state: 'live' }
  } catch (e) {
    const last = JSON.parse(localStorage.getItem(key) || 'null')
    return last ? { data: last, state: 'lama' } : { data: null, state: 'gagal', error: e.message }
  }
}
// One request per source per 5 minutes, shared by every block on the page.
export function getSummary(source) {
  const hit = cache[source]
  if (hit && Date.now() - hit.at < 5 * 60e3) return hit.p
  const p = loadSummary(source)
  cache[source] = { at: Date.now(), p }
  return p
}
