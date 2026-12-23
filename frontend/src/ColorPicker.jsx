import { useEffect, useRef, useState } from 'react'
import { SWATCHES } from './graphics'

function hsvToRgb(h, s, v) {
  const c = v * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = v - c
  let r = 0, g = 0, b = 0
  if (h < 60) { r = c; g = x }
  else if (h < 120) { r = x; g = c }
  else if (h < 180) { g = c; b = x }
  else if (h < 240) { g = x; b = c }
  else if (h < 300) { r = x; b = c }
  else { r = c; b = x }
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)]
}

function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map(n => n.toString(16).padStart(2, '0')).join('')
}

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  let h = 0
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60
    else if (max === g) h = ((b - r) / d + 2) * 60
    else h = ((r - g) / d + 4) * 60
  }
  return [h, max === 0 ? 0 : d / max, max]
}

const SIZE = 168
const RADIUS = SIZE / 2

function ColorWheel({ color, onChange }) {
  const canvasRef = useRef(null)
  const baseRef = useRef(null)
  const dragging = useRef(false)
  const rgb = hexToRgb(color) || [255, 255, 255]
  const [h, s, v] = rgbToHsv(...rgb)
  const [hexDraft, setHexDraft] = useState(rgbToHex(...rgb))
  const hexFocused = useRef(false)

  useEffect(() => {
    if (!hexFocused.current) setHexDraft(rgbToHex(...rgb))
  }, [color]) // eslint-disable-line react-hooks/exhaustive-deps

  // Gambar lingkaran roda warna penuh (V = 1) sekali saja, lalu overlay kecerahan agar drag 60fps.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!baseRef.current) {
      const off = document.createElement('canvas')
      off.width = SIZE
      off.height = SIZE
      const octx = off.getContext('2d')
      const img = octx.createImageData(SIZE, SIZE)
      const data = img.data
      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          const dx = x - RADIUS
          const dy = y - RADIUS
          const dist = Math.hypot(dx, dy)
          const idx = (y * SIZE + x) * 4
          if (dist <= RADIUS) {
            const hue = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360
            const sat = Math.min(1, dist / RADIUS)
            const [r, g, b] = hsvToRgb(hue, sat, 1)
            data[idx] = r
            data[idx + 1] = g
            data[idx + 2] = b
            data[idx + 3] = dist > RADIUS - 1 ? Math.max(0, Math.round((RADIUS - dist) * 255)) : 255
          } else {
            data[idx + 3] = 0
          }
        }
      }
      octx.putImageData(img, 0, 0)
      baseRef.current = off
    }
    ctx.clearRect(0, 0, SIZE, SIZE)
    ctx.save()
    ctx.beginPath()
    ctx.arc(RADIUS, RADIUS, RADIUS - 0.5, 0, Math.PI * 2)
    ctx.clip()
    ctx.drawImage(baseRef.current, 0, 0)
    if (v < 1) {
      ctx.fillStyle = `rgba(0, 0, 0, ${1 - v})`
      ctx.fillRect(0, 0, SIZE, SIZE)
    }
    ctx.restore()
  }, [v])

  const pickAt = (clientX, clientY) => {
    const rect = canvasRef.current.getBoundingClientRect()
    const x = clientX - rect.left
    const y = clientY - rect.top
    const dx = x - RADIUS
    const dy = y - RADIUS
    const hue = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360
    const sat = Math.min(1, Math.hypot(dx, dy) / RADIUS)
    const nextV = v < 0.04 ? 1 : v
    const nextHex = rgbToHex(...hsvToRgb(hue, sat, nextV))
    setHexDraft(nextHex)
    onChange(nextHex)
  }

  const angle = (h * Math.PI) / 180
  const dist = s * (RADIUS - 4)
  const knobX = RADIUS + Math.cos(angle) * dist
  const knobY = RADIUS + Math.sin(angle) * dist
  const fullBrightHex = rgbToHex(...hsvToRgb(h, s, 1))
  const curHex = rgbToHex(...rgb)

  return (
    <div className="cwheel-pop">
      <div className="cwheel-wrap" style={{ width: SIZE, height: SIZE }}>
        <canvas
          ref={canvasRef}
          width={SIZE}
          height={SIZE}
          className="cwheel-canvas"
          onPointerDown={e => {
            dragging.current = true
            e.currentTarget.setPointerCapture(e.pointerId)
            pickAt(e.clientX, e.clientY)
          }}
          onPointerMove={e => { if (dragging.current) pickAt(e.clientX, e.clientY) }}
          onPointerUp={() => { dragging.current = false }}
          onPointerCancel={() => { dragging.current = false }}
        />
        <span className="cwheel-knob" style={{ left: knobX, top: knobY, background: curHex }} aria-hidden="true" />
      </div>

      <label className="cwheel-bright">
        <span>Kecerahan <small>{Math.round(v * 100)}%</small></span>
        <input
          type="range"
          min="0"
          max="100"
          value={Math.round(v * 100)}
          style={{ background: `linear-gradient(to right, #000000, ${fullBrightHex})` }}
          onChange={e => {
            const nextV = Number(e.target.value) / 100
            const nextHex = rgbToHex(...hsvToRgb(h, s, nextV))
            setHexDraft(nextHex)
            onChange(nextHex)
          }}
        />
      </label>

      <div className="cwheel-hex">
        <span className="cwheel-dot" style={{ background: curHex }} />
        <input
          type="text"
          value={hexDraft}
          maxLength={7}
          aria-label="Kode warna hex"
          placeholder="#30419b"
          onFocus={() => { hexFocused.current = true }}
          onBlur={() => { hexFocused.current = false; setHexDraft(curHex) }}
          onChange={e => {
            const val = e.target.value
            setHexDraft(val)
            const parsed = hexToRgb(val)
            if (parsed) onChange(rgbToHex(...parsed))
          }}
        />
        <label className="ghost xs cwheel-native" title="Pemilih warna sistem">
          <input
            type="color"
            value={curHex}
            onChange={e => { setHexDraft(e.target.value); onChange(e.target.value) }}
          />
          <span>Pilih</span>
        </label>
      </div>

      <div className="swatches cwheel-sw" role="group" aria-label="Warna cepat">
        {SWATCHES.map(sw => (
          <button
            type="button"
            key={sw.name}
            title={sw.name}
            aria-label={'Warna ' + sw.name}
            className={'sw' + (curHex.toLowerCase() === sw.bg.toLowerCase() ? ' on' : '')}
            style={{ background: sw.bg }}
            onClick={() => { setHexDraft(sw.bg); onChange(sw.bg) }}
          />
        ))}
      </div>
    </div>
  )
}

export default function ColorControls({ fields }) {
  const [openKey, setOpenKey] = useState(null)

  return (
    <div className="color-controls">
      {fields.map(f => {
        const isOpen = openKey === f.key
        const shownHex = f.value || f.fallback
        return (
          <div key={f.key} className="color-item">
            <div className="color-bar">
              <button
                type="button"
                className={'color-btn' + (isOpen ? ' on' : '')}
                aria-expanded={isOpen}
                onClick={() => setOpenKey(isOpen ? null : f.key)}
              >
                <span className="color-chip" style={{ background: shownHex }} aria-hidden="true" />
                <span className="color-meta">
                  <b>{f.label}</b>
                  <small>{f.value ? f.value.toUpperCase() : 'Default'}</small>
                </span>
              </button>
              {f.value && (
                <button type="button" className="ghost xs" onClick={() => f.onChange(undefined)}>Reset</button>
              )}
            </div>
            {isOpen && <ColorWheel color={shownHex} onChange={f.onChange} />}
          </div>
        )
      })}
    </div>
  )
}
