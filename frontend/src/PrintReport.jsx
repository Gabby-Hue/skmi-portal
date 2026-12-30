import { useEffect, useState } from 'react'
import { PERIODS, evalMetric, fmt, sourceOf } from './connectors'
import { sourceData } from './api'

const LINK_TYPE_LABEL = {
  folder: 'Folder Drive',
  doc: 'Dokumen',
  sheet: 'Spreadsheet',
  slide: 'Presentasi',
  pdf: 'PDF',
  link: 'Tautan',
}

const rupiahFull = n => {
  const num = Number(n) || 0
  const neg = num < 0 ? '-' : ''
  return neg + 'Rp' + Math.abs(num).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const inferKind = (url = '', kind) => {
  if (kind && LINK_TYPE_LABEL[kind]) return kind
  const low = String(url).toLowerCase()
  if (low.includes('drive.google.com/drive') && low.includes('/folders/')) return 'folder'
  if (low.includes('docs.google.com/spreadsheets')) return 'sheet'
  if (low.includes('docs.google.com/document') || low.includes('docs.google.com/forms')) return 'doc'
  if (low.includes('docs.google.com/presentation')) return 'slide'
  if (low.split(/[?#]/)[0].endsWith('.pdf')) return 'pdf'
  if (low.includes('drive.google.com/file')) return 'doc'
  return 'link'
}

const isCurrencyMetric = key => [
  'marketing.omset', 'marketing.realisasi', 'marketing.fee_menunggu', 'marketing.biaya_menunggu',
  'marketing.laba', 'marketing.tren', 'marketing.pengeluaran', 'marketing.reimb_ops',
  'marketing.reimb_tak_terduga', 'marketing.tren_realisasi', 'marketing.biaya_disetujui',
  'quotation.piutang', 'quotation.lewat_tempo', 'quotation.lunas', 'quotation.tren',
].includes(key)

const formatScalar = (m, key) => {
  const v = m.value
  if (m.kind === 'currency' || isCurrencyMetric(key)) return rupiahFull(v)
  if (m.kind === 'percent') return Number(v).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + '%'
  if (m.kind === 'ratio') return `${v[0]} / ${v[1]}`
  return fmt(v)
}

const isSummaryRow = cells => /^(total|jumlah|sisa|saldo|kondisi|grand\s*total)/i.test(String(cells?.[0] ?? '').trim())

const TODAY = new Date().toISOString().slice(0, 10)
const MONTH_YEAR = new Date().toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }).toUpperCase()

/**
 * Laporan cetak PDF formal bergaya tabel perusahaan yang otomatis menyesuaikan isi halaman aktif.
 * Tersembunyi di layar dan tampil penuh saat @media print.
 */
export default function PrintReport({ page, menu, subs = [], isMenuView, isSharedView, owner, user, sources = [], printedAt }) {
  const [payloads, setPayloads] = useState({})
  const blocks = [...(page?.blocks || [])]
    .filter(b => b.type !== 'empty')
    .sort((a, b) => ((b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) || (a.y - b.y) || (a.x - b.x))

  const dataReqs = []
  const seen = new Set()
  for (const b of blocks) {
    if (b.type !== 'data' || !b.metric) continue
    const srcId = sourceOf(b.metric)
    const source = sources.find(s => s.id === srcId)
    if (!source) continue
    const per = PERIODS[srcId] ? b.periode || 'semua' : undefined
    const k = srcId + (per ? '?' + per : '')
    if (!seen.has(k)) {
      seen.add(k)
      dataReqs.push({ key: k, srcId, per })
    }
  }
  const reqSig = dataReqs.map(r => r.key).join('|')

  useEffect(() => {
    if (!reqSig) return
    let live = true
    Promise.all(
      dataReqs.map(r => sourceData(r.srcId, r.per).then(d => [r.key, d], e => [r.key, { error: e.message }]))
    ).then(entries => {
      if (live) setPayloads(Object.fromEntries(entries))
    })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reqSig, page?.id])

  if (!page) return null

  const monthYear = MONTH_YEAR
  const printDate = printedAt || TODAY
  const scopeLabel = isSharedView ? 'RUANG BERSAMA' : (menu?.title || 'PORTAL').toUpperCase()
  const subLabel = isMenuView ? scopeLabel : `${scopeLabel} — ${page.title.toUpperCase()}`

  // Kelompokkan blok ringkasan (data skalar, kotak KPI kecil, progress) berurutan ke satu tabel ringkas.
  const sections = []
  let summaryBuf = []
  const flushSummary = () => {
    if (!summaryBuf.length) return
    sections.push({ kind: 'summary', items: summaryBuf })
    summaryBuf = []
  }

  for (const b of blocks) {
    if (b.type === 'divider' || b.type === 'shape' || b.type === 'sticker' || b.type === 'badge' || b.type === 'embed') {
      continue
    }
    if (b.type === 'data') {
      const srcId = sourceOf(b.metric)
      const source = sources.find(s => s.id === srcId)
      const per = source && PERIODS[srcId] ? b.periode || 'semua' : undefined
      const payload = payloads[srcId + (per ? '?' + per : '')]
      const m = source && payload && !payload.error ? evalMetric(b.metric, source, payload, b) : null
      if (m && (m.kind === 'list' || m.kind === 'bars')) {
        flushSummary()
        sections.push({ kind: 'data-table', block: b, source, per, payload, metric: m })
      } else {
        summaryBuf.push({ kind: 'data', block: b, source, per, payload, metric: m })
      }
      continue
    }
    if (b.type === 'text' && b.small) {
      summaryBuf.push({ kind: 'text-kpi', block: b })
      continue
    }
    if (b.type === 'heading' && b.caption) {
      summaryBuf.push({ kind: 'heading-kpi', block: b })
      continue
    }
    if (b.type === 'progress') {
      summaryBuf.push({ kind: 'progress', block: b })
      continue
    }
    flushSummary()
    sections.push({ kind: b.type, block: b })
  }
  flushSummary()

  return (
    <section className="print-report" aria-label="Format laporan cetak PDF">
      <header className="rpt-head">
        <div className="rpt-top">
          <span>PT SKMI GROUP · PORTAL INTERNAL</span>
          <span>Dicetak oleh {user.name} ({user.admin ? 'Administrator' : user.division}) · {printDate}</span>
        </div>
        <h1>Laporan {page.title}</h1>
        <p className="rpt-sub">
          {subLabel} · PERIODE {monthYear}
          {!isSharedView && owner ? ` · AKUN: ${owner.name.toUpperCase()}` : ''}
        </p>
      </header>

      {!sections.length && (
        <table className="rpt-table">
          <thead><tr><th>Keterangan</th></tr></thead>
          <tbody><tr><td className="c">Belum ada data pada halaman ini.</td></tr></tbody>
        </table>
      )}

      {sections.map((sec, idx) => {
        if (sec.kind === 'summary') {
          return (
            <div key={'sum-' + idx} className="rpt-sec">
              <table className="rpt-table">
                <thead>
                  <tr>
                    <th className="col-no">No</th>
                    <th>Indikator / Keterangan</th>
                    <th>Sumber / Periode</th>
                    <th className="col-val">Nilai / Jumlah</th>
                    <th>Catatan</th>
                  </tr>
                </thead>
                <tbody>
                  {sec.items.map((it, k) => {
                    if (it.kind === 'text-kpi') {
                      return (
                        <tr key={it.block.id}>
                          <td className="c">{k + 1}</td>
                          <td><b>{it.block.title || '-'}</b></td>
                          <td>Catatan Halaman</td>
                          <td className="r"><b>{it.block.body || '-'}</b></td>
                          <td>-</td>
                        </tr>
                      )
                    }
                    if (it.kind === 'heading-kpi') {
                      return (
                        <tr key={it.block.id}>
                          <td className="c">{k + 1}</td>
                          <td><b>{it.block.caption}</b></td>
                          <td>Ringkasan</td>
                          <td className="r"><b>{it.block.text}</b></td>
                          <td>-</td>
                        </tr>
                      )
                    }
                    if (it.kind === 'progress') {
                      return (
                        <tr key={it.block.id}>
                          <td className="c">{k + 1}</td>
                          <td><b>{it.block.label || it.block.title || 'Progres'}</b></td>
                          <td>Progres</td>
                          <td className="r"><b>{it.block.value}%</b></td>
                          <td>{it.block.value >= 100 ? 'SELESAI' : 'BERJALAN'}</td>
                        </tr>
                      )
                    }
                    const { block, source, per, payload, metric } = it
                    const perLabel = per ? `${source.name} (${PERIODS[source.id][per]})` : (source?.name || '-')
                    const note = payload?.error ? payload.error
                      : !source ? 'Akses dibatasi / nonaktif'
                      : payload?.sample ? 'Data contoh'
                      : payload?.stale ? 'Data lama (cache)'
                      : metric?.sub ? metric.sub(payload.data)
                      : 'Data live'
                    const val = metric ? formatScalar(metric, block.metric) : (payload ? '-' : 'Memuat...')
                    return (
                      <tr key={block.id}>
                        <td className="c">{k + 1}</td>
                        <td><b>{block.title || metric?.label || '-'}</b></td>
                        <td>{perLabel}</td>
                        <td className="r"><b>{val}</b></td>
                        <td>{note}</td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="rpt-sum">
                    <td colSpan={3} className="c">Total Indikator Ringkasan</td>
                    <td className="r">{sec.items.length} item</td>
                    <td className="c">TERVERIFIKASI</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )
        }

        if (sec.kind === 'data-table') {
          const { block, source, per, payload, metric } = sec
          const cols = metric.kind === 'bars'
            ? [block.title || 'Kategori', isCurrencyMetric(block.metric) ? 'Nilai (Rp)' : 'Jumlah']
            : metric.cols
          const rows = metric.kind === 'bars'
            ? metric.value.map(([l, n]) => [l, isCurrencyMetric(block.metric) ? rupiahFull(n) : fmt(n)])
            : metric.value
          const rawNums = metric.kind === 'bars' ? metric.value.map(([, n]) => Number(n) || 0) : null
          const sumBars = rawNums ? rawNums.reduce((a, x) => a + x, 0) : 0
          const statusLabel = payload?.sample ? 'Data contoh' : payload?.stale ? 'Data lama' : 'Live'
          return (
            <div key={block.id} className="rpt-sec">
              <div className="rpt-sec-title">
                <b>{block.title || metric.label}</b>
                <span>{source?.name}{per ? ` · ${PERIODS[source.id][per]}` : ''} · {statusLabel}</span>
              </div>
              <table className="rpt-table">
                <thead>
                  <tr>
                    <th className="col-no">No</th>
                    {cols.map((c, ci) => <th key={ci}>{c}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {!rows.length ? (
                    <tr><td colSpan={cols.length + 1} className="c">Belum ada data pada periode ini.</td></tr>
                  ) : rows.map((r, ri) => (
                    <tr key={ri}>
                      <td className="c">{ri + 1}</td>
                      {r.map((cell, ci) => (
                        <td key={ci} className={ci > 0 && /^(rp|-rp|\d)/i.test(String(cell).trim()) ? 'r' : ''}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                {rawNums && rows.length > 0 && (
                  <tfoot>
                    <tr className="rpt-sum">
                      <td colSpan={2} className="c">Total {block.title || metric.label}</td>
                      <td className="r">{isCurrencyMetric(block.metric) ? rupiahFull(sumBars) : fmt(sumBars)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )
        }

        if (sec.kind === 'table') {
          const rows = sec.block.rows || []
          const head = rows[0] || []
          const body = rows.slice(1)
          return (
            <div key={sec.block.id} className="rpt-sec">
              {sec.block.title && <div className="rpt-sec-title"><b>{sec.block.title}</b></div>}
              <table className="rpt-table">
                {head.length > 0 && (
                  <thead>
                    <tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr>
                  </thead>
                )}
                <tbody>
                  {body.map((r, ri) => (
                    <tr key={ri} className={isSummaryRow(r) ? 'rpt-sum' : ''}>
                      {r.map((c, ci) => (
                        <td key={ci} className={/^(rp|-rp|\d+([.,]\d+)?%?)$/i.test(String(c).trim()) ? 'r' : ''}>{c}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }

        if (sec.kind === 'links') {
          const items = (sec.block.links || []).filter(l => l?.[1])
          return (
            <div key={sec.block.id} className="rpt-sec">
              <div className="rpt-sec-title"><b>{sec.block.title || 'Daftar Dokumen & Tautan Drive'}</b><span>{items.length} tautan</span></div>
              <table className="rpt-table">
                <thead>
                  <tr>
                    <th className="col-no">No</th>
                    <th>Nama Folder / Dokumen</th>
                    <th>Jenis</th>
                    <th>Keterangan</th>
                    <th>Tautan (URL)</th>
                  </tr>
                </thead>
                <tbody>
                  {!items.length ? (
                    <tr><td colSpan={5} className="c">Belum ada tautan.</td></tr>
                  ) : items.map((l, i) => {
                    const kind = inferKind(l[1], l[2])
                    return (
                      <tr key={i}>
                        <td className="c">{i + 1}</td>
                        <td><b>{l[0] || LINK_TYPE_LABEL[kind]}</b></td>
                        <td className="c">{LINK_TYPE_LABEL[kind]}</td>
                        <td>{l[3] || '-'}</td>
                        <td className="rpt-url">{l[1]}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )
        }

        if (sec.kind === 'timeline') {
          const items = [...(sec.block.items || [])].sort((a, c) => (a[0] || '').localeCompare(c[0] || ''))
          const now = TODAY
          return (
            <div key={sec.block.id} className="rpt-sec">
              <div className="rpt-sec-title"><b>{sec.block.title || 'Jadwal & Timeline'}</b></div>
              <table className="rpt-table">
                <thead>
                  <tr>
                    <th className="col-no">No</th>
                    <th>Tanggal</th>
                    <th>Agenda / Kegiatan</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it, i) => (
                    <tr key={i}>
                      <td className="c">{i + 1}</td>
                      <td className="c">{it[0] || '-'}</td>
                      <td>{it[1] || '-'}</td>
                      <td className="c"><b>{it[0] && it[0] < now ? 'LEWAT' : 'TERJADWAL'}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }

        if (sec.kind === 'shortcuts') {
          return (
            <div key={sec.block.id} className="rpt-sec">
              <div className="rpt-sec-title"><b>{sec.block.title || 'Daftar Sub Menu'}</b></div>
              <table className="rpt-table">
                <thead>
                  <tr>
                    <th className="col-no">No</th>
                    <th>Nama Halaman</th>
                    <th>Jumlah Elemen</th>
                  </tr>
                </thead>
                <tbody>
                  {subs.map((p, i) => (
                    <tr key={p.id}>
                      <td className="c">{i + 1}</td>
                      <td><b>{p.title}</b></td>
                      <td className="c">{(p.blocks || []).filter(x => x.type !== 'empty').length} blok</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }

        if (sec.kind === 'text' || sec.kind === 'quote') {
          const body = sec.kind === 'quote'
            ? `${sec.block.text || ''}${sec.block.author ? `\n— ${sec.block.author}` : ''}`
            : (sec.block.body || '-')
          return (
            <div key={sec.block.id} className="rpt-sec">
              <table className="rpt-table">
                <thead>
                  <tr><th>{sec.block.title || (sec.kind === 'quote' ? 'Kutipan / Sorotan' : 'Catatan')}</th></tr>
                </thead>
                <tbody>
                  <tr><td className="rpt-pre">{body}</td></tr>
                </tbody>
              </table>
            </div>
          )
        }

        if (sec.kind === 'heading') {
          return <h2 key={sec.block.id} className="rpt-h2">{sec.block.text}</h2>
        }

        if (sec.kind === 'image' && sec.block.src) {
          return (
            <div key={sec.block.id} className="rpt-sec">
              <table className="rpt-table">
                {sec.block.title && <thead><tr><th>{sec.block.title}</th></tr></thead>}
                <tbody><tr><td className="c"><img className="rpt-img" src={sec.block.src} alt={sec.block.title || ''} /></td></tr></tbody>
              </table>
            </div>
          )
        }

        return null
      })}

      <footer className="rpt-foot">
        <table className="rpt-table rpt-sign">
          <tbody>
            <tr>
              <td><b>Dokumen:</b> Portal Internal PT SKMI Group</td>
              <td><b>Disiapkan / Dicetak oleh:</b> {user.name} ({user.admin ? 'Administrator' : user.division})</td>
              <td><b>Tanggal Cetak:</b> {printDate}</td>
            </tr>
          </tbody>
        </table>
      </footer>
    </section>
  )
}
