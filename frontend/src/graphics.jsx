// Canva-style building blocks: colour swatches, a small line icon set, and canvas templates.
// Grid is 24 columns; one row unit is 16px + 10px gap.
export const COLS = 24

export const SWATCHES = [
  { name: 'Putih', bg: '#ffffff', fg: '#0f172a' },
  { name: 'Abu', bg: '#f1f5f9', fg: '#0f172a' },
  { name: 'Biru', bg: '#30419b', fg: '#ffffff' },
  { name: 'Navy', bg: '#0d3b66', fg: '#ffffff' },
  { name: 'Oranye', bg: '#f26b3a', fg: '#ffffff' },
  { name: 'Hijau', bg: '#15803d', fg: '#ffffff' },
  { name: 'Kuning', bg: '#fef3c7', fg: '#78350f' },
  { name: 'Hitam', bg: '#0f172a', fg: '#ffffff' },
]

// Hand-drawn 24x24 stroke icons, one weight, so the set stays consistent.
const P = {
  users: <><circle cx="9" cy="8" r="3" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><circle cx="17" cy="9" r="2.5" /><path d="M15.5 14.2c2.9.4 5.5 2.6 5.5 5.8" /></>,
  gear: <><circle cx="12" cy="12" r="3.5" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></>,
  gift: <><rect x="3" y="8" width="18" height="4" /><path d="M5 12v9h14v-9M12 8v13M12 8C10 4 6 4 6 6.5S9 8 12 8c3 0 6-1 6-1.5S14 4 12 8" /></>,
  heart: <path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z" />,
  truck: <><rect x="2" y="7" width="12" height="9" /><path d="M14 10h4l3 3v3h-7" /><circle cx="6" cy="18" r="2" /><circle cx="17" cy="18" r="2" /></>,
  pie: <><circle cx="12" cy="12" r="9" /><path d="M12 3v9h9" /></>,
  money: <><rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="3" /></>,
  doc: <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M9 12h6M9 16h6" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  building: <><rect x="4" y="3" width="16" height="18" /><path d="M9 7h2M13 7h2M9 11h2M13 11h2M10 21v-4h4v4" /></>,
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  check: <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>,
  star: <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />,
  flag: <path d="M5 21V4M5 4h11l-2 4 2 4H5" />,
  // picker tiles
  t_text: <path d="M5 6h14M5 10h14M5 14h10M5 18h7" />,
  t_heading: <path d="M6 5v14M18 5v14M6 12h12" />,
  t_link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
  t_table: <><rect x="3" y="4" width="18" height="16" rx="1" /><path d="M3 9h18M3 14h18M9 9v11" /></>,
  t_image: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m3 18 5-5 4 4 3-3 6 6" /></>,
  t_embed: <path d="m8 8-5 4 5 4M16 8l5 4-5 4M14 5l-4 14" />,
  t_grid: <><rect x="3" y="3" width="8" height="8" /><rect x="13" y="3" width="8" height="8" /><rect x="3" y="13" width="8" height="8" /><rect x="13" y="13" width="8" height="8" /></>,
  t_shape: <><rect x="3" y="6" width="10" height="12" rx="1" /><circle cx="17" cy="12" r="4" /></>,
  t_line: <path d="M3 12h18" />,
  t_tag: <><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="7.5" r="1.5" /></>,
  t_bar: <><rect x="3" y="10" width="18" height="4" rx="2" /><path d="M3 12h11" strokeWidth="4" /></>,
  t_quote: <path d="M7 7H4v6h3l-1 4M17 7h-3v6h3l-1 4" />,
  folder: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  sheet: <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M9 13h6M9 17h6M12 11v8" /></>,
  slide: <><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M12 16v5M8 21h8" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  print: <><path d="M6 9V3h12v6" /><rect x="6" y="14" width="12" height="7" /><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /></>,
  pin: <><path d="m15 4 5 5-3 3v4l-2 2-3.5-3.5L6 20l5.5-5.5L8 11l2-2h4z" /></>,
  ext: <><path d="M14 4h6v6M10 14 20 4M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /></>,
  ico_pick: <><rect x="3" y="3" width="18" height="18" rx="4" /><circle cx="12" cy="12" r="3.5" /></>,
  ico_none: <><circle cx="12" cy="12" r="8" /><path d="M7 17 17 7" /></>,
  t_refresh: <><path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 4v7h-7" /></>,
}
export const ICON_NAMES = { folder: 'Folder', users: 'Orang', gear: 'Aktivitas', gift: 'Nilai', heart: 'Relasi', truck: 'Pengiriman', pie: 'Sumber daya', money: 'Uang', doc: 'Dokumen', calendar: 'Kalender', building: 'Gedung', chart: 'Grafik', check: 'Selesai', star: 'Bintang', flag: 'Target' }

// Row layouts as column widths on the 24-column grid, shown as thumbnails in the picker (Google Sites style).
export const LAYOUTS = [
  { label: 'Penuh', cols: [24] }, { label: '1/2 + 1/2', cols: [12, 12] }, { label: '3 kolom', cols: [8, 8, 8] }, { label: '4 kolom', cols: [6, 6, 6, 6] },
  { label: '1/3 + 2/3', cols: [8, 16] }, { label: '2/3 + 1/3', cols: [16, 8] }, { label: '1/4 + 3/4', cols: [6, 18] }, { label: '3/4 + 1/4', cols: [18, 6] },
]

export const Icon = ({ name, className }) => P[name]
  ? <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[name]}</svg>
  : null

// Templates are block lists in grid units; App offsets them below existing content and gives them ids.
const t = (type, x, y, w, h, data) => ({ type, x, y, w, h, ...data })
const box = (x, y, w, h, title, body, icon) => t('text', x, y, w, h, { title, body, icon, small: true })
export const TEMPLATES = {
  bmc: { label: 'Business Model Canvas', blocks: [
    t('heading', 0, 0, 4, 26, { text: 'Business Model Canvas', bg: '#f26b3a', fg: '#ffffff', vertical: true, size: 'l', frameless: true }),
    box(4, 0, 4, 19, 'Key Partners', 'Siapa mitra dan pemasok utama?', 'users'),
    box(8, 0, 4, 9, 'Key Activities', 'Aktivitas utama yang dibutuhkan.', 'gear'),
    box(8, 9, 4, 10, 'Key Resources', 'Sumber daya terpenting.', 'pie'),
    box(12, 0, 4, 19, 'Value Proposition', 'Nilai apa yang kita berikan?', 'gift'),
    box(16, 0, 4, 9, 'Customer Relationships', 'Hubungan dengan tiap segmen.', 'heart'),
    box(16, 9, 4, 10, 'Channels', 'Cara menjangkau pelanggan.', 'truck'),
    box(20, 0, 4, 19, 'Customer Segments', 'Untuk siapa kita bekerja?', 'users'),
    box(4, 19, 10, 7, 'Cost Structure', 'Biaya terbesar dalam model ini.', 'money'),
    box(14, 19, 10, 7, 'Revenue Streams', 'Dari mana pemasukan datang?', 'money'),
  ]},
  kpi: { label: 'Ringkasan 4 angka', blocks: [
    t('heading', 0, 0, 6, 6, { text: 'Rp 1,84 M', caption: 'Pemasukan', bg: '#30419b', fg: '#ffffff', size: 'm', frameless: true }),
    t('heading', 6, 0, 6, 6, { text: 'Rp 1,21 M', caption: 'Pengeluaran', bg: '#0d3b66', fg: '#ffffff', size: 'm', frameless: true }),
    t('heading', 12, 0, 6, 6, { text: '6', caption: 'Invoice terbuka', bg: '#fef3c7', fg: '#78350f', size: 'm', frameless: true }),
    t('heading', 18, 0, 6, 6, { text: '25', caption: 'Tanggal closing', bg: '#f1f5f9', fg: '#0f172a', size: 'm', frameless: true }),
  ]},
  cover: { label: 'Sampul halaman', blocks: [
    t('heading', 0, 0, 24, 8, { text: 'Judul Halaman', caption: 'Keterangan singkat halaman ini', bg: '#0d3b66', fg: '#ffffff', size: 'xl', frameless: true, align: 'left' }),
  ]},
}
