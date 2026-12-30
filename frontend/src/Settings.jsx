// Halaman pengaturan: Kelola menu (semua akun + ruang bersama admin), Sumber data dan Pengguna & akses (admin).
import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from './graphics'
import { metricsFor } from './connectors'
import { moveNavItem } from './navOrder'
import { api } from './api'

const uid = () => Math.random().toString(36).slice(2, 9)
const swap = (arr, i, j) => { if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]] }

export const SYS_PAGES = {
  menu: { title: 'Kelola menu', icon: 'menu', admin: false },
  sheets: { title: 'Spreadsheet Saya', icon: 'sheet', admin: false },
  sources: { title: 'Sumber data', icon: 'database', admin: true },
  users: { title: 'Pengguna & akses', icon: 'users', admin: true },
}

function Head({ title, sub, children }) {
  return (
    <div className="pagehead">
      <div><nav className="crumb" aria-label="Lokasi"><span>Pengaturan</span></nav><h1>{title}</h1>{sub && <p className="muted set-sub">{sub}</p>}</div>
      {children}
    </div>
  )
}

function Name({ value, onSave, label }) {
  const [v, setV] = useState(value)
  const focused = useRef(false)
  useEffect(() => { if (!focused.current) setV(value) }, [value])
  const done = () => { focused.current = false; const t = v.trim(); t && t !== value ? onSave(t) : setV(value) }
  return <input className="set-name" aria-label={label} value={v} onFocus={() => { focused.current = true }} onChange={e => setV(e.target.value)} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { focused.current = false; setV(value); e.currentTarget.blur() } }} />
}

function IconBtn({ icon, label, onClick, disabled, danger }) {
  return <button className={'ghost xs iconbtn' + (danger ? ' danger' : '')} title={label} aria-label={label} disabled={disabled} onClick={onClick}>{icon}</button>
}
const UP = <span className="arw up" aria-hidden="true" />, DOWN = <span className="arw" aria-hidden="true" />

/* ---------- Kelola menu ---------- */
function MenuTreeCard({ title, emptyText, menus, save, ask, go, canEdit, addPlaceholder, addLabel, divisions, users = [], showDivisions, onShareMenu }) {
  const [newMenu, setNewMenu] = useState('')
  const [drag, setDrag] = useState(null) // { kind: 'menu'|'page', id, menuId? }
  const [over, setOver] = useState(null) // { kind, id }
  const blocksOf = p => (p.blocks || []).filter(b => b.type !== 'empty').length
  const addMenu = e => {
    e.preventDefault()
    const t = newMenu.trim()
    if (!t) return
    save(ms => ms.push({ id: uid(), title: t, ...(showDivisions ? { divisions: [], users: [] } : {}), pages: [], blocks: [{ id: uid(), type: 'shortcuts', x: 0, y: 0, w: 24, h: 6, title: 'Sub menu' }] }))
    setNewMenu('')
  }
  const toggleDiv = (i, div) => save(ms => {
    const cur = Array.isArray(ms[i].divisions) ? ms[i].divisions : []
    ms[i].divisions = cur.includes(div) ? cur.filter(d => d !== div) : [...cur, div]
  })
  const toggleUser = (i, uidStr) => save(ms => {
    const cur = Array.isArray(ms[i].users) ? ms[i].users.map(String) : []
    ms[i].users = cur.includes(uidStr) ? cur.filter(x => x !== uidStr) : [...cur, uidStr]
  })
  const nonAdmins = users.filter(u => !u.admin)
  return (
    <div className="set-card">
      {title && <h2 className="set-sec">{title}</h2>}
      {!menus.length && <p className="muted">{emptyText}</p>}
      <ol className="mtree">
        {menus.map((m, i) => {
          const isOver = over?.kind === 'menu' && over?.id === m.id
          return (
          <li key={m.id}>
            <div
              draggable={canEdit}
              onDragStart={canEdit ? e => { if (e.target.closest('input, select, button')) { e.preventDefault(); return } setDrag({ kind: 'menu', id: m.id }); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', m.id) } : undefined}
              onDragOver={canEdit && drag && drag.id !== m.id && !(drag.kind === 'page' && drag.menuId === m.id) ? e => { e.preventDefault(); setOver({ kind: 'menu', id: m.id }) } : undefined}
              onDragLeave={() => { if (isOver) setOver(null) }}
              onDrop={canEdit && drag ? e => { e.preventDefault(); save(ms => moveNavItem(ms, drag, { kind: 'menu', id: m.id })); setDrag(null); setOver(null) } : undefined}
              onDragEnd={() => { setDrag(null); setOver(null) }}
              className={'mrow is-menu' + (isOver ? ' drag-over' : '') + (drag?.kind === 'menu' && drag?.id === m.id ? ' dragging' : '')}>
              {canEdit && <span className="mgrab" title="Geser untuk pindah posisi" aria-hidden="true"><Icon name="grip" /></span>}
              <Icon name={m.icon || 'folder'} className="mrow-ico" />
              {canEdit ? <Name value={m.title} label="Nama menu" onSave={t => save(ms => { ms[i].title = t })} /> : <b>{m.title}</b>}
              <small className="muted mrow-meta">{(m.pages || []).length} sub menu</small>
              <span className="mrow-acts">
                <button className="ghost xs" onClick={() => go(m.id)}>Buka</button>
                {canEdit && onShareMenu && <button className="ghost xs" title="Pindahkan ke Ruang Bersama agar bisa dibagikan ke akun lain" onClick={() => ask(`Bagikan "${m.title}" ke Ruang Bersama?`, 'Menu ini akan dipindah ke Ruang Bersama supaya Anda bisa memilih divisi atau user yang boleh melihatnya.', () => onShareMenu(m.id))}>Bagikan</button>}
                {canEdit && <>
                  <IconBtn icon={UP} label="Naikkan" disabled={i === 0} onClick={() => save(ms => swap(ms, i, i - 1))} />
                  <IconBtn icon={DOWN} label="Turunkan" disabled={i === menus.length - 1} onClick={() => save(ms => swap(ms, i, i + 1))} />
                  {!(m.pages || []).length && menus.length > 1 && <select className="xs" value="" aria-label="Jadikan sub menu dari" onChange={e => { const to = e.target.value; to && save(ms => { const [x] = ms.splice(ms.findIndex(q => q.id === m.id), 1); ms.find(q => q.id === to).pages.push({ id: x.id, title: x.title, blocks: (x.blocks || []).filter(b => b.type !== 'shortcuts') }) }) }}>
                    <option value="">Jadikan sub menu dari</option>
                    {menus.filter(q => q.id !== m.id).map(q => <option key={q.id} value={q.id}>{q.title}</option>)}
                  </select>}
                  <IconBtn icon={<Icon name="close" />} danger label={'Hapus ' + m.title} onClick={() => ask(`Hapus menu ${m.title}?`, 'Semua sub menu dan isinya ikut terhapus.', () => save(ms => ms.splice(ms.findIndex(q => q.id === m.id), 1)))} />
                </>}
              </span>
            </div>
            {showDivisions && (
              <div className="mdivs">
                <span className="mdivs-lbl muted">Tampil untuk</span>
                {canEdit ? (
                  <div className="mdivs-groups">
                    <div className="mdivs-row">
                      <button type="button" className={'divchip' + (!(m.divisions || []).length && !(m.users || []).length ? ' on' : '')} onClick={() => save(ms => { ms[i].divisions = []; ms[i].users = [] })}>Semua akun</button>
                      {(divisions || []).map(div => (
                        <button key={div} type="button" className={'divchip' + ((m.divisions || []).includes(div) ? ' on' : '')} onClick={() => toggleDiv(i, div)}>{div}</button>
                      ))}
                    </div>
                    {nonAdmins.length > 0 && (
                      <div className="mdivs-row">
                        <small className="mdivs-sub muted">Per akun:</small>
                        {nonAdmins.map(u => (
                          <button key={u.id} type="button" className={'divchip userchip' + ((m.users || []).map(String).includes(String(u.id)) ? ' on' : '')} title={`${u.name} (${u.division})`} onClick={() => toggleUser(i, String(u.id))}>{u.name}</button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : <small className="muted">
                  {!(m.divisions || []).length && !(m.users || []).length
                    ? 'Semua akun'
                    : [(m.divisions || []).length ? `Divisi: ${m.divisions.join(', ')}` : '', (m.users || []).length ? `${m.users.length} akun` : ''].filter(Boolean).join(' · ')}
                </small>}
              </div>
            )}
            {(m.pages || []).length > 0 && <ol className="mtree sub">
              {m.pages.map((p, j) => {
                const isSubOver = over?.kind === 'page' && over?.id === p.id
                return (
                <li key={p.id}><div
                  draggable={canEdit}
                  onDragStart={canEdit ? e => { e.stopPropagation(); if (e.target.closest('input, select, button')) { e.preventDefault(); return } setDrag({ kind: 'page', menuId: m.id, id: p.id }); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p.id) } : undefined}
                  onDragOver={canEdit && drag?.kind === 'page' && drag.id !== p.id ? e => { e.preventDefault(); e.stopPropagation(); setOver({ kind: 'page', id: p.id }) } : undefined}
                  onDragLeave={() => { if (isSubOver) setOver(null) }}
                  onDrop={canEdit && drag?.kind === 'page' ? e => { e.preventDefault(); e.stopPropagation(); save(ms => moveNavItem(ms, drag, { kind: 'page', menuId: m.id, id: p.id })); setDrag(null); setOver(null) } : undefined}
                  onDragEnd={() => { setDrag(null); setOver(null) }}
                  className={'mrow' + (isSubOver ? ' drag-over' : '') + (drag?.kind === 'page' && drag?.id === p.id ? ' dragging' : '')}>
                  {canEdit && <span className="mgrab" title="Geser untuk pindah posisi" aria-hidden="true"><Icon name="grip" /></span>}
                  <span className="mrow-dot" aria-hidden="true" />
                  {canEdit ? <Name value={p.title} label="Nama sub menu" onSave={t => save(ms => { ms[i].pages[j].title = t })} /> : <span>{p.title}</span>}
                  <small className="muted mrow-meta">{blocksOf(p)} blok</small>
                  <span className="mrow-acts">
                    <button className="ghost xs" onClick={() => go(p.id)}>Buka</button>
                    {canEdit && <>
                      <IconBtn icon={UP} label="Naikkan" disabled={j === 0} onClick={() => save(ms => swap(ms[i].pages, j, j - 1))} />
                      <IconBtn icon={DOWN} label="Turunkan" disabled={j === m.pages.length - 1} onClick={() => save(ms => swap(ms[i].pages, j, j + 1))} />
                      <select className="xs" value="" aria-label="Pindahkan" onChange={e => { const to = e.target.value; if (!to) return; save(ms => { const [x] = ms[i].pages.splice(j, 1); if (to === '__menu') ms.splice(i + 1, 0, { id: x.id, title: x.title, ...(showDivisions ? { divisions: [] } : {}), pages: [], blocks: x.blocks || [] }); else ms.find(q => q.id === to).pages.push(x) }) }}>
                        <option value="">Pindahkan</option>
                        <option value="__menu">Jadikan menu sendiri</option>
                        {menus.filter(q => q.id !== m.id).map(q => <option key={q.id} value={q.id}>Ke {q.title}</option>)}
                      </select>
                      <IconBtn icon={<Icon name="close" />} danger label={'Hapus ' + p.title} onClick={() => ask(`Hapus ${p.title}?`, 'Semua blok di halaman ini ikut terhapus.', () => save(ms => { ms[i].pages = ms[i].pages.filter(q => q.id !== p.id) }))} />
                    </>}
                  </span>
                </div></li>
                )
              })}
            </ol>}
          </li>
          )
        })}
      </ol>
      {canEdit && <form className="set-add" onSubmit={addMenu}>
        <input placeholder={addPlaceholder} value={newMenu} onChange={e => setNewMenu(e.target.value)} />
        <button disabled={!newMenu.trim()}>{addLabel}</button>
      </form>}
    </div>
  )
}

export function MenuManager({ menus, save, sharedMenus = [], saveShared, canEditShared, divisions = [], users = [], onShareMenu, ask, go, canEdit, ownerName }) {
  return (
    <>
      <Head title="Kelola menu" sub={canEdit ? 'Urutkan, ganti nama, pindahkan sub menu, atau pilih divisi & user yang boleh melihat menu Ruang Bersama.' : `Menu milik ${ownerName}. Hanya pemilik akun yang bisa mengubah.`} />
      <div className="set-stack">
        {(canEditShared || sharedMenus.length > 0) && (
          <MenuTreeCard
            title="Ruang Bersama (Drive & Halaman Tim)"
            emptyText="Belum ada menu ruang bersama. Buat untuk membagikan folder Drive atau SOP ke divisi atau user tertentu."
            menus={sharedMenus}
            save={saveShared}
            ask={ask}
            go={go}
            canEdit={!!canEditShared}
            addPlaceholder="Nama menu bersama, misal Menu A / Drive Tim"
            addLabel="Tambah menu bersama"
            divisions={divisions}
            users={users}
            showDivisions
          />
        )}
        <MenuTreeCard
          title={canEdit ? 'Menu Pribadi' : `Menu ${ownerName}`}
          emptyText="Belum ada menu."
          menus={menus}
          save={save}
          ask={ask}
          go={go}
          canEdit={canEdit}
          onShareMenu={canEdit && canEditShared ? onShareMenu : undefined}
          addPlaceholder="Nama menu baru, misal Keuangan"
          addLabel="Tambah menu"
        />
      </div>
    </>
  )
}

/* ---------- Sumber data ---------- */
const TYPE_ICON = { skmi: 'building', json_api: 't_embed', google_sheet: 'sheet', csv_url: 'doc', csv_inline: 't_table' }
// Aplikasi bawaan memakai ikon yang sama dengan halaman login, supaya tiap aplikasi mudah dikenali.
const PRESET_ICON = { presensi: 'calendar', marketing: 'chart', quotation: 'doc' }
const TYPE_HINT = {
  skmi: 'Endpoint ringkasan aplikasi SKMI (GET, header X-Portal-Token). Lihat docs/kontrak-endpoint.md.',
  json_api: 'Alamat API yang membalas daftar data JSON. Header seperti Authorization disimpan terenkripsi di server.',
  google_sheet: 'Link Google Sheets. Bisa memakai mode Privat (Akun Google / Service Account) atau Publik.',
  csv_url: 'Alamat file CSV. Baris header dapat diatur jika ada judul di baris atas.',
  csv_inline: 'Tempel langsung tabel dari Excel/Spreadsheet (dipisah koma, titik koma, atau tab) atau unggah file .csv.',
}
const blankSource = {
  name: '', type: 'google_sheet', url: '', web_url: '', auth_mode: 'public',
  sheet_name: '', header_row: 1, allow_edit: false, csv_text: '',
  token: '', clear_token: false, headers: [], data_path: '', refresh_minutes: 5, enabled: true,
}

function useLoad(fn) {
  const [st, setSt] = useState({ loading: true })
  const reload = useCallback(() => fn().then(d => setSt({ data: d }), e => setSt({ error: e.message })), [fn])
  useEffect(() => { reload() }, [reload])
  return [st, reload]
}
const loadSources = () => api('/sources')
const loadMySources = () => api('/my-sources')
const loadUsers = () => api('/users')

export function MySheetsPage({ ask, onChanged }) {
  const [st, reload] = useLoad(loadMySources)
  const [form, setForm] = useState(null)
  const [checks, setChecks] = useState({})
  const [gBusy, setGBusy] = useState(false)
  const [gMsg, setGMsg] = useState('')
  const [gErr, setGErr] = useState('')
  const done = () => { reload(); onChanged() }

  useEffect(() => {
    const onMsg = e => {
      if (e.data?.type !== 'skmi-google-oauth') return
      setGBusy(false)
      if (e.data.ok) {
        setGErr('')
        setGMsg(e.data.message || 'Akun Google berhasil dihubungkan.')
        reload()
      } else {
        setGErr(e.data.message || 'Gagal menghubungkan akun Google.')
      }
    }
    addEventListener('message', onMsg)
    return () => removeEventListener('message', onMsg)
  }, [reload])

  const connectGoogle = async () => {
    setGErr(''); setGMsg(''); setGBusy(true)
    try {
      const r = await api('/google/connect', { method: 'POST' })
      const pop = window.open(r.auth_url, 'skmi-google-oauth', 'width=520,height=640')
      if (!pop) {
        setGBusy(false)
        setGErr('Popup diblokir browser. Izinkan popup untuk menghubungkan akun Google.')
      }
    } catch (e) {
      setGBusy(false)
      setGErr(e.message)
    }
  }

  const disconnectGoogle = () => ask('Putuskan koneksi Google?', 'Spreadsheet privat yang memakai akun Google Anda tidak bisa disegarkan sampai dihubungkan ulang.', async () => {
    await api('/google/disconnect', { method: 'DELETE' })
    setGMsg(''); setGErr(''); reload()
  })

  const check = async s => {
    setChecks(c => ({ ...c, [s.id]: { busy: true } }))
    try { const r = await api(`/my-sources/${s.id}/refresh`, { method: 'POST' }); setChecks(c => ({ ...c, [s.id]: { ok: true, r } })); onChanged() }
    catch (e) { setChecks(c => ({ ...c, [s.id]: { err: e.message } })) }
  }

  if (st.loading) return <><Head title="Spreadsheet Saya" /><div className="set-card"><div className="skeleton" /></div></>
  if (st.error) return <><Head title="Spreadsheet Saya" /><p className="err">{st.error}</p></>
  const { sources, google, types } = st.data

  return (
    <>
      <Head title="Spreadsheet Saya" sub="Hubungkan spreadsheet pribadi per akun. Data di sini hanya muncul di portal akun Anda dan tidak terlihat akun lain.">
        <button onClick={() => setForm({ ...blankSource, auth_mode: google.connected ? 'oauth' : 'public' })}><Icon name="plus" className="btnico" />Tambah spreadsheet</button>
      </Head>

      <section className="set-card google-card">
        <div className="src-head">
          <span className="src-ico"><Icon name="sheet" /></span>
          <div>
            <h2>Koneksi Google Pribadi</h2>
            <small className="muted">
              {google.connected
                ? `Terhubung sebagai ${google.email || 'Akun Google'}. Anda bisa menarik Google Sheets privat dan mengedit sel dari portal.`
                : google.oauth_ready
                  ? 'Hubungkan akun Google Anda untuk mengakses Google Sheets privat tanpa membuka link ke publik.'
                  : 'Google OAuth belum diatur oleh admin di menu Sumber data. Sementara ini Anda bisa memakai Google Sheets publik, CSV URL, atau tempel/unggah CSV.'}
            </small>
          </div>
          <div className="src-foot">
            {google.connected
              ? <button type="button" className="ghost danger" onClick={disconnectGoogle}>Putuskan</button>
              : <button type="button" disabled={!google.oauth_ready || gBusy} onClick={connectGoogle}>{gBusy ? 'Menunggu login...' : 'Hubungkan Google'}</button>}
          </div>
        </div>
        {gMsg && <small className="ok-text">{gMsg}</small>}
        {gErr && <small className="err">{gErr}</small>}
      </section>

      {!sources.length ? (
        <div className="set-card">
          <p className="muted">Belum ada spreadsheet pribadi. Klik <b>Tambah spreadsheet</b> untuk menempel link Google Sheets, URL CSV, atau isi tabel CSV/Excel.</p>
        </div>
      ) : (
        <div className="set-grid">
          {sources.map(s => {
            const c = checks[s.id]
            return (
              <section key={s.id} className={'set-card src' + (s.enabled ? '' : ' off')}>
                <div className="src-head">
                  <span className="src-ico"><Icon name={TYPE_ICON[s.type] || 'sheet'} /></span>
                  <div>
                    <h2>{s.name}</h2>
                    <small className="muted">
                      {types[s.type] || s.type}
                      {s.type === 'google_sheet' ? (s.auth_mode === 'oauth' ? ' · Privat (Google Saya)' : ' · Publik') : ''}
                      {s.sheet_name ? ` · Tab ${s.sheet_name}` : ''}
                    </small>
                  </div>
                  <label className="switch" title={s.enabled ? 'Aktif' : 'Nonaktif'}>
                    <input type="checkbox" checked={s.enabled} onChange={async e => { await api(`/my-sources/${s.id}`, { method: 'PUT', body: { ...s, enabled: e.target.checked } }); done() }} /><i aria-hidden="true" />
                    <span className="sr">Aktifkan {s.name}</span>
                  </label>
                </div>
                <div className="src-stats">
                  <div><small className="muted">Status</small><b>{!s.enabled ? <span className="chip bad">Nonaktif</span> : s.status?.ok === false ? <span className="chip bad">Gagal</span> : s.status?.ok ? <span className="chip ok">Tersambung</span> : <span className="chip warn">Belum dicek</span>}</b></div>
                  <div><small className="muted">Header</small><b>Baris {s.header_row || 1}</b></div>
                  <div><small className="muted">Edit sel</small><b>{s.editable ? 'Aktif' : 'Baca saja'}</b></div>
                </div>
                {s.url && <div className="field"><span>Alamat</span><small className="muted src-url">{s.url}</small></div>}
                {s.enabled && s.status?.ok === false && <p className="set-err small">{s.status.error}</p>}
                <div className="src-foot">
                  <button className="ghost" disabled={c?.busy} onClick={() => check(s)}>{c?.busy ? 'Mengambil...' : 'Ambil data sekarang'}</button>
                  <button className="ghost" onClick={() => setForm({ ...blankSource, ...s })}>Ubah</button>
                  <button className="ghost danger" onClick={() => ask(`Hapus ${s.name}?`, 'Blok yang memakai spreadsheet ini akan kosong.', async () => { await api(`/my-sources/${s.id}`, { method: 'DELETE' }); done() })}>Hapus</button>
                </div>
                {c?.ok && <small className="ok-text">Berhasil{c.r.total_rows ? `, ${c.r.total_rows} baris` : ''}.</small>}
                {c?.err && <small className="err">{c.err}</small>}
              </section>
            )
          })}
        </div>
      )}

      {form && <SourceForm init={form} types={types} scope="personal" google={google} onClose={() => setForm(null)} onSaved={() => { setForm(null); done() }} />}
    </>
  )
}

export function SourcesPage({ ask, goUsers, onChanged }) {
  const [st, reload] = useLoad(loadSources)
  const [gCfg, reloadGCfg] = useLoad(() => api('/google/config'))
  const [form, setForm] = useState(null) // null | { ...source fields, id? }
  const [gModal, setGModal] = useState(false)
  const [checks, setChecks] = useState({}) // hasil tes per sumber
  const done = () => { reload(); onChanged() }
  const check = async s => {
    setChecks(c => ({ ...c, [s.id]: { busy: true } }))
    try { const r = await api(`/sources/${s.id}/refresh`, { method: 'POST' }); setChecks(c => ({ ...c, [s.id]: { ok: true, r } })); onChanged() }
    catch (e) { setChecks(c => ({ ...c, [s.id]: { err: e.message } })) }
  }
  if (st.loading) return <><Head title="Sumber data" /><div className="set-card"><div className="skeleton" /></div></>
  if (st.error) return <><Head title="Sumber data" /><p className="err">{st.error}</p></>
  const { sources, types } = st.data
  const google = gCfg.data || {}
  return (
    <>
      <Head title="Sumber data" sub="Aplikasi perusahaan, Google Sheets, CSV, atau API yang angkanya tampil di blok Data aplikasi. Isi alamat dan token di sini; rahasia disimpan terenkripsi di server dan tidak pernah dikirim ke browser.">
        <div className="pagehead-acts">
          <button type="button" className="ghost" onClick={() => setGModal(true)}><Icon name="sheet" className="btnico" />Integrasi Google Privat</button>
          <button onClick={() => setForm({ ...blankSource })}><Icon name="plus" className="btnico" />Tambah sumber</button>
        </div>
      </Head>
      <div className="set-grid">
        {sources.map(s => {
          const c = checks[s.id]
          return (
            <section key={s.id} className={'set-card src' + (s.enabled ? '' : ' off')}>
              <div className="src-head">
                <span className="src-ico"><Icon name={PRESET_ICON[s.id] || TYPE_ICON[s.type] || 'chart'} /></span>
                <div><h2>{s.name}</h2><small className="muted">{types[s.type]}{s.note ? ' · ' + s.note : ''}{s.type === 'google_sheet' && s.auth_mode === 'service_account' ? ' · Service Account' : ''}</small></div>
                <label className="switch" title={s.enabled ? 'Aktif' : 'Nonaktif'}>
                  <input type="checkbox" checked={s.enabled} onChange={async e => { await api(`/sources/${s.id}`, { method: 'PUT', body: { ...s, token: '', headers: s.headers.map(h => ({ name: h.name })), enabled: e.target.checked } }); done() }} /><i aria-hidden="true" />
                  <span className="sr">Aktifkan {s.name}</span>
                </label>
              </div>
              <div className="src-stats">
                <div><small className="muted">Status</small><b>{!s.enabled ? <span className="chip bad">Nonaktif</span> : s.type === 'skmi' && !s.url ? <span className="chip warn">Data contoh</span> : s.type === 'skmi' && !s.has_token ? <span className="chip bad">Token kosong</span> : s.status?.ok === false ? <span className="chip bad">Gagal</span> : s.status?.ok ? <span className="chip ok">Tersambung</span> : <span className="chip warn">Belum dicek</span>}</b></div>
                <div><small className="muted">Segarkan</small><b>{s.refresh_minutes} mnt</b></div>
                <div><small className="muted">Akses</small><b>{s.access.length ? s.access.length + ' divisi' : 'Admin'}</b></div>
              </div>
              <div className="field"><span>Alamat</span>
                <small className="muted src-url">{s.url || (s.builtin ? 'Belum diisi, memakai data contoh' : s.type === 'csv_inline' ? 'CSV tempel lokal' : '-')}</small>
                {s.web_url && <small className="muted src-url">Web: {s.web_url}</small>}
                {s.enabled && (s.url || s.type === 'csv_inline') && s.status?.ok === false && <p className="set-err small">{s.status.error}</p>}
                {s.pack && <small className="muted">Paket endpoint: <code>{s.pack}</code></small>}
              </div>
              <div className="field"><span>Boleh dilihat divisi</span>
                <div className="tags">{s.access.length ? s.access.map(v => <span key={v} className="tag">{v}</span>) : <span className="muted">Hanya admin</span>}
                  <button className="link" onClick={goUsers}>Atur akses</button></div>
              </div>
              <div className="src-foot">
                <button className="ghost" disabled={c?.busy} onClick={() => check(s)}>{c?.busy ? 'Mengambil...' : 'Ambil data sekarang'}</button>
                <button className="ghost" onClick={() => setForm({ ...blankSource, ...s, token: '', clear_token: false, headers: s.headers.map(h => ({ name: h.name, value: '', has_value: h.has_value })), data_path: s.data_path || '' })}>{s.builtin && !s.url ? 'Sambungkan' : 'Ubah'}</button>
                {!s.builtin && <button className="ghost danger" onClick={() => ask(`Hapus sumber ${s.name}?`, 'Blok yang memakai sumber ini akan kosong.', async () => { await api(`/sources/${s.id}`, { method: 'DELETE' }); done() })}>Hapus</button>}
              </div>
              {c?.ok && <small className="ok-text">Berhasil{c.r.sample ? ' (data contoh)' : ''}{c.r.total_rows ? `, ${c.r.total_rows} baris` : ''}.</small>}
              {c?.err && <small className="err">{c.err}</small>}
            </section>
          )
        })}
      </div>
      {form && <SourceForm init={form} types={types} scope="global" google={google} onClose={() => setForm(null)} onSaved={() => { setForm(null); done() }} />}
      {gModal && <GoogleConfigDialog init={google} onClose={() => setGModal(false)} onSaved={() => { setGModal(false); reloadGCfg() }} />}
    </>
  )
}

function GoogleConfigDialog({ init, onClose, onSaved }) {
  const [clientId, setClientId] = useState(init.client_id || '')
  const [clientSecret, setClientSecret] = useState('')
  const [clearSecret, setClearSecret] = useState(false)
  const [saJson, setSaJson] = useState('')
  const [clearSa, setClearSa] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose])

  const submit = async e => {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      await api('/google/config', {
        method: 'PUT',
        body: {
          client_id: clientId,
          client_secret: clientSecret,
          clear_client_secret: clearSecret,
          service_account_json: saJson,
          clear_service_account: clearSa,
        },
      })
      onSaved()
    } catch (ex) {
      setErr(ex.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="backdrop" onClick={onClose}>
      <form className="picker srcform" role="dialog" aria-modal="true" aria-labelledby="gc-t" onClick={e => e.stopPropagation()} onSubmit={submit}>
        <div className="picker-head"><h2 id="gc-t">Integrasi Google Privat</h2><button type="button" className="ghost xs" onClick={onClose}>Tutup</button></div>
        <p className="muted set-sub">Atur OAuth untuk koneksi per akun (di menu Spreadsheet Saya) atau Service Account untuk Google Sheets privat tim.</p>
        <div className="field">
          <span>Redirect URI OAuth (salin ke Google Cloud Console)</span>
          <code>{init.redirect_uri || '-'}</code>
        </div>
        <label className="field">Google Client ID
          <input value={clientId} onChange={e => setClientId(e.target.value)} placeholder="xxxx.apps.googleusercontent.com" />
        </label>
        <div className="field"><span>Google Client Secret</span>
          <input type="password" autoComplete="new-password" value={clientSecret} onChange={e => { setClientSecret(e.target.value); setClearSecret(false) }} placeholder={init.has_client_secret ? 'Tersimpan. Isi hanya untuk mengganti.' : 'GOCSPX-...'} />
          {init.has_client_secret && <label className="check"><input type="checkbox" checked={clearSecret} onChange={e => { setClearSecret(e.target.checked); setClientSecret('') }} />Hapus Client Secret tersimpan</label>}
        </div>
        <div className="field"><span>Service Account JSON (opsional, untuk sheet privat tim)</span>
          <textarea rows={4} value={saJson} onChange={e => { setSaJson(e.target.value); setClearSa(false) }} placeholder={init.service_account_ready ? `Tersimpan (${init.service_account_email}). Tempel JSON baru atau unggah file untuk mengganti.` : '{"type":"service_account","client_email":"...","private_key":"..."}'} />
          <label className="upload">Atau unggah file JSON Service Account
            <input type="file" accept=".json,application/json" onChange={e => { const file = e.target.files?.[0]; if (!file) return; const r = new FileReader(); r.onload = () => { setSaJson(String(r.result || '')); setClearSa(false) }; r.readAsText(file) }} />
          </label>
          {init.service_account_ready && <label className="check"><input type="checkbox" checked={clearSa} onChange={e => { setClearSa(e.target.checked); setSaJson('') }} />Hapus Service Account tersimpan ({init.service_account_email})</label>}
        </div>
        {err && <p className="err">{err}</p>}
        <div className="dialog-acts">
          <button type="button" className="ghost" onClick={onClose}>Batal</button>
          <button disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan'}</button>
        </div>
      </form>
    </div>
  )
}

function SourceForm({ init, types, scope = 'global', google = {}, onClose, onSaved }) {
  const [f, setF] = useState(init), [err, setErr] = useState(''), [busy, setBusy] = useState(''), [test, setTest] = useState(null)
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose])
  const set = patch => { setF(x => ({ ...x, ...patch })); setTest(null) }
  const isPersonal = scope === 'personal'
  const basePath = isPersonal ? '/my-sources' : '/sources'
  const body = () => ({ ...f, id: f.id, header_row: Number(f.header_row) || 1, headers: f.type === 'json_api' ? f.headers.filter(h => h.name.trim()) : [], refresh_minutes: Number(f.refresh_minutes) || 5 })
  const run = async kind => {
    setErr(''); setBusy(kind)
    try {
      if (kind === 'test') setTest(await api(`${basePath}/test`, { method: 'POST', body: body() }))
      else { await api(f.id ? `${basePath}/${f.id}` : basePath, { method: f.id ? 'PUT' : 'POST', body: body() }); onSaved() }
    } catch (e) { setErr(e.message) } finally { setBusy('') }
  }
  const preview = test && metricsFor({ id: 'x', kind: test.kind }, test)
  return (
    <div className="backdrop" onClick={onClose}>
      <form className="picker srcform" role="dialog" aria-modal="true" aria-labelledby="sf-t" onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); run('save') }}>
        <div className="picker-head"><h2 id="sf-t">{f.id ? 'Ubah sumber data' : isPersonal ? 'Tambah spreadsheet pribadi' : 'Tambah sumber data'}</h2><button type="button" className="ghost xs" onClick={onClose}>Tutup</button></div>
        {!f.builtin && <div className="typegrid" role="radiogroup" aria-label="Jenis sumber">
          {Object.entries(types).map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={f.type === k} className={'typeopt' + (f.type === k ? ' on' : '')} onClick={() => set({ type: k })}><Icon name={TYPE_ICON[k]} />{l}</button>)}
        </div>}
        <p className="muted set-sub">{TYPE_HINT[f.type]}</p>
        <label className="field">Nama<input required value={f.name} onChange={e => set({ name: e.target.value })} placeholder="Misal Quotation, Rekap Penjualan" /></label>
        {f.type !== 'csv_inline' && (
          <label className="field">{f.type === 'google_sheet' ? 'Link Google Sheets' : 'Alamat (URL)'}
            <input value={f.url} onChange={e => set({ url: e.target.value })} required={!f.builtin} placeholder={f.type === 'skmi' ? 'https://api-aplikasi.domain.com' : f.type === 'google_sheet' ? 'https://docs.google.com/spreadsheets/d/...' : 'https://...'} />
            {f.type === 'skmi' && <small className="muted">Cukup alamat API aplikasinya; jalur /api/portal/summary ditambahkan otomatis.{f.builtin ? ' Kosongkan untuk memakai data contoh.' : ''}</small>}
          </label>
        )}
        {f.type === 'google_sheet' && (
          <div className="field-row">
            <label className="field">Mode akses
              <select value={f.auth_mode || 'public'} onChange={e => set({ auth_mode: e.target.value })}>
                {isPersonal && <option value="oauth">Akun Google Saya (Privat{google.connected ? ' - Tersambung' : ' - Belum terhubung'})</option>}
                {!isPersonal && <option value="service_account">Service Account (Privat{google.service_account_ready ? '' : ' - Belum diatur'})</option>}
                <option value="public">Publik (Siapa saja yang memiliki link)</option>
              </select>
            </label>
            <label className="field">Nama tab / sheet (opsional)
              <input value={f.sheet_name || ''} onChange={e => set({ sheet_name: e.target.value })} placeholder="Kosong = tab pertama / gid URL" />
            </label>
          </div>
        )}
        {f.type === 'google_sheet' && (f.auth_mode === 'oauth' || f.auth_mode === 'service_account') && (
          <label className="check">
            <input type="checkbox" checked={!!f.allow_edit} onChange={e => set({ allow_edit: e.target.checked })} />
            <span>Izinkan edit sel langsung dari kartu portal (butuh akses Editor di Google Sheets)</span>
          </label>
        )}
        {f.type === 'csv_inline' && (
          <div className="field"><span>Isi tabel (CSV / TSV)</span>
            <textarea rows={6} required value={f.csv_text || ''} onChange={e => set({ csv_text: e.target.value })} placeholder={"Nama\tDivisi\tNilai\nRina\tHRD GA\tRp 1.500.000"} />
            <label className="upload">Atau unggah file .csv / .tsv dari komputer
              <input type="file" accept=".csv,.tsv,.txt,text/csv" onChange={e => { const file = e.target.files?.[0]; if (!file) return; const r = new FileReader(); r.onload = () => set({ csv_text: String(r.result || ''), name: f.name || file.name.replace(/\.[^.]+$/, '') }); r.readAsText(file) }} />
            </label>
          </div>
        )}
        {['google_sheet', 'csv_url', 'csv_inline'].includes(f.type) && (
          <label className="field narrow">Baris header (judul kolom)
            <input type="number" min="1" max="50" value={f.header_row || 1} onChange={e => set({ header_row: e.target.value })} />
            <small className="muted">Isi 2 atau 3 jika baris paling atas berisi judul laporan.</small>
          </label>
        )}
        {f.type !== 'csv_inline' && (
          <label className="field">Alamat web aplikasi (opsional)
            <input type="url" value={f.web_url || ''} onChange={e => set({ web_url: e.target.value })} placeholder="https://aplikasi.domain.com" />
            <small className="muted">Dibuka saat kartu Data aplikasi diklik.{f.type === 'google_sheet' ? ' Kosongkan untuk otomatis membuka link Google Sheets.' : ''}</small>
          </label>
        )}
        {f.type === 'skmi' && <label className="field">Token portal (X-Portal-Token)
          <input type="password" autoComplete="new-password" value={f.token} onChange={e => set({ token: e.target.value, clear_token: false })} placeholder={f.has_token ? 'Tersimpan. Isi hanya untuk mengganti.' : 'Sama dengan PORTAL_TOKEN di .env aplikasi sumber'} />
          {f.has_token && <span className="check"><input type="checkbox" checked={f.clear_token} onChange={e => set({ clear_token: e.target.checked, token: '' })} />Hapus token tersimpan</span>}
        </label>}
        {f.type === 'json_api' && <>
          <div className="field"><span>Header (opsional)</span>
            {f.headers.map((h, i) => <div key={i} className="hdrrow">
              <input placeholder="Nama, misal Authorization" value={h.name} onChange={e => set({ headers: f.headers.map((x, j) => j === i ? { ...x, name: e.target.value } : x) })} />
              <input type="password" autoComplete="new-password" placeholder={h.has_value ? 'Tersimpan' : 'Nilai'} value={h.value} onChange={e => set({ headers: f.headers.map((x, j) => j === i ? { ...x, value: e.target.value } : x) })} />
              <button type="button" className="ghost xs iconbtn danger" aria-label="Hapus header" onClick={() => set({ headers: f.headers.filter((_, j) => j !== i) })}><Icon name="close" /></button>
            </div>)}
            <button type="button" className="link" onClick={() => set({ headers: [...f.headers, { name: '', value: '' }] })}><Icon name="plus" className="btnico" />Tambah header</button>
          </div>
          <label className="field">Lokasi data (opsional)<input value={f.data_path} onChange={e => set({ data_path: e.target.value })} placeholder="Misal data.items" /></label>
        </>}
        <label className="field narrow">Segarkan tiap (menit)<input type="number" min="1" max="1440" value={f.refresh_minutes} onChange={e => set({ refresh_minutes: e.target.value })} /></label>
        {test && <div className="testres">
          <b className="ok-text">Koneksi berhasil{test.sample ? ' (data contoh)' : ''}.</b>
          {test.tabs?.length > 0 && (
            <div className="tags">
              <small className="muted">Tab ditemukan:</small>
              {test.tabs.map(t => (
                <button type="button" key={t.sheetId} className={'divchip' + ((f.sheet_name || test.active_tab) === t.title ? ' on' : '')} onClick={() => set({ sheet_name: t.title })}>{t.title}</button>
              ))}
            </div>
          )}
          {test.kind === 'rows' ? <small className="muted">{test.total_rows} baris, kolom: {test.columns.join(', ')}</small> : <small className="muted">Isi: {Object.keys(test.data || {}).join(', ')}</small>}
          <small className="muted">Data yang bisa dipilih di blok: {Object.values(preview).map(m => m.label).join(', ') || 'belum ada angka'}</small>
        </div>}
        {err && <p className="err">{err}</p>}
        <div className="dialog-acts">
          <button type="button" className="ghost" disabled={!!busy} onClick={() => run('test')}>{busy === 'test' ? 'Menguji...' : 'Tes koneksi'}</button>
          <button disabled={!!busy}>{busy === 'save' ? 'Menyimpan...' : 'Simpan'}</button>
        </div>
      </form>
    </div>
  )
}

/* ---------- Pengguna & akses ---------- */
export function UsersPage({ me, ask, onChanged, onMenusChanged, onDeleted }) {
  const [st, reload] = useLoad(loadUsers)
  const [srcs] = useLoad(loadSources)
  const empty = { name: '', username: '', password: '', division: '' }
  const [f, setF] = useState(empty), [err, setErr] = useState(''), [pw, setPw] = useState(null), [menuUser, setMenuUser] = useState(null), [newDiv, setNewDiv] = useState(''), [busy, setBusy] = useState(false)
  const call = async (fn, self = false) => {
    setErr(''); setBusy(true)
    try { await fn(); const r = await loadUsers(); onChanged(r.users, self); await reload() } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  if (st.loading || srcs.loading) return <><Head title="Pengguna & akses" /><div className="set-card"><div className="skeleton" /></div></>
  if (st.error) return <><Head title="Pengguna & akses" /><p className="err">{st.error}</p></>
  const { users, divisions, access, shared_menus: sharedMenus = [], admin_menus: adminMenus = [], user_menus: userMenus = {}, user_shared_menus: userSharedMenus = {}, user_shared_submenus: userSharedSubmenus = {}, user_admin_menus: userAdminMenus = {}, user_admin_submenus: userAdminSubmenus = {}, user_hidden_menus: userHiddenMenus = {} } = st.data
  const sources = srcs.data?.sources || []
  const saveAccess = (divs, acc) => call(() => api('/access', { method: 'PUT', body: { divisions: divs, access: acc } }))
  const toggleAccess = (src, div) => { const cur = access[src] || []; saveAccess(divisions, { ...access, [src]: cur.includes(div) ? cur.filter(x => x !== div) : [...cur, div] }) }
  const setUser = (id, patch) => call(() => api(`/users/${id}`, { method: 'PUT', body: patch }), id === me.id)
  const nonAdmins = users.filter(u => !u.admin)
  const defaultSharedIds = u => sharedMenus.filter(m => (!(m.divisions || []).length && !(m.users || []).length) || (m.divisions || []).includes(u.division) || (m.users || []).map(String).includes(String(u.id))).map(m => m.id)
  const saveMenuAccess = async (menuId, nextDivs, nextUsers) => {
    setErr(''); setBusy(true)
    try {
      await api(`/shared-spaces/${encodeURIComponent(menuId)}/access`, { method: 'PUT', body: { divisions: nextDivs, users: nextUsers } })
      await reload()
      onMenusChanged?.()
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const add = e => {
    e.preventDefault()
    const v = { name: f.name.trim(), username: f.username.trim().toLowerCase(), password: f.password, division: f.division }
    if (!v.name || !v.username || !v.password || !v.division) return setErr('Lengkapi nama, username, password, dan divisi.')
    call(async () => { await api('/users', { method: 'POST', body: v }); setF(empty) })
  }
  const addDiv = e => { e.preventDefault(); const t = newDiv.trim(); if (t && !divisions.includes(t)) saveAccess([...divisions, t], access); setNewDiv('') }
  const used = div => users.some(u => !u.admin && u.division === div)
  return (
    <>
      <Head title="Pengguna & akses" sub="Akun portal, divisinya, menu yang boleh dilihat tiap akun, dan data aplikasi per divisi. Admin selalu melihat semua." />
      {err && <p className="err set-err" role="alert">{err}</p>}
      <section className="set-card" aria-busy={busy}>
        <h2 className="set-h">Pengguna <small className="muted">{users.length} akun</small></h2>
        <div className="table-scroll"><table className="set-table users">
          <thead><tr><th>Nama</th><th>Username</th><th>Divisi</th><th>Peran</th><th>Bisa lihat</th><th /></tr></thead>
          <tbody>{users.map(u => {
            const self = u.id === me.id
            const sees = u.admin ? ['Semua'] : sources.filter(s => access[s.id]?.includes(u.division)).map(s => s.name)
            const hasCustomShared = Array.isArray(userSharedMenus[u.id])
            const visibleSharedIds = hasCustomShared
              ? sharedMenus.filter(m => userSharedMenus[u.id].includes(m.id)).map(m => m.id)
              : defaultSharedIds(u)
            const visibleSharedCount = visibleSharedIds.length
            const subMap = userSharedSubmenus[u.id] || {}
            const subRestrictedCount = visibleSharedIds.filter(mid => Array.isArray(subMap[mid])).length
            const adminAllowedIds = (userAdminMenus[u.id] || []).filter(id => adminMenus.some(m => m.id === id))
            const adminSubRestrictedCount = adminAllowedIds.filter(mid => Array.isArray((userAdminSubmenus[u.id] || {})[mid])).length
            const hiddenPersonalCount = (userMenus[u.id] || []).filter(m => (userHiddenMenus[u.id] || []).includes(m.id)).length
            return (
              <tr key={u.id}>
                <td><span className="uname"><span className="avatar sm" aria-hidden="true">{u.name.slice(0, 1).toUpperCase()}</span><Name value={u.name} label="Nama" onSave={t => setUser(u.id, { name: t })} /></span></td>
                <td><code>{u.username}</code></td>
                <td>{u.admin ? <span className="muted">Semua divisi</span> : <select className="xs" value={u.division} aria-label="Divisi" onChange={e => setUser(u.id, { division: e.target.value })}>{divisions.map(v => <option key={v}>{v}</option>)}</select>}</td>
                <td><span className="seg">
                  <button className={u.admin ? '' : 'on'} disabled={self || busy} onClick={() => setUser(u.id, { admin: false, division: divisions.includes(u.division) ? u.division : divisions[0] })}>Pengguna</button>
                  <button className={u.admin ? 'on' : ''} disabled={self || busy} onClick={() => setUser(u.id, { admin: true })}>Admin</button>
                </span></td>
                <td>
                  <div className="tags">
                    {sees.length ? sees.map(s => <span key={s} className="tag">{s}</span>) : <span className="muted">Tidak ada data</span>}
                    {!u.admin && (sharedMenus.length > 0 || adminAllowedIds.length > 0 || hiddenPersonalCount > 0) && (
                      <span className={'tag ' + (hasCustomShared || subRestrictedCount > 0 || adminAllowedIds.length > 0 || hiddenPersonalCount > 0 ? 'tag-custom' : 'tag-muted')}>
                        {sharedMenus.length > 0 && (hasCustomShared ? `Ruang bersama: ${visibleSharedCount}/${sharedMenus.length}` : `Ruang bersama: ${visibleSharedCount} (divisi)`)}
                        {subRestrictedCount > 0 ? ` (${subRestrictedCount} pilih sub)` : ''}
                        {adminAllowedIds.length > 0 ? `${sharedMenus.length > 0 ? ' · ' : ''}Portal admin: ${adminAllowedIds.length}${adminSubRestrictedCount > 0 ? ` (${adminSubRestrictedCount} pilih sub)` : ''}` : ''}
                        {hiddenPersonalCount > 0 ? ` · ${hiddenPersonalCount} pribadi disembunyikan` : ''}
                      </span>
                    )}
                  </div>
                </td>
                <td className="acts">
                  {pw?.id === u.id
                    ? <form className="pwform" onSubmit={e => { e.preventDefault(); if (pw.v.length >= 6) { setUser(u.id, { password: pw.v }); setPw(null) } }}>
                        <input autoFocus type="password" autoComplete="new-password" placeholder="Min. 6 karakter" value={pw.v} onChange={e => setPw({ id: u.id, v: e.target.value })} onKeyDown={e => e.key === 'Escape' && setPw(null)} />
                        <button className="xs" disabled={pw.v.length < 6}>Simpan</button><button type="button" className="ghost xs" onClick={() => setPw(null)}>Batal</button>
                      </form>
                    : <div className="acts-row">
                      {!u.admin && <button className="ghost xs" onClick={() => setMenuUser(u)}>Atur menu</button>}
                      <button className="ghost xs" onClick={() => setPw({ id: u.id, v: '' })}>Ganti password</button>
                      <button className="ghost xs danger" disabled={self} title={self ? 'Tidak bisa menghapus akun sendiri' : ''} onClick={() => ask(`Hapus akun ${u.name}?`, 'Akun dan seluruh menu portal miliknya ikut terhapus.', () => call(async () => { await api(`/users/${u.id}`, { method: 'DELETE' }); onDeleted(u.id) }))}>Hapus</button>
                    </div>}
                </td>
              </tr>
            )
          })}</tbody>
        </table></div>
        <form className="set-add grid" onSubmit={add}>
          <input placeholder="Nama" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} />
          <input placeholder="Username" value={f.username} onChange={e => setF({ ...f, username: e.target.value })} autoComplete="off" />
          <input placeholder="Password (min. 6)" type="password" value={f.password} onChange={e => setF({ ...f, password: e.target.value })} autoComplete="new-password" />
          <select value={f.division} onChange={e => setF({ ...f, division: e.target.value })} aria-label="Divisi"><option value="">Divisi</option>{divisions.map(v => <option key={v}>{v}</option>)}</select>
          <button disabled={busy}>Tambah pengguna</button>
        </form>
      </section>

      <section className="set-card" aria-busy={busy}>
        <h2 className="set-h">Akses menu Ruang Bersama <small className="muted">{sharedMenus.length} menu</small></h2>
        <p className="muted set-sub">Pilih user atau divisi mana saja yang boleh melihat setiap menu Ruang Bersama yang sudah dibuat.</p>
        {sharedMenus.length === 0 ? (
          <p className="muted set-note">Belum ada menu Ruang Bersama. Buat di <b>Kelola menu</b> atau tombol <b>+ Menu bersama</b> di sidebar.</p>
        ) : (
          <div className="menu-perm-list">
            {sharedMenus.map(m => {
              const mDivs = m.divisions || []
              const mUsers = (m.users || []).map(String)
              const allUsers = !mDivs.length && !mUsers.length
              return (
                <div key={m.id} className="menu-perm-row">
                  <div className="menu-perm-head">
                    <div>
                      <b>{m.title}</b>
                      <small className="muted"> · {m.pages_count} sub menu</small>
                    </div>
                    <span className={'chip ' + (allUsers ? 'ok' : 'warn')}>
                      {allUsers ? 'Semua akun' : [mDivs.length ? `Divisi: ${mDivs.join(', ')}` : '', mUsers.length ? `${mUsers.length} user dipilih` : ''].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                  <div className="mdivs-groups">
                    <div className="mdivs-row">
                      <button type="button" disabled={busy} className={'divchip' + (allUsers ? ' on' : '')} onClick={() => saveMenuAccess(m.id, [], [])}>Semua akun</button>
                      {divisions.map(div => (
                        <button key={div} type="button" disabled={busy} className={'divchip' + (mDivs.includes(div) ? ' on' : '')}
                          onClick={() => saveMenuAccess(m.id, mDivs.includes(div) ? mDivs.filter(x => x !== div) : [...mDivs, div], mUsers)}>
                          {div}
                        </button>
                      ))}
                    </div>
                    {nonAdmins.length > 0 && (
                      <div className="mdivs-row">
                        <small className="mdivs-sub muted">Per akun:</small>
                        {nonAdmins.map(u => {
                          const uidStr = String(u.id)
                          const on = mUsers.includes(uidStr)
                          return (
                            <button key={u.id} type="button" disabled={busy} className={'divchip userchip' + (on ? ' on' : '')} title={`${u.name} (${u.division})`}
                              onClick={() => saveMenuAccess(m.id, mDivs, on ? mUsers.filter(x => x !== uidStr) : [...mUsers, uidStr])}>
                              {u.name}
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section className="set-card">
        <h2 className="set-h">Akses data per divisi</h2>
        <p className="muted set-sub">Centang sumber data yang boleh dipilih dan dilihat tiap divisi di blok Data aplikasi.</p>
        <div className="table-scroll"><table className="set-table matrix">
          <thead><tr><th>Divisi</th>{sources.map(s => <th key={s.id}>{s.name}</th>)}<th>Pengguna</th><th /></tr></thead>
          <tbody>{divisions.map(div => (
            <tr key={div}>
              <td><b>{div}</b></td>
              {sources.map(s => <td key={s.id}><label className="switch"><input type="checkbox" disabled={busy} checked={!!access[s.id]?.includes(div)} onChange={() => toggleAccess(s.id, div)} /><i aria-hidden="true" /><span className="sr">{s.name} untuk {div}</span></label></td>)}
              <td>{users.filter(u => !u.admin && u.division === div).length}</td>
              <td className="acts"><button className="ghost xs danger" disabled={used(div) || busy} title={used(div) ? 'Masih dipakai pengguna' : ''} onClick={() => ask(`Hapus divisi ${div}?`, 'Akses data untuk divisi ini ikut dihapus.', () => saveAccess(divisions.filter(x => x !== div), Object.fromEntries(Object.entries(access).map(([k, v]) => [k, v.filter(x => x !== div)]))))}>Hapus</button></td>
            </tr>
          ))}</tbody>
        </table></div>
        <form className="set-add" onSubmit={addDiv}>
          <input placeholder="Divisi baru, misal Marketing" value={newDiv} onChange={e => setNewDiv(e.target.value)} />
          <button disabled={!newDiv.trim() || busy}>Tambah divisi</button>
        </form>
      </section>
      {menuUser && (
        <UserMenuDialog
          user={menuUser}
          sharedMenus={sharedMenus}
          adminMenus={adminMenus}
          personalMenus={userMenus[menuUser.id] || []}
          initialCustomShared={userSharedMenus[menuUser.id]}
          initialSharedSubmenus={userSharedSubmenus[menuUser.id] || {}}
          initialAdminMenus={userAdminMenus[menuUser.id] || []}
          initialAdminSubmenus={userAdminSubmenus[menuUser.id] || {}}
          initialHiddenPersonal={userHiddenMenus[menuUser.id] || []}
          divisionSharedIds={defaultSharedIds(menuUser)}
          onClose={() => setMenuUser(null)}
          onSaved={() => { setMenuUser(null); reload(); onMenusChanged?.() }}
        />
      )}
    </>
  )
}

function UserMenuDialog({ user, sharedMenus, adminMenus, personalMenus, initialCustomShared, initialSharedSubmenus, initialAdminMenus, initialAdminSubmenus, initialHiddenPersonal, divisionSharedIds, onClose, onSaved }) {
  const [sharedMode, setSharedMode] = useState(Array.isArray(initialCustomShared) ? 'custom' : 'division')
  const [sharedIds, setSharedIds] = useState(() => (Array.isArray(initialCustomShared) ? initialCustomShared : divisionSharedIds))
  const [subMap, setSubMap] = useState(() => ({ ...initialSharedSubmenus }))
  const [adminIds, setAdminIds] = useState(() => initialAdminMenus)
  const [adminSubMap, setAdminSubMap] = useState(() => ({ ...initialAdminSubmenus }))
  const [hiddenIds, setHiddenIds] = useState(() => initialHiddenPersonal)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose])

  const toggleId = (setter, id) => setter(cur => cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id])
  const setAllSub = (setter, mid) => setter(cur => { const next = { ...cur }; delete next[mid]; return next })
  const setPickSub = (setter, m) => setter(cur => (Object.prototype.hasOwnProperty.call(cur, m.id) ? cur : { ...cur, [m.id]: (m.pages || []).map(p => p.id) }))
  const toggleSub = (setter, mid, pid) => setter(cur => {
    const list = cur[mid] || []
    return { ...cur, [mid]: list.includes(pid) ? list.filter(x => x !== pid) : [...list, pid] }
  })
  const pickSubsFor = (ids, map) => {
    const out = {}
    for (const mid of ids) if (Object.prototype.hasOwnProperty.call(map, mid)) out[mid] = map[mid]
    return out
  }

  const submit = async e => {
    e.preventDefault()
    setErr(''); setBusy(true)
    const activeShared = sharedMode === 'custom' ? sharedIds : divisionSharedIds
    try {
      await api(`/users/${user.id}/menus`, {
        method: 'PUT',
        body: {
          shared_mode: sharedMode,
          shared_menu_ids: sharedMode === 'custom' ? sharedIds : [],
          shared_submenus: pickSubsFor(activeShared, subMap),
          admin_menu_ids: adminIds,
          admin_submenus: pickSubsFor(adminIds, adminSubMap),
          hidden_menu_ids: hiddenIds,
        },
      })
      onSaved()
    } catch (ex) {
      setErr(ex.message)
    } finally {
      setBusy(false)
    }
  }

  const renderMenuItem = (m, allowed, interactive, { onToggle, curSubMap, setSubMap: setMap, subtitle }) => {
    const pages = m.pages || []
    const isCustomSub = Object.prototype.hasOwnProperty.call(curSubMap, m.id)
    const chosenSubs = curSubMap[m.id] || []
    return (
      <div key={m.id} className={'menu-access-group' + (allowed ? '' : ' off')}>
        <div className="menu-access-row">
          <span>
            <b>{m.title}</b>
            <small className="muted">
              {subtitle} · {pages.length} sub menu
              {allowed && isCustomSub ? ` · ${chosenSubs.length}/${pages.length} dipilih` : ''}
            </small>
          </span>
          {interactive ? (
            <label className="switch">
              <input type="checkbox" checked={allowed} onChange={() => onToggle(m.id)} />
              <i aria-hidden="true" />
              <span className="sr">{m.title}</span>
            </label>
          ) : (
            <span className={'chip ' + (allowed ? 'ok' : 'warn')}>{allowed ? 'Tampil' : 'Tidak tampil'}</span>
          )}
        </div>
        {allowed && pages.length > 0 && (
          <div className="submenu-access">
            <div className="submenu-access-top">
              <small className="muted">Sub menu:</small>
              <span className="seg">
                <button type="button" className={!isCustomSub ? 'on' : ''} onClick={() => setAllSub(setMap, m.id)}>Semua sub menu</button>
                <button type="button" className={isCustomSub ? 'on' : ''} onClick={() => setPickSub(setMap, m)}>Pilih sub menu</button>
              </span>
            </div>
            {isCustomSub && (
              <div className="submenu-checks">
                {pages.map(p => (
                  <label key={p.id} className="check subcheck">
                    <input type="checkbox" checked={chosenSubs.includes(p.id)} onChange={() => toggleSub(setMap, m.id, p.id)} />
                    <span>{p.title}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="backdrop" onClick={onClose}>
      <form className="picker um-modal" role="dialog" aria-modal="true" aria-labelledby="um-t" onClick={e => e.stopPropagation()} onSubmit={submit}>
        <div className="um-head">
          <div className="picker-head">
            <h2 id="um-t">Atur menu untuk {user.name}</h2>
            <button type="button" className="ghost xs" onClick={onClose}>Tutup</button>
          </div>
          <p className="muted set-sub">Pilih menu dan sub menu yang boleh dilihat akun <code>{user.username}</code> ({user.division}).</p>
        </div>

        <div className="um-body">
          <section className="menu-access-sec">
            <div className="menu-access-head">
              <b>Menu dari Portal Saya (Admin)</b>
              {adminMenus.length > 0 && (
                <div className="menu-access-actions">
                  <button type="button" className="link" onClick={() => setAdminIds(adminMenus.map(m => m.id))}>Pilih semua</button>
                  <button type="button" className="link" onClick={() => setAdminIds([])}>Kosongkan</button>
                </div>
              )}
            </div>
            {adminMenus.length === 0 ? (
              <p className="muted set-note">Admin belum memiliki menu di Portal Saya.</p>
            ) : (
              <div className="menu-access-list">
                {adminMenus.map(m => renderMenuItem(m, adminIds.includes(m.id), true, {
                  onToggle: id => toggleId(setAdminIds, id),
                  curSubMap: adminSubMap,
                  setSubMap: setAdminSubMap,
                  subtitle: `Portal ${m.owner_name}`,
                }))}
              </div>
            )}
          </section>

          <section className="menu-access-sec">
            <div className="menu-access-head">
              <b>Menu Ruang Bersama</b>
              <div className="menu-access-head-r">
                {sharedMode === 'custom' && sharedMenus.length > 0 && (
                  <div className="menu-access-actions">
                    <button type="button" className="link" onClick={() => setSharedIds(sharedMenus.map(m => m.id))}>Pilih semua</button>
                    <button type="button" className="link" onClick={() => setSharedIds([])}>Kosongkan</button>
                  </div>
                )}
                <span className="seg">
                  <button type="button" className={sharedMode === 'division' ? 'on' : ''} onClick={() => setSharedMode('division')}>Ikuti divisi</button>
                  <button type="button" className={sharedMode === 'custom' ? 'on' : ''} onClick={() => setSharedMode('custom')}>Custom akun</button>
                </span>
              </div>
            </div>
            {sharedMenus.length === 0 ? (
              <p className="muted set-note">Belum ada menu Ruang Bersama. Buat di Pengaturan &gt; Kelola menu.</p>
            ) : sharedMode === 'division' ? (
              <div className="menu-access-list">
                {sharedMenus.map(m => renderMenuItem(m, divisionSharedIds.includes(m.id), false, {
                  onToggle: () => {},
                  curSubMap: subMap,
                  setSubMap,
                  subtitle: (m.divisions || []).length ? `Divisi: ${m.divisions.join(', ')}` : 'Semua divisi',
                }))}
              </div>
            ) : (
              <div className="menu-access-list">
                {sharedMenus.map(m => renderMenuItem(m, sharedIds.includes(m.id), true, {
                  onToggle: id => toggleId(setSharedIds, id),
                  curSubMap: subMap,
                  setSubMap,
                  subtitle: (m.divisions || []).length ? `Divisi: ${m.divisions.join(', ')}` : 'Semua divisi',
                }))}
              </div>
            )}
          </section>

          <section className="menu-access-sec">
            <div className="menu-access-head">
              <b>Menu Pribadi akun ini</b>
            </div>
            {personalMenus.length === 0 ? (
              <p className="muted set-note">Akun ini belum memiliki menu pribadi.</p>
            ) : (
              <div className="menu-access-list">
                {personalMenus.map(m => {
                  const visible = !hiddenIds.includes(m.id)
                  return (
                    <label key={m.id} className="menu-access-row checkrow">
                      <span><b>{m.title}</b><small className="muted">{m.pages_count} sub menu</small></span>
                      <span className="switch"><input type="checkbox" checked={visible} onChange={() => toggleId(setHiddenIds, m.id)} /><i aria-hidden="true" /></span>
                    </label>
                  )
                })}
              </div>
            )}
          </section>
        </div>

        <div className="um-foot">
          {err && <p className="err">{err}</p>}
          <div className="dialog-acts">
            <button type="button" className="ghost" onClick={onClose}>Batal</button>
            <button disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan akses menu'}</button>
          </div>
        </div>
      </form>
    </div>
  )
}
