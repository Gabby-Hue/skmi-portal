// Helper bersama untuk memindahkan posisi menu dan sub menu lewat drag-and-drop (sidebar dan Kelola menu).
export function moveNavItem(ms, drag, target) {
  if (!drag || !target) return
  if (drag.kind === 'menu' && target.kind === 'menu') {
    const from = ms.findIndex(m => m.id === drag.id)
    const to = ms.findIndex(m => m.id === target.id)
    if (from < 0 || to < 0 || from === to) return
    const [moved] = ms.splice(from, 1)
    ms.splice(to, 0, moved)
    return
  }
  if (drag.kind === 'page' && target.kind === 'page') {
    const src = ms.find(m => m.id === drag.menuId)
    const dst = ms.find(m => m.id === target.menuId)
    if (!src || !dst || (src.id === dst.id && drag.id === target.id)) return
    const from = (src.pages || []).findIndex(p => p.id === drag.id)
    if (from < 0) return
    const [moved] = src.pages.splice(from, 1)
    dst.pages ??= []
    const to = dst.pages.findIndex(p => p.id === target.id)
    dst.pages.splice(to < 0 ? dst.pages.length : to, 0, moved)
    return
  }
  if (drag.kind === 'page' && target.kind === 'menu') {
    const src = ms.find(m => m.id === drag.menuId)
    const dst = ms.find(m => m.id === target.id)
    if (!src || !dst || src.id === dst.id) return
    const from = (src.pages || []).findIndex(p => p.id === drag.id)
    if (from < 0) return
    const [moved] = src.pages.splice(from, 1)
    dst.pages ??= []
    dst.pages.push(moved)
  }
}
