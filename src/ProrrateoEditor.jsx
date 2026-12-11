// Editores del prorrateo de una compra entre varias OT / centros de costo (2026-12-11).
//  - TablaReparto: maqueta 1 (tabla OT · CC · % · monto), vive en «Agregar compra» de Proyectos.
//  - ChipsReparto: maqueta 2 (chips con % + barra de proporción + CC por OT), vive en el Libro de Compras.
// Los dos comparten las mismas filas [{ ot, cc, pct, monto }] y la lógica de src/prorrateo.js.
import { useState } from 'react'
import { SEREIN } from './theme-serein.js'
import { aplicarCambio, ajustarUltima, conMontos, repartirIguales, repartirProporcional, sumaMontos, sumaPct, validarReparto, redondear } from './prorrateo.js'

const clp = n => (Number(n) || 0).toLocaleString('es-CL')
const inp = { padding: '6px 8px', border: '1px solid #DFE4EA', fontSize: 13, boxSizing: 'border-box', background: '#fff', borderRadius: 4 }
const btn = { background: '#fff', border: '1px solid #CFD6DE', padding: '6px 10px', cursor: 'pointer', fontSize: 12, fontWeight: 600, borderRadius: 4, color: SEREIN.text }
const COLORES = ['#E8650A', '#0E7A8F', '#1B2430', '#7A3E9D', '#2E8B57', '#B8860B', '#C0392B', '#5D6D7E']

// Botones comunes: partes iguales / por m². `m2De(ot)` devuelve los m² de la OT (0 si no tiene).
function Repartidores({ filas, setFilas, total, m2De }) {
  if (filas.length < 2) return null
  const iguales = () => setFilas(conMontos(filas, repartirIguales(total, filas.length), total))
  const porM2 = () => setFilas(conMontos(filas, repartirProporcional(total, filas.map(f => m2De ? m2De(f.ot) : 0)), total))
  const hayM2 = m2De && filas.every(f => (Number(m2De(f.ot)) || 0) > 0)
  return (<>
    <button type="button" onClick={iguales} style={btn}>Repartir en partes iguales</button>
    <button type="button" onClick={porM2} disabled={!hayM2} title={hayM2 ? 'Proporcional a los m² de cada OT' : 'Alguna OT no tiene m² cargados'} style={{ ...btn, opacity: hayM2 ? 1 : .5 }}>Repartir por m² de cada OT</button>
  </>)
}

function Estado({ filas, total }) {
  const err = validarReparto(filas, total)
  const suma = sumaMontos(filas)
  return err
    ? <span style={{ fontSize: 12, color: SEREIN.red, fontWeight: 600 }}>{suma !== redondear(total) && filas.length >= 2 ? (suma < total ? 'faltan ' + clp(total - suma) : 'sobran ' + clp(suma - total)) : err}</span>
    : <span style={{ fontSize: 12, color: SEREIN.green, fontWeight: 700, background: '#E6F4EC', padding: '2px 8px', borderRadius: 10 }}>cuadra</span>
}

// ---------- Maqueta 1: tabla ----------
// ots: [{ n, etq }]  ccsDe(ot) → [{ id, nombre }]  m2De(ot) → número
export function TablaReparto({ total, filas, setFilas, ots, ccsDe, m2De, fijarPrimera = false }) {
  const t = redondear(total)
  const cambiar = (i, campo, v) => setFilas(aplicarCambio(filas, i, campo, v, t))
  const quitar = i => setFilas(ajustarUltima(filas.filter((_, j) => j !== i), t))
  const agregar = () => {
    const usadas = new Set(filas.map(f => f.ot))
    const libre = ots.find(o => !usadas.has(o.n)) || ots[0] || { n: '' }
    const ccs = ccsDe(libre.n)
    setFilas(conMontos([...filas, { ot: libre.n, cc: ccs[0] ? ccs[0].id : '' }], repartirIguales(t, filas.length + 1), t))
  }
  const th = { textAlign: 'left', padding: '4px 6px', fontSize: 10.5, color: SEREIN.textFaint, textTransform: 'uppercase', letterSpacing: .3 }
  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 6 }}>
        <Repartidores filas={filas} setFilas={setFilas} total={t} m2De={m2De} />
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr style={{ borderBottom: '1px solid #E4E8ED' }}><th style={th}>#</th><th style={th}>OT / proyecto</th><th style={th}>Centro de costo</th><th style={{ ...th, textAlign: 'right' }}>%</th><th style={{ ...th, textAlign: 'right' }}>Monto neto</th><th /></tr></thead>
          <tbody>
            {filas.map((f, i) => { const ccs = ccsDe(f.ot); return (
              <tr key={i} style={{ borderBottom: '1px solid #EEF1F4' }}>
                <td style={{ padding: '4px 6px', color: SEREIN.textFaint }}>{i + 1}</td>
                <td style={{ padding: '4px 6px' }}>
                  <select value={f.ot} disabled={fijarPrimera && i === 0} onChange={e => { const ot = e.target.value; const cs = ccsDe(ot); setFilas(filas.map((x, j) => j === i ? { ...x, ot, cc: cs.some(c => c.id === x.cc) ? x.cc : (cs[0] ? cs[0].id : '') } : x)) }} style={{ ...inp, minWidth: 190 }}>
                    {!ots.some(o => o.n === f.ot) && <option value={f.ot}>{f.ot || '- elige la OT -'}</option>}
                    {ots.map(o => <option key={o.n} value={o.n}>{o.etq}</option>)}
                  </select>
                </td>
                <td style={{ padding: '4px 6px' }}>
                  <select value={f.cc} onChange={e => cambiar(i, 'cc', e.target.value)} style={{ ...inp, minWidth: 160 }}>
                    {!ccs.some(c => c.id === f.cc) && <option value={f.cc}>{f.cc || '- centro de costo -'}</option>}
                    {ccs.map(c => <option key={c.id} value={c.id}>{c.id} · {c.nombre}</option>)}
                  </select>
                </td>
                <td style={{ padding: '4px 6px', textAlign: 'right' }}><input value={f.pct ?? ''} onChange={e => cambiar(i, 'pct', e.target.value.replace(',', '.'))} inputMode="decimal" style={{ ...inp, width: 64, textAlign: 'right' }} /></td>
                <td style={{ padding: '4px 6px', textAlign: 'right' }}><input value={f.monto ? clp(f.monto) : ''} onChange={e => cambiar(i, 'monto', e.target.value.replace(/\D/g, ''))} inputMode="numeric" style={{ ...inp, width: 120, textAlign: 'right' }} /></td>
                <td style={{ padding: '4px 6px' }}>{filas.length > 1 && !(fijarPrimera && i === 0) && <button type="button" onClick={() => quitar(i)} title="Quitar esta OT" style={{ ...btn, border: 'none', color: SEREIN.textFaint, padding: '2px 6px' }}>✕</button>}</td>
              </tr>) })}
          </tbody>
          <tfoot><tr style={{ background: '#F2F4F7' }}>
            <td colSpan={3} style={{ padding: '6px', fontWeight: 700 }}><button type="button" onClick={agregar} style={{ ...btn, marginRight: 10 }}>+ agregar OT</button>Total repartido</td>
            <td style={{ padding: '6px', textAlign: 'right', fontWeight: 700 }}>{(sumaMontos(filas) === t ? 100 : sumaPct(filas)).toLocaleString('es-CL')} %</td>
            <td style={{ padding: '6px', textAlign: 'right', fontWeight: 700 }}>{clp(sumaMontos(filas))}</td>
            <td style={{ padding: '6px' }}><Estado filas={filas} total={t} /></td>
          </tr></tfoot>
        </table>
      </div>
      <div style={{ fontSize: 11.5, color: SEREIN.textFaint, marginTop: 6, borderLeft: '3px solid ' + SEREIN.green, paddingLeft: 8 }}>Si escribes un %, calcula el monto; si escribes un monto, calcula el %. La última fila se ajusta sola para que cuadre con la factura. No deja guardar si la suma no coincide.</div>
    </div>
  )
}

// ---------- Maqueta 2: chips + barra ----------
export function ChipsReparto({ total, filas, setFilas, ots, ccsDe, m2De }) {
  const t = redondear(total)
  const [q, setQ] = useState('')
  const cambiar = (i, campo, v) => setFilas(aplicarCambio(filas, i, campo, v, t))
  const quitar = i => setFilas(ajustarUltima(filas.filter((_, j) => j !== i), t))
  const agregar = o => {
    if (filas.some(f => f.ot === o.n)) { setQ(''); return }
    const ccs = ccsDe(o.n)
    setFilas(conMontos([...filas, { ot: o.n, cc: ccs[0] ? ccs[0].id : '' }], repartirIguales(t, filas.length + 1), t))
    setQ('')
  }
  const nq = q.trim().toLowerCase()
  const sugeridas = nq ? ots.filter(o => !filas.some(f => f.ot === o.n) && o.etq.toLowerCase().includes(nq)).slice(0, 8) : []
  const etqDe = n => { const o = ots.find(x => x.n === n); return o ? o.etq.replace(/^Proyectos · /, 'OT ') : 'OT ' + n }
  return (
    <div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: SEREIN.textFaint }}>OT</span>
        <div style={{ position: 'relative' }}>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Escribe el número o el cliente de la OT…" style={{ ...inp, width: 300 }} onKeyDown={e => { if (e.key === 'Enter' && sugeridas[0]) { e.preventDefault(); agregar(sugeridas[0]) } }} />
          {sugeridas.length > 0 && (
            <div style={{ position: 'absolute', top: '100%', left: 0, zIndex: 5, background: '#fff', border: '1px solid #DFE4EA', borderRadius: 4, boxShadow: '0 4px 14px rgba(0,0,0,.12)', minWidth: 300 }}>
              {sugeridas.map(o => <div key={o.n} onMouseDown={() => agregar(o)} style={{ padding: '6px 10px', fontSize: 13, cursor: 'pointer', borderBottom: '1px solid #F0F2F5' }}>{o.etq}</div>)}
            </div>
          )}
        </div>
        {filas.map((f, i) => (
          <span key={f.ot + i} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: '1px solid #DFE4EA', borderRadius: 18, padding: '4px 6px 4px 10px', fontSize: 13, background: '#fff' }}>
            <span style={{ width: 8, height: 8, borderRadius: 4, background: COLORES[i % COLORES.length] }} />
            {etqDe(f.ot)}
            <input value={f.pct ?? ''} onChange={e => cambiar(i, 'pct', e.target.value.replace(',', '.'))} inputMode="decimal" style={{ ...inp, width: 48, padding: '2px 4px', textAlign: 'right', fontWeight: 700, color: COLORES[i % COLORES.length] }} />%
            <button type="button" onClick={() => quitar(i)} title="Quitar esta OT" style={{ ...btn, border: 'none', padding: '0 4px', color: SEREIN.textFaint }}>✕</button>
          </span>
        ))}
      </div>
      {filas.length > 0 && t > 0 && (
        <div style={{ display: 'flex', height: 22, borderRadius: 11, overflow: 'hidden', marginTop: 10, background: '#EEF1F4' }}>
          {filas.map((f, i) => { const w = Math.max(0, Math.min(100, (redondear(f.monto) / t) * 100)); return w > 0 && <div key={i} title={etqDe(f.ot) + ' · ' + clp(f.monto)} style={{ width: w + '%', background: COLORES[i % COLORES.length], color: '#fff', fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', whiteSpace: 'nowrap' }}>{w >= 12 ? clp(f.monto) : ''}</div> })}
        </div>
      )}
      {filas.length > 0 && <div style={{ fontSize: 11.5, color: SEREIN.textFaint, marginTop: 6 }}>Escribe el % en cada chip (la última OT se ajusta sola). Centro de costo por OT:</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
        {filas.map((f, i) => { const ccs = ccsDe(f.ot); return (
          <label key={f.ot + i} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: '1.5px solid ' + COLORES[i % COLORES.length], borderRadius: 20, padding: '4px 8px 4px 12px', fontSize: 12.5 }}>
            {etqDe(f.ot).split(' · ')[0]} →
            <select value={f.cc} onChange={e => cambiar(i, 'cc', e.target.value)} style={{ ...inp, padding: '4px 6px' }}>
              {!ccs.some(c => c.id === f.cc) && <option value={f.cc}>{f.cc || '- centro de costo -'}</option>}
              {ccs.map(c => <option key={c.id} value={c.id}>{c.id} · {c.nombre}</option>)}
            </select>
            <span style={{ color: SEREIN.textFaint, fontSize: 11.5 }}>{clp(f.monto)}</span>
          </label>) })}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
        <Repartidores filas={filas} setFilas={setFilas} total={t} m2De={m2De} />
        {filas.length >= 2 && <span style={{ fontSize: 12, color: SEREIN.textFaint }}>suma {(sumaMontos(filas) === t ? 100 : sumaPct(filas)).toLocaleString('es-CL')} % · {clp(sumaMontos(filas))}</span>}
        <Estado filas={filas} total={t} />
      </div>
    </div>
  )
}

// Chip de la fila del libro / lista de compras: «3 OT · 1031 50 % · 1034 30 % · 959 20 %».
export function ChipReparto({ partes, titulo, onClick }) {
  if (!partes || !partes.length) return null
  return (
    <span onClick={onClick} title={titulo} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: onClick ? 'pointer' : 'default', fontSize: 12, whiteSpace: 'nowrap' }}>
      <span style={{ background: '#FDEBDD', color: '#C2570B', fontWeight: 700, borderRadius: 10, padding: '2px 8px', fontSize: 11 }}>{partes.length} OT</span>
      <span style={{ color: SEREIN.text }}>{partes.map(p => p.ot + ' ' + (Number(p.pct) || 0).toLocaleString('es-CL', { maximumFractionDigits: 1 }) + ' %').join(' · ')}</span>
    </span>
  )
}
