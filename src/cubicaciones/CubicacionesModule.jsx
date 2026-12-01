// Módulo Cubicaciones · reemplaza la hoja del cuaderno de taller.
// Diseño elegido por Fernanda (2026-12-01): maqueta 1 «Planilla» en el
// computador (una tarjeta por marca con foto, bloques exterior/interior y
// totales al costado) y maqueta 2 «una marca por pantalla» en el celular
// (lista de marcas → marca completa con cámara).
// Reglas: mínimo 4 líneas por bloque y 4 casillas por línea (se agregan más);
// «pi» se escribe tal cual y vale π; cada línea calcula sola; «Calcular»
// consolida; la cubicación se engancha a la OT y aparece en su ficha.
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { Plus, Camera, FileSpreadsheet, Trash2, Copy, ArrowLeft, Save, Printer, Search, ChevronRight, X, Calculator } from 'lucide-react'
import * as api from './api.js'
import * as XLSX from 'xlsx'
import { valorCasilla, totalLinea, totalBloque, totalesMarca, totalesCubicacion, lineaVacia, marcaVacia, fmt, MIN_CASILLAS, MIN_LINEAS } from './calc.js'
import { useEsMovil } from '../ui.jsx'

const T = { o: '#F77716', od: '#D9600A', os: '#FDECDD', ink: '#101315', fog: '#F2F4F7', fog2: '#E2E7EC', line: '#DFE4EA', t: '#191C20', ts: '#5A636E', tf: '#9AA3AD', g: '#1B9E5D', gs: '#E6F7EE', r: '#C5453D', rs: '#FCEBEA', b: '#2A5FB0', bs: '#E7EFFB', disp: "'Archivo', sans-serif" }
const inp = { border: '1px solid ' + T.line, borderRadius: 6, padding: '7px 9px', fontSize: 13, background: '#fff', color: T.t, width: '100%', boxSizing: 'border-box', fontFamily: 'inherit' }
const Lbl = ({ children, style }) => <div style={{ fontFamily: T.disp, fontWeight: 700, fontSize: 10.5, letterSpacing: '.09em', textTransform: 'uppercase', color: T.tf, marginBottom: 4, ...style }}>{children}</div>
const Btn = ({ tipo, children, style, ...p }) => <button {...p} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: '1px solid ' + T.line, background: '#fff', borderRadius: 6, padding: '7px 12px', fontSize: 12, fontWeight: 600, color: T.t, cursor: p.disabled ? 'not-allowed' : 'pointer', opacity: p.disabled ? .55 : 1, fontFamily: 'inherit', ...(tipo === 'p' ? { background: T.o, borderColor: T.o, color: '#fff' } : tipo === 'g' ? { background: T.ink, borderColor: T.ink, color: '#fff' } : tipo === 's' ? { padding: '4px 9px', fontSize: 11 } : tipo === 'rojo' ? { color: T.r } : {}), ...style }}>{children}</button>
const Card = ({ title, right, children, style, pad = true }) => <div style={{ background: '#fff', border: '1px solid ' + T.line, borderRadius: 10, boxShadow: '0 1px 2px rgba(16,19,21,.04)', ...style }}>{(title || right) && <div style={{ padding: '10px 16px', borderBottom: '1px solid ' + T.line, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}><div style={{ fontFamily: T.disp, fontWeight: 700, fontSize: 12.5, letterSpacing: '.06em', textTransform: 'uppercase' }}>{title}</div><div style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11.5, color: T.ts, flexWrap: 'wrap' }}>{right}</div></div>}<div style={pad ? { padding: '12px 16px' } : null}>{children}</div></div>
const Pill = ({ tono = 'gris', children }) => { const c = { verde: [T.gs, T.g], naranja: [T.os, T.od], azul: [T.bs, T.b], gris: [T.fog2, T.ts], rojo: [T.rs, T.r] }[tono]; return <span style={{ background: c[0], color: c[1], borderRadius: 20, padding: '2px 9px', fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap' }}>{children}</span> }
const hoyISO = () => new Date().toISOString().slice(0, 10)
const fmtFecha = s => { if (!s) return '—'; const [y, m, d] = String(s).slice(0, 10).split('-'); return d + '-' + m + '-' + y }
const otTexto = o => (o ? (String(o.numero).match(/^ot/i) ? o.numero : 'OT ' + o.numero) + (o.cliente ? ' · ' + o.cliente : '') + (o.nombre || o.proyecto ? ' · ' + (o.nombre || o.proyecto) : '') : '')

export default function CubicacionesModule({ ots = [], email, otInicial = null, abrirId = null }) {
  const movil = useEsMovil(760)
  const [lista, setLista] = useState([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [abierta, setAbierta] = useState(null) // id
  const [q, setQ] = useState('')
  const cargarLista = useCallback(async () => { try { setLista(await api.listar()); setError('') } catch (e) { setError(api.errorLegible(e)) } finally { setCargando(false) } }, [])
  useEffect(() => { cargarLista() }, [cargarLista])
  // Si llegan desde la ficha de una OT, se abre una cubicación nueva ya enganchada.
  useEffect(() => { if (abrirId) setAbierta(abrirId); else if (otInicial && !abierta) nueva(otInicial) }, [otInicial, abrirId]) // eslint-disable-line react-hooks/exhaustive-deps
  const nueva = async (ot) => {
    try {
      const o = ot ? ots.find(x => String(x.numero) === String(ot.numero || ot)) || ot : null
      const c = await api.crear({ fecha: hoyISO(), cliente: o?.cliente || null, gd: o?.oc && /gd/i.test(o.oc) ? o.oc : null, ot_numero: o ? String(o.numero) : null, ot_area: o?.area || null, cubico: (email || '').split('@')[0] || null })
      setLista(l => [c, ...l]); setAbierta(c.id)
    } catch (e) { setError(api.errorLegible(e)) }
  }
  const eliminarDeLista = async (e, c) => {
    e.stopPropagation()
    if (!window.confirm('¿Eliminar la cubicación ' + c.numero + (c.cliente ? ' · ' + c.cliente : '') + ' con todas sus marcas y fotos? Esta acción no se puede deshacer.')) return
    try { await api.eliminarCompleta(c.id); setLista(l => l.filter(x => x.id !== c.id)) } catch (err) { setError(api.errorLegible(err)) }
  }
  if (cargando) return <div style={{ padding: 28, color: T.tf, fontSize: 13 }}>Cargando cubicaciones…</div>
  if (abierta) return <Editor id={abierta} ots={ots} email={email} movil={movil} onVolver={() => { setAbierta(null); cargarLista() }} />
  const texto = q.trim().toLowerCase()
  const vis = lista.filter(c => !texto || [c.numero, c.cliente, c.gd, c.ot_numero, c.cubico].some(v => String(v || '').toLowerCase().includes(texto)))
  return (
    <div style={{ padding: movil ? '14px 12px 40px' : '18px 22px 40px', color: T.t }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div><Lbl>SEREIN · Taller</Lbl><div style={{ fontFamily: T.disp, fontWeight: 800, fontSize: 22 }}>Cubicaciones</div></div>
        <div style={{ display: 'flex', gap: 8 }}>{lista.length > 0 && <Btn onClick={() => excelLista(vis)} title="Descarga en Excel las cubicaciones de la lista (respeta la búsqueda)"><FileSpreadsheet size={13} /> Excel</Btn>}<Btn tipo="p" onClick={() => nueva(null)}><Plus size={14} /> Nueva cubicación</Btn></div>
      </div>
      {error && <div style={{ marginTop: 12, background: T.rs, color: T.r, padding: '9px 12px', borderRadius: 8, fontSize: 12.5 }}>{error}</div>}
      <div style={{ position: 'relative', margin: '14px 0 12px', maxWidth: 420 }}><Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: T.tf }} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar por N°, cliente, GD u OT" style={{ ...inp, paddingLeft: 30 }} /></div>
      {vis.length === 0 && <Card><div style={{ fontSize: 13, color: T.ts }}>{lista.length ? 'Ninguna cubicación coincide con la búsqueda.' : 'Todavía no hay cubicaciones. Pulsa «Nueva cubicación»: eliges la OT, agregas las marcas, mides y el sistema calcula.'}</div></Card>}
      <div style={{ display: 'grid', gridTemplateColumns: movil ? '1fr' : 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
        {vis.map(c => (
          <div key={c.id} role="button" tabIndex={0} onClick={() => setAbierta(c.id)} onKeyDown={e => e.key === 'Enter' && setAbierta(c.id)} style={{ background: '#fff', border: '1px solid ' + T.line, borderRadius: 10, padding: '12px 14px', cursor: 'pointer', boxShadow: '0 1px 2px rgba(16,19,21,.04)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
              <div><div style={{ fontFamily: T.disp, fontWeight: 800, fontSize: 15 }}><span style={{ color: T.od }}>{c.numero}</span> · {c.cliente || 'Sin cliente'}</div><div style={{ fontSize: 12, color: T.ts, marginTop: 2 }}>{fmtFecha(c.fecha)}{c.ot_numero ? ' · OT ' + c.ot_numero : ' · sin OT'}{c.gd ? ' · GD ' + c.gd : ''}{c.cubico ? ' · ' + c.cubico : ''}</div></div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>{c.estado === 'cerrada' ? <Pill tono="verde">cerrada</Pill> : <Pill tono="naranja">borrador</Pill>}<button onClick={e => eliminarDeLista(e, c)} title="Eliminar cubicación" style={{ border: '1px solid ' + T.line, background: '#fff', borderRadius: 7, padding: '4px 6px', cursor: 'pointer', color: T.r, display: 'inline-flex' }}><Trash2 size={13} /></button></div>
            </div>
            <div style={{ display: 'flex', gap: 16, marginTop: 10, alignItems: 'baseline' }}>
              <div style={{ fontFamily: T.disp, fontWeight: 800, fontSize: 22, color: T.od }}>{fmt(Number(c.total_m2))} <span style={{ fontSize: 12, color: T.ts, fontWeight: 600 }}>m²</span></div>
              <div style={{ fontSize: 11.5, color: T.ts }}>{Number(c.total_piezas)} piezas · ext {fmt(Number(c.total_ext))} · int {fmt(Number(c.total_int))}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ---------------- Editor de una cubicación ---------------- */
function Editor({ id, ots, email, movil, onVolver }) {
  const [cab, setCab] = useState(null)
  const [marcas, setMarcas] = useState([])
  const [sel, setSel] = useState(null) // índice de marca abierta (celular)
  const [msg, setMsg] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [sucio, setSucio] = useState(false)
  const [urls, setUrls] = useState({})
  const [ampliada, setAmpliada] = useState(null)
  const [buscarOT, setBuscarOT] = useState('')
  const [calc, setCalc] = useState(0)
  useEffect(() => { api.cargar(id).then(({ cab, marcas }) => { setCab(cab); setMarcas(marcas.map(m => ({ ...m, cantidad: String(m.cantidad), ext: m.ext && m.ext.length ? m.ext : marcaVacia().ext, int: m.int && m.int.length ? m.int : marcaVacia().int }))) }).catch(e => setMsg('ERROR: ' + api.errorLegible(e))) }, [id])
  // URLs firmadas de las fotos (una vez por ruta)
  useEffect(() => {
    const rutas = marcas.flatMap(m => (m.fotos || []).map(f => f.path)).filter(p => p && !urls[p])
    if (!rutas.length) return
    Promise.all(rutas.map(p => api.urlFoto(p).then(u => [p, u]).catch(() => [p, null]))).then(pares => setUrls(u => ({ ...u, ...Object.fromEntries(pares) })))
  }, [marcas]) // eslint-disable-line react-hooks/exhaustive-deps
  // Autoguardado 2 s después del último cambio (y al pulsar Guardar/Calcular).
  const guardar = useCallback(async (silencioso) => {
    if (!cab) return
    setGuardando(true)
    try {
      await api.guardarCabecera(cab.id, { fecha: cab.fecha, cliente: cab.cliente || null, gd: cab.gd || null, ot_numero: cab.ot_numero || null, ot_area: cab.ot_area || null, cubico: cab.cubico || null, nota: cab.nota || null, estado: cab.estado })
      const ids = await api.guardarMarcas(cab.id, marcas)
      setMarcas(ms => ms.map((m, i) => (m.id ? m : { ...m, id: ids[i] })))
      setSucio(false); if (!silencioso) { setMsg('Guardado'); setTimeout(() => setMsg(''), 2000) }
    } catch (e) { setMsg('ERROR: ' + api.errorLegible(e)) } finally { setGuardando(false) }
  }, [cab, marcas])
  useEffect(() => { if (!sucio) return; const t = setTimeout(() => guardar(true), 2000); return () => clearTimeout(t) }, [sucio, cab, marcas, guardar])
  const setC = (k, v) => { setCab(c => ({ ...c, [k]: v })); setSucio(true) }
  const setM = (i, fn) => { setMarcas(ms => ms.map((m, j) => (j === i ? fn(m) : m))); setSucio(true) }
  const agregarMarca = () => { setMarcas(ms => [...ms, marcaVacia('')]); setSucio(true); if (movil) setSel(marcas.length) }
  const duplicarMarca = i => { setMarcas(ms => { const c = JSON.parse(JSON.stringify(ms[i])); delete c.id; c.fotos = []; c.nombre = (c.nombre || '') + ' (copia)'; return [...ms.slice(0, i + 1), c, ...ms.slice(i + 1)] }); setSucio(true) }
  const quitarMarca = i => { if (!window.confirm('¿Quitar la marca «' + (marcas[i].nombre || 'sin nombre') + '» con sus medidas y fotos?')) return; setMarcas(ms => ms.filter((_, j) => j !== i)); setSucio(true); setSel(null) }
  const elegirOT = o => { setCab(c => ({ ...c, ot_numero: o ? String(o.numero) : null, ot_area: o?.area || null, cliente: c.cliente || o?.cliente || null })); setSucio(true); setBuscarOT('') }
  const foto = async (i, file) => {
    if (!file) return
    setMsg('Subiendo foto…')
    try { const f = await api.subirFoto(cab.id, file); setM(i, m => ({ ...m, fotos: [...(m.fotos || []), f] })); setMsg('') } catch (e) { setMsg('ERROR: ' + api.errorLegible(e)) }
  }
  const quitarFoto = (i, path) => { if (!window.confirm('¿Quitar esta foto?')) return; api.quitarFoto(path); setM(i, m => ({ ...m, fotos: (m.fotos || []).filter(f => f.path !== path) })) }
  const tot = useMemo(() => totalesCubicacion(marcas), [marcas, calc])
  const ot = cab?.ot_numero ? ots.find(o => String(o.numero) === String(cab.ot_numero)) : null
  const otsFiltradas = buscarOT.trim() ? ots.filter(o => otTexto(o).toLowerCase().includes(buscarOT.trim().toLowerCase())).slice(0, 12) : []
  const imprimir = () => imprimirCubicacion(cab, marcas, tot, ot)
  const excel = () => excelCubicacion(cab, marcas, tot, ot)
  const eliminarCub = async () => {
    if (!window.confirm('¿Eliminar la cubicación ' + cab.numero + ' con sus ' + marcas.length + ' marca(s) y fotos? Esta acción no se puede deshacer.')) return
    try { await api.eliminarCompleta(cab.id); onVolver() } catch (e) { setMsg('ERROR: ' + api.errorLegible(e)) }
  }
  if (!cab) return <div style={{ padding: 28, color: T.tf }}>{msg || 'Abriendo cubicación…'}</div>

  const cabecera = (
    <Card style={{ marginBottom: 14 }} title={<span>Datos de la cubicación <span style={{ color: T.od }}>{cab.numero}</span></span>} right={<>{guardando ? <Pill tono="gris">guardando…</Pill> : sucio ? <Pill tono="naranja">sin guardar</Pill> : <Pill tono="verde">guardada</Pill>}{cab.estado === 'cerrada' && <Pill tono="azul">cerrada</Pill>}</>}>
      <div style={{ display: 'grid', gridTemplateColumns: movil ? '1fr 1fr' : '130px 1.3fr 1fr 1.4fr 1fr', gap: 10, alignItems: 'end' }}>
        <div><Lbl>Fecha</Lbl><input type="date" value={cab.fecha || ''} onChange={e => setC('fecha', e.target.value)} style={inp} /></div>
        <div><Lbl>Cliente</Lbl><input value={cab.cliente || ''} onChange={e => setC('cliente', e.target.value)} style={inp} placeholder="Cliente" /></div>
        <div><Lbl>GD (guía de despacho)</Lbl><input value={cab.gd || ''} onChange={e => setC('gd', e.target.value)} style={inp} placeholder="77741 · 77742" /></div>
        <div style={{ position: 'relative', gridColumn: movil ? '1 / -1' : 'auto' }}><Lbl>OT</Lbl>
          {cab.ot_numero ? <div style={{ ...inp, display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderColor: T.o, background: T.os }}><b style={{ fontSize: 12.5 }}>{ot ? otTexto(ot) : 'OT ' + cab.ot_numero}</b><button onClick={() => elegirOT(null)} title="Quitar OT" style={{ border: 0, background: 'none', cursor: 'pointer', color: T.ts }}><X size={13} /></button></div>
            : <input value={buscarOT} onChange={e => setBuscarOT(e.target.value)} style={inp} placeholder="Escribe el número o el cliente de la OT" />}
          {otsFiltradas.length > 0 && <div style={{ position: 'absolute', zIndex: 20, left: 0, right: 0, top: '100%', background: '#fff', border: '1px solid ' + T.line, borderRadius: 8, boxShadow: '0 12px 30px -10px rgba(16,19,21,.3)', maxHeight: 260, overflow: 'auto' }}>{otsFiltradas.map(o => <div key={o.id || o.numero} onClick={() => elegirOT(o)} style={{ padding: '8px 10px', fontSize: 12.5, cursor: 'pointer', borderBottom: '1px solid #EEF1F4' }}>{otTexto(o)}</div>)}</div>}
        </div>
        <div><Lbl>Cubicó</Lbl><input value={cab.cubico || ''} onChange={e => setC('cubico', e.target.value)} style={inp} /></div>
      </div>
      <div style={{ fontSize: 11.5, color: T.tf, marginTop: 8 }}>{cab.ot_numero ? 'Esta cubicación aparece en la ficha de la OT ' + cab.ot_numero + ' (Órdenes de Trabajo → la OT → «Cubicaciones»).' : 'Al elegir la OT, la cubicación se engancha a su ficha y propone el cliente.'}</div>
    </Card>
  )
  const resumen = (
    <Card title="Resumen de la cubicación" right={cab.ot_numero ? 'se muestra en la ficha de la OT ' + cab.ot_numero : 'sin OT asociada'}>
      <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, fontVariantNumeric: 'tabular-nums' }}>
        <thead><tr>{['Marca', 'Fotos', 'Piezas', 'Ext por pieza', 'Int por pieza', 'Ext total', 'Int total', 'Total m²'].map((h, i) => <th key={h} style={{ fontFamily: T.disp, fontSize: 10.5, letterSpacing: '.06em', textTransform: 'uppercase', color: T.tf, textAlign: i ? 'right' : 'left', padding: '6px 8px', borderBottom: '1px solid ' + T.line }}>{h}</th>)}</tr></thead>
        <tbody>{marcas.map((m, i) => { const r = totalesMarca(m); const td = { padding: '6px 8px', borderBottom: '1px solid #EEF1F4', textAlign: 'right' }; return <tr key={i}><td style={{ ...td, textAlign: 'left' }}><b>{m.nombre || 'Marca ' + (i + 1)}</b></td><td style={td}>{(m.fotos || []).length}</td><td style={td}>{r.piezas}</td><td style={td}>{fmt(r.extPieza)}</td><td style={td}>{fmt(r.intPieza)}</td><td style={td}>{fmt(r.extTotal)}</td><td style={td}>{fmt(r.intTotal)}</td><td style={{ ...td, fontWeight: 700 }}>{fmt(r.total)}</td></tr> })}
          <tr style={{ background: T.os }}><td style={{ padding: '8px', fontWeight: 800 }}>TOTAL</td><td></td><td style={{ padding: 8, textAlign: 'right', fontWeight: 700 }}>{tot.piezas}</td><td></td><td></td><td style={{ padding: 8, textAlign: 'right', fontWeight: 700 }}>{fmt(tot.ext)}</td><td style={{ padding: 8, textAlign: 'right', fontWeight: 700 }}>{fmt(tot.int)}</td><td style={{ padding: 8, textAlign: 'right', fontWeight: 800, fontSize: 16, color: T.od }}>{fmt(tot.total)}</td></tr></tbody></table></div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <Btn onClick={eliminarCub} style={{ color: T.r, marginRight: 'auto' }}><Trash2 size={13} /> Eliminar cubicación</Btn>
        <Btn onClick={excel}><FileSpreadsheet size={13} /> Excel</Btn><Btn onClick={imprimir}><Printer size={13} /> PDF de la cubicación</Btn>
        {cab.estado === 'cerrada' ? <Btn onClick={() => setC('estado', 'borrador')}>Reabrir</Btn> : <Btn tipo="p" onClick={async () => { setC('estado', 'cerrada'); await new Promise(r => setTimeout(r, 0)); guardar() }}><Save size={13} /> Guardar y cerrar</Btn>}
      </div>
    </Card>
  )

  // ---------- Celular: lista de marcas → una marca por pantalla ----------
  if (movil) {
    if (sel != null && marcas[sel]) {
      const m = marcas[sel], r = totalesMarca(m)
      return (
        <div style={{ padding: '12px 12px 90px', color: T.t }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}><button onClick={() => setSel(null)} style={{ border: 0, background: 'none', color: T.ts, fontSize: 13, display: 'inline-flex', gap: 4, alignItems: 'center', cursor: 'pointer' }}><ArrowLeft size={14} /> Marcas de {cab.numero} ({sel + 1}/{marcas.length})</button><Btn tipo="p" onClick={() => guardar()} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</Btn></div>
          {msg && <Aviso msg={msg} />}
          <Lbl>Nombre de la marca</Lbl><input value={m.nombre} onChange={e => setM(sel, x => ({ ...x, nombre: e.target.value }))} style={{ ...inp, fontWeight: 700, marginBottom: 10 }} placeholder="Spool 153 · Viga V2 · Marca 23" />
          <Fotos m={m} urls={urls} onFoto={f => foto(sel, f)} onQuitar={p => quitarFoto(sel, p)} onAmpliar={setAmpliada} movil />
          <Bloque titulo="Medidas exteriores" lineas={m.ext} onChange={l => setM(sel, x => ({ ...x, ext: l }))} movil />
          <Bloque titulo="Medidas interiores" lineas={m.int} onChange={l => setM(sel, x => ({ ...x, int: l }))} movil />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, alignItems: 'end', margin: '12px 0 10px' }}><div><Lbl>Cantidad de piezas</Lbl><input inputMode="decimal" value={m.cantidad} onChange={e => setM(sel, x => ({ ...x, cantidad: e.target.value }))} style={{ ...inp, fontWeight: 700, fontSize: 18 }} /></div><Btn tipo="p" style={{ justifyContent: 'center', padding: 11 }} onClick={() => { setCalc(c => c + 1); guardar() }}><Calculator size={14} /> Calcular</Btn></div>
          <Totales r={r} />
          <Btn tipo="g" style={{ width: '100%', justifyContent: 'center', padding: 12, marginTop: 14 }} onClick={agregarMarca}><Plus size={14} /> Agregar otra marca</Btn>
          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}><Btn tipo="s" onClick={() => duplicarMarca(sel)}><Copy size={12} /> Duplicar</Btn><Btn tipo="s" onClick={() => setSel(null)}>Ver todas las marcas</Btn><Btn tipo="s rojo" style={{ color: T.r }} onClick={() => quitarMarca(sel)}><Trash2 size={12} /> Quitar marca</Btn></div>
          {ampliada && <Ampliada url={ampliada} onCerrar={() => setAmpliada(null)} />}
        </div>
      )
    }
    return (
      <div style={{ padding: '12px 12px 40px', color: T.t }}>
        <button onClick={onVolver} style={{ border: 0, background: 'none', color: T.ts, fontSize: 13, display: 'inline-flex', gap: 4, alignItems: 'center', cursor: 'pointer', marginBottom: 8 }}><ArrowLeft size={14} /> Cubicaciones</button>
        {msg && <Aviso msg={msg} />}
        {cabecera}
        <Lbl>Marcas</Lbl>
        {marcas.map((m, i) => { const r = totalesMarca(m); return <div key={i} onClick={() => setSel(i)} style={{ background: '#fff', border: '1px solid ' + T.line, borderRadius: 10, padding: '10px 12px', marginBottom: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }}><div><b>{m.nombre || 'Marca ' + (i + 1)}</b><div style={{ fontSize: 11.5, color: T.ts }}>{r.piezas} piezas · {(m.fotos || []).length ? (m.fotos || []).length + ' fotos' : 'sin foto'} · ext {fmt(r.extTotal)} · int {fmt(r.intTotal)}</div></div><ChevronRight size={16} color={T.tf} /></div> })}
        {marcas.length === 0 && <div style={{ fontSize: 12.5, color: T.ts, margin: '4px 0 10px' }}>Todavía no hay marcas. Pulsa «Agregar marca»: le pones nombre, foto y medidas.</div>}
        <div style={{ position: 'sticky', bottom: 8, zIndex: 5, margin: '6px 0 12px' }}><Btn tipo="g" style={{ width: '100%', justifyContent: 'center', padding: 13, fontSize: 15, boxShadow: '0 8px 24px -8px rgba(16,19,21,.45)' }} onClick={agregarMarca}><Plus size={16} /> Agregar marca</Btn></div>
        <div style={{ background: T.os, borderRadius: 8, padding: '10px 12px', marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}><div><Lbl style={{ marginBottom: 0 }}>Total cubicación</Lbl><div style={{ fontFamily: T.disp, fontWeight: 800, fontSize: 22, color: T.od }}>{fmt(tot.total)} m²</div><div style={{ fontSize: 11, color: T.ts }}>ext {fmt(tot.ext)} · int {fmt(tot.int)} · {tot.piezas} piezas</div></div><Btn tipo="p" onClick={() => guardar()} disabled={guardando}><Save size={13} /> Guardar</Btn></div>
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}><Btn onClick={imprimir}><Printer size={13} /> PDF</Btn><Btn onClick={excel}><FileSpreadsheet size={13} /> Excel</Btn><Btn onClick={eliminarCub} style={{ color: T.r, marginLeft: 'auto' }}><Trash2 size={13} /> Eliminar</Btn></div>
      </div>
    )
  }

  // ---------- Computador: planilla ----------
  return (
    <div style={{ padding: '18px 22px 40px', color: T.t }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 10, flexWrap: 'wrap' }}>
        <button onClick={onVolver} style={{ border: 0, background: 'none', color: T.ts, fontSize: 13, display: 'inline-flex', gap: 4, alignItems: 'center', cursor: 'pointer' }}><ArrowLeft size={14} /> Todas las cubicaciones</button>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>{msg && <Aviso msg={msg} inline />}<Btn onClick={excel}><FileSpreadsheet size={13} /> Excel</Btn><Btn onClick={imprimir}><Printer size={13} /> PDF</Btn><Btn tipo="p" onClick={() => guardar()} disabled={guardando}><Save size={13} /> {guardando ? 'Guardando…' : 'Guardar'}</Btn></div>
      </div>
      {cabecera}
      {marcas.map((m, i) => { const r = totalesMarca(m); return (
        <Card key={i} style={{ marginBottom: 14 }} title={<span>Marca <input value={m.nombre} onChange={e => setM(i, x => ({ ...x, nombre: e.target.value }))} placeholder={'Marca ' + (i + 1)} style={{ ...inp, display: 'inline-block', width: 260, marginLeft: 8, fontWeight: 800, color: T.od, textTransform: 'none', letterSpacing: 0, fontSize: 14, padding: '4px 8px' }} /> <Pill tono="azul">{r.piezas} {r.piezas === 1 ? 'pieza' : 'piezas'}</Pill></span>} right={<><Btn tipo="s" onClick={() => duplicarMarca(i)}><Copy size={12} /> Duplicar marca</Btn><Btn tipo="s" style={{ color: T.r }} onClick={() => quitarMarca(i)}><Trash2 size={12} /> Quitar</Btn></>}>
          <div style={{ display: 'grid', gridTemplateColumns: '110px minmax(0, 1fr) 300px', gap: 16, alignItems: 'start' }}>
            <Fotos m={m} urls={urls} onFoto={f => foto(i, f)} onQuitar={p => quitarFoto(i, p)} onAmpliar={setAmpliada} />
            <div>
              <Bloque titulo="Medidas exteriores (Ext)" lineas={m.ext} onChange={l => setM(i, x => ({ ...x, ext: l }))} pieza={r.extPieza} total={r.extTotal} piezas={r.piezas} />
              <Bloque titulo="Medidas interiores (Int)" lineas={m.int} onChange={l => setM(i, x => ({ ...x, int: l }))} pieza={r.intPieza} total={r.intTotal} piezas={r.piezas} />
            </div>
            <div style={{ background: T.fog, borderRadius: 8, padding: 12 }}>
              <Lbl>Cantidad de piezas de esta marca</Lbl><input inputMode="decimal" value={m.cantidad} onChange={e => setM(i, x => ({ ...x, cantidad: e.target.value }))} style={{ ...inp, width: 100, fontWeight: 700, fontSize: 16 }} />
              <Totales r={r} />
              <Btn tipo="p" style={{ width: '100%', justifyContent: 'center', marginTop: 10 }} onClick={() => { setCalc(c => c + 1); guardar() }}><Calculator size={14} /> Calcular</Btn>
            </div>
          </div>
        </Card>) })}
      <div style={{ display: 'flex', gap: 10, marginBottom: 14 }}><Btn tipo="g" onClick={agregarMarca}><Plus size={14} /> Agregar marca</Btn>{marcas.length > 0 && <Btn onClick={() => duplicarMarca(marcas.length - 1)}><Copy size={13} /> Duplicar última marca</Btn>}</div>
      {resumen}
      {ampliada && <Ampliada url={ampliada} onCerrar={() => setAmpliada(null)} />}
    </div>
  )
}

const Aviso = ({ msg, inline }) => <div style={{ background: msg.startsWith('ERROR') ? T.rs : T.gs, color: msg.startsWith('ERROR') ? T.r : T.g, padding: inline ? '5px 10px' : '8px 12px', borderRadius: 8, fontSize: 12, marginBottom: inline ? 0 : 10 }}>{msg}</div>

function Totales({ r }) {
  const hayInt = r.intPieza > 0 || Number.isNaN(r.intPieza)
  const K = ({ l, v, acento }) => <div><Lbl style={{ marginBottom: 1 }}>{l}</Lbl><div style={{ fontFamily: T.disp, fontWeight: 800, fontSize: 19, color: acento ? T.od : T.t, fontVariantNumeric: 'tabular-nums' }}>{fmt(v)} <span style={{ fontSize: 11, fontWeight: 600, color: T.ts }}>m²</span></div></div>
  return <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10, background: T.fog, borderRadius: 8, padding: '8px 10px' }}>
    <K l="Ext por pieza" v={r.extPieza} />{hayInt ? <K l="Int por pieza" v={r.intPieza} /> : <K l="Por pieza" v={r.totalPieza} />}
    <K l={'Ext total ×' + r.piezas} v={r.extTotal} acento />{hayInt ? <K l={'Int total ×' + r.piezas} v={r.intTotal} acento /> : <K l={'Total ×' + r.piezas} v={r.total} acento />}
  </div>
}

// Bloque de líneas: mínimo 4 líneas y 4 casillas; «+ casilla» agrega una a esa línea, «+ línea» agrega otra línea.
function Bloque({ titulo, lineas, onChange, pieza, total, piezas, movil }) {
  const setL = (i, fn) => onChange(lineas.map((l, j) => (j === i ? fn(l) : l)))
  const quitarLinea = i => onChange(lineas.length > MIN_LINEAS ? lineas.filter((_, j) => j !== i) : lineas.map((l, j) => (j === i ? lineaVacia() : l)))
  const anchoCas = movil ? 44 : 64
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', margin: '4px 0 4px', gap: 8, flexWrap: 'wrap' }}>
        <Lbl style={{ color: T.od, marginBottom: 0 }}>{titulo}</Lbl>
        {pieza != null && <span style={{ fontSize: 11.5, color: T.ts }}>por pieza <b style={{ color: T.t }}>{fmt(pieza)}</b> · total ×{piezas} <b style={{ color: T.od }}>{fmt(total)}</b></span>}
      </div>
      {!movil && <div style={{ display: 'grid', gridTemplateColumns: '22px 1fr 60px 80px', gap: 8, fontFamily: T.disp, fontSize: 10, letterSpacing: '.06em', textTransform: 'uppercase', color: T.tf, padding: '0 0 3px', borderBottom: '1px solid ' + T.line }}><span>#</span><span>Medidas (m) · mínimo 4 casillas · «pi» vale 3,1416</span><span style={{ textAlign: 'center' }}>× veces</span><span style={{ textAlign: 'right' }}>m² línea</span></div>}
      {lineas.map((l, i) => { const t = totalLinea(l); return (
        <div key={i} style={{ display: 'grid', gridTemplateColumns: movil ? '1fr 40px 62px' : '22px 1fr 60px 80px', gap: movil ? 3 : 8, alignItems: 'center', padding: '4px 0', borderBottom: '1px solid #EEF1F4' }}>
          {!movil && <span style={{ fontSize: 12, color: T.ts }}>{i + 1}</span>}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, alignItems: 'center' }}>
            {l.casillas.map((c, k) => { const v = valorCasilla(c); const esPi = /pi|π/i.test(String(c)); const mala = Number.isNaN(v); return <React.Fragment key={k}>{k > 0 && <span style={{ color: T.tf, fontWeight: 700, fontSize: 11, padding: movil ? 0 : '0 1px' }}>×</span>}<input inputMode="decimal" value={c} onChange={e => setL(i, x => ({ ...x, casillas: x.casillas.map((cc, kk) => (kk === k ? e.target.value : cc)) }))} placeholder="—" title={esPi && !mala ? 'π = ' + Math.PI.toFixed(4) : ''} style={{ ...inp, width: anchoCas, padding: movil ? '5px 3px' : '5px 6px', fontSize: movil ? 12.5 : 13, textAlign: 'right', fontVariantNumeric: 'tabular-nums', background: mala ? T.rs : esPi ? T.bs : c ? '#fff' : T.fog, color: mala ? T.r : esPi ? T.b : T.t, fontWeight: esPi ? 700 : 500, borderColor: mala ? T.r : T.line }} /></React.Fragment> })}
            <button onClick={() => setL(i, x => ({ ...x, casillas: [...x.casillas, ''] }))} title="Agregar una casilla a esta línea" style={{ border: '1px dashed ' + T.line, background: 'none', borderRadius: 5, color: T.tf, fontSize: 11, padding: movil ? '4px 5px' : '4px 6px', cursor: 'pointer' }}>{movil ? '+' : '+ casilla'}</button>
          </div>
          <input inputMode="decimal" value={l.veces ?? '1'} onChange={e => setL(i, x => ({ ...x, veces: e.target.value }))} title="Veces que se repite esta medida en la pieza" style={{ ...inp, padding: '5px 6px', textAlign: 'center', borderColor: String(l.veces) !== '1' && l.veces ? T.o : T.line, fontWeight: String(l.veces) !== '1' && l.veces ? 700 : 500 }} />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}><b style={{ fontVariantNumeric: 'tabular-nums', color: Number.isNaN(t) ? T.r : t ? T.t : T.tf }}>{t ? fmt(t) : Number.isNaN(t) ? '¿?' : '—'}</b><button onClick={() => quitarLinea(i)} title="Vaciar o quitar la línea" style={{ border: 0, background: 'none', color: T.tf, cursor: 'pointer', padding: 2 }}><X size={12} /></button></div>
        </div>) })}
      <div style={{ marginTop: 6, display: 'flex', gap: 6 }}><Btn tipo="s" onClick={() => onChange([...lineas, lineaVacia()])}>+ agregar línea</Btn></div>
    </div>
  )
}

function Fotos({ m, urls, onFoto, onQuitar, onAmpliar, movil }) {
  const ref = useRef(null)
  const fotos = m.fotos || []
  const caja = { width: 84, height: 84, borderRadius: 8, objectFit: 'cover', border: '1px solid ' + T.line, cursor: 'pointer', display: 'block' }
  return (
    <div style={{ display: 'flex', flexDirection: movil ? 'row' : 'column', gap: 8, flexWrap: 'wrap', marginBottom: movil ? 12 : 0 }}>
      {fotos.map(f => <div key={f.path} style={{ position: 'relative' }}>{urls[f.path] ? <img src={urls[f.path]} alt={f.nombre} onClick={() => onAmpliar(urls[f.path])} style={caja} /> : <div style={{ ...caja, background: T.fog2 }} />}<button onClick={() => onQuitar(f.path)} title="Quitar foto" style={{ position: 'absolute', top: -6, right: -6, width: 20, height: 20, borderRadius: '50%', border: '1px solid ' + T.line, background: '#fff', color: T.r, cursor: 'pointer', fontSize: 11, lineHeight: '18px', padding: 0 }}>×</button></div>)}
      <button onClick={() => ref.current && ref.current.click()} style={{ width: 84, height: 84, borderRadius: 8, border: '1.5px dashed ' + T.tf, background: '#fff', color: T.ts, cursor: 'pointer', fontSize: 11, lineHeight: 1.2, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4 }}><Camera size={18} />{movil ? 'tomar foto' : 'foto'}</button>
      <input ref={ref} type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={e => { const f = e.target.files && e.target.files[0]; onFoto(f); e.target.value = '' }} />
      {!movil && <div style={{ fontSize: 11, color: T.tf, textAlign: 'center' }}>{fotos.length ? fotos.length + (fotos.length === 1 ? ' foto' : ' fotos') : 'desde el celular abre la cámara'}</div>}
    </div>
  )
}
const Ampliada = ({ url, onCerrar }) => <div onClick={onCerrar} style={{ position: 'fixed', inset: 0, background: 'rgba(16,19,21,.85)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}><img src={url} alt="" style={{ maxWidth: '96vw', maxHeight: '92vh', borderRadius: 8 }} /></div>

// PDF: se abre la hoja lista para imprimir o guardar como PDF, con el mismo orden que el cuaderno.
// Excel de UNA cubicación: hoja «Resumen» (una fila por marca) y hoja «Detalle» (una fila por línea de medidas).
function excelCubicacion(cab, marcas, tot, ot) {
  const num = x => (Number.isNaN(x) ? null : Math.round((x || 0) * 10000) / 10000)
  const cabRows = [['Cubicación', cab.numero], ['Fecha', fmtFecha(cab.fecha)], ['Cliente', cab.cliente || ''], ['GD', cab.gd || ''], ['OT', ot ? otTexto(ot) : cab.ot_numero || ''], ['Cubicó', cab.cubico || ''], ['Estado', cab.estado || ''], []]
  const resumen = marcas.map((m, i) => { const r = totalesMarca(m); return { Marca: m.nombre || 'Marca ' + (i + 1), Fotos: (m.fotos || []).length, Piezas: r.piezas, 'Ext por pieza (m²)': num(r.extPieza), 'Int por pieza (m²)': num(r.intPieza), 'Ext total (m²)': num(r.extTotal), 'Int total (m²)': num(r.intTotal), 'Total (m²)': num(r.total), Nota: m.nota || '' } })
  resumen.push({ Marca: 'TOTAL', Fotos: null, Piezas: tot.piezas, 'Ext por pieza (m²)': null, 'Int por pieza (m²)': null, 'Ext total (m²)': num(tot.ext), 'Int total (m²)': num(tot.int), 'Total (m²)': num(tot.total), Nota: '' })
  const detalle = []
  marcas.forEach((m, i) => { for (const [bloque, lineas] of [['Exterior', m.ext], ['Interior', m.int]]) (lineas || []).forEach((l, j) => { const cas = (l.casillas || []).filter(c => String(c).trim()); if (!cas.length) return; const fila = { Marca: m.nombre || 'Marca ' + (i + 1), Bloque: bloque, Línea: j + 1 }; cas.forEach((c, k) => { fila['Medida ' + (k + 1)] = c }); fila['× veces'] = l.veces ?? 1; fila['m² línea'] = num(totalLinea(l)); fila['Fórmula'] = cas.join(' × ') + (String(l.veces) !== '1' && l.veces ? ' × ' + l.veces : ''); detalle.push(fila) }) })
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet(cabRows); XLSX.utils.sheet_add_json(ws, resumen, { origin: -1 }); ws['!cols'] = [{ wch: 26 }, { wch: 10 }, { wch: 10 }, { wch: 16 }, { wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 30 }]
  XLSX.utils.book_append_sheet(wb, ws, 'Resumen')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detalle.length ? detalle : [{ Marca: 'Sin medidas' }]), 'Detalle')
  XLSX.writeFile(wb, 'Cubicacion_' + cab.numero + '_' + (cab.cliente || 'sin-cliente').replace(/[^\w-]+/g, '_') + '.xlsx')
}
// Excel de la LISTA de cubicaciones (una fila por cubicación).
function excelLista(lista) {
  const rows = lista.map(c => ({ 'N°': c.numero, Fecha: fmtFecha(c.fecha), Cliente: c.cliente || '', GD: c.gd || '', OT: c.ot_numero || '', Cubicó: c.cubico || '', Estado: c.estado || '', Piezas: Number(c.total_piezas) || 0, 'Ext (m²)': Number(c.total_ext) || 0, 'Int (m²)': Number(c.total_int) || 0, 'Total (m²)': Number(c.total_m2) || 0 }))
  const wb = XLSX.utils.book_new(); const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ 'N°': 'Sin cubicaciones' }]); ws['!cols'] = [{ wch: 10 }, { wch: 12 }, { wch: 24 }, { wch: 14 }, { wch: 8 }, { wch: 14 }, { wch: 10 }, { wch: 8 }, { wch: 10 }, { wch: 10 }, { wch: 10 }]
  XLSX.utils.book_append_sheet(wb, ws, 'Cubicaciones'); XLSX.writeFile(wb, 'Cubicaciones_' + hoyISO() + '.xlsx')
}
function imprimirCubicacion(cab, marcas, tot, ot) {
  const esc = s => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
  const bloque = (tit, lineas) => { const ls = (lineas || []).filter(l => (l.casillas || []).some(c => String(c).trim())); if (!ls.length) return ''; return `<div class="bt">${tit}</div>` + ls.map(l => `<div class="ln"><span>${esc(l.casillas.filter(c => String(c).trim()).join(' × '))}${String(l.veces) !== '1' && l.veces ? ' <i>×' + esc(l.veces) + '</i>' : ''}</span><b>${fmt(totalLinea(l))}</b></div>`).join('') }
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(cab.numero)} · Cubicación</title><style>body{font:12px/1.4 Inter,Arial,sans-serif;color:#191C20;margin:24px}h1{font-size:18px;margin:0}.cab{display:flex;justify-content:space-between;border-bottom:3px solid #F77716;padding-bottom:8px;margin-bottom:12px}.g{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-bottom:14px}.g b{display:block;font-size:13px}.l{font-size:9.5px;letter-spacing:.08em;text-transform:uppercase;color:#9AA3AD}.m{border:1px solid #DFE4EA;border-radius:8px;padding:10px 12px;margin-bottom:10px;page-break-inside:avoid}.m h2{font-size:14px;margin:0 0 6px;color:#D9600A}.bt{font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:#5A636E;margin-top:6px}.ln{display:flex;justify-content:space-between;border-bottom:1px dotted #DFE4EA;padding:2px 0}.ln i{color:#9AA3AD;font-style:normal}.tt{display:flex;gap:18px;margin-top:8px;font-size:12px}.tt b{font-size:14px}.tot{display:flex;justify-content:space-between;border-top:2px solid #191C20;padding-top:8px;margin-top:10px;font-size:14px}.tot b{font-size:20px;color:#D9600A}table{width:100%;border-collapse:collapse;font-size:11.5px}th{text-align:right;font-size:9.5px;letter-spacing:.06em;text-transform:uppercase;color:#9AA3AD;border-bottom:1px solid #DFE4EA;padding:4px}th:first-child,td:first-child{text-align:left}td{text-align:right;padding:4px;border-bottom:1px solid #EEF1F4}@media print{button{display:none}}</style></head><body>
<div class="cab"><div><div class="l">SEREIN GROUP · CUBICACIÓN</div><h1>${esc(cab.numero)} · ${esc(cab.cliente || '')}</h1></div><div style="text-align:right"><div class="l">Fecha</div><b>${fmtFecha(cab.fecha)}</b></div></div>
<div class="g"><div><div class="l">Cliente</div><b>${esc(cab.cliente || '—')}</b></div><div><div class="l">GD</div><b>${esc(cab.gd || '—')}</b></div><div><div class="l">OT</div><b>${esc(ot ? otTexto(ot) : cab.ot_numero || '—')}</b></div><div><div class="l">Cubicó</div><b>${esc(cab.cubico || '—')}</b></div><div><div class="l">Marcas · piezas</div><b>${marcas.length} · ${tot.piezas}</b></div></div>
${marcas.map((m, i) => { const r = totalesMarca(m); return `<div class="m"><h2>${esc(m.nombre || 'Marca ' + (i + 1))} <span style="font-size:11px;color:#5A636E;font-weight:400">· ${r.piezas} ${r.piezas === 1 ? 'pieza' : 'piezas'} · ${(m.fotos || []).length} foto(s)</span></h2>${bloque('Exterior', m.ext)}${bloque('Interior', m.int)}<div class="tt"><span>Ext por pieza <b>${fmt(r.extPieza)}</b></span><span>Int por pieza <b>${fmt(r.intPieza)}</b></span><span>Ext total <b>${fmt(r.extTotal)}</b></span><span>Int total <b>${fmt(r.intTotal)}</b></span><span>Total <b style="color:#D9600A">${fmt(r.total)} m²</b></span></div></div>` }).join('')}
<table><thead><tr><th>Marca</th><th>Piezas</th><th>Ext/pieza</th><th>Int/pieza</th><th>Ext total</th><th>Int total</th><th>Total m²</th></tr></thead><tbody>${marcas.map((m, i) => { const r = totalesMarca(m); return `<tr><td>${esc(m.nombre || 'Marca ' + (i + 1))}</td><td>${r.piezas}</td><td>${fmt(r.extPieza)}</td><td>${fmt(r.intPieza)}</td><td>${fmt(r.extTotal)}</td><td>${fmt(r.intTotal)}</td><td><b>${fmt(r.total)}</b></td></tr>` }).join('')}</tbody></table>
<div class="tot"><span>TOTAL CUBICACIÓN · ext ${fmt(tot.ext)} · int ${fmt(tot.int)} · ${tot.piezas} piezas</span><b>${fmt(tot.total)} m²</b></div>
<p style="margin-top:14px;text-align:center"><button onclick="window.print()" style="padding:8px 16px;border:1px solid #DFE4EA;border-radius:6px;background:#F77716;color:#fff;font-weight:700;cursor:pointer">Imprimir o guardar como PDF</button></p></body></html>`
  const w = window.open('', '_blank'); if (!w) { alert('El navegador bloqueó la ventana del PDF. Permite ventanas emergentes para app.sereinspa.com.'); return }
  w.document.open(); w.document.write(html); w.document.close()
}

// Bloque para la ficha de la OT: cubicaciones de esa OT con sus totales.
export function CubicacionesDeOT({ otNumero, onAbrir }) {
  const [filas, setFilas] = useState(null)
  useEffect(() => { let vivo = true; api.listarDeOT(otNumero).then(f => vivo && setFilas(f)).catch(() => vivo && setFilas([])); return () => { vivo = false } }, [otNumero])
  if (!filas) return null
  const tot = filas.reduce((a, c) => ({ m2: a.m2 + Number(c.total_m2 || 0), ext: a.ext + Number(c.total_ext || 0), int: a.int + Number(c.total_int || 0), piezas: a.piezas + Number(c.total_piezas || 0) }), { m2: 0, ext: 0, int: 0, piezas: 0 })
  return (
    <div style={{ marginTop: 14, borderTop: '1px dashed #DFE4EA', paddingTop: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ fontFamily: T.disp, fontWeight: 700, fontSize: 12.5, letterSpacing: '.06em', textTransform: 'uppercase' }}>Cubicaciones {filas.length > 0 && <span style={{ color: T.od }}>· {fmt(tot.m2)} m²</span>}</div>
        <Btn tipo="s" onClick={() => onAbrir && onAbrir(otNumero)}><Plus size={12} /> Nueva cubicación de esta OT</Btn>
      </div>
      {filas.length === 0 ? <div style={{ fontSize: 12, color: T.tf, marginTop: 4 }}>Sin cubicaciones. Se crean en el módulo Cubicaciones eligiendo esta OT.</div> : (
        <div style={{ marginTop: 6 }}>{filas.map(c => <div key={c.id} onClick={() => onAbrir && onAbrir(otNumero, c.id)} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '5px 0', borderBottom: '1px solid #EEF1F4', fontSize: 12.5, cursor: 'pointer' }}><span><b style={{ color: T.od }}>{c.numero}</b> · {fmtFecha(c.fecha)}{c.gd ? ' · GD ' + c.gd : ''}{c.cubico ? ' · ' + c.cubico : ''} {c.estado === 'cerrada' ? <Pill tono="verde">cerrada</Pill> : <Pill tono="naranja">borrador</Pill>}</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>{Number(c.total_piezas)} pzas · ext {fmt(Number(c.total_ext))} · int {fmt(Number(c.total_int))} · <b>{fmt(Number(c.total_m2))} m²</b></span></div>)}
          <div style={{ fontSize: 11.5, color: T.ts, marginTop: 4 }}>Total de la OT: {tot.piezas} piezas · ext {fmt(tot.ext)} m² · int {fmt(tot.int)} m² · <b style={{ color: T.t }}>{fmt(tot.m2)} m²</b></div></div>)}
    </div>
  )
}
