// Data aplikasi: katalog metrik untuk blok "Data aplikasi".
// Data diambil lewat backend portal (GET /api/sources/{id}/data?periode=); backend juga memeriksa akses divisi
// dan menyimpan data terakhir yang berhasil bila sumber sedang gagal.
// Bentuk ringkasan bawaan mengikuti ../docs/kontrak-endpoint.md. Sumber yang ditambah lewat halaman
// Sumber data mendapat metrik otomatis dari isinya (metricsFor di bawah).

// Sources whose endpoint accepts ?periode= (semua | tahun | bulan).
export const PERIODS = { marketing: { semua: 'Semua periode', tahun: 'Tahun ini', bulan: 'Bulan ini' } }

// Metrics picked from the existing admin dashboards:
// presensi: AdminDashboard "Hari ini" (dayStatus: hadir / izin-sakit / belum absen), tab Persetujuan, Kehadiran per PT, Grafik.
// marketing: DashboardController@admin (omset, realisasi, target & capaian, status transaksi, fee, biaya, laba bersih, performa per marketing).
const BUILTIN = {
  'presensi.hadir': { source: 'presensi', label: 'Hadir hari ini', kind: 'ratio', get: d => [d.hadir, d.total_karyawan] },
  'presensi.hadir_pct': { source: 'presensi', label: 'Persentase hadir hari ini', kind: 'percent', get: d => d.total_karyawan ? Math.round(d.hadir / d.total_karyawan * 1000) / 10 : 0, sub: d => `${d.hadir} dari ${d.total_karyawan} karyawan` },
  'presensi.total_karyawan': { source: 'presensi', label: 'Total karyawan', kind: 'number', get: d => d.total_karyawan },
  'presensi.terlambat': { source: 'presensi', label: 'Terlambat hari ini', kind: 'number', get: d => d.terlambat },
  'presensi.izin_sakit': { source: 'presensi', label: 'Izin / sakit hari ini', kind: 'number', get: d => d.izin_sakit },
  'presensi.belum_absen': { source: 'presensi', label: 'Belum absen', kind: 'number', get: d => d.belum_absen },
  'presensi.persetujuan': { source: 'presensi', label: 'Pengajuan menunggu persetujuan', kind: 'number', get: d => d.menunggu_persetujuan },
  'presensi.daftar_izin': { source: 'presensi', label: 'Daftar izin / sakit hari ini', kind: 'list', cols: ['Nama', 'Departemen', 'Alasan', 'Status'], get: d => (d.daftar_izin || []).map(r => [r.nama || '-', r.departemen || '-', r.alasan || '-', r.status || '-']) },
  'presensi.per_departemen': { source: 'presensi', label: 'Kehadiran per departemen', kind: 'list', cols: ['Departemen', 'Hadir', 'Total'], get: d => d.per_departemen.map(r => [r.nama, r.hadir, r.total]) },
  'presensi.tren': { source: 'presensi', label: 'Kehadiran 7 hari terakhir', kind: 'bars', get: d => d.tren_7_hari.map(r => [r.tanggal.slice(5), r.hadir]) },

  'marketing.omset': { source: 'marketing', label: 'Omset', kind: 'currency', get: d => d.omset },
  'marketing.capaian': { source: 'marketing', label: 'Capaian target', kind: 'percent', get: d => d.capaian_pct, sub: d => `Target ${rupiah(d.target_omset)}` },
  'marketing.realisasi': { source: 'marketing', label: 'Sudah lunas', kind: 'currency', get: d => d.realisasi, sub: d => `Belum lunas ${rupiah(d.belum_lunas)}` },
  'marketing.transaksi': { source: 'marketing', label: 'Transaksi per status', kind: 'list', cols: ['Status', 'Jumlah'], get: d => Object.entries(d.transaksi_per_status) },
  'marketing.customer_baru': { source: 'marketing', label: 'Customer baru', kind: 'number', get: d => d.customer_baru },
  'marketing.fee_menunggu': { source: 'marketing', label: 'Fee menunggu pencairan', kind: 'currency', get: d => d.fee_menunggu },
  'marketing.biaya_menunggu': { source: 'marketing', label: 'Biaya operasional menunggu', kind: 'currency', get: d => d.biaya_menunggu },
  'marketing.laba': { source: 'marketing', label: 'Laba bersih', kind: 'currency', get: d => d.laba_bersih },
  'marketing.top': { source: 'marketing', label: 'Performa marketing', kind: 'list', cols: ['Nama', 'Omset', 'Capaian'], get: d => d.top_marketing.map(r => [r.nama, rupiah(r.omset), r.capaian_pct.toLocaleString('id-ID') + '%']) },
  'marketing.tren': { source: 'marketing', label: 'Omset per bulan', kind: 'bars', get: d => d.tren_bulanan.map(r => [r.bulan, r.omset]) },
  'marketing.sales': { source: 'marketing', label: 'Sales marketing', kind: 'number', get: d => d.sales_total, sub: d => d.sales_aktif + ' aktif' },
  'marketing.deal_finish': { source: 'marketing', label: 'Transaksi deal / finish', kind: 'number', get: d => d.transaksi_deal + d.transaksi_finish, sub: d => `${d.transaksi_finish} finish, ${d.transaksi_deal} deal` },
  'marketing.pengeluaran': { source: 'marketing', label: 'Total pengeluaran biaya', kind: 'currency', get: d => d.biaya_total, sub: d => `${d.biaya_pengajuan} pengajuan, ${rupiah(d.biaya_menunggu)} pending` },
  'marketing.terbayar': { source: 'marketing', label: 'Persentase terbayar', kind: 'percent', get: d => d.terbayar_pct, sub: d => 'Piutang ' + rupiah(d.belum_lunas) },
  'marketing.reimb_ops': { source: 'marketing', label: 'Reimbursement operasional', kind: 'currency', get: d => d.biaya_operasional, sub: d => d.biaya_klaim_disetujui + ' klaim disetujui' },
  'marketing.reimb_tak_terduga': { source: 'marketing', label: 'Reimbursement tak terduga', kind: 'currency', get: d => d.biaya_tak_terduga },
  'marketing.tren_realisasi': { source: 'marketing', label: 'Realisasi (lunas) per bulan', kind: 'bars', get: d => d.tren_bulanan.map(r => [r.bulan, r.realisasi]) },
  'marketing.per_cabang': { source: 'marketing', label: 'Omset per cabang', kind: 'list', cols: ['Cabang', 'Omset'], get: d => d.omset_per_cabang.map(r => [r.nama, rupiah(r.omset)]) },
  'marketing.per_pt': { source: 'marketing', label: 'Omset per PT', kind: 'list', cols: ['PT', 'Omset'], get: d => d.omset_per_pt.map(r => [r.nama, rupiah(r.omset)]) },
  'marketing.sumber_customer': { source: 'marketing', label: 'Customer direct vs affiliate', kind: 'list', cols: ['Sumber', 'Customer'], get: d => [['Direct', d.customer_direct], ['Affiliate', d.customer_affiliate]] },
  'marketing.klik': { source: 'marketing', label: 'Klik link affiliate', kind: 'number', get: d => d.klik_affiliate },
  'marketing.aktivitas': { source: 'marketing', label: 'Aktivitas sales', kind: 'number', get: d => d.aktivitas },
  'marketing.fee_dibayar': { source: 'marketing', label: 'Fee sudah dibayar', kind: 'percent', get: d => d.fee_dibayar_pct, sub: d => `${rupiah(d.fee_dibayar)} dari ${rupiah(d.fee_total)}` },
  'marketing.biaya_disetujui': { source: 'marketing', label: 'Biaya operasional disetujui', kind: 'currency', get: d => d.biaya_disetujui },
  'marketing.belum_lunas': { source: 'marketing', label: 'Belum lunas (piutang)', kind: 'currency', get: d => d.belum_lunas },
  'marketing.target': { source: 'marketing', label: 'Target omset', kind: 'currency', get: d => d.target_omset },
  'marketing.fee_total': { source: 'marketing', label: 'Total fee', kind: 'currency', get: d => d.fee_total },
  'marketing.fee_dibayar_rp': { source: 'marketing', label: 'Fee sudah dibayar (Rp)', kind: 'currency', get: d => d.fee_dibayar },
  'marketing.biaya_pengajuan': { source: 'marketing', label: 'Jumlah pengajuan biaya', kind: 'number', get: d => d.biaya_pengajuan },

  // quotation: Api\DashboardController@index (admin). Money is rupiah only.
  'quotation.bulan_ini': { source: 'quotation', label: 'Quotation bulan ini', kind: 'number', get: d => d.quotation_bulan_ini, sub: d => 'Nilai ' + rupiah(d.nilai_quotation_bulan_ini) },
  'quotation.nilai_bulan_ini': { source: 'quotation', label: 'Nilai quotation bulan ini', kind: 'currency', get: d => d.nilai_quotation_bulan_ini, sub: d => d.quotation_bulan_ini + ' quotation' },
  'quotation.sukses': { source: 'quotation', label: 'Quotation sukses', kind: 'percent', get: d => d.quotation_sukses_pct, sub: d => d.quotation_sukses + ' sudah jadi invoice' },
  'quotation.sukses_count': { source: 'quotation', label: 'Quotation sukses (jumlah)', kind: 'number', get: d => d.quotation_sukses },
  'quotation.piutang': { source: 'quotation', label: 'Piutang belum lunas', kind: 'currency', get: d => d.piutang, sub: d => d.piutang_count + ' invoice' },
  'quotation.piutang_count': { source: 'quotation', label: 'Jumlah invoice piutang', kind: 'number', get: d => d.piutang_count },
  'quotation.lewat_tempo': { source: 'quotation', label: 'Lewat jatuh tempo', kind: 'currency', get: d => d.lewat_tempo, sub: d => d.lewat_tempo_count + ' invoice' },
  'quotation.lewat_tempo_count': { source: 'quotation', label: 'Jumlah invoice lewat tempo', kind: 'number', get: d => d.lewat_tempo_count },
  'quotation.lunas': { source: 'quotation', label: 'Lunas bulan ini', kind: 'currency', get: d => d.lunas_bulan_ini },
  'quotation.draft': { source: 'quotation', label: 'Draft belum dicetak', kind: 'number', get: d => d.draft_quotation + d.draft_invoice, sub: d => `${d.draft_quotation} quotation, ${d.draft_invoice} invoice` },
  'quotation.draft_quotation': { source: 'quotation', label: 'Draft quotation', kind: 'number', get: d => d.draft_quotation },
  'quotation.draft_invoice': { source: 'quotation', label: 'Draft invoice', kind: 'number', get: d => d.draft_invoice },
  'quotation.pengajuan': { source: 'quotation', label: 'Pengajuan invoice menunggu', kind: 'number', get: d => d.pengajuan_invoice },
  'quotation.umur': { source: 'quotation', label: 'Umur piutang', kind: 'list', cols: ['Jatuh tempo', 'Nilai'], get: d => [['Belum jatuh tempo', d.umur_piutang.belum_jatuh_tempo], ['Lewat 1-30 hari', d.umur_piutang.lewat_1_30], ['Lewat 31-60 hari', d.umur_piutang.lewat_31_60], ['Lewat 60 hari', d.umur_piutang.lewat_60]].map(([l, n]) => [l, rupiah(n)]) },
  'quotation.tren': { source: 'quotation', label: 'Tagihan terbit per bulan', kind: 'bars', get: d => d.tren_bulanan.map(r => [r.bulan, r.tagihan]) },
  'quotation.tren_quotation': { source: 'quotation', label: 'Nilai quotation per bulan', kind: 'bars', get: d => d.tren_bulanan.map(r => [r.bulan, r.quotation]) },
  'quotation.tren_lunas': { source: 'quotation', label: 'Pelunasan per bulan', kind: 'bars', get: d => d.tren_bulanan.map(r => [r.bulan, r.lunas]) },
}

// Exact rupiah (matches the source dashboards); only billions are shortened so cards stay readable.
export const rupiah = n => (n < 0 ? '-Rp ' : 'Rp ') + (Math.abs(n) >= 1e9 ? (Math.abs(n) / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + ' M' : Math.round(Math.abs(n)).toLocaleString('id-ID'))


/**
 * Parse angka dari sel tabel secara aman: mendukung angka biasa, Rupiah (Rp 1.500.000),
 * persen (75%), dan pemisah ribuan Indonesia (1.250,50) tanpa menganggap tanggal/kode sebagai angka.
 */
export function parseNumeric(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (v === '' || v === null || v === undefined || typeof v === 'boolean') return null
  let s = String(v).trim()
  if (!s) return null
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(s) || /^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/.test(s)) return null
  s = s.replace(/\s+/g, '')
  const neg = s.startsWith('-') || s.startsWith('(') && s.endsWith(')')
  s = s.replace(/^[-+(]+|[)%]+$/g, '').replace(/^rp/i, '').replace(/rp$/i, '')
  if (!s || !/^\d[\d.,]*$/.test(s)) return null
  // Pola ribuan Indonesia: titik tiap 3 digit (1.500.000 atau 1.500.000,25)
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) {
    s = s.replace(/\./g, '').replace(',', '.')
  } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) {
    s = s.replace(/,/g, '')
  } else if (/^\d+,\d{1,4}$/.test(s)) {
    s = s.replace(',', '.')
  } else if ((s.match(/\./g) || []).length > 1) {
    return null
  }
  const n = Number(s)
  if (!Number.isFinite(n)) return null
  return neg ? -n : n
}

const isNum = v => parseNumeric(v) !== null
const toNum = v => parseNumeric(v) ?? 0
const fmt = n => (Math.abs(n) >= 1e6 ? rupiah(n) : Number(n).toLocaleString('id-ID', { maximumFractionDigits: 2 }))
const formatCell = v => (v === null || v === undefined || v === '' ? '-' : typeof v === 'number' ? fmt(v) : String(v))

/** Saring dan pilih kolom/baris tabel sesuai pengaturan blok Data aplikasi. */
export function filterAndSliceRows(payload, block) {
  const allCols = payload?.columns || []
  const allRows = payload?.rows || []
  const allNums = payload?.row_numbers || []

  const chosen = Array.isArray(block?.cols) && block.cols.length
    ? block.cols.filter(c => allCols.includes(c))
    : allCols
  const cols = chosen.length ? chosen : allCols

  const fCol = block?.filter_col && allCols.includes(block.filter_col) ? block.filter_col : ''
  const fOp = block?.filter_op || 'contains'
  const fVal = String(block?.filter_val ?? '').trim()
  const fLow = fVal.toLowerCase()

  const filtered = []
  allRows.forEach((row, idx) => {
    if (fCol) {
      const raw = String(row?.[fCol] ?? '').trim()
      const low = raw.toLowerCase()
      if (fOp === 'not_empty' && !raw) return
      if (fOp === 'contains' && fLow && !low.includes(fLow)) return
      if (fOp === 'equals' && low !== fLow) return
      if (fOp === 'not_equals' && low === fLow) return
      if (fOp === 'gt') {
        const a = parseNumeric(raw), b = parseNumeric(fVal)
        if (a === null || b === null || !(a > b)) return
      }
      if (fOp === 'lt') {
        const a = parseNumeric(raw), b = parseNumeric(fVal)
        if (a === null || b === null || !(a < b)) return
      }
    }
    filtered.push({ row, rowNumber: allNums[idx] ?? null })
  })

  const start = Math.max(0, (Number(block?.row_start) || 1) - 1)
  const limit = Math.max(1, Math.min(500, Number(block?.row_limit) || 50))
  const sliced = filtered.slice(start, start + limit)

  return {
    cols,
    rows: sliced.map(x => x.row),
    rowNumbers: sliced.map(x => x.rowNumber),
    filteredRows: filtered.map(x => x.row),
    totalMatched: filtered.length,
  }
}

// Field payload yang sudah punya definisi bawaan di BUILTIN agar tidak muncul ganda saat auto-deteksi.
const BUILTIN_FIELDS = {
  presensi: new Set(['total_karyawan', 'hadir', 'terlambat', 'izin_sakit', 'belum_absen', 'menunggu_persetujuan', 'daftar_izin', 'per_departemen', 'tren_7_hari']),
  marketing: new Set(['omset', 'realisasi', 'belum_lunas', 'terbayar_pct', 'target_omset', 'capaian_pct', 'transaksi_deal', 'transaksi_finish', 'sales_total', 'sales_aktif', 'transaksi_per_status', 'customer_baru', 'customer_direct', 'customer_affiliate', 'klik_affiliate', 'aktivitas', 'fee_total', 'fee_dibayar', 'fee_dibayar_pct', 'fee_menunggu', 'biaya_menunggu', 'biaya_total', 'biaya_pengajuan', 'biaya_disetujui', 'biaya_klaim_disetujui', 'biaya_operasional', 'biaya_tak_terduga', 'laba_bersih', 'top_marketing', 'omset_per_cabang', 'omset_per_pt', 'tren_bulanan']),
  quotation: new Set(['quotation_bulan_ini', 'nilai_quotation_bulan_ini', 'quotation_sukses', 'quotation_sukses_pct', 'draft_quotation', 'draft_invoice', 'piutang', 'piutang_count', 'lewat_tempo', 'lewat_tempo_count', 'lunas_bulan_ini', 'pengajuan_invoice', 'umur_piutang', 'tren_bulanan']),
}
const META_FIELDS = new Set(['updated_at', 'periode'])

/**
 * Metrik yang tersedia untuk satu sumber, dibuat dari data aslinya.
 * - Sumber bawaan (presensi, marketing, quotation): metrik tetap di atas + field tambahan apa pun dari endpoint.
 * - Ringkasan SKMI lain: setiap angka, daftar/tabel array objek, atau objek ringkasan jadi metrik otomatis.
 * - Tabel (Sheet, CSV, API): jumlah baris, tabel, total tiap kolom angka, grafik batang per kolom teks.
 * Kunci metrik selalu "{idSumber}.{nama}" supaya blok tahu sumbernya.
 */
export function metricsFor(source, payload) {
  const out = {}
  const pre = source.id + '.'
  if (source.kind === 'summary') {
    const fixed = Object.entries(BUILTIN).filter(([k]) => k.startsWith(pre))
    fixed.forEach(([k, m]) => { out[k] = m })
    const skip = BUILTIN_FIELDS[source.id]
    const d = payload?.data || {}
    Object.entries(d).forEach(([f, v]) => {
      if (META_FIELDS.has(f) || skip?.has(f)) return
      if (isNum(v)) {
        out[pre + 'f:' + f] = { label: label(f), kind: 'number', get: x => Number(x[f]) }
      } else if (Array.isArray(v)) {
        const first = v[0]
        if (first && typeof first === 'object' && !Array.isArray(first)) {
          const cols = Object.keys(first).slice(0, 6)
          out[pre + 'list:' + f] = {
            label: label(f), kind: 'list', cols: cols.map(label),
            get: x => (Array.isArray(x[f]) ? x[f] : []).slice(0, 50).map(r => cols.map(c => formatCell(r?.[c]))),
          }
        } else if (v.length === 0) {
          out[pre + 'list:' + f] = { label: label(f), kind: 'list', cols: [], get: () => [] }
        }
      } else if (v && typeof v === 'object') {
        out[pre + 'obj:' + f] = {
          label: label(f), kind: 'list', cols: ['Keterangan', 'Nilai'],
          get: x => Object.entries(x[f] && typeof x[f] === 'object' ? x[f] : {}).map(([k, val]) => [label(k), formatCell(val)]),
        }
      }
    })
    return out
  }
  const cols = payload?.columns || [], rows = payload?.rows || []
  const numeric = cols.filter(c => rows.length && rows.every(r => r[c] === '' || r[c] == null || isNum(r[c])) && rows.some(r => isNum(r[c])))
  const text = cols.filter(c => !numeric.includes(c))
  out[pre + 'count'] = {
    label: 'Jumlah baris',
    kind: 'number',
    get: (_, r, block) => (block ? filterAndSliceRows(payload, block).totalMatched : r.length),
  }
  out[pre + 'table'] = {
    label: 'Tabel',
    kind: 'list',
    cols,
    eval: block => {
      const res = filterAndSliceRows(payload, block)
      return {
        cols: res.cols,
        value: res.rows.map(x => res.cols.map(c => x[c] ?? '')),
        rowNumbers: res.rowNumbers,
        totalMatched: res.totalMatched,
      }
    },
    get: (_, r) => r.slice(0, 50).map(x => cols.map(c => x[c] ?? '')),
  }
  numeric.forEach(c => {
    out[pre + 'sum:' + c] = {
      label: 'Total ' + c,
      kind: 'number',
      get: (_, r, block) => (block ? filterAndSliceRows(payload, block).filteredRows : r).reduce((a, x) => a + toNum(x[c]), 0),
    }
  })
  if (text[0]) numeric.forEach(c => {
    out[pre + 'bars:' + c] = {
      label: `${c} per ${text[0]}`,
      kind: 'bars',
      get: (_, r, block) => (block ? filterAndSliceRows(payload, block).rows : r).slice(0, 15).map(x => [String(x[text[0]] ?? ''), toNum(x[c])]),
    }
  })
  return out
}

const label = f => f.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())

/** Hitung nilai metrik dari payload backend; null bila metrik tidak cocok lagi dengan datanya. */
export function evalMetric(key, source, payload, block = null) {
  if (!payload) return null
  const m = metricsFor(source, payload)[key]
  if (!m) return null
  if (m.eval) return { ...m, ...m.eval(block) }
  return { ...m, value: m.get(payload.data || {}, payload.rows || [], block) }
}

export const sourceOf = key => (key || '').split('.')[0]
export { fmt }
