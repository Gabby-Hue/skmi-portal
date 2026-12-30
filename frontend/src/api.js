// Panggilan ke backend portal (backend/). Token login disimpan di localStorage.
// Produksi: set VITE_API_BASE_URL ke alamat backend, misal https://api-portal.domain.com
const BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '') + '/api'
const KEY = 'skmi-portal-token'

export const getToken = () => localStorage.getItem(KEY)
export const setToken = t => (t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY))

export async function api(path, { method = 'GET', body, keepalive = false } = {}) {
  const payload = body ? JSON.stringify(body) : undefined
  let res
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(getToken() ? { Authorization: 'Bearer ' + getToken() } : {}) },
      body: payload,
      keepalive: keepalive && (!payload || payload.length < 60_000),
    })
  } catch {
    throw Object.assign(new Error('Backend portal tidak bisa dihubungi.'), { status: 0 })
  }
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401 && path !== '/login') { setToken(null); dispatchEvent(new Event('portal:logout')) }
    if (res.status === 429) throw Object.assign(new Error(path === '/login' ? 'Terlalu banyak percobaan masuk. Tunggu 1 menit lalu coba lagi.' : 'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.'), { status: 429 })
    const first = json.errors && Object.values(json.errors)[0]?.[0]
    throw Object.assign(new Error(first || json.error || json.message || 'Terjadi kesalahan (' + res.status + ').'), { status: res.status })
  }
  return json
}

// Data sumber disimpan sebentar di browser supaya banyak blok dari sumber yang sama cukup satu panggilan.
const cache = new Map()
const resolvedCache = new Map()
export function sourceData(id, periode, refresh = false) {
  const key = id + (periode ? '?' + periode : '')
  const hit = cache.get(key)
  if (!refresh && hit && Date.now() - hit.at < 60_000) return hit.p
  const q = new URLSearchParams()
  if (periode) q.set('periode', periode)
  if (refresh) q.set('refresh', '1')
  const p = api(`/sources/${encodeURIComponent(id)}/data` + (q.size ? '?' + q : ''))
    .then(d => { resolvedCache.set(key, d); return d })
  cache.set(key, { p, at: Date.now() })
  p.catch(() => cache.delete(key))
  return p
}
export function peekSourceData(id, periode) {
  if (!id) return null
  return resolvedCache.get(id + (periode ? '?' + periode : '')) || null
}
export function primeSourceData(id, payload, periode) {
  if (!id || !payload) return
  const key = id + (periode ? '?' + periode : '')
  resolvedCache.set(key, payload)
  cache.set(key, { p: Promise.resolve(payload), at: Date.now() })
}
export const clearSourceCache = () => { cache.clear(); resolvedCache.clear() }
export const resolveLink = url => api('/links/resolve', { method: 'POST', body: { url } })
export const updateSourceCell = (id, body) => api(`/sources/${encodeURIComponent(id)}/cell`, { method: 'POST', body })
