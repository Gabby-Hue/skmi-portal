import { Component, createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import GridLayout, { useContainerWidth, verticalCompactor } from 'react-grid-layout'
import 'react-grid-layout/css/styles.css'
import { PERIODS, evalMetric, filterAndSliceRows, fmt, metricsFor, rupiah, sourceOf } from './connectors'
import { api, clearSourceCache, getToken, peekSourceData, primeSourceData, resolveLink, setToken, sourceData, updateSourceCell } from './api'
import { SYS_PAGES, MenuManager, MySheetsPage, SourcesPage, UsersPage } from './Settings'
import { moveNavItem } from './navOrder'
import ColorControls from './ColorPicker'
import PrintReport from './PrintReport'

// The signed-in user, so blocks can hide data sources the role may not see.
const UserCtx = createContext(null)
// Sumber data yang boleh dilihat akun ini, dari GET /api/meta.
const MetaCtx = createContext({ sources: [] })
import { COLS, ICON_NAMES, Icon, TEMPLATES, LAYOUTS } from './graphics'

// Login, pengguna, akses, sumber data, dan susunan menu per akun ada di backend portal (backend/).
const uid = () => Math.random().toString(36).slice(2, 9)
const today = () => new Date().toISOString().slice(0, 10)
const readHashNav = () => {
  const p = new URLSearchParams((location.hash || '').replace(/^#/, ''))
  return { view: p.get('view') || null, page: p.get('page') || null, sys: p.get('sys') || null }
}

// Status words get a colour chip; colour carries a real state only (PCM DESIGN.md).
const STATUS = { Aktif: 'ok', Lunas: 'ok', Selesai: 'ok', Perpanjang: 'warn', Pending: 'warn', Interview: 'warn', 'Tes teknis': 'warn', Kedaluwarsa: 'bad', Telat: 'bad' }

const LINK_KINDS = {
  folder: { label: 'Folder Drive', ico: 'folder' },
  doc: { label: 'Dokumen', ico: 'doc' },
  sheet: { label: 'Spreadsheet', ico: 'sheet' },
  slide: { label: 'Presentasi', ico: 'slide' },
  pdf: { label: 'PDF', ico: 'doc' },
  link: { label: 'Tautan', ico: 't_link' },
}
const inferLinkKind = (url = '', kind) => {
  if (kind && LINK_KINDS[kind]) return kind
  const low = String(url).toLowerCase()
  if (low.includes('drive.google.com/drive') && low.includes('/folders/')) return 'folder'
  if (low.includes('docs.google.com/spreadsheets')) return 'sheet'
  if (low.includes('docs.google.com/document') || low.includes('docs.google.com/forms')) return 'doc'
  if (low.includes('docs.google.com/presentation')) return 'slide'
  if (low.split(/[?#]/)[0].endsWith('.pdf')) return 'pdf'
  if (low.includes('drive.google.com/file')) return 'doc'
  return 'link'
}
const safeHref = url => {
  const raw = String(url || '').trim()
  if (!raw || /^(javascript|data|vbscript):/i.test(raw)) return ''
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : 'https://' + raw
}
const normLink = l => Array.isArray(l)
  ? [String(l[0] ?? ''), String(l[1] ?? ''), inferLinkKind(l[1], l[2]), String(l[3] ?? '')]
  : ['', '', 'link', '']

function blockMatchesQuery(b, q, subs, sources) {
  if (!q || b.type === 'empty') return true
  const base = `${b.title || ''} ${b.text || ''} ${b.body || ''} ${b.caption || ''} ${b.author || ''} ${b.label || ''} ${b.url || ''}`.toLowerCase()
  if (base.includes(q)) return true
  if (b.type === 'links') {
    return (b.links || []).some(raw => {
      const [label, url, , note] = normLink(raw)
      return `${label} ${url} ${note}`.toLowerCase().includes(q)
    })
  }
  if (b.type === 'table') {
    return (b.rows || []).some(r => (r || []).some(c => String(c ?? '').toLowerCase().includes(q)))
  }
  if (b.type === 'timeline') {
    return (b.items || []).some(it => `${it?.[0] || ''} ${it?.[1] || ''}`.toLowerCase().includes(q))
  }
  if (b.type === 'shortcuts') {
    return (subs || []).some(p => (p.title || '').toLowerCase().includes(q))
  }
  if (b.type === 'data') {
    const source = sources.find(s => s.id === sourceOf(b.metric))
    if (!source) return false
    if ((source.name || '').toLowerCase().includes(q)) return true
    const per = PERIODS[source.id] ? b.periode || 'semua' : undefined
    const payload = peekSourceData(source.id, per)
    if (!payload) return true
    const m = evalMetric(b.metric, source, payload, b)
    if (!m) return false
    if ((m.label || '').toLowerCase().includes(q)) return true
    if (m.sub && String(m.sub(payload.data || {})).toLowerCase().includes(q)) return true
    if (m.kind === 'list') return (m.value || []).some(r => (r || []).some(c => String(c ?? '').toLowerCase().includes(q)))
    if (m.kind === 'bars') return (m.value || []).some(([l, n]) => `${l} ${n}`.toLowerCase().includes(q))
    return String(m.value ?? '').toLowerCase().includes(q)
  }
  return false
}

const TYPES = {
  text: { label: 'Teks', ico: 't_text', w: 8, h: 8, make: () => ({ title: 'Catatan', body: '' }) },
  heading: { label: 'Judul besar', ico: 't_heading', w: 8, h: 6, make: () => ({ text: 'Judul', bg: '#30419b', fg: '#ffffff', size: 'l', frameless: true }) },
  links: { label: 'Tautan Drive', ico: 't_link', w: 6, h: 8, make: () => ({ title: 'Tautan', links: [['Folder Drive', 'https://drive.google.com']] }) },
  table: { label: 'Tabel', ico: 't_table', w: 12, h: 10, make: () => ({ title: 'Tabel', rows: [['Kolom 1', 'Kolom 2'], ['', '']] }) },
  timeline: { label: 'Timeline', ico: 'calendar', w: 8, h: 10, make: () => ({ title: 'Timeline', items: [[today(), 'Kegiatan']] }) },
  image: { label: 'Gambar', ico: 't_image', w: 8, h: 10, make: () => ({ title: 'Gambar', src: '', frameless: true }) },
  embed: { label: 'Embed', ico: 't_embed', w: 12, h: 16, make: () => ({ title: 'Embed', url: '' }) },
  data: { label: 'Data aplikasi', ico: 'chart', w: 6, h: 6, make: () => ({ title: 'Data aplikasi', metric: '' }) },
  shortcuts: { label: 'Shortcut sub menu', ico: 't_grid', w: 24, h: 6, make: () => ({ title: 'Sub menu' }) },
  // Graphic elements (Canva "Elements"): no title bar, colour via the accent swatch.
  shape: { group: 'grafis', label: 'Bentuk', ico: 't_shape', w: 6, h: 6, make: () => ({ shape: 'rect', text: '', bg: '#30419b', fg: '#ffffff', frameless: true }) },
  divider: { group: 'grafis', label: 'Garis', ico: 't_line', w: 24, h: 1, minH: 1, make: () => ({ thick: 2, dashed: false, accent: '#cbd5e1', frameless: true }) },
  sticker: { group: 'grafis', label: 'Stiker ikon', ico: 'ico_pick', w: 3, h: 4, make: () => ({ icon: 'check', accent: '#30419b', frameless: true }) },
  badge: { group: 'grafis', label: 'Label', ico: 't_tag', w: 4, h: 2, minH: 1, make: () => ({ text: 'Label', bg: '#fef3c7', fg: '#78350f', frameless: true }) },
  progress: { group: 'grafis', label: 'Progress', ico: 't_bar', w: 8, h: 3, make: () => ({ label: 'Progres', value: 60, accent: '#30419b', frameless: true }) },
  quote: { group: 'grafis', label: 'Kutipan', ico: 't_quote', w: 10, h: 5, make: () => ({ text: 'Tulis kutipan atau info penting di sini.', author: '', accent: '#f26b3a', frameless: true }) },
}
// These types take the swatch as an accent colour instead of filling the card.
const ACCENT = new Set(['divider', 'sticker', 'progress', 'quote'])
const NOTITLE = new Set(['heading', 'image', 'shape', 'divider', 'sticker', 'badge', 'progress', 'quote'])

// First top-left gap on the grid where a w x h block fits without overlapping.
export const freeSpot = (blocks, w, h) => {
  for (let y = 0; ; y++) for (let x = 0; x + w <= COLS; x++)
    if (!blocks.some(b => x < b.x + b.w && b.x < x + w && y < b.y + b.h && b.y < y + h)) return { x, y }
}
console.assert(JSON.stringify(freeSpot([{ x: 0, y: 0, w: 4, h: 4 }], 4, 4)) === '{"x":4,"y":0}', 'freeSpot')

export default function App() {
  // Susunan menu per akun dari backend (tabel portal_spaces): { [userId]: menus }.
  const [spaces, setSpaces] = useState({})
  const [spaceErr, setSpaceErr] = useState('')
  const [sharedMenus, setSharedMenus] = useState([])
  const [sharedLoaded, setSharedLoaded] = useState(false)
  const [sharedCanEdit, setSharedCanEdit] = useState(false)
  const [saveState, setSaveState] = useState('') // '' | 'saving' | 'error'
  const saveTimer = useRef(null)
  const pending = useRef(null)
  const personalMenusRef = useRef(null)
  const personalRev = useRef(0)
  const sharedTimer = useRef(null)
  const sharedPending = useRef(null)
  const sharedMenusRef = useRef([])
  const sharedRev = useRef(0)
  const [iconTarget, setIconTarget] = useState(null) // { scope: 'shared' | 'personal', kind: 'menu' | 'page', menuId?, id }
  const [query, setQuery] = useState('')
  const [pageQuery, setPageQuery] = useState('')
  const [printedAt, setPrintedAt] = useState('')
  const [printOpen, setPrintOpen] = useState(false)
  const searchRef = useRef(null)
  const mainRef = useRef(null)
  // Akun yang login, dari backend. undefined = sedang memeriksa token tersimpan.
  const [user, setUser] = useState(() => (getToken() ? undefined : null))
  const [meta, setMeta] = useState({ sources: [], divisions: [] })
  const [people, setPeople] = useState([]) // admin: daftar akun untuk "Lihat portal akun"
  const [viewId, setViewId] = useState(() => readHashNav().view) // admin can inspect another account, read-only
  const [pageId, setPageIdRaw] = useState(() => readHashNav().page)
  const [sys, setSys] = useState(() => readHashNav().sys) // settings page: menu | sources | users
  const [editing, setEditing] = useState(false)
  const [sel, setSel] = useState(null) // block open in the side inspector
  const reloadMeta = useCallback(() => api('/meta').then(setMeta).catch(() => {}), [])
  const resetSession = useCallback(() => {
    clearTimeout(saveTimer.current)
    clearTimeout(sharedTimer.current)
    pending.current = null
    sharedPending.current = null
    personalMenusRef.current = null
    sharedMenusRef.current = []
    setToken(null)
    setUser(null)
    setViewId(null)
    setSys(null)
    setSpaces({})
    setSharedMenus([])
    setPageIdRaw(null)
    setSel(null)
    setSaveState('')
    history.replaceState(null, '', location.pathname + location.search)
  }, [])
  useEffect(() => { if (user === undefined) api('/me').then(r => setUser(r.user)).catch(() => setUser(null)) }, [user])
  useEffect(() => { addEventListener('portal:logout', resetSession); return () => removeEventListener('portal:logout', resetSession) }, [resetSession])
  useEffect(() => {
    if (!user) { setSharedMenus([]); sharedMenusRef.current = []; setSharedLoaded(false); setSharedCanEdit(false); return }
    clearSourceCache(); reloadMeta()
    if (user.admin) api('/users').then(r => setPeople(r.users)).catch(() => {})
    let live = true
    api('/shared-spaces')
      .then(r => {
        if (!live) return
        if (!sharedPending.current) {
          const list = r.menus || []
          sharedMenusRef.current = list
          setSharedMenus(list)
        }
        setSharedCanEdit(!!r.can_edit)
        setSharedLoaded(true)
      })
      .catch(() => { if (live) setSharedLoaded(true) })
    return () => { live = false }
  }, [user, reloadMeta])
  useEffect(() => {
    const onKey = e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault(); searchRef.current?.focus()
      }
    }
    const onBeforePrint = () => setPrintedAt(new Date().toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' }))
    addEventListener('keydown', onKey)
    addEventListener('beforeprint', onBeforePrint)
    return () => { removeEventListener('keydown', onKey); removeEventListener('beforeprint', onBeforePrint) }
  }, [])
  useEffect(() => {
    const onHash = () => {
      const h = readHashNav()
      setViewId(h.view); setPageIdRaw(h.page); setSys(h.sys); setSel(null)
    }
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])
  const [picker, setPicker] = useState(null) // 'row' | 'block' | { fill: slotId }
  const [navOpen, setNavOpen] = useState(false) // phone drawer
  useEffect(() => setNavOpen(false), [pageId, viewId, sys])
  // Phone top bar hides while scrolling down and returns on any scroll up.
  const [barHidden, setBarHidden] = useState(false)
  useEffect(() => {
    let last = scrollY
    const on = () => { const y = scrollY; if (Math.abs(y - last) > 6) { setBarHidden(y > last && y > 60); last = y } }
    addEventListener('scroll', on, { passive: true }); return () => removeEventListener('scroll', on)
  }, [])
  const [dialog, setDialog] = useState(null)
  const [renamingId, setRenamingId] = useState(null)
  const [dragNav, setDragNav] = useState(null) // { scope, kind: 'menu'|'page', id, menuId? }
  const [dragOver, setDragOver] = useState(null) // { scope, kind, id }
  const [closed, setClosed] = useState(new Set()) // collapsed menus in the sidebar
  const toggle = id => setClosed(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const ask = (title, body, run) => setDialog({ title, body, run })
  const ownerId = user && ((user.admin && viewId) || user.id)
  useEffect(() => {
    if (!ownerId) return
    let live = true
    setSpaceErr('')
    api(ownerId === user.id ? '/spaces' : `/spaces/${ownerId}`)
      .then(r => {
        if (!live) return
        if (ownerId === user.id && pending.current) return
        const list = r.menus || []
        if (ownerId === user.id) personalMenusRef.current = list
        setSpaces(s => ({ ...s, [ownerId]: list }))
      })
      .catch(e => live && setSpaceErr(e.message))
    return () => { live = false }
  }, [ownerId, user?.id])
  // Simpan ke server 350 ms sesudah perubahan terakhir, simpan ulang otomatis kalau gagal, dan kirim via keepalive saat tab ditutup/refresh.
  const flush = useCallback((keepalive = false) => {
    clearTimeout(saveTimer.current)
    const menus = pending.current
    if (!menus) return
    const rev = personalRev.current
    api('/spaces', { method: 'PUT', body: { menus }, keepalive }).then(() => {
      if (personalRev.current === rev) {
        pending.current = null
        setSaveState(sharedPending.current ? 'saving' : '')
      } else {
        clearTimeout(saveTimer.current)
        saveTimer.current = setTimeout(() => flush(), 120)
      }
    }, () => {
      if (!pending.current) return
      setSaveState('error')
      clearTimeout(saveTimer.current)
      saveTimer.current = setTimeout(() => flush(), 3000)
    })
  }, [])
  const flushShared = useCallback((keepalive = false) => {
    clearTimeout(sharedTimer.current)
    const menus = sharedPending.current
    if (!menus) return
    const rev = sharedRev.current
    api('/shared-spaces', { method: 'PUT', body: { menus }, keepalive }).then(() => {
      if (sharedRev.current === rev) {
        sharedPending.current = null
        setSaveState(pending.current ? 'saving' : '')
      } else {
        clearTimeout(sharedTimer.current)
        sharedTimer.current = setTimeout(() => flushShared(), 120)
      }
    }, () => {
      if (!sharedPending.current) return
      setSaveState('error')
      clearTimeout(sharedTimer.current)
      sharedTimer.current = setTimeout(() => flushShared(), 3000)
    })
  }, [])
  useEffect(() => {
    const onUnload = e => {
      const hasLargeUnsaved = [pending.current, sharedPending.current].some(m => m && JSON.stringify({ menus: m }).length >= 60_000)
      flush(true)
      flushShared(true)
      if (hasLargeUnsaved) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        flush(true)
        flushShared(true)
      }
    }
    addEventListener('beforeunload', onUnload)
    addEventListener('pagehide', onHide)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      removeEventListener('beforeunload', onUnload)
      removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [flush, flushShared])
  useEffect(() => {
    if (!user) return
    const p = new URLSearchParams()
    if (viewId && user.admin) p.set('view', viewId)
    if (sys) p.set('sys', sys)
    else if (pageId) p.set('page', pageId)
    const next = p.toString() ? '#' + p.toString() : location.pathname + location.search
    if ((location.hash || '') !== (p.toString() ? '#' + p.toString() : '')) {
      history.replaceState(null, '', next)
    }
  }, [user, viewId, pageId, sys])
  const setPageId = id => { flush(); flushShared(); setSys(null); setPageIdRaw(id); setPageQuery(''); setSel(null) }

  if (user === undefined) return <div className="boot" aria-busy="true">Memuat portal...</div>
  if (!user) return <Login onLogin={(t, u) => { setToken(t); setUser(u) }} />

  const owner = (ownerId === user.id ? user : people.find(u => u.id === ownerId)) || user
  const own = ownerId === user.id
  const loaded = spaces[ownerId] !== undefined && sharedLoaded
  const menus = spaces[ownerId] || []
  const findLoc = (list, id) => {
    const sm = list.find(m => m.id === id)
    if (sm) return { menu: sm, page: sm }
    const pm = list.find(m => (m.pages || []).some(p => p.id === id))
    return pm ? { menu: pm, page: pm.pages.find(p => p.id === id) } : null
  }
  const hitShared = pageId ? findLoc(sharedMenus, pageId) : null
  const hitPersonal = pageId ? findLoc(menus, pageId) : null
  const isSharedView = !!hitShared || (!hitPersonal && !menus.length && sharedMenus.length > 0)
  const loc = hitShared || hitPersonal || (menus[0] ? { menu: menus[0], page: menus[0] } : sharedMenus[0] ? { menu: sharedMenus[0], page: sharedMenus[0] } : null)
  const menu = loc?.menu
  const page = loc?.page
  const isMenuView = !!page && page === menu
  const canEditCurrent = isSharedView ? sharedCanEdit : own

  const save = fn => {
    const base = personalMenusRef.current ?? spaces[user.id]
    if (base === undefined) return // belum termuat: jangan menimpa menu di server dengan daftar kosong
    const next = structuredClone(base)
    fn(next)
    personalMenusRef.current = next
    personalRev.current += 1
    pending.current = next
    setSpaces(d => ({ ...d, [user.id]: next }))
    setSaveState('saving')
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => flush(), 350)
  }
  const saveShared = fn => {
    if (!sharedCanEdit) return
    const next = structuredClone(sharedMenusRef.current)
    fn(next)
    sharedMenusRef.current = next
    sharedRev.current += 1
    sharedPending.current = next
    setSharedMenus(next)
    setSaveState('saving')
    clearTimeout(sharedTimer.current)
    sharedTimer.current = setTimeout(() => flushShared(), 350)
  }
  const saveFor = scope => (scope === 'shared' ? saveShared : save)
  const setNavIcon = (t, icon) => saveFor(t.scope)(ms => {
    const m = ms.find(x => x.id === (t.kind === 'menu' ? t.id : t.menuId))
    const item = t.kind === 'menu' ? m : m?.pages.find(q => q.id === t.id)
    if (item) icon ? (item.icon = icon) : delete item.icon
  })
  const iconItem = iconTarget && (iconTarget.kind === 'menu'
    ? (iconTarget.scope === 'shared' ? sharedMenus : menus).find(m => m.id === iconTarget.id)
    : (iconTarget.scope === 'shared' ? sharedMenus : menus).find(m => m.id === iconTarget.menuId)?.pages.find(q => q.id === iconTarget.id))
  const editPage = fn => saveFor(isSharedView ? 'shared' : 'personal')(ms => { const p = [...ms, ...ms.flatMap(m => m.pages || [])].find(p => p.id === page.id); if (!p) return; p.blocks ??= []; fn(p) })
  const addMenu = (t, scope = 'personal') => {
    const id = uid()
    const entry = { id, title: t, ...(scope === 'shared' ? { divisions: [] } : {}), pages: [], blocks: [{ id: uid(), type: 'shortcuts', x: 0, y: 0, w: COLS, h: 6, title: 'Sub menu' }] }
    saveFor(scope)(ms => ms.push(entry))
    setPageId(id)
  }
  const addPage = (menuId, t, scope = 'personal') => { const id = uid(); saveFor(scope)(ms => ms.find(m => m.id === menuId).pages.push({ id, title: t, blocks: [] })); setPageId(id) }
  const sharePersonalMenu = menuId => {
    const src = menus.find(m => m.id === menuId)
    if (!src || !own || !sharedCanEdit) return
    const copy = structuredClone(src)
    copy.divisions = copy.divisions || []
    copy.users = copy.users || []
    saveShared(ms => { ms.push(copy) })
    save(ms => { const idx = ms.findIndex(m => m.id === menuId); if (idx >= 0) ms.splice(idx, 1) })
  }
  const reloadShared = () => api('/shared-spaces').then(r => { if (!sharedPending.current) { const list = r.menus || []; sharedMenusRef.current = list; setSharedMenus(list) } setSharedCanEdit(!!r.can_edit) }).catch(() => {})
  const isEditing = canEditCurrent && editing
  const selBlock = page?.blocks?.find(b => b.id === sel)
  const changeBlock = nb => {
    let pinnedNow = false
    editPage(p => {
      const prev = p.blocks.find(b => b.id === nb.id)
      if (nb.pinned && prev && !prev.pinned) {
        pinnedNow = true
        // Blok yang baru dipin langsung menempati posisi paling atas kiri (0, 0); blok dipin lain mengalir setelahnya.
        const first = { ...nb, x: 0, y: 0, pinned: true }
        const packedPinned = [first]
        const otherPinned = p.blocks
          .filter(b => b.id !== nb.id && b.pinned)
          .sort((a, c) => (a.y - c.y) || (a.x - c.x))
        for (const op of otherPinned) {
          const spot = freeSpot(packedPinned, op.w, op.h)
          packedPinned.push({ ...op, x: spot.x, y: spot.y })
        }
        const pinnedBottom = Math.max(0, ...packedPinned.map(b => b.y + b.h))
        const byId = new Map(packedPinned.map(b => [b.id, b]))
        p.blocks = p.blocks.map(b => {
          if (byId.has(b.id)) return byId.get(b.id)
          return b.y < pinnedBottom ? { ...b, y: b.y + pinnedBottom } : b
        })
      } else {
        p.blocks = p.blocks.map(b => b.id === nb.id ? nb : b)
      }
    })
    if (pinnedNow) reveal(nb.id)
  }
  const printPage = ({ mode = 'report', orientation = 'landscape', fitOnePage = false } = {}) => {
    if (!page) return
    setPrintOpen(false)
    const now = new Date()
    const pad = n => String(n).padStart(2, '0')
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    const safePage = String(page.title || 'Halaman').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Halaman'
    setPrintedAt(now.toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' }))
    const run = () => {
      const root = document.documentElement
      const prev = document.title
      document.title = `${safePage} - ${stamp}`
      root.dataset.printMode = mode

      let styleEl = document.getElementById('portal-print-page')
      if (!styleEl) {
        styleEl = document.createElement('style')
        styleEl.id = 'portal-print-page'
        document.head.appendChild(styleEl)
      }
      const isLandscape = mode === 'page' && orientation === 'landscape'
      styleEl.textContent = mode === 'page'
        ? `@page { size: A4 ${isLandscape ? 'landscape' : 'portrait'}; margin: 10mm; }`
        : '@page { size: A4 portrait; margin: 14mm 12mm; }'

      if (mode === 'page' && mainRef.current) {
        const el = mainRef.current
        const cs = getComputedStyle(el)
        const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0)
        const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)
        const cw = Math.max(320, Math.round(el.clientWidth - padX))
        const canvasEl = el.querySelector('.canvas')
        const contentW = Math.max(cw + 20, canvasEl ? canvasEl.clientWidth : cw + 20)
        const contentH = Math.max(200, Math.round(el.scrollHeight - padY))
        const pxPerMm = 96 / 25.4
        const paperW = ((isLandscape ? 277 : 190) * pxPerMm) - 8
        const paperH = ((isLandscape ? 190 : 277) * pxPerMm) - 8
        let zoom = Math.min(1, paperW / contentW)
        if (fitOnePage) zoom = Math.min(zoom, paperH / contentH)
        root.style.setProperty('--print-main-w', `${cw}px`)
        root.style.setProperty('--print-zoom', zoom.toFixed(4))
      } else {
        root.style.removeProperty('--print-main-w')
        root.style.removeProperty('--print-zoom')
      }

      let restored = false
      const restore = () => {
        if (restored) return
        restored = true
        document.title = prev
        root.removeAttribute('data-print-mode')
        root.style.removeProperty('--print-main-w')
        root.style.removeProperty('--print-zoom')
        document.getElementById('portal-print-page')?.remove()
        removeEventListener('afterprint', restore)
      }
      addEventListener('afterprint', restore)
      window.print()
      setTimeout(restore, 1500)
    }
    if (editing) { setEditing(false); setSel(null); setTimeout(run, 80) }
    else setTimeout(run, 40)
  }
  const searchResults = (() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const out = []
    const scanBlocks = (blocks, pageRef, ctx) => {
      for (const b of blocks || []) {
        if (b.type === 'links') {
          for (const raw of b.links || []) {
            const [label, url, kind, note] = normLink(raw)
            if (!url) continue
            if (`${label} ${url} ${note} ${b.title || ''}`.toLowerCase().includes(q)) {
              out.push({ key: `${pageRef.id}-${b.id}-${label}-${url}`, type: 'link', title: label || url, sub: `${ctx} · ${LINK_KINDS[kind].label}`, href: safeHref(url), pageId: pageRef.id, ico: LINK_KINDS[kind].ico })
            }
          }
        } else if (b.type === 'table') {
          const hay = `${b.title || ''} ${(b.rows || []).flat().join(' ')}`.toLowerCase()
          if (hay.includes(q)) out.push({ key: `${pageRef.id}-${b.id}`, type: 'block', title: b.title || 'Tabel', sub: ctx, pageId: pageRef.id, ico: TYPES.table.ico })
        } else if (b.type === 'timeline') {
          const hay = `${b.title || ''} ${(b.items || []).flat().join(' ')}`.toLowerCase()
          if (hay.includes(q)) out.push({ key: `${pageRef.id}-${b.id}`, type: 'block', title: b.title || 'Timeline', sub: ctx, pageId: pageRef.id, ico: TYPES.timeline.ico })
        } else if (b.type !== 'empty') {
          const hay = `${b.title || ''} ${b.text || ''} ${b.body || ''} ${b.caption || ''} ${b.author || ''} ${b.label || ''}`.toLowerCase()
          if (hay.includes(q)) out.push({ key: `${pageRef.id}-${b.id}`, type: 'block', title: b.title || b.text || 'Blok', sub: ctx, pageId: pageRef.id, ico: TYPES[b.type]?.ico || 'doc' })
        }
      }
    }
    for (const [scope, list] of [['Ruang Bersama', sharedMenus], [own ? 'Portal Saya' : `Portal ${owner.name}`, menus]]) {
      for (const m of list) {
        if (m.title.toLowerCase().includes(q)) out.push({ key: m.id, type: 'page', title: m.title, sub: scope, pageId: m.id, ico: m.icon || 't_grid' })
        scanBlocks(m.blocks, m, `${scope} / ${m.title}`)
        for (const p of m.pages || []) {
          if (p.title.toLowerCase().includes(q)) out.push({ key: p.id, type: 'page', title: p.title, sub: `${scope} / ${m.title}`, pageId: p.id, ico: p.icon || 'doc' })
          scanBlocks(p.blocks, p, `${scope} / ${m.title} / ${p.title}`)
        }
      }
    }
    return out.slice(0, 14)
  })()
  // A row preset drops n empty slots side by side under everything else; each slot is then filled with a block type.
  const bottom = p => Math.max(0, ...p.blocks.map(b => b.y + b.h))
  // New content lands at the bottom, so bring it into view instead of adding it silently off-screen.
  const reveal = id => setTimeout(() => document.querySelector(`[data-bid="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 120)
  const addRow = cols => { const ids = cols.map(uid); editPage(p => { const y = bottom(p); let x = 0; cols.forEach((w, k) => { p.blocks.push({ id: ids[k], type: 'empty', x, y, w, h: 10 }); x += w }) }); reveal(ids[0]) }
  const addTemplate = key => { const ids = TEMPLATES[key].blocks.map(uid); editPage(p => { const y = bottom(p); TEMPLATES[key].blocks.forEach((b, k) => p.blocks.push({ ...b, id: ids[k], y: b.y + y })) }); reveal(ids[0]) }
  const addBlock = type => { const id = uid(); editPage(p => { const { w, h } = TYPES[type]; p.blocks.push({ id, type, ...freeSpot(p.blocks, w, h), w, h, ...TYPES[type].make() }) }); setSel(id); reveal(id) }
  const fillSlot = (slotId, type) => { editPage(p => { p.blocks = p.blocks.map(b => b.id === slotId ? { id: b.id, x: b.x, y: b.y, w: b.w, type, ...TYPES[type].make(), // graphics shrink to their natural height; content keeps the slot size
        h: TYPES[type].group === 'grafis' ? Math.min(b.h, TYPES[type].h) : b.h } : b) }); setSel(slotId) }

  const renderNavTree = (list, scope, editableScope) => list.map(m => {
    const canDragMenu = editableScope && renamingId !== m.id
    const isMenuOver = dragOver?.scope === scope && dragOver?.kind === 'menu' && dragOver?.id === m.id
    return (
    <nav key={m.id}>
      <div
        draggable={canDragMenu}
        onDragStart={canDragMenu ? e => { if (e.target.closest('input, button')) { e.preventDefault(); return } setDragNav({ scope, kind: 'menu', id: m.id }); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', m.id) } : undefined}
        onDragOver={canDragMenu && dragNav?.scope === scope && dragNav.id !== m.id && !(dragNav.kind === 'page' && dragNav.menuId === m.id) ? e => { e.preventDefault(); setDragOver({ scope, kind: 'menu', id: m.id }) } : undefined}
        onDragLeave={() => { if (isMenuOver) setDragOver(null) }}
        onDrop={canDragMenu && dragNav?.scope === scope ? e => { e.preventDefault(); saveFor(scope)(ms => moveNavItem(ms, dragNav, { kind: 'menu', id: m.id })); setDragNav(null); setDragOver(null) } : undefined}
        onDragEnd={() => { setDragNav(null); setDragOver(null) }}
        className={'menu-title' + (m.id === page?.id ? ' active' : m.id === menu?.id ? ' current' : '') + (isMenuOver ? ' drag-over' : '') + (dragNav?.scope === scope && dragNav?.kind === 'menu' && dragNav?.id === m.id ? ' dragging' : '')}
        role="button" tabIndex={0} onClick={() => { setPageId(m.id); closed.has(m.id) && toggle(m.id) }} onKeyDown={e => e.key === 'Enter' && setPageId(m.id)}>
        <span className="chevbtn" role="button" tabIndex={0} aria-expanded={!closed.has(m.id)} aria-label={(closed.has(m.id) ? 'Buka ' : 'Tutup ') + m.title} onClick={e => { e.stopPropagation(); toggle(m.id) }} onKeyDown={e => { if (e.key === 'Enter') { e.stopPropagation(); toggle(m.id) } }}><span className={'chev' + (closed.has(m.id) ? '' : ' open')} /></span>
        {m.icon && <NavIcon item={m} own={editableScope} label="menu" onPick={() => setIconTarget({ scope, kind: 'menu', id: m.id })} />}
        {editableScope ? <Editable value={m.title} active={renamingId === m.id} onStart={() => setRenamingId(m.id)} onStop={() => setRenamingId(null)} onSave={t => saveFor(scope)(ms => { ms.find(x => x.id === m.id).title = t })} /> : <span>{m.title}</span>}
        {editableScope && !m.icon && renamingId !== m.id && <NavIcon item={m} own label="menu" onPick={() => setIconTarget({ scope, kind: 'menu', id: m.id })} />}
        {editableScope && renamingId !== m.id && <button type="button" className="x editbtn" title="Ubah nama menu" aria-label={'Ubah nama ' + m.title} onClick={e => { e.stopPropagation(); setRenamingId(m.id) }}><Icon name="edit" /></button>}
        {editableScope && renamingId !== m.id && <button className="x" title="Hapus menu" aria-label={'Hapus ' + m.title} onClick={e => { e.stopPropagation(); ask(`Hapus menu ${m.title}?`, 'Semua sub menu dan isinya ikut terhapus.', () => saveFor(scope)(ms => ms.splice(ms.findIndex(x => x.id === m.id), 1))) }}><Icon name="close" /></button>}
      </div>
      {!closed.has(m.id) && <div className="subs">{(m.pages || []).map(p => {
        const canDragPage = editableScope && renamingId !== p.id
        const isPageOver = dragOver?.scope === scope && dragOver?.kind === 'page' && dragOver?.id === p.id
        return (
        <div key={p.id}
          draggable={canDragPage}
          onDragStart={canDragPage ? e => { e.stopPropagation(); if (e.target.closest('input, button')) { e.preventDefault(); return } setDragNav({ scope, kind: 'page', menuId: m.id, id: p.id }); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p.id) } : undefined}
          onDragOver={canDragPage && dragNav?.scope === scope && dragNav?.kind === 'page' && dragNav.id !== p.id ? e => { e.preventDefault(); e.stopPropagation(); setDragOver({ scope, kind: 'page', id: p.id }) } : undefined}
          onDragLeave={() => { if (isPageOver) setDragOver(null) }}
          onDrop={canDragPage && dragNav?.scope === scope && dragNav?.kind === 'page' ? e => { e.preventDefault(); e.stopPropagation(); saveFor(scope)(ms => moveNavItem(ms, dragNav, { kind: 'page', menuId: m.id, id: p.id })); setDragNav(null); setDragOver(null) } : undefined}
          onDragEnd={() => { setDragNav(null); setDragOver(null) }}
          className={'item' + (p.id === page?.id ? ' active' : '') + (isPageOver ? ' drag-over' : '') + (dragNav?.scope === scope && dragNav?.kind === 'page' && dragNav?.id === p.id ? ' dragging' : '')}
          onClick={() => setPageId(p.id)}>
          {p.icon && <NavIcon item={p} own={editableScope} label="sub menu" onPick={() => setIconTarget({ scope, kind: 'page', menuId: m.id, id: p.id })} />}
          {editableScope ? <Editable value={p.title} active={renamingId === p.id} onStart={() => setRenamingId(p.id)} onStop={() => setRenamingId(null)} onSave={t => saveFor(scope)(ms => { ms.find(x => x.id === m.id).pages.find(q => q.id === p.id).title = t })} /> : <span>{p.title}</span>}
          {editableScope && !p.icon && renamingId !== p.id && <NavIcon item={p} own label="sub menu" onPick={() => setIconTarget({ scope, kind: 'page', menuId: m.id, id: p.id })} />}
          {editableScope && renamingId !== p.id && <button type="button" className="x editbtn" title="Ubah nama sub menu" aria-label={'Ubah nama ' + p.title} onClick={e => { e.stopPropagation(); setRenamingId(p.id) }}><Icon name="edit" /></button>}
          {editableScope && renamingId !== p.id && <button className="x" title="Hapus sub menu" aria-label={'Hapus ' + p.title} onClick={e => { e.stopPropagation(); ask(`Hapus ${p.title}?`, 'Semua blok di halaman ini ikut terhapus.', () => saveFor(scope)(ms => { const x = ms.find(x => x.id === m.id); x.pages = x.pages.filter(q => q.id !== p.id) })) }}><Icon name="close" /></button>}
        </div>
        )
      })}
      {editableScope && <AddInline label="+ Sub menu" placeholder="Nama sub menu" onAdd={t => addPage(m.id, t, scope)} />}</div>}
    </nav>
    )
  })

  return (
    <UserCtx.Provider value={user}>
    <MetaCtx.Provider value={meta}>
    <div className={'shell' + (navOpen ? ' nav-open' : '')}>
      <div className={'topbar' + (barHidden && !navOpen ? ' hidden' : '')}>
        <button className="burger" aria-label={navOpen ? 'Tutup menu' : 'Buka menu'} aria-expanded={navOpen} onClick={() => setNavOpen(!navOpen)}><span /><span /><span /></button>
        <b>{sys ? SYS_PAGES[sys].title : page?.title || 'SKMI Group'}</b>
      </div>
      {navOpen && <div className="scrim" onClick={() => setNavOpen(false)} />}
      <aside>
        <div className="brand"><span className="brand-mark" aria-hidden="true">S</span><span className="brand-text">SKMI Group<small>{own ? 'Portal internal' : `Portal ${owner.name}`}</small></span></div>
        <div className="navsearch">
          <Icon name="search" className="navsearch-ico" />
          <input ref={searchRef} type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Cari Drive, menu..." aria-label="Cari link Drive, menu, atau halaman (Ctrl+K)" onKeyDown={e => e.key === 'Escape' && setQuery('')} />
          {!query && <kbd className="navsearch-kbd" aria-hidden="true">Ctrl K</kbd>}
        </div>
        {user.admin && !query.trim() && <label className="viewas">Lihat portal akun
          <select value={ownerId} onChange={e => { setViewId(e.target.value); setPageId(null) }}>
            {(people.length ? people : [user]).map(u => <option key={u.id} value={u.id}>{u.name} ({u.division})</option>)}
          </select>
        </label>}
        <div className="navs" onClick={e => e.target.closest('.item, .menu-title') && !e.target.closest('.chevbtn, .x, .navico-btn, input') && setNavOpen(false)}>
          {query.trim() ? (
            <div className="searchres">
              {!searchResults.length ? <small className="navhint">Tidak ada hasil untuk "{query.trim()}".</small>
                : searchResults.map(r => r.type === 'link' ? (
                  <div key={r.key} className="searchrow">
                    <a className="searchlink" href={r.href} target="_blank" rel="noopener noreferrer" onClick={() => setNavOpen(false)}>
                      <Icon name={r.ico} className="navico" />
                      <span><b>{r.title}</b><small>{r.sub}</small></span>
                      <Icon name="ext" className="navico-sm" />
                    </a>
                    <button type="button" className="ghost xs searchgo" title="Buka halaman" onClick={() => { setPageId(r.pageId); setQuery(''); setNavOpen(false) }}>Lihat</button>
                  </div>
                ) : (
                  <button key={r.key} type="button" className="searchitem" onClick={() => { setPageId(r.pageId); setQuery(''); setNavOpen(false) }}>
                    <Icon name={r.ico} className="navico" />
                    <span><b>{r.title}</b><small>{r.sub}</small></span>
                  </button>
                ))}
            </div>
          ) : <>
            {(sharedMenus.length > 0 || sharedCanEdit) && <div className="navsec">
              <div className="navsec-head"><small>Ruang Bersama</small></div>
              {renderNavTree(sharedMenus, 'shared', sharedCanEdit)}
              {sharedCanEdit && <AddInline label="+ Menu bersama" placeholder="Misal Drive Perusahaan" onAdd={t => addMenu(t, 'shared')} />}
            </div>}
            <div className="navsec">
              <div className="navsec-head"><small>{own ? 'Portal Saya' : `Portal ${owner.name}`}</small></div>
              {renderNavTree(menus, 'personal', own)}
              {own && <AddInline label="+ Menu baru" placeholder="Nama menu, misal HRD GA" onAdd={t => addMenu(t, 'personal')} strong />}
            </div>
          </>}
        </div>
        <div className="sysnav" aria-label="Pengaturan">
          <small>Pengaturan</small>
          {Object.entries(SYS_PAGES).filter(([, p]) => !p.admin || user.admin).map(([k, p]) => (
            <button key={k} className={'sysitem' + (sys === k ? ' active' : '')} onClick={() => setSys(k)}><Icon name={p.icon} className="btnico" />{p.title}</button>
          ))}
        </div>
        <div className="me">
          <span className="avatar" aria-hidden="true">{initials(user.name)}</span>
          <div className="me-text"><b>{user.name}</b><small>{user.admin ? 'Administrator' : user.division}</small></div>
          <button className="ghost xs" onClick={() => { flush(); flushShared(); api('/logout', { method: 'POST' }).catch(() => {}); resetSession() }}><Icon name="logout" className="btnico" />Keluar</button>
        </div>
      </aside>

      <main ref={mainRef}>
        {sys === 'menu' ? <MenuManager menus={menus} save={save} sharedMenus={sharedMenus} saveShared={saveShared} canEditShared={sharedCanEdit} divisions={meta.divisions || []} users={people} onShareMenu={sharePersonalMenu} ask={ask} go={setPageId} canEdit={own} ownerName={owner.name} />
        : sys === 'sheets' ? <MySheetsPage ask={ask} onChanged={() => { clearSourceCache(); reloadMeta() }} />
        : sys === 'sources' && user.admin ? <SourcesPage ask={ask} goUsers={() => setSys('users')} onChanged={() => { clearSourceCache(); reloadMeta() }} />
        : sys === 'users' && user.admin ? <UsersPage me={user} ask={ask} onMenusChanged={reloadShared} onChanged={(list, isSelf) => { setPeople(list); if (isSelf) api('/me').then(r => setUser(r.user)); clearSourceCache(); reloadMeta() }} onDeleted={id => setSpaces(d => { const n = { ...d }; delete n[id]; return n })} />
        : spaceErr ? <div className="start"><p className="err">Susunan menu gagal dimuat: {spaceErr}</p></div>
        : !loaded ? <div className="start"><div className="skeleton" /></div>
        : !page ? (
          <div className="start">
            {!own ? <p className="muted">{owner.name} belum menyusun portal.</p>
              : !menu ? <><h2>Buat menu pertama</h2><p className="muted">Menu adalah kelompok, misal HRD GA. Di dalamnya ada sub menu seperti Legalitas atau Timeline.</p>
                  <AddInline open placeholder="Nama menu, misal HRD GA" onAdd={t => addMenu(t, 'personal')} /></>
              : null}
          </div>
        ) : <>
          <div className="pagehead">
            <div>
              {!isMenuView && <nav className="crumb" aria-label="Lokasi">
                {isSharedView && <><span className="crumb-tag">Ruang Bersama</span><span aria-hidden="true">/</span></>}
                <button className="crumb-link" onClick={() => setPageId(menu.id)}>{menu.title}</button>
                <span aria-hidden="true">/</span><span>{page.title}</span>
              </nav>}
              {isMenuView && isSharedView && <nav className="crumb" aria-label="Lokasi"><span className="crumb-tag">Ruang Bersama</span></nav>}
              <h1 className="pagetitle">{page.icon && <Icon name={page.icon} className="pageico" />}{page.title}</h1>
              {isMenuView && !isEditing && <p className="pagemeta">{greet()}, {(user.name || '').split(' ')[0]}. {todayLong()}.</p>}
              {saveState && <small className={'savestate ' + saveState}>{saveState === 'saving' ? 'Menyimpan...' : <>Gagal menyimpan. <button type="button" className="link" onClick={() => { setSaveState('saving'); flush(); flushShared() }}>Coba lagi</button></>}</small>}
            </div>
            <div className="pagehead-acts">
              {!isEditing && (
                <div className="pagesearch">
                  <Icon name="search" className="pagesearch-ico" />
                  <input type="search" value={pageQuery} onChange={e => setPageQuery(e.target.value)} placeholder="Cari di halaman ini..." aria-label={'Cari data di ' + page.title} onKeyDown={e => e.key === 'Escape' && setPageQuery('')} />
                </div>
              )}
              <button type="button" className="ghost" onClick={() => setPrintOpen(true)} title="Cetak halaman ini sebagai PDF"><Icon name="print" className="btnico" />Cetak PDF</button>
              {canEditCurrent ? <button className={editing ? 'done' : ''} onClick={() => { if (editing) { flush(); flushShared() } else setPageQuery(''); setEditing(!editing); setSel(null) }}><Icon name={editing ? 'check' : 'edit'} className="btnico" />{editing ? 'Selesai' : 'Edit layout'}</button> : <span className="badge">{isSharedView ? 'Dikelola Admin' : 'Hanya lihat'}</span>}
            </div>
          </div>
          {isEditing && <div className="palette" role="toolbar" aria-label="Tambah ke kanvas">
            <button className="ghost" onClick={() => setPicker('row')}><Icon name="rows" className="btnico" />Tambah baris</button>
            <button className="ghost" onClick={() => setPicker('block')}><Icon name="plus" className="btnico" />Tambah elemen</button>
            <select value="" aria-label="Pakai template" onChange={e => e.target.value && addTemplate(e.target.value)}>
              <option value="">Template</option>
              {Object.entries(TEMPLATES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}
            </select>
          </div>}
          {(() => {
            const pq = !isEditing ? pageQuery.trim().toLowerCase() : ''
            const allBlocks = page.blocks || []
            const filtered = pq ? allBlocks.filter(b => blockMatchesQuery(b, pq, menu.pages || [], meta.sources || [])) : allBlocks
            if (pq && !filtered.length) {
              return (
                <div className="blank search-empty">
                  <p className="muted">Tidak ada data yang cocok dengan "{pageQuery.trim()}" di halaman ini.</p>
                  <button type="button" className="ghost xs" onClick={() => setPageQuery('')}>Tampilkan semua</button>
                </div>
              )
            }
            return (
              <Canvas key={page.id} blocks={filtered} editable={isEditing} search={pq} ask={ask} subs={menu.pages || []} go={setPageId} sel={selBlock?.id} onSelect={setSel} onFill={id => setPicker({ fill: id })}
                onLayout={l => editPage(p => { p.blocks = p.blocks.map(b => { if (b.pinned) return b; const g = l.find(x => x.i === b.id); return g ? { ...b, x: g.x, y: g.y, w: g.w, h: g.h } : b }) })}
                onChange={changeBlock}
                onDelete={id => { editPage(p => { p.blocks = p.blocks.filter(b => b.id !== id) }); setSel(null) }} />
            )
          })()}
          <PrintReport page={page} menu={menu} subs={menu.pages || []} isMenuView={isMenuView} isSharedView={isSharedView} owner={owner} user={user} sources={meta.sources || []} printedAt={printedAt} />
        </>}
      </main>
      {!sys && isEditing && selBlock && <div className="inspector" role="complementary" aria-label="Pengaturan blok">
        <div className="inspector-head"><b>Atur blok</b><button className="ghost xs" onClick={() => setSel(null)}>Tutup</button></div>
        <Guard key={selBlock.id} name={selBlock.title}><Block b={selBlock} mode="inspector" subs={menu.pages || []} go={setPageId} onChange={changeBlock} /></Guard>
      </div>}
      {picker && <Picker kind={picker === 'row' ? 'row' : 'block'} onClose={() => setPicker(null)}
        onRow={cols => { addRow(cols); setPicker(null) }}
        onBlock={type => { picker.fill ? fillSlot(picker.fill, type) : addBlock(type); setPicker(null) }} />}
      {dialog && <Dialog title={dialog.title} body={dialog.body} onYes={dialog.run} onClose={() => setDialog(null)} />}
      {printOpen && page && <PrintDialog pageTitle={page.title} onPrint={printPage} onClose={() => setPrintOpen(false)} />}
      {iconItem && <IconModal title={iconItem.title} value={iconItem.icon} onPick={icon => { setNavIcon(iconTarget, icon); setIconTarget(null) }} onClose={() => setIconTarget(null)} />}
    </div>
    </MetaCtx.Provider>
    </UserCtx.Provider>
  )
}

const initials = n => (n || '').split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0].toUpperCase()).join('')

function Dialog({ title, body, onYes, onClose }) {
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose])
  return (
    <div className="backdrop" onClick={onClose}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-t" onClick={e => e.stopPropagation()}>
        <h2 id="dlg-t">{title}</h2>
        <p className="muted">{body}</p>
        <div className="dialog-acts">
          <button className="ghost" autoFocus onClick={onClose}>Batal</button>
          <button className="danger-fill" onClick={() => { onYes(); onClose() }}>Hapus</button>
        </div>
      </div>
    </div>
  )
}

function PrintDialog({ pageTitle, onPrint, onClose }) {
  const [mode, setMode] = useState('report')
  const [orientation, setOrientation] = useState('landscape')
  const [fitOnePage, setFitOnePage] = useState(false)
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose])
  return (
    <div className="backdrop" onClick={onClose}>
      <div className="dialog print-dlg" role="dialog" aria-modal="true" aria-labelledby="print-dlg-t" onClick={e => e.stopPropagation()}>
        <h2 id="print-dlg-t">Cetak PDF</h2>
        <p className="muted">Pilih format tampilan PDF untuk halaman "{pageTitle || 'Halaman'}".</p>
        <div className="print-opts" role="radiogroup" aria-label="Pilihan tampilan PDF">
          <button type="button" role="radio" aria-checked={mode === 'report'} className={'print-opt' + (mode === 'report' ? ' active' : '')} onClick={() => setMode('report')}>
            <span className="print-opt-radio" aria-hidden="true" />
            <span>
              <b>Laporan formal (tampilan sekarang)</b>
              <small>Format dokumen perusahaan dalam tabel ringkasan dan lampiran.</small>
            </span>
          </button>
          <button type="button" role="radio" aria-checked={mode === 'page'} className={'print-opt' + (mode === 'page' ? ' active' : '')} onClick={() => setMode('page')}>
            <span className="print-opt-radio" aria-hidden="true" />
            <span>
              <b>Tampilan halaman 1:1 (sesuai layar)</b>
              <small>Mencetak persis seperti halaman di layar lengkap dengan warna card, grid, dan grafik.</small>
            </span>
          </button>
        </div>
        {mode === 'page' && (
          <div className="print-subopts">
            <div className="print-subrow">
              <span>Orientasi kertas</span>
              <div className="seg" role="group" aria-label="Orientasi kertas">
                <button type="button" className={orientation === 'landscape' ? 'on' : ''} onClick={() => setOrientation('landscape')}>Lanskap</button>
                <button type="button" className={orientation === 'portrait' ? 'on' : ''} onClick={() => setOrientation('portrait')}>Potret</button>
              </div>
            </div>
            <div className="print-subrow">
              <span>Skala halaman</span>
              <div className="seg" role="group" aria-label="Skala halaman">
                <button type="button" className={!fitOnePage ? 'on' : ''} onClick={() => setFitOnePage(false)}>Pas lebar</button>
                <button type="button" className={fitOnePage ? 'on' : ''} onClick={() => setFitOnePage(true)}>1 halaman penuh</button>
              </div>
            </div>
          </div>
        )}
        <div className="dialog-acts">
          <button type="button" className="ghost" onClick={onClose}>Batal</button>
          <button type="button" autoFocus onClick={() => onPrint({ mode, orientation, fitOnePage })}>
            <Icon name="print" className="btnico" />Cetak PDF
          </button>
        </div>
      </div>
    </div>
  )
}

// Column guides drawn behind the grid in edit mode, matching the 24 columns and 10px gutters exactly.
const guides = width => { const g = width < 700 ? 4 : 10, col = (width - g * (COLS + 1)) / COLS; return { backgroundImage: `repeating-linear-gradient(to right, transparent 0 ${g}px, rgba(48,65,155,.06) ${g}px ${col + g}px)`, backgroundPositionX: 0 } }

function Canvas({ blocks: all, editable, search = '', onLayout, onChange, onDelete, ask, subs, go, sel, onSelect, onFill }) {
  const { width, containerRef, mounted } = useContainerWidth()
  // Rule: pinned blocks stay at the top; unpinned blocks float up around them (vertical compaction).
  const blocks = [...(editable ? all : all.filter(b => b.type !== 'empty'))].sort((a, c) => ((c.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) || (a.y - c.y) || (a.x - c.x))
  const layout = blocks.map(b => ({ i: b.id, x: b.x, y: b.y, w: b.w, h: b.h, minW: 1, minH: TYPES[b.type]?.minH || 2, static: !!b.pinned }))
  const same = l => l.every(g => { const b = blocks.find(x => x.id === g.i); return b && b.x === g.x && b.y === g.y && b.w === g.w && b.h === g.h })
  const render = b => <Block b={b} editable={editable} search={search} selected={sel === b.id} onSelect={() => onSelect(b.id)} onFill={() => onFill(b.id)} subs={subs} go={go} onChange={onChange} onDelete={() => b.type === 'empty' ? onDelete(b.id) : ask(`Hapus ${b.title}?`, 'Blok ini akan dihapus dari kanvas.', () => onDelete(b.id))} />
  // Phones keep the laptop layout: same 24 columns and positions, columns just get narrower; text is set smaller.
  const compact = mounted && width < 700
  return (
    <div ref={containerRef} className={'canvas' + (editable ? ' editable' : '') + (compact ? ' compact' : '')} style={editable && width ? guides(width) : undefined}>
      {!blocks.length && editable && <div className="blank">Pilih baris atau blok di atas, lalu geser dan tarik sudutnya untuk atur ukuran.</div>}
      {mounted && <GridLayout width={width} layout={layout} compactor={verticalCompactor} gridConfig={{ cols: COLS, rowHeight: 16, margin: compact ? [4, 10] : [10, 10] }}
        dragConfig={{ enabled: editable, handle: '.drag', cancel: 'button,input,textarea,select,label,a,.stylepanel' }}
        resizeConfig={{ enabled: editable, handles: ['se', 'e', 's', 'w', 'n', 'sw', 'ne', 'nw'] }}
        onLayoutChange={l => editable && !same(l) && onLayout(l)}>
        {blocks.map(b => <div key={b.id} data-bid={b.id} data-type={b.type} style={{ '--w': b.w }}><Guard name={b.title}>{render(b)}</Guard></div>)}
      </GridLayout>}
    </div>
  )
}

function Editable({ value, active, onStart, onStop, onSave }) {
  const [v, setV] = useState(value)
  useEffect(() => { if (active) setV(value) }, [active, value])
  if (!active) return <span className="editable-text" title="Klik dua kali atau tekan ikon ubah untuk ganti nama" onDoubleClick={e => { e.stopPropagation(); onStart() }}>{value}</span>
  const done = () => { v.trim() && v.trim() !== value && onSave(v.trim()); onStop() }
  return <input className="inline" autoFocus value={v} onClick={e => e.stopPropagation()} onChange={e => setV(e.target.value)} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') done(); if (e.key === 'Escape') onStop() }} />
}

function AddInline({ label, placeholder, onAdd, open, strong }) {
  const [on, setOn] = useState(!!open), [v, setV] = useState('')
  if (!on) return <button className={strong ? 'addbtn strong' : 'addbtn'} onClick={() => setOn(true)}><Icon name="plus" className="addico" />{label.replace(/^\+\s*/, '')}</button>
  const submit = e => { e.preventDefault(); if (v.trim()) { onAdd(v.trim()); setV('') } if (!open) setOn(false) }
  return (
    <form className="addform" onSubmit={submit}>
      <input autoFocus placeholder={placeholder} value={v} onChange={e => setV(e.target.value)} onKeyDown={e => e.key === 'Escape' && !open && setOn(false)} onBlur={() => !open && !v && setOn(false)} />
      {open && <button>Buat</button>}
    </form>
  )
}

const DEMO = ['admin', 'hrd', 'finance', 'finance2', 'finance3', 'ops']
const LOGIN_APPS = [
  { name: 'E-Presensi', desc: 'Kehadiran, izin, dan keterlambatan', icon: 'calendar' },
  { name: 'Sistem Marketing', desc: 'Omset, deal, dan capaian target', icon: 'chart' },
  { name: 'Quotation', desc: 'Surat penawaran harga', icon: 'doc' },
]
const greet = () => { const h = new Date().getHours(); return h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 18 ? 'Selamat sore' : 'Selamat malam' }
const todayLong = () => new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

function Login({ onLogin }) {
  const [f, setF] = useState({ username: '', password: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const submit = async e => {
    e.preventDefault(); setBusy(true); setErr('')
    try { const r = await api('/login', { method: 'POST', body: f }); onLogin(r.token, r.user) } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <div className="login-wrap">
    <section className="login-side" aria-hidden="true">
      <div className="login-brand"><span className="brand-mark lg">S</span><b>SKMI Group</b></div>
      <div className="login-copy">
        <h2>Portal internal</h2>
        <p>Dokumen, jadwal, dan angka dari aplikasi perusahaan dalam satu portal.</p>
        <ul className="login-apps">
          {LOGIN_APPS.map(a => <li key={a.name}><span className="login-app-ico"><Icon name={a.icon} /></span><span><b>{a.name}</b><small>{a.desc}</small></span></li>)}
        </ul>
      </div>
      <small className="login-foot">&copy; {new Date().getFullYear()} SKMI Group. Khusus karyawan.</small>
    </section>
    <form className="login" onSubmit={submit}>
      <span className="brand-mark login-mark" aria-hidden="true">S</span>
      <h1>Masuk</h1>
      <p className="muted login-sub">Gunakan akun portal Anda.</p>
      <label>Username<input value={f.username} onChange={e => setF({ ...f, username: e.target.value })} autoFocus autoComplete="username" /></label>
      <label>Password<input type="password" value={f.password} onChange={e => setF({ ...f, password: e.target.value })} autoComplete="current-password" /></label>
      {err && <p className="err">{err}</p>}
      <button disabled={busy}>{busy ? 'Memeriksa...' : 'Masuk'}</button>
      <div className="demo">
        <small className="muted">Akun demo, klik untuk mengisi</small>
        <div className="demo-list">{DEMO.map(u => <button type="button" key={u} className="ghost xs" onClick={() => setF({ username: u, password: u })}>{u}</button>)}</div>
      </div>
    </form>
    </div>
  )
}

// mode "canvas" renders the block; mode "inspector" renders the same block's editors in the side panel.
function Block({ b, editable, search = '', onChange, onDelete, subs, go, mode = 'canvas', selected, onSelect, onFill }) {
  const [err, setErr] = useState('')
  const { sources } = useContext(MetaCtx)
  const editing = mode === 'inspector'
  const set = patch => onChange({ ...b, ...patch })
  const lines = (arr, sep) => arr.map(r => r.join(sep)).join('\n')
  const parse = (s, sep) => s.split('\n').map(l => l.split(sep).map(x => x.trim()))
  if (b.type === 'empty') return !editable ? null : (
    <div className="slot drag">
      <button className="fillbtn" onClick={onFill}><Icon name="plus" className="btnico" />Isi kotak</button>
      <button className="x dark" title="Hapus kotak" aria-label="Hapus kotak" onClick={onDelete}><Icon name="close" /></button>
    </div>
  )
  const dataSource = b.type === 'data' ? sources.find(s => s.id === sourceOf(b.metric)) : null
  const dataHref = !editable && !editing && b.type === 'data' ? safeHref(b.url || dataSource?.web_url || '') : ''
  const framed = !b.frameless
  const hasBg = !!b.bg && !ACCENT.has(b.type)
  const hasFg = !!b.fg && (!ACCENT.has(b.type) || b.type === 'progress' || b.type === 'quote')
  const style = !editing && (hasBg || hasFg)
    ? {
        ...(hasBg ? { background: b.bg, borderColor: b.bg } : {}),
        ...(hasFg ? { color: b.fg } : {}),
      }
    : undefined
  return (
    <section
      onDoubleClick={editable ? onSelect : undefined}
      onClick={dataHref ? e => { if (!e.target.closest('button, a, input, select, textarea')) window.open(dataHref, '_blank', 'noopener,noreferrer') } : undefined}
      title={dataHref ? 'Klik untuk membuka di web asli: ' + dataHref : undefined}
      className={'card' + (editing ? ' is-editing' : '') + (selected ? ' selected' : '') + (b.pinned ? ' pinned' : '') + (framed ? '' : ' frameless') + (b.small ? ' small' : '') + (hasBg ? ' tinted' : '') + (hasFg ? ' custom-fg' : '') + (NOTITLE.has(b.type) && b.type !== 'heading' && b.type !== 'image' ? ' bare-' + b.type : '') + (b.shape ? ' shape-' + b.shape : '') + (editable && !b.pinned ? ' drag' : '') + (dataHref ? ' has-link' : '')}
      style={style}>
      {editable && b.pinned && <span className="pin-tag" title="Dipin di paling atas"><Icon name="pin" />Dipin di atas</span>}
      {editable && <span className="cardacts">
        <button type="button" className={'ghost xs pinbtn' + (b.pinned ? ' on' : '')} onClick={() => set({ pinned: !b.pinned })} title={b.pinned ? 'Lepas pin dari atas' : 'Pin ke paling atas'} aria-pressed={!!b.pinned}><Icon name="pin" />{b.pinned ? 'Dipin' : 'Pin ke atas'}</button>
        <button className="ghost xs" onClick={onSelect}>Edit</button>
        <button className="ghost xs danger" onClick={onDelete}>Hapus</button>
      </span>}
      {(framed || editing) && !NOTITLE.has(b.type) && <div className="cardhead">
        {editing ? <input className="h" value={b.title || ''} onChange={e => set({ title: e.target.value })} aria-label="Judul blok" /> : <h3>{b.title}</h3>}
        {dataHref && <a className="card-ext" href={dataHref} target="_blank" rel="noopener noreferrer" title={'Buka ' + dataHref} aria-label={'Buka ' + (b.title || 'data') + ' di web asli'} onClick={e => e.stopPropagation()}><Icon name="ext" /></a>}
      </div>}
      <div className="cardbody">
        {b.type === 'shape' && (editing
          ? <><select value={b.shape} onChange={e => set({ shape: e.target.value })} aria-label="Bentuk"><option value="rect">Kotak</option><option value="round">Kotak tumpul</option><option value="pill">Kapsul</option><option value="circle">Lingkaran</option></select><input value={b.text} onChange={e => set({ text: e.target.value })} placeholder="Teks di dalam bentuk (opsional)" /></>
          : <div className="shapetext" style={{ textAlign: b.align || 'center' }}>{b.text}</div>)}

        {b.type === 'divider' && (editing
          ? <><label className="range">Tebal {b.thick}px<input type="range" min="1" max="8" value={b.thick} onChange={e => set({ thick: +e.target.value })} /></label><label className="check"><input type="checkbox" checked={b.dashed} onChange={e => set({ dashed: e.target.checked })} />Putus-putus</label></>
          : <hr className="divider" style={{ borderTopWidth: b.thick, borderTopStyle: b.dashed ? 'dashed' : 'solid', borderColor: b.accent }} />)}

        {b.type === 'sticker' && (editing
          ? <small className="muted">Pilih ikon dan warna di atas.</small>
          : <span className="stickerwrap" style={{ color: b.accent }} role="img" aria-label={ICON_NAMES[b.icon] || 'Ikon'}><Icon name={b.icon || 'check'} className="sticker" /></span>)}

        {b.type === 'badge' && (editing
          ? <input value={b.text} onChange={e => set({ text: e.target.value })} placeholder="Teks label" />
          : <span className="badgetext">{b.text}</span>)}

        {b.type === 'progress' && (editing
          ? <><input value={b.label} onChange={e => set({ label: e.target.value })} placeholder="Nama progres" /><label className="range">Nilai {b.value}%<input type="range" min="0" max="100" value={b.value} onChange={e => set({ value: +e.target.value })} /></label></>
          : <div className="progress"><div className="progress-top"><span>{b.label}</span><b>{b.value}%</b></div><div className="track" role="progressbar" aria-valuenow={b.value} aria-valuemin={0} aria-valuemax={100} aria-label={b.label}><div style={{ width: b.value + '%', background: b.accent }} /></div></div>)}

        {b.type === 'quote' && (editing
          ? <><textarea value={b.text} onChange={e => set({ text: e.target.value })} /><input value={b.author} onChange={e => set({ author: e.target.value })} placeholder="Sumber atau nama (opsional)" /></>
          : <blockquote className="quote" style={{ borderColor: b.accent }}><p>{b.text}</p>{b.author && <cite>{b.author}</cite>}</blockquote>)}

        {b.type === 'heading' && (editing
          ? <><input value={b.text} onChange={e => set({ text: e.target.value })} placeholder="Teks besar" /><input value={b.caption || ''} onChange={e => set({ caption: e.target.value })} placeholder="Keterangan kecil (opsional)" /></>
          : <div className={'heading size-' + (b.size || 'l') + (b.vertical ? ' vertical' : '')} style={{ textAlign: b.align || 'center', alignItems: { left: 'start', right: 'end' }[b.align] || 'center' }}>
              <span>{b.text}</span>{b.caption && <small>{b.caption}</small>}
            </div>)}

        {b.type === 'image' && (editing
          ? <><input placeholder="URL gambar" value={b.src?.startsWith('data:') ? '' : b.src} onChange={e => set({ src: e.target.value })} />
              <label className="upload">Atau unggah dari komputer (maks 1 MB)
                <input type="file" accept="image/*" onChange={e => { const file = e.target.files[0]; if (!file) return; if (file.size > 1e6) { setErr('Ukuran gambar lebih dari 1 MB.'); return } setErr(''); const r = new FileReader(); r.onload = () => set({ src: r.result }); r.readAsDataURL(file) }} />
              </label>{err && <small className="err">{err}</small>}</>
          : b.src ? <img src={b.src} alt={b.title || ''} style={{ objectFit: b.fit || 'cover' }} /> : <p className="muted">Belum ada gambar. Klik Edit.</p>)}

        {b.type === 'text' && (editing ? <textarea value={b.body} onChange={e => set({ body: e.target.value })} placeholder="Tulis catatan" /> : <p className="pre" style={{ textAlign: b.align }}>{b.body || <span className="muted">Kosong. Klik Edit untuk menulis.</span>}</p>)}

        {b.type === 'links' && (editing
          ? <LinksEditor links={b.links || []} onChange={links => set({ links })} />
          : (() => {
              const allItems = (b.links || []).map(normLink).filter(([, url]) => safeHref(url))
              const matchedItems = search ? allItems.filter(([label, url, , note]) => `${label} ${url} ${note}`.toLowerCase().includes(search)) : allItems
              const items = matchedItems.length ? matchedItems : allItems
              return items.length ? (
                <ul className="drive-links">
                  {items.map(([label, url, kind, note], i) => {
                    const href = safeHref(url)
                    const metaInfo = LINK_KINDS[kind] || LINK_KINDS.link
                    return (
                      <li key={i}>
                        <a className="drive-link" href={href} target="_blank" rel="noopener noreferrer">
                          <span className={'drive-ico ' + kind}><Icon name={metaInfo.ico} /></span>
                          <span className="drive-meta">
                            <b>{label || metaInfo.label}</b>
                            <small>{note || metaInfo.label}</small>
                            <span className="drive-url">{href}</span>
                          </span>
                          <Icon name="ext" className="drive-ext" />
                        </a>
                      </li>
                    )
                  })}
                </ul>
              ) : <p className="muted">Belum ada tautan Drive. Klik Edit.</p>
            })())}

        {b.type === 'table' && (editing
          ? <TableEditor rows={b.rows || [['Kolom 1', 'Kolom 2'], ['', '']]} onChange={rows => set({ rows })} />
          : (() => {
              const bodyRows = b.rows.slice(1)
              const matchedRows = search ? bodyRows.filter(r => (r || []).some(c => String(c ?? '').toLowerCase().includes(search))) : bodyRows
              const shownRows = matchedRows.length ? matchedRows : bodyRows
              return <table><thead><tr>{b.rows[0]?.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
                <tbody>{shownRows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{STATUS[c] ? <span className={"chip " + STATUS[c]}>{c}</span> : c}</td>)}</tr>)}</tbody></table>
            })())}

        {b.type === 'timeline' && (editing
          ? <><small className="muted">Satu per baris: YYYY-MM-DD | kegiatan</small><LinesInput value={lines(b.items, ' | ')} onParse={v => set({ items: parse(v, '|') })} /></>
          : (() => {
              const sorted = [...b.items].sort((a, c) => (a[0] || '').localeCompare(c[0] || ''))
              const matchedItems = search ? sorted.filter(it => `${it?.[0] || ''} ${it?.[1] || ''}`.toLowerCase().includes(search)) : sorted
              const shownItems = matchedItems.length ? matchedItems : sorted
              return <ol className="timeline">{shownItems.map((it, i) => <li key={i} className={it[0] < today() ? 'past' : ''}><time>{it[0]}</time>{it[1]}</li>)}</ol>
            })())}

        {b.type === 'shortcuts' && (() => {
          const matchedSubs = search ? subs.filter(p => (p.title || '').toLowerCase().includes(search)) : subs
          const shownSubs = matchedSubs.length ? matchedSubs : subs
          return shownSubs.length
            ? <div className="shortcuts">{shownSubs.map(p => <button key={p.id} className="shortcut" onClick={() => go(p.id)}><span className="shortcut-top">{p.icon && <Icon name={p.icon} className="shortcut-ico" />}<b>{p.title}</b></span><small>{(p.blocks || []).filter(x => x.type !== 'empty').length} blok</small></button>)}</div>
            : <p className="muted">Belum ada sub menu. Tambah lewat sidebar.</p>
        })()}

        {b.type === 'data' && (editing ? <MetricSelect b={b} set={set} /> : <DataView b={b} search={search} />)}

        {b.type === 'embed' && (editing
          ? <input placeholder="URL embed (Google Sheet publish, Form, Looker Studio)" value={b.url} onChange={e => set({ url: e.target.value })} />
          : b.url ? <iframe src={b.url} title={b.title} /> : <p className="muted">URL belum diisi. Klik Edit.</p>)}
      </div>
      {editing && <StylePanel b={b} set={set} />}
      {b.icon && !editing && b.type !== 'sticker' && <Icon name={b.icon} className="bigicon" />}
    </section>
  )
}

function LinesInput({ value, onParse }) {
  const [raw, setRaw] = useState(value)
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setRaw(value)
  }, [value])
  return (
    <textarea
      value={raw}
      onFocus={() => { focused.current = true }}
      onBlur={() => { focused.current = false; setRaw(value) }}
      onChange={e => {
        const next = e.target.value
        setRaw(next)
        onParse(next)
      }}
    />
  )
}

function StylePanel({ b, set }) {
  const isAccent = ACCENT.has(b.type)
  const colorFields = isAccent
    ? [
        { key: 'accent', label: 'Warna aksen', value: b.accent, fallback: '#30419b', onChange: accent => set({ accent }) },
        ...((b.type === 'progress' || b.type === 'quote')
          ? [{ key: 'fg', label: 'Warna font', value: b.fg, fallback: '#141b34', onChange: fg => set({ fg }) }]
          : []),
      ]
    : [
        { key: 'bg', label: 'Warna latar card', value: b.bg, fallback: '#ffffff', onChange: bg => set({ bg }) },
        { key: 'fg', label: 'Warna font', value: b.fg, fallback: '#141b34', onChange: fg => set({ fg }) },
      ]

  return (
    <div className="stylepanel">
      <ColorControls fields={colorFields} />
      {!['divider', 'progress', 'badge', 'quote', 'image'].includes(b.type) && <IconPicker value={b.icon} onChange={icon => set({ icon })} />}
      <div className="stylerow">
        <span className="seg" role="group" aria-label="Rata teks">
          {[['left', 'Kiri'], ['center', 'Tengah'], ['right', 'Kanan']].map(([v, l]) => <button key={v} className={(b.align || (b.type === 'heading' ? 'center' : 'left')) === v ? 'on' : ''} onClick={() => set({ align: v })}>{l}</button>)}
        </span>
        {b.type === 'heading' && <>
          <select value={b.size || 'l'} onChange={e => set({ size: e.target.value })} aria-label="Ukuran teks">
            <option value="s">Kecil</option><option value="m">Sedang</option><option value="l">Besar</option><option value="xl">Sangat besar</option>
          </select>
          <label className="check"><input type="checkbox" checked={!!b.vertical} onChange={e => set({ vertical: e.target.checked })} />Vertikal</label>
        </>}
        {b.type === 'image' && <select value={b.fit || 'cover'} onChange={e => set({ fit: e.target.value })} aria-label="Posisi gambar"><option value="cover">Penuhi kotak</option><option value="contain">Tampil utuh</option></select>}
        {!NOTITLE.has(b.type) && <label className="check"><input type="checkbox" checked={!!b.frameless} onChange={e => set({ frameless: e.target.checked })} />Sembunyikan judul</label>}
        <label className="check"><input type="checkbox" checked={!!b.pinned} onChange={e => set({ pinned: e.target.checked })} />Pin ke paling atas</label>
      </div>
    </div>
  )
}

// Element picker (Canva "Elements") and row layout picker (Google Sites "Layouts") in one centred panel.
function Picker({ kind, onClose, onRow, onBlock }) {
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose])
  const group = g => Object.entries(TYPES).filter(([, t]) => (t.group || 'konten') === g)
  return (
    <div className="backdrop" onClick={onClose}>
      <div className="picker" role="dialog" aria-modal="true" aria-labelledby="pk-t" onClick={e => e.stopPropagation()}>
        <div className="picker-head"><h2 id="pk-t">{kind === 'row' ? 'Pilih layout baris' : 'Pilih elemen'}</h2><button className="ghost xs" onClick={onClose}>Tutup</button></div>
        {kind === 'row' ? <div className="layouts">
          {LAYOUTS.map(l => <button key={l.label} className="layout" onClick={() => onRow(l.cols)}>
            <span className="thumb">{l.cols.map((w, i) => <i key={i} style={{ flex: w }} />)}</span>{l.label}
          </button>)}
        </div> : [['konten', 'Konten'], ['grafis', 'Grafis']].map(([g, label]) => <section key={g}>
          <h3>{label}</h3>
          <div className="tiles">{group(g).map(([k, t]) => <button key={k} className="tile" autoFocus={k === 'text'} onClick={() => onBlock(k)}><Icon name={t.ico} />{t.label}</button>)}</div>
        </section>)}
      </div>
    </div>
  )
}
// Ambil data satu sumber lewat backend; dipakai blok dan pemilih metrik.
function useSource(id, periode) {
  const [st, setSt] = useState({ loading: !!id })
  const [tick, setTick] = useState(0) // > 0: ambil ulang dari sumber (tombol Segarkan / Coba lagi)
  useEffect(() => {
    if (!id) return
    let live = true
    setSt(s => ({ loading: true, data: tick ? s.data : undefined }))
    sourceData(id, periode, tick > 0).then(d => live && setSt({ data: d }), e => live && setSt({ error: e.message }))
    return () => { live = false }
  }, [id, periode, tick])
  return { ...st, reload: () => setTick(t => t + 1), setData: data => setSt({ loading: false, data }) }
}

function TableEditor({ rows, onChange }) {
  const [rawMode, setRawMode] = useState(false)
  const safeRows = rows.length ? rows : [['Kolom 1', 'Kolom 2'], ['', '']]
  const colCount = Math.max(1, ...safeRows.map(r => (r || []).length))
  const norm = safeRows.map(r => Array.from({ length: colCount }, (_, i) => String(r?.[i] ?? '')))

  const setCell = (r, c, val) => onChange(norm.map((row, ri) => ri === r ? row.map((cell, ci) => ci === c ? val : cell) : row))
  const addRow = () => onChange([...norm, Array(colCount).fill('')])
  const delRow = r => norm.length > 1 && onChange(norm.filter((_, ri) => ri !== r))
  const addCol = () => onChange(norm.map((row, ri) => [...row, ri === 0 ? 'Kolom ' + (colCount + 1) : '']))
  const delCol = c => colCount > 1 && onChange(norm.map(row => row.filter((_, ci) => ci !== c)))

  return (
    <div className="tbl-edit">
      <div className="tbl-edit-bar">
        <button type="button" className="ghost xs" onClick={() => setRawMode(!rawMode)}>{rawMode ? 'Mode tabel visual' : 'Mode teks (;)'}</button>
        {!rawMode && <>
          <button type="button" className="ghost xs" onClick={addRow}>+ Baris</button>
          <button type="button" className="ghost xs" onClick={addCol}>+ Kolom</button>
        </>}
      </div>
      {rawMode ? (
        <><small className="muted">Baris pertama = header, kolom dipisah ;</small><LinesInput value={lines(norm, ' ; ')} onParse={v => onChange(parse(v, ';'))} /></>
      ) : (
        <div className="tbl-edit-scroll">
          <table className="tbl-edit-grid">
            <thead>
              <tr>
                {norm[0].map((h, ci) => (
                  <th key={ci}>
                    <div className="tbl-cell-h">
                      <input value={h} onChange={e => setCell(0, ci, e.target.value)} aria-label={'Header kolom ' + (ci + 1)} />
                      {colCount > 1 && <button type="button" className="ghost xs danger" title="Hapus kolom" onClick={() => delCol(ci)}>×</button>}
                    </div>
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {norm.slice(1).map((row, rOff) => {
                const ri = rOff + 1
                return (
                  <tr key={ri}>
                    {row.map((val, ci) => (
                      <td key={ci}><input value={val} onChange={e => setCell(ri, ci, e.target.value)} aria-label={`Baris ${ri} kolom ${ci + 1}`} /></td>
                    ))}
                    <td><button type="button" className="ghost xs danger" title="Hapus baris" onClick={() => delRow(ri)}>×</button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// Dua langkah: pilih aplikasi/sumber, lalu datanya (plus kolom & filter baris untuk spreadsheet).
function MetricSelect({ b, set }) {
  const { sources } = useContext(MetaCtx)
  const [src, setSrc] = useState(sourceOf(b.metric) || sources[0]?.id || '')
  const source = sources.find(s => s.id === src)
  const st = useSource(source ? src : null, PERIODS[src] ? b.periode || 'semua' : undefined)
  if (!sources.length) return <p className="muted">Akun ini belum punya akses ke data aplikasi.</p>
  const list = source && st.data ? Object.entries(metricsFor(source, st.data)) : []
  const waiting = source && !st.data && !st.error
  const isRows = source?.kind === 'rows'
  const allCols = st.data?.columns || []
  const isTableMetric = b.metric === src + '.table'
  const activeCols = Array.isArray(b.cols) && b.cols.length ? b.cols.filter(c => allCols.includes(c)) : allCols
  const toggleCol = col => {
    const base = activeCols.length ? activeCols : allCols
    const next = base.includes(col) ? base.filter(c => c !== col) : allCols.filter(c => base.includes(c) || c === col)
    set({ cols: next.length === allCols.length ? undefined : next })
  }
  const copyToEditableTable = () => {
    if (!st.data) return
    const res = filterAndSliceRows(st.data, b)
    if (!res.cols.length) return
    set({
      type: 'table',
      title: b.title || source.name,
      rows: [res.cols, ...res.rows.map(r => res.cols.map(c => String(r?.[c] ?? '')))],
    })
  }
  return (
    <div className="metricpick">
      <label>Ambil dari
        <select value={src} onChange={e => setSrc(e.target.value)}>
          {!source && <option value="">Pilih sumber data</option>}
          {sources.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      {source && <label>Data
        {waiting ? <small className="muted">Memuat daftar data...</small>
          : st.error ? <small className="err">{st.error}</small>
          : <select value={list.some(([k]) => k === b.metric) ? b.metric : ''} onChange={e => { const m = list.find(([k]) => k === e.target.value)?.[1]; set({ metric: e.target.value, title: m ? m.label : b.title, cols: undefined }) }}>
              <option value="">Pilih data</option>
              {list.map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
            </select>}
      </label>}
      {PERIODS[src] && <label>Periode
        <select value={b.periode || 'semua'} onChange={e => set({ periode: e.target.value })}>
          {Object.entries(PERIODS[src]).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>}
      {isRows && st.data && allCols.length > 0 && b.metric && sourceOf(b.metric) === src && (
        <details className="metric-adv" open={isTableMetric || !!b.filter_col}>
          <summary>Atur kolom &amp; filter baris</summary>
          <div className="metric-adv-body">
            {isTableMetric && (
              <div className="colpick">
                <div className="colpick-head">
                  <span>Kolom tampil ({activeCols.length}/{allCols.length})</span>
                  {Array.isArray(b.cols) && <button type="button" className="link" onClick={() => set({ cols: undefined })}>Semua</button>}
                </div>
                <div className="colpick-list">
                  {allCols.map(c => (
                    <label key={c} className="check">
                      <input type="checkbox" checked={activeCols.includes(c)} onChange={() => toggleCol(c)} />
                      <span>{c}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            <label>Filter kolom
              <select value={b.filter_col || ''} onChange={e => set({ filter_col: e.target.value || undefined })}>
                <option value="">Tanpa filter</option>
                {allCols.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            {b.filter_col && (
              <div className="filter-row">
                <select value={b.filter_op || 'contains'} onChange={e => set({ filter_op: e.target.value })} aria-label="Kondisi filter">
                  <option value="contains">Mengandung</option>
                  <option value="equals">Sama dengan</option>
                  <option value="not_equals">Tidak sama</option>
                  <option value="gt">Lebih besar (&gt;)</option>
                  <option value="lt">Lebih kecil (&lt;)</option>
                  <option value="not_empty">Tidak kosong</option>
                </select>
                {(b.filter_op || 'contains') !== 'not_empty' && (
                  <input value={b.filter_val || ''} onChange={e => set({ filter_val: e.target.value })} placeholder="Nilai filter..." />
                )}
              </div>
            )}
            {isTableMetric && (
              <div className="range-row">
                <label>Mulai baris<input type="number" min="1" max="500" value={b.row_start || 1} onChange={e => set({ row_start: Math.max(1, Number(e.target.value) || 1) })} /></label>
                <label>Maks baris<input type="number" min="1" max="500" value={b.row_limit || 50} onChange={e => set({ row_limit: Math.max(1, Math.min(500, Number(e.target.value) || 50)) })} /></label>
              </div>
            )}
            {isTableMetric && (
              <button type="button" className="ghost xs" onClick={copyToEditableTable}>Salin jadi blok Tabel (edit bebas di portal)</button>
            )}
          </div>
        </details>
      )}
      {source && <label>Link halaman data (opsional)
        <input type="url" value={b.url || ''} onChange={e => set({ url: e.target.value })} placeholder={source.web_url || 'https://...'} />
        <small className="muted">Dibuka saat kartu diklik.{source.web_url ? ` Kosongkan untuk memakai ${source.web_url}.` : ' Isi URL halaman data di web asli, atau atur alamat web di Sumber data.'}</small>
      </label>}
    </div>
  )
}

// Ikon menu / sub menu di sidebar. Pemilik bisa klik untuk memilih atau mengganti ikon.
function NavIcon({ item, own, label, onPick }) {
  if (!own) return item.icon ? <Icon name={item.icon} className="navico" /> : null
  return item.icon
    ? <button type="button" className="navico-btn" title={'Ganti ikon ' + label} aria-label={`Ganti ikon ${label} ${item.title}`} onClick={e => { e.stopPropagation(); onPick() }}><Icon name={item.icon} className="navico" /></button>
    : <button type="button" className="x ico-add" title={'Pilih ikon ' + label} aria-label={`Pilih ikon ${label} ${item.title}`} onClick={e => { e.stopPropagation(); onPick() }}><Icon name="ico_pick" className="navico-sm" /></button>
}

function IconPicker({ value, onChange, wide }) {
  const inner = (
    <div className={'icon-grid' + (wide ? ' wide' : '')} role="radiogroup" aria-label="Pilih ikon">
      <button type="button" role="radio" aria-checked={!value} className={'icon-tile' + (!value ? ' on' : '')} onClick={() => onChange(undefined)} title="Tanpa ikon"><Icon name="ico_none" /><span>Tanpa</span></button>
      {Object.entries(ICON_NAMES).map(([k, l]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} className={'icon-tile' + (value === k ? ' on' : '')} onClick={() => onChange(k)} title={l}><Icon name={k} /><span>{l}</span></button>
      ))}
    </div>
  )
  if (wide) return <div className="iconpicker">{inner}</div>
  return (
    <details className="iconpicker iconfold">
      <summary className="iconpicker-head">
        <span>Ikon</span>
        <span className="iconpicker-cur">{value ? <><Icon name={value} className="btnico" />{ICON_NAMES[value]}</> : 'Tanpa ikon'}</span>
      </summary>
      {inner}
    </details>
  )
}

function IconModal({ title, value, onPick, onClose }) {
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose])
  return (
    <div className="backdrop" onClick={onClose}>
      <div className="picker iconmodal" role="dialog" aria-modal="true" aria-labelledby="ip-t" onClick={e => e.stopPropagation()}>
        <div className="picker-head"><h2 id="ip-t">Ikon: {title}</h2><button className="ghost xs" onClick={onClose}>Tutup</button></div>
        <IconPicker value={value} onChange={onPick} wide />
      </div>
    </div>
  )
}

function DataView({ b, search = '' }) {
  const metric = b?.metric, periode = b?.periode
  const { sources } = useContext(MetaCtx)
  const source = sources.find(s => s.id === sourceOf(metric))
  const per = source && PERIODS[source.id] ? periode || 'semua' : undefined
  const st = useSource(source && metric ? source.id : null, per)
  const [cellMode, setCellMode] = useState(false)
  const [editingCell, setEditingCell] = useState(null) // { rowNum, col, val }
  const [savingCell, setSavingCell] = useState(false)
  const [cellErr, setCellErr] = useState('')
  if (!metric) return <p className="muted">Belum memilih data. Klik Edit.</p>
  if (!source) return <p className="muted">Anda tidak punya akses ke data ini, atau sumbernya nonaktif.</p>
  if (st.error) return <div className="dataview"><p className="err small">{st.error}</p><button type="button" className="ghost xs retry" onClick={st.reload}>Coba lagi</button></div>
  // Belum ada data (baru dimuat atau sumber baru diketahui): tampilkan kerangka, jangan hitung apa pun.
  if (!st.data) return <div className="dataview"><div className="skeleton" /><div className="skeleton short" /></div>
  const m = evalMetric(metric, source, st.data, b)
  if (!m) return <p className="muted">Data ini tidak ada lagi di {source.name}. Pilih ulang lewat Edit.</p>
  const v = m.value, d = st.data
  const canEditCells = !!(source.editable && m.kind === 'list' && Array.isArray(m.rowNumbers) && m.rowNumbers.some(Boolean))
  const at = new Date(d.data?.updated_at || d.fetched_at)
  // Hari ini cukup jam, supaya muat di kartu kecil.
  const when = isNaN(at) ? '-' : at.toDateString() === new Date().toDateString() ? at.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : at.toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const state = d.sample ? 'contoh' : d.stale ? 'lama' : 'live'
  const foot = (
    <small className={'datafoot ' + state} title={state === 'contoh' ? 'Data contoh: alamat atau token sumber ini belum diisi di backend portal.' : d.stale ? 'Data lama: sumber sedang tidak bisa diakses. ' + (d.error || '') : ''}>
      <i className={'dot' + (d.sample ? ' sample' : d.stale ? ' stale' : '')} />
      <span className="src">{source.name}{per && per !== 'semua' ? ', ' + PERIODS[source.id][per].toLowerCase() : ''}{state === 'contoh' ? ', data contoh' : state === 'lama' ? ', data lama' : ''}, </span>
      {when}
      {canEditCells && <button type="button" className={'link cell-toggle' + (cellMode ? ' on' : '')} onClick={e => { e.stopPropagation(); setCellMode(!cellMode); setEditingCell(null); setCellErr('') }}>{cellMode ? 'Selesai edit' : 'Edit sel'}</button>}
      <button type="button" className="refresh" title="Ambil ulang data dari sumber" aria-label={'Segarkan data ' + source.name} disabled={st.loading} onClick={st.reload}><Icon name="t_refresh" /></button>
    </small>
  )
  const commitCell = async () => {
    if (!editingCell || savingCell) return
    setSavingCell(true); setCellErr('')
    try {
      const nextPayload = await updateSourceCell(source.id, { row_number: editingCell.rowNum, column: editingCell.col, value: editingCell.val })
      primeSourceData(source.id, nextPayload, per)
      st.setData(nextPayload)
      setEditingCell(null)
    } catch (e) {
      setCellErr(e.message)
    } finally {
      setSavingCell(false)
    }
  }
  if (m.kind === 'list' && !v.length) return <div className="dataview"><p className="muted">Belum ada data atau tidak ada baris yang cocok filter.</p>{foot}</div>
  if (m.kind === 'list') {
    const indexed = v.map((r, i) => ({ r, rowNum: m.rowNumbers?.[i] ?? null }))
    const matched = search ? indexed.filter(x => (x.r || []).some(c => String(c ?? '').toLowerCase().includes(search))) : indexed
    const shown = matched.length ? matched : indexed
    return (
      <div className="dataview" onClick={cellMode ? e => e.stopPropagation() : undefined}>
        {cellErr && <p className="err small">{cellErr}</p>}
        <table>
          <thead><tr>{m.cols.map(c => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>
            {shown.map((item, i) => (
              <tr key={i}>
                {item.r.map((c, j) => {
                  const colName = m.cols[j]
                  const isEditingThis = cellMode && editingCell && editingCell.rowNum === item.rowNum && editingCell.col === colName
                  const clickable = cellMode && item.rowNum
                  return (
                    <td key={j} className={clickable ? 'cell-editable' : undefined} onClick={clickable && !isEditingThis ? () => { setCellErr(''); setEditingCell({ rowNum: item.rowNum, col: colName, val: String(c ?? '') }) } : undefined}>
                      {isEditingThis ? (
                        <input
                          className="cell-input"
                          autoFocus
                          disabled={savingCell}
                          value={editingCell.val}
                          onChange={e => setEditingCell({ ...editingCell, val: e.target.value })}
                          onBlur={commitCell}
                          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commitCell() } if (e.key === 'Escape') { e.stopPropagation(); setEditingCell(null) } }}
                        />
                      ) : c}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {foot}
      </div>
    )
  }
  if (m.kind === 'bars') { const max = Math.max(1, ...v.map(r => r[1])); return <div className="dataview"><div className="bars">{v.map(([l, n], i) => <div key={l + i} className="bar" title={`${l}: ${fmt(n)}`}><b>{n >= 1e6 ? rupiah(n).replace('Rp ', '') : n}</b><i style={{ height: (n / max * 100) + '%' }} /><span>{l}</span></div>)}</div>{foot}</div> }
  const big = m.kind === 'currency' ? rupiah(v) : m.kind === 'percent' ? v.toLocaleString('id-ID') + '%' : m.kind === 'ratio' ? <>{v[0]}<small> / {v[1]}</small></> : fmt(v)
  return (
    <div className="dataview">
      <div className="bignum" style={{ '--len': Math.max(4, (m.kind === 'ratio' ? `${v[0]} / ${v[1]}` : String(big)).length) }}>{big}</div>
      {m.kind === 'percent' && <div className="track"><div style={{ width: Math.min(100, v) + '%', background: 'var(--primary)' }} /></div>}
      {m.kind === 'ratio' && <div className="track"><div style={{ width: (v[1] ? v[0] / v[1] * 100 : 0) + '%', background: 'var(--primary)' }} /></div>}
      {m.sub && <small className="muted">{m.sub(d.data)}</small>}
      {foot}
    </div>
  )
}

function LinksEditor({ links, onChange }) {
  const rows = (links || []).map(normLink)
  const rowsRef = useRef(rows)
  rowsRef.current = rows
  const [busyIdx, setBusyIdx] = useState(null)
  const [hints, setHints] = useState({})
  const updateAt = (i, patch) => {
    const next = rowsRef.current.map((r, k) => k === i ? patch(r) : r)
    onChange(next)
  }
  const detect = async (i, urlVal, forceName = false) => {
    const href = safeHref(urlVal)
    if (!href) return
    setBusyIdx(i)
    setHints(h => ({ ...h, [i]: '' }))
    try {
      const res = await resolveLink(href)
      const cur = rowsRef.current[i]
      if (!cur) return
      const isDefault = !cur[0].trim() || ['Folder Drive', 'Tautan baru', 'Folder'].includes(cur[0].trim())
      updateAt(i, r => [
        (res.title && (forceName || isDefault)) ? res.title : r[0],
        res.url || r[1],
        res.kind || r[2],
        r[3],
      ])
      if (!res.resolved && res.hint) setHints(h => ({ ...h, [i]: res.hint }))
    } catch (e) {
      setHints(h => ({ ...h, [i]: e.message }))
    } finally {
      setBusyIdx(cur => cur === i ? null : cur)
    }
  }
  return (
    <div className="links-ed">
      {rows.map(([label, url, kind, note], i) => (
        <div key={i} className="link-row">
          <div className="link-row-top">
            <input
              type="url"
              placeholder="Tempel link Google Drive / URL..."
              value={url}
              onChange={e => { const v = e.target.value; updateAt(i, r => [r[0], v, inferLinkKind(v), r[3]]) }}
              onPaste={e => {
                const pasted = e.clipboardData?.getData('text')?.trim()
                if (pasted) setTimeout(() => detect(i, pasted, false), 40)
              }}
              onBlur={e => {
                const v = e.target.value.trim()
                if (v && (!label.trim() || ['Folder Drive', 'Tautan baru'].includes(label.trim()))) detect(i, v, false)
              }}
            />
            <button type="button" className="ghost xs" disabled={!safeHref(url) || busyIdx === i} onClick={() => detect(i, url, true)} title="Ambil nama folder/dokumen dari URL">
              {busyIdx === i ? '...' : 'Ambil nama'}
            </button>
          </div>
          <div className="link-row-mid">
            <input placeholder="Nama folder / dokumen (contoh: Dokumen)" value={label} onChange={e => { const v = e.target.value; updateAt(i, r => [v, r[1], r[2], r[3]]) }} />
            <select value={kind} onChange={e => { const v = e.target.value; updateAt(i, r => [r[0], r[1], v, r[3]]) }} aria-label="Jenis tautan">
              {Object.entries(LINK_KINDS).map(([k, info]) => <option key={k} value={k}>{info.label}</option>)}
            </select>
          </div>
          <div className="link-row-bot">
            <input placeholder="Keterangan singkat (opsional)" value={note} onChange={e => { const v = e.target.value; updateAt(i, r => [r[0], r[1], r[2], v]) }} />
            <button type="button" className="ghost xs danger" onClick={() => onChange(rowsRef.current.filter((_, k) => k !== i))} title="Hapus tautan" aria-label="Hapus tautan"><Icon name="close" /></button>
          </div>
          {hints[i] && <small className="muted link-hint">{hints[i]}</small>}
        </div>
      ))}
      <button type="button" className="ghost xs" onClick={() => onChange([...rows, ['', '', 'folder', '']])}><Icon name="plus" className="btnico" />Tambah tautan</button>
    </div>
  )
}

// One broken block (e.g. old saved data that no longer fits) must not blank the whole page.
class Guard extends Component {
  state = { err: null }
  static getDerivedStateFromError(err) { return { err } }
  componentDidCatch(err) { console.error('Blok gagal ditampilkan:', this.props.name, err) }
  render() {
    if (!this.state.err) return this.props.children
    return <div className="card"><div className="cardbody"><p className="muted">Blok "{this.props.name || 'tanpa judul'}" gagal ditampilkan. Klik Edit layout untuk menghapus atau mengganti datanya.</p></div></div>
  }
}
