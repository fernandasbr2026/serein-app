// Visor de fotos para todo el sistema (2026-12-16, pedido de Fernanda): tocar
// cualquier foto la abre grande, con flechas, zoom, descargar y el texto de
// la foto (su alt). Se monta una vez en el Dashboard y escucha los clics en
// cualquier <img> de la página (delegación), así sirve en registros,
// protocolos, partidas, despachos, cubicaciones y fotos de la OT sin tocar
// cada módulo. Se saltan los íconos pequeños, las imágenes dentro de enlaces
// o botones y las marcadas con data-no-visor (las que ya abren su propia vista).
import React, { useEffect, useState, useCallback } from 'react'

const MIN = 40 // px: por debajo es un ícono, no una foto
const esFoto = img => img && img.tagName === 'IMG' && !img.closest('a, button, [data-no-visor]') && !img.hasAttribute('data-no-visor') && img.width >= MIN && img.height >= MIN && /^(https?:|blob:|data:image)/.test(img.currentSrc || img.src || '')

// Hermanas: las fotos del mismo bloque (hasta 4 niveles hacia arriba) para pasar con las flechas.
function hermanas(img) {
  let nodo = img.parentElement
  for (let i = 0; i < 4 && nodo; i++) {
    const imgs = [...nodo.querySelectorAll('img')].filter(esFoto)
    if (imgs.length > 1) return imgs
    nodo = nodo.parentElement
  }
  return [img]
}

export default function VisorFotos() {
  const [v, setV] = useState(null) // { fotos: [{src, alt}], i }
  const [zoom, setZoom] = useState(1)
  const [rot, setRot] = useState(0)

  useEffect(() => {
    const onClick = e => {
      const img = e.target
      if (!esFoto(img)) return
      if (e.defaultPrevented) return
      const lista = hermanas(img)
      const fotos = lista.map(x => ({ src: x.currentSrc || x.src, alt: x.getAttribute('alt') || x.getAttribute('title') || '' }))
      const i = Math.max(0, lista.indexOf(img))
      e.preventDefault()
      setZoom(1); setRot(0); setV({ fotos, i })
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [])

  const cerrar = useCallback(() => setV(null), [])
  const ir = useCallback(d => setV(x => x ? { ...x, i: (x.i + d + x.fotos.length) % x.fotos.length } : x), [])
  useEffect(() => {
    if (!v) return
    const onKey = e => { if (e.key === 'Escape') cerrar(); else if (e.key === 'ArrowRight') ir(1); else if (e.key === 'ArrowLeft') ir(-1); else if (e.key === '+' || e.key === '=') setZoom(z => Math.min(4, z + .5)); else if (e.key === '-') setZoom(z => Math.max(1, z - .5)) }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [v, cerrar, ir])
  useEffect(() => { setZoom(1); setRot(0) }, [v && v.i])

  // Deslizar en el celular
  const [t0, setT0] = useState(null)
  if (!v) return null
  const f = v.fotos[v.i]
  const btn = { background: 'rgba(255,255,255,.14)', color: '#fff', border: 'none', borderRadius: 8, padding: '7px 11px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }
  const nav = { position: 'absolute', top: '50%', transform: 'translateY(-50%)', width: 44, height: 44, borderRadius: '50%', background: 'rgba(255,255,255,.16)', color: '#fff', border: 'none', fontSize: 24, fontWeight: 800, cursor: 'pointer', zIndex: 2 }
  return (<div role="dialog" aria-label="Visor de fotos" onClick={cerrar} style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(8,10,12,.94)', color: '#fff', display: 'flex', flexDirection: 'column', fontFamily: 'Inter, system-ui, sans-serif' }}
    onTouchStart={e => setT0(e.touches[0].clientX)} onTouchEnd={e => { if (t0 == null) return; const dx = e.changedTouches[0].clientX - t0; if (Math.abs(dx) > 50) ir(dx < 0 ? 1 : -1); setT0(null) }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', gap: 8 }} onClick={e => e.stopPropagation()}>
      <span style={{ fontSize: 12.5, color: '#C9CED4' }}>{v.fotos.length > 1 ? (v.i + 1) + ' de ' + v.fotos.length : ''}</span>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        <button type="button" style={btn} onClick={() => setZoom(z => Math.max(1, z - .5))} aria-label="Alejar">−</button>
        <button type="button" style={btn} onClick={() => setZoom(z => Math.min(4, z + .5))} aria-label="Acercar">+ zoom</button>
        <button type="button" style={btn} onClick={() => setRot(r => (r + 90) % 360)}>⟳ girar</button>
        <a href={f.src} download target="_blank" rel="noreferrer" style={{ ...btn, textDecoration: 'none' }}>⬇ descargar</a>
        <button type="button" style={{ ...btn, background: '#F77716' }} onClick={cerrar}>✕ cerrar</button>
      </div>
    </div>
    <div style={{ flex: 1, position: 'relative', overflow: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {v.fotos.length > 1 && <button type="button" style={{ ...nav, left: 10 }} onClick={e => { e.stopPropagation(); ir(-1) }} aria-label="Anterior">‹</button>}
      <img src={f.src} alt={f.alt} data-no-visor onClick={e => { e.stopPropagation(); setZoom(z => z === 1 ? 2 : 1) }} style={{ maxWidth: '96vw', maxHeight: 'calc(100vh - 150px)', objectFit: 'contain', transform: 'scale(' + zoom + ') rotate(' + rot + 'deg)', transition: 'transform .15s', cursor: zoom === 1 ? 'zoom-in' : 'zoom-out', borderRadius: 6, boxShadow: '0 20px 60px rgba(0,0,0,.6)' }} />
      {v.fotos.length > 1 && <button type="button" style={{ ...nav, right: 10 }} onClick={e => { e.stopPropagation(); ir(1) }} aria-label="Siguiente">›</button>}
    </div>
    <div style={{ padding: '10px 14px 14px' }} onClick={e => e.stopPropagation()}>
      {f.alt && <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>{f.alt}</div>}
      {v.fotos.length > 1 && <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4 }}>{v.fotos.map((x, i) => <img key={i} src={x.src} alt="" data-no-visor onClick={() => setV({ ...v, i })} style={{ width: 64, height: 48, objectFit: 'cover', borderRadius: 5, flex: 'none', cursor: 'pointer', opacity: i === v.i ? 1 : .5, outline: i === v.i ? '2px solid #F77716' : 'none', outlineOffset: 2 }} />)}</div>}
    </div>
  </div>)
}
