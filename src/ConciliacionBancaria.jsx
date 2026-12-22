// Conciliación bancaria (2026-12-11, maqueta 1): bandeja de movimientos a la
// izquierda y panel de sugerencias a la derecha. Cruza cada cargo con facturas
// de compra y cada abono con facturas de venta; al conciliar, marca las facturas
// pagadas (o abonadas en parte) en los libros y deja el movimiento con candado.
import { useEffect, useMemo, useState } from 'react'
import { esNotaCreditoLibro } from './notasCredito.js'
import { supabase } from './supabase.js'
import { pullState, pushState } from './sync.js'
import { SEREIN } from './theme-serein.js'
import { ocDeFactura } from './OrdenesCompraModule.jsx'
import { sugerir, parTraspaso, repartirPago, sumaAbonos, saldoDoc, estadoMovimiento, resumen, rutN } from './conciliacion.js'

const C = { navy: SEREIN.ink, orange: SEREIN.orange, border: SEREIN.line, text: SEREIN.text, green: SEREIN.green, red: SEREIN.red, mut: SEREIN.textFaint }
const clp = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-CL')
const fmtF = v => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : (v || '-') }
const BANCO_COLOR = { 'Banco de Chile': '#2A5FB0', Santander: '#C5453D', BCI: '#E7A200', BancoEstado: '#D9600A', Scotiabank: '#C5453D', Itaú: '#E7A200', Security: '#7A3E9D' }
const pill = (bg, fg) => ({ display: 'inline-block', background: bg, color: fg, fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 10, whiteSpace: 'nowrap' })
const PILL = { conciliado: pill('#E6F5EA', '#1B9E5D'), traspaso: pill('#E8F0FB', '#2A5FB0'), sin_documento: pill('#EEF1F4', '#6B6F75'), sugerido: pill('#FDF1E8', '#D9600A'), parcial: pill('#FDF1E8', '#D9600A'), sin_calce: pill('#FDECEA', '#C5453D') }
const btn = (bg, fg = '#fff', extra = {}) => ({ background: bg, color: fg, border: bg === '#fff' ? '1px solid ' + C.border : 'none', padding: '7px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 12.5, fontWeight: 600, ...extra })
const seg = (on) => ({ padding: '5px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer', border: 'none', background: on ? C.navy : '#fff', color: on ? '#fff' : C.text })

const Banco = ({ nombre }) => <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 10, border: '1px solid ' + C.border, background: '#fff', whiteSpace: 'nowrap' }}><i style={{ width: 8, height: 8, borderRadius: 4, background: BANCO_COLOR[nombre] || '#6B6F75' }} />{String(nombre || '').replace('Banco de ', '')}</span>

const docCompra = r => ({ id: r.id, tipo: 'compra', folio: String(r.document_number || ''), rut: r.provider_rut || '', nombre: r.provider_name || '', fecha: r.emission_date || '', total: Math.round(Number(r.document_total) || 0), abonado: Math.round(Number(r.abonado) || 0), estado: r.estado_pago || 'Pendiente', factoring: r.estado_pago === 'Factoring', ot: r.ot_id || '', cc: r.cc_ot || '', reparto: r.reparto, nc: esNotaCreditoLibro(r), _r: r })
const docVenta = r => ({ id: r.id, tipo: 'venta', folio: String(r.document_number || ''), rut: r.client_rut || '', nombre: r.client_name || '', fecha: r.emission_date || '', total: Math.round(Number(r.total) || 0), abonado: Math.round(Number(r.abonado) || 0), estado: r.estado_pago || 'Pendiente', factoring: r.estado_pago === 'Factoring', ot: r.ot_id || '', vence: r.vencimiento || '', nc: esNotaCreditoLibro(r), _r: r })

export default function ConciliacionBancaria({ movimientos = [], setMovimientos = () => {}, pp = null, proyectos = null, setProyectos = null, usuarioEmail = '' }) {
  const [compras, setCompras] = useState([])
  const [ventas, setVentas] = useState([])
  const [cargando, setCargando] = useState(true)
  const [err, setErr] = useState('')
  const [banco, setBanco] = useState('')
  const [mes, setMes] = useState('')
  const [vista, setVista] = useState('pendientes')   // pendientes | conciliados | todos
  const [tipoF, setTipoF] = useState('')
  const [q, setQ] = useState('')
  const [selId, setSelId] = useState(null)
  const [marcadas, setMarcadas] = useState([])        // ids de documentos marcados en el panel
  const [modo, setModo] = useState('completa')         // completa | repartir
  const [abonosManual, setAbonosManual] = useState({}) // {docId: monto} cuando se reparte a mano
  const [buscar, setBuscar] = useState('')
  const [msg, setMsg] = useState('')

  const cargarDocs = async () => {
    setCargando(true); setErr('')
    const [c, v] = await Promise.all([
      supabase.from('libro_compras').select('id,emission_date,document_type,document_number,provider_name,provider_rut,neto,iva,document_total,estado_pago,abonado,fecha_pago,banco_pago,ot_id,cc_ot,reparto,oculto'),
      supabase.from('libro_ventas').select('id,emission_date,document_type,document_number,client_name,client_rut,neto,iva,total,estado_pago,abonado,fecha_pago,banco_pago,ot_id,vencimiento,factoring_id,oculto'),
    ])
    if (c.error || v.error) setErr('No se pudieron leer los libros: ' + ((c.error || v.error).message || '') + '. Si dice que falta la columna «abonado», hay que correr la migración 2026-12-11-conciliacion-bancaria.sql.')
    setCompras((c.data || []).filter(r => !r.oculto).map(docCompra).filter(d => !d.nc))
    setVentas((v.data || []).filter(r => !r.oculto).map(docVenta).filter(d => !d.nc))
    setCargando(false)
  }
  useEffect(() => { cargarDocs() }, [])

  const documentos = useMemo(() => [...compras, ...ventas], [compras, ventas])
  const docPorId = (tipo, id) => documentos.find(d => d.tipo === tipo && String(d.id) === String(id))
  const sugCache = useMemo(() => { const m = new Map(); return mov => { if (!m.has(mov.id)) m.set(mov.id, mov.conciliacion && mov.conciliacion.tipo ? null : sugerir(mov, documentos)); return m.get(mov.id) } }, [documentos, movimientos])

  const visibles = useMemo(() => movimientos.filter(m => !m.oculto), [movimientos])
  const bancos = useMemo(() => [...new Set(visibles.map(m => m.banco).filter(Boolean))], [visibles])
  const meses = useMemo(() => [...new Set(visibles.map(m => (m.fecha || '').slice(0, 7)).filter(Boolean))].sort().reverse(), [visibles])
  const base = useMemo(() => visibles.filter(m => (!banco || m.banco === banco) && (!mes || (m.fecha || '').slice(0, 7) === mes)), [visibles, banco, mes])
  const filtradas = useMemo(() => base.filter(m => {
    const e = estadoMovimiento(m, sugCache(m))
    const cerrado = e === 'conciliado' || e === 'traspaso' || e === 'sin_documento'
    if (vista === 'pendientes' && cerrado) return false
    if (vista === 'conciliados' && !cerrado) return false
    if (tipoF && m.tipo_movimiento !== tipoF) return false
    if (q) { const t = ((m.descripcion || '') + ' ' + (m.glosa || '') + ' ' + (m.monto || '')).toLowerCase(); if (!t.includes(q.toLowerCase())) return false }
    return true
  }).sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '')), [base, vista, tipoF, q, sugCache])
  const res = useMemo(() => resumen(base, sugCache), [base, sugCache])

  const sel = visibles.find(m => m.id === selId) || null
  const sug = sel ? sugCache(sel) : null
  const par = sel && !(sel.conciliacion && sel.conciliacion.tipo) ? parTraspaso(sel, visibles) : null
  // al cambiar de movimiento, precargar las sugeridas
  useEffect(() => { setMarcadas(sug && sug.docs ? sug.docs.map(d => d.tipo + ':' + d.id) : []); setModo('completa'); setAbonosManual({}); setBuscar(''); setMsg('') }, [selId])

  const tipoDoc = sel ? (sel.tipo_movimiento === 'Abono' ? 'venta' : 'compra') : 'compra'
  const candidatas = useMemo(() => {
    if (!sel) return []
    const lista = (sug && sug.candidatas && sug.candidatas.length ? sug.candidatas : [])
    const extra = buscar.trim() ? documentos.filter(d => d.tipo === tipoDoc && !lista.includes(d) && saldoDoc(d) > 0 && (d.folio.includes(buscar.trim()) || (d.nombre || '').toLowerCase().includes(buscar.trim().toLowerCase()) || rutN(d.rut).includes(rutN(buscar)) || (() => { const oc = (d.tipo === 'compra' && pp && pp.ocs) ? ocDeFactura(pp.ocs, d._r) : null; return !!oc && String(oc.numero).toLowerCase().includes(buscar.trim().toLowerCase()) })() || String(d.oc || '').toLowerCase().includes(buscar.trim().toLowerCase()))).slice(0, 12) : []
    const marc = marcadas.map(k => { const [t, id] = k.split(':'); return docPorId(t, id) }).filter(Boolean).filter(d => !lista.includes(d) && !extra.includes(d))
    return [...marc, ...lista, ...extra]
  }, [sel, sug, buscar, documentos, marcadas])
  const elegidos = marcadas.map(k => { const [t, id] = k.split(':'); return docPorId(t, id) }).filter(Boolean)
  const abonos = useMemo(() => {
    if (!sel) return []
    const auto = repartirPago(sel.monto, elegidos, modo)
    return modo === 'repartir' ? auto.map(a => (abonosManual[a.id] != null ? { id: a.id, monto: Math.max(0, Math.min(saldoDoc(docPorId(tipoDoc, a.id)), Math.round(Number(abonosManual[a.id]) || 0))) } : a)) : auto
  }, [sel, elegidos, modo, abonosManual])
  const sumaAb = sumaAbonos(abonos)
  const dif = sel ? Math.round(Number(sel.monto) || 0) - sumaAb : 0

  // ---- escritura ----
  const guardarMov = async (id, cambios) => {
    setMovimientos(ms => ms.map(m => m.id === id ? { ...m, ...cambios } : m))
    const { error } = await supabase.from('movimientos_bancarios').update(cambios).eq('id', id)
    if (error) throw new Error('movimiento: ' + error.message)
  }
  const guardarDoc = async (doc, cambios) => {
    const tabla = doc.tipo === 'compra' ? 'libro_compras' : 'libro_ventas'
    const { error } = await supabase.from(tabla).update(cambios).eq('id', doc.id)
    if (error) throw new Error(tabla + ' ' + doc.folio + ': ' + error.message)
    const upd = l => l.map(d => d.id === doc.id ? { ...d, abonado: cambios.abonado ?? d.abonado, estado: cambios.estado_pago ?? d.estado, factoring: (cambios.estado_pago ?? d.estado) === 'Factoring' } : d)
    if (doc.tipo === 'compra') setCompras(upd); else setVentas(upd)
  }
  // Refleja el abono en la compra copiada al proyecto (p.compras con libroId).
  const abonarEnProyecto = async (libroId, delta) => {
    if (!setProyectos) return
    try { await pullState() } catch (e) {}
    let fresco = null
    try { fresco = JSON.parse(localStorage.getItem('serein_proyectos') || 'null') } catch (e) {}
    const basep = Array.isArray(fresco) ? fresco : (proyectos || [])
    let toco = false
    const nuevo = basep.map(p => {
      const cs = (p.compras || [])
      if (!cs.some(c => String(c.libroId) === String(libroId))) return p
      toco = true
      // si la factura está prorrateada, el abono se reparte según la parte de cada OT
      const partes = cs.filter(c => String(c.libroId) === String(libroId))
      const totalPartes = partes.reduce((a, c) => a + Math.abs(Number(c.monto) || 0), 0) || 1
      return { ...p, compras: cs.map(c => String(c.libroId) === String(libroId) ? { ...c, abonado: Math.max(0, Math.round((Number(c.abonado) || 0) + delta * (Math.abs(Number(c.monto) || 0) / totalPartes))) } : c) }
    })
    if (!toco) return
    try { localStorage.setItem('serein_proyectos', JSON.stringify(nuevo)) } catch (e) {}
    setProyectos(nuevo); pushState()
  }
  const estadoTras = (doc, abonadoNuevo) => {
    if (abonadoNuevo >= doc.total) return doc.tipo === 'compra' ? 'Pagada' : (doc.factoring ? 'Factoring' : 'Pagado')
    return doc.factoring ? 'Factoring' : 'Pendiente'
  }
  const conciliar = async () => {
    if (!sel || !elegidos.length) return
    if (abonos.some(a => a.monto <= 0)) { setMsg('Hay una factura con abono 0: quítala o escribe su monto.'); return }
    if (modo === 'repartir' && dif < 0) { setMsg('Los abonos suman más que el movimiento del banco.'); return }
    setMsg('Guardando…')
    try {
      const docs = elegidos.map(d => { const a = abonos.find(x => x.id === d.id); return { tipo: d.tipo, id: d.id, folio: d.folio, rut: d.rut, nombre: d.nombre, monto: a ? a.monto : 0 } })
      await guardarMov(sel.id, { conciliacion: { tipo: 'facturas', modo, docs, diferencia: dif, fecha: new Date().toISOString(), por: usuarioEmail || null }, conciliado_en: new Date().toISOString() })
      for (const d of elegidos) {
        const a = abonos.find(x => x.id === d.id); const nuevoAb = d.abonado + (a ? a.monto : 0)
        await guardarDoc(d, { abonado: nuevoAb, estado_pago: estadoTras(d, nuevoAb), fecha_pago: sel.fecha, banco_pago: sel.banco })
        if (d.tipo === 'compra') await abonarEnProyecto(d.id, a ? a.monto : 0)
      }
      setMsg('')
      setSelId(siguiente(sel.id))
    } catch (e) { setMsg('Error al guardar: ' + (e.message || e)) }
  }
  const deshacer = async mov => {
    const c = mov.conciliacion || {}
    if (!window.confirm('¿Deshacer esta conciliación? Las facturas vuelven a quedar pendientes por el monto abonado.')) return
    try {
      if (c.tipo === 'facturas') for (const x of c.docs || []) {
        const d = docPorId(x.tipo, x.id); if (!d) continue
        const nuevoAb = Math.max(0, d.abonado - Math.round(Number(x.monto) || 0))
        await guardarDoc(d, { abonado: nuevoAb, estado_pago: nuevoAb > 0 ? estadoTras(d, nuevoAb) : (d.factoring ? 'Factoring' : 'Pendiente'), fecha_pago: nuevoAb > 0 ? d._r.fecha_pago : null, banco_pago: nuevoAb > 0 ? d._r.banco_pago : null })
        if (x.tipo === 'compra') await abonarEnProyecto(x.id, -Math.round(Number(x.monto) || 0))
      }
      if (c.tipo === 'traspaso' && c.par_id) await guardarMov(c.par_id, { conciliacion: null, conciliado_en: null })
      await guardarMov(mov.id, { conciliacion: null, conciliado_en: null })
    } catch (e) { setMsg('Error al deshacer: ' + (e.message || e)) }
  }
  const marcarTraspaso = async () => {
    if (!sel) return
    try {
      const ahora = new Date().toISOString()
      await guardarMov(sel.id, { conciliacion: { tipo: 'traspaso', par_id: par ? par.id : null, fecha: ahora, por: usuarioEmail || null }, conciliado_en: ahora })
      if (par) await guardarMov(par.id, { conciliacion: { tipo: 'traspaso', par_id: sel.id, fecha: ahora, por: usuarioEmail || null }, conciliado_en: ahora })
      setSelId(siguiente(sel.id))
    } catch (e) { setMsg('Error: ' + (e.message || e)) }
  }
  const marcarSinDocumento = async () => {
    if (!sel) return
    try { await guardarMov(sel.id, { conciliacion: { tipo: 'sin_documento', fecha: new Date().toISOString(), por: usuarioEmail || null }, conciliado_en: new Date().toISOString() }); setSelId(siguiente(sel.id)) }
    catch (e) { setMsg('Error: ' + (e.message || e)) }
  }
  const siguiente = id => { const i = filtradas.findIndex(m => m.id === id); const nx = filtradas[i + 1] || filtradas[i - 1]; return nx ? nx.id : null }
  // Concilia de una vez todas las que tienen sugerencia exacta por RUT o nombre (no las de «monto exacto» suelto).
  const [auto, setAuto] = useState(null)
  const seguras = useMemo(() => base.filter(m => { const s = sugCache(m); return s && s.exacta && /RUT|nombre/.test(s.motivo) }), [base, sugCache])
  const conciliarSeguras = async () => {
    if (!seguras.length || !window.confirm('Conciliar automáticamente ' + seguras.length + ' movimiento(s) cuyas facturas calzan por RUT o nombre y monto exacto?')) return
    let ok = 0
    for (const m of seguras) {
      const s = sugCache(m); if (!s) continue
      try {
        const docs = s.docs.map(d => ({ tipo: d.tipo, id: d.id, folio: d.folio, rut: d.rut, nombre: d.nombre, monto: saldoDoc(d) }))
        await guardarMov(m.id, { conciliacion: { tipo: 'facturas', modo: 'completa', docs, diferencia: 0, automatica: true, fecha: new Date().toISOString(), por: usuarioEmail || null }, conciliado_en: new Date().toISOString() })
        for (const d of s.docs) { const nuevoAb = d.total; await guardarDoc(d, { abonado: nuevoAb, estado_pago: estadoTras(d, nuevoAb), fecha_pago: m.fecha, banco_pago: m.banco }); if (d.tipo === 'compra') await abonarEnProyecto(d.id, saldoDoc(d)) }
        ok++
      } catch (e) { setMsg('Error en ' + m.glosa + ': ' + (e.message || e)); break }
    }
    setAuto(ok)
  }

  const kpi = (lbl, val, color) => <div style={{ flex: 1, minWidth: 150, background: '#fff', border: '1px solid ' + C.border, borderRadius: 10, padding: '10px 14px' }}><div style={{ fontSize: 10.5, color: C.mut, textTransform: 'uppercase', fontWeight: 700, letterSpacing: .4 }}>{lbl}</div><div style={{ fontSize: 20, fontWeight: 800, fontFamily: SEREIN.fontDisplay, color: color || C.text, marginTop: 2 }}>{val}</div></div>
  const pct = res.total ? Math.round(res.conciliados * 100 / res.total) : 0
  const ocDe = d => (d.tipo === 'compra' && pp && pp.ocs) ? ocDeFactura(pp.ocs, d._r) : null

  return (
    <div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        {kpi('Movimientos' + (mes ? ' · ' + mes : '') + (banco ? ' · ' + banco : ''), res.total)}
        <div style={{ flex: 1, minWidth: 180, background: '#fff', border: '1px solid ' + C.border, borderRadius: 10, padding: '10px 14px' }}><div style={{ fontSize: 10.5, color: C.mut, textTransform: 'uppercase', fontWeight: 700 }}>Conciliados</div><div style={{ fontSize: 20, fontWeight: 800, fontFamily: SEREIN.fontDisplay, color: C.green }}>{res.conciliados} · {pct} %</div><div style={{ height: 8, borderRadius: 4, background: '#E6E9EE', overflow: 'hidden', display: 'flex', marginTop: 4 }}><div style={{ width: pct + '%', background: C.green }} /><div style={{ width: (res.total ? Math.round(res.sugeridos * 100 / res.total) : 0) + '%', background: C.orange }} /></div></div>
        {kpi('Con sugerencia (revisar)', res.sugeridos, '#D9600A')}
        {kpi('Sin factura que calce', res.sin_calce, C.red)}
        {seguras.length > 0 && <button onClick={conciliarSeguras} style={btn('#fff', C.navy, { alignSelf: 'center' })}>Conciliar automáticamente las seguras ({seguras.length})</button>}
      </div>
      {auto != null && <div style={{ background: '#E6F5EA', color: '#1B9E5D', padding: '6px 12px', borderRadius: 6, fontSize: 12.5, marginBottom: 10 }}>Se conciliaron {auto} movimientos automáticamente. Puedes deshacer cualquiera desde «Conciliados».</div>}
      {err && <div style={{ background: '#FDECEA', color: C.red, padding: '8px 12px', borderRadius: 6, fontSize: 12.5, marginBottom: 10 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
        <span style={{ fontSize: 10.5, color: C.mut, fontWeight: 700, textTransform: 'uppercase' }}>Bancos</span>
        <button onClick={() => setBanco('')} style={{ ...btn(banco ? '#fff' : C.navy, banco ? C.text : '#fff'), borderRadius: 14, padding: '3px 10px', fontSize: 11 }}>Todos</button>
        {bancos.map(b => <button key={b} onClick={() => setBanco(b === banco ? '' : b)} style={{ ...btn(banco === b ? C.navy : '#fff', banco === b ? '#fff' : C.text), borderRadius: 14, padding: '3px 10px', fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 5 }}><i style={{ width: 8, height: 8, borderRadius: 4, background: BANCO_COLOR[b] || '#6B6F75' }} />{b}</button>)}
        <select value={mes} onChange={e => setMes(e.target.value)} style={{ padding: '4px 6px', border: '1px solid ' + C.border, borderRadius: 4, fontSize: 12 }}><option value="">Todos los meses</option>{meses.map(m => <option key={m} value={m}>{m}</option>)}</select>
        <span style={{ display: 'inline-flex', border: '1px solid #CFD6DE', borderRadius: 18, overflow: 'hidden' }}>{[['pendientes', 'Por conciliar'], ['conciliados', 'Conciliados'], ['todos', 'Todos']].map(([k, t]) => <button key={k} onClick={() => setVista(k)} style={seg(vista === k)}>{t}</button>)}</span>
        <span style={{ display: 'inline-flex', border: '1px solid #CFD6DE', borderRadius: 18, overflow: 'hidden' }}>{[['', 'Cargos y abonos'], ['Cargo', 'Solo cargos'], ['Abono', 'Solo abonos']].map(([k, t]) => <button key={k} onClick={() => setTipoF(k)} style={seg(tipoF === k)}>{t}</button>)}</span>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar glosa o monto…" style={{ padding: '5px 8px', border: '1px solid ' + C.border, borderRadius: 4, fontSize: 12, width: 180 }} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 430px', gap: 14, alignItems: 'start' }}>
        <div style={{ background: '#fff', border: '1px solid ' + C.border, borderRadius: 10, overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto', maxHeight: 640, overflowY: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead><tr style={{ position: 'sticky', top: 0, background: '#fff' }}>{['Fecha', 'Banco', 'Glosa del banco', 'Monto', 'Estado'].map(h => <th key={h} style={{ textAlign: h === 'Monto' ? 'right' : 'left', padding: '6px 10px', fontSize: 10.5, color: C.mut, textTransform: 'uppercase', borderBottom: '1px solid ' + C.border }}>{h}</th>)}</tr></thead>
              <tbody>
                {cargando && <tr><td colSpan={5} style={{ padding: 14, color: C.mut }}>Leyendo los libros…</td></tr>}
                {!cargando && filtradas.length === 0 && <tr><td colSpan={5} style={{ padding: 14, color: C.mut }}>{visibles.length ? 'No hay movimientos en este filtro.' : 'No hay movimientos. Importa una cartola en la pestaña «Movimientos».'}</td></tr>}
                {filtradas.slice(0, 400).map(m => { const s = sugCache(m); const e = estadoMovimiento(m, s); const c = m.conciliacion || {}; return (
                  <tr key={m.id} onClick={() => setSelId(m.id)} style={{ cursor: 'pointer', borderBottom: '1px solid #EEF1F4', background: m.id === selId ? '#FFF7F0' : undefined, outline: m.id === selId ? '2px solid ' + C.orange : 'none', outlineOffset: -2 }}>
                    <td style={{ padding: '7px 10px', whiteSpace: 'nowrap' }}>{fmtF(m.fecha).slice(0, 5)}</td>
                    <td style={{ padding: '7px 10px' }}><Banco nombre={m.banco} /></td>
                    <td style={{ padding: '7px 10px', maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis' }} title={m.glosa}>{m.descripcion || m.glosa}</td>
                    <td style={{ padding: '7px 10px', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 700, color: m.tipo_movimiento === 'Cargo' ? C.red : C.green }}>{m.tipo_movimiento === 'Cargo' ? '−' : '+'}{clp(m.monto).slice(1)}</td>
                    <td style={{ padding: '7px 10px' }}>
                      {e === 'conciliado' && <span style={PILL.conciliado}>🔒 {c.docs && c.docs.length > 1 ? c.docs.length + ' facturas' : 'F ' + ((c.docs || [])[0] || {}).folio}</span>}
                      {e === 'traspaso' && <span style={PILL.traspaso}>traspaso interno</span>}
                      {e === 'sin_documento' && <span style={PILL.sin_documento}>gasto sin factura</span>}
                      {e === 'sugerido' && <span style={PILL.sugerido}>{s.docs.length} factura{s.docs.length > 1 ? 's' : ''} sugerida{s.docs.length > 1 ? 's' : ''}</span>}
                      {e === 'parcial' && <span style={PILL.parcial}>{s.motivo.includes('factoring') ? 'factoring · ' + s.docs.length : 'revisar monto'}</span>}
                      {e === 'sin_calce' && <span style={PILL.sin_calce}>{parTraspaso(m, visibles) ? 'traspaso ?' : 'sin factura que calce'}</span>}
                    </td>
                  </tr>) })}
              </tbody>
            </table>
          </div>
          <div style={{ padding: '6px 12px', fontSize: 11, color: C.mut }}>Haz clic en una fila para ver las facturas que calzan. Las conciliadas quedan con candado y se pueden deshacer.</div>
        </div>

        <div style={{ background: '#fff', border: '1px solid ' + C.border, borderRadius: 10, padding: 16, position: 'sticky', top: 8 }}>
          {!sel ? <div style={{ color: C.mut, fontSize: 13 }}>Elige un movimiento de la lista.</div> : (() => {
            const cerrado = sel.conciliacion && sel.conciliacion.tipo
            const c = sel.conciliacion || {}
            return (<>
              <div style={{ fontSize: 15, fontWeight: 800, fontFamily: SEREIN.fontDisplay, color: C.navy }}>{sel.tipo_movimiento === 'Cargo' ? 'Pago' : 'Abono'} · {sel.descripcion || sel.glosa}</div>
              <div style={{ fontSize: 12, color: C.mut, margin: '4px 0 12px', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}><Banco nombre={sel.banco} /> {fmtF(sel.fecha)} · {sel.tipo_movimiento.toLowerCase()} <b style={{ color: C.text }}>{clp(sel.monto)}</b>{sel.glosa !== sel.descripcion && <span title={sel.glosa}> · glosa completa al pasar el mouse</span>}</div>
              {cerrado ? (<>
                {c.tipo === 'facturas' && <div><div style={{ fontSize: 10.5, color: C.mut, fontWeight: 700, textTransform: 'uppercase', marginBottom: 6 }}>Conciliado con</div>{(c.docs || []).map(x => <div key={x.tipo + x.id} style={{ border: '1px solid ' + C.green, background: '#F3FBF6', borderRadius: 8, padding: '8px 10px', marginBottom: 6, fontSize: 12.5 }}><b>{x.tipo === 'venta' ? 'Venta ' : 'F-'}{x.folio}</b> · {x.nombre} · abonado <b>{clp(x.monto)}</b></div>)}{c.diferencia ? <div style={{ fontSize: 12, color: '#D9600A' }}>Diferencia con el banco: {clp(c.diferencia)}{sel.tipo_movimiento === 'Abono' ? ' (costo de factoring o descuento)' : ''}</div> : null}</div>}
                {c.tipo === 'traspaso' && <div style={PILL.traspaso}>Traspaso interno{c.par_id ? ' · emparejado con su contraparte' : ''}</div>}
                {c.tipo === 'sin_documento' && <div style={PILL.sin_documento}>Gasto sin factura</div>}
                <div style={{ fontSize: 11.5, color: C.mut, marginTop: 10 }}>{c.automatica ? 'Conciliado automáticamente' : 'Conciliado'} {c.fecha ? 'el ' + fmtF(c.fecha.slice(0, 10)) : ''}{c.por ? ' por ' + c.por : ''}.</div>
                <button onClick={() => deshacer(sel)} style={{ ...btn('#fff', C.red), marginTop: 10 }}>Deshacer conciliación</button>
              </>) : (<>
                <div style={{ fontSize: 10.5, color: C.mut, fontWeight: 700, textTransform: 'uppercase', marginBottom: 6 }}>{tipoDoc === 'compra' ? 'Facturas del proveedor que calzan' : 'Facturas de venta que calzan'}{sug && sug.motivo ? <span style={{ fontWeight: 500, textTransform: 'none' }}> · por {sug.motivo}</span> : null}</div>
                {candidatas.length === 0 && <div style={{ fontSize: 12.5, color: C.mut, marginBottom: 8 }}>Ninguna factura pendiente calza con este movimiento.</div>}
                <div style={{ maxHeight: 260, overflowY: 'auto' }}>
                {candidatas.map(d => { const k = d.tipo + ':' + d.id; const on = marcadas.includes(k); const oc = ocDe(d); return (
                  <label key={k} style={{ display: 'flex', gap: 10, alignItems: 'center', border: '1px solid ' + (on ? C.green : C.border), background: on ? '#F3FBF6' : '#fff', borderRadius: 8, padding: '8px 10px', marginBottom: 6, cursor: 'pointer' }}>
                    <input type="checkbox" checked={on} onChange={() => setMarcadas(ms => on ? ms.filter(x => x !== k) : [...ms, k])} />
                    <div style={{ flex: 1, fontSize: 12.5 }}><b>{d.tipo === 'venta' ? 'Venta ' : 'F-'}{d.folio}</b> · {fmtF(d.fecha).slice(0, 5)} · total <b>{clp(d.total)}</b>{d.abonado > 0 && <span style={{ color: '#D9600A' }}> · abonado {clp(d.abonado)} · saldo {clp(saldoDoc(d))}</span>}
                      <div style={{ fontSize: 11, color: C.mut }}>{d.nombre}{oc ? ' · OC ' + oc.numero : ''}{d.ot ? ' · OT ' + d.ot : ''}{d.cc ? ' · ' + d.cc : ''}{Array.isArray(d.reparto) && d.reparto.length > 1 ? ' · prorrateada ' + d.reparto.length + ' OT' : ''}{d.factoring ? ' · factorizada' : ''}{d.vence ? ' · vence ' + fmtF(d.vence).slice(0, 5) : ''}</div></div>
                    {sug && sug.docs.includes(d) && <span style={{ fontSize: 10.5, fontWeight: 800, padding: '3px 7px', borderRadius: 5, background: '#E6F5EA', color: '#1B9E5D', whiteSpace: 'nowrap' }}>{sug.motivo.split(' ·')[0]}</span>}
                  </label>) })}
                </div>
                <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder={'Buscar otra factura por folio, OC, ' + (tipoDoc === 'compra' ? 'proveedor' : 'cliente') + ' o RUT…'} style={{ width: '100%', padding: '6px 8px', border: '1px solid ' + C.border, borderRadius: 4, fontSize: 12, marginTop: 4 }} />
                {elegidos.length > 0 && (<>
                  <div style={{ background: dif === 0 ? '#F1FBF4' : '#FFF7F0', borderLeft: '3px solid ' + (dif === 0 ? C.green : C.orange), padding: '8px 12px', borderRadius: '0 6px 6px 0', fontSize: 12.5, margin: '10px 0' }}>
                    {elegidos.length === 1 ? 'La factura marcada' : 'Las ' + elegidos.length + ' marcadas'} {modo === 'completa' ? 'suman' : 'reciben'} <b>{clp(sumaAb)}</b>{dif === 0 ? <> = el movimiento del banco. <span style={PILL.conciliado}>cuadra</span></> : dif > 0 ? <> · el banco trae <b>{clp(dif)}</b> más{sel.tipo_movimiento === 'Cargo' ? ' (otra factura, comisión o pago adelantado)' : ''}</> : <> · el banco trae <b>{clp(-dif)}</b> menos{sel.tipo_movimiento === 'Abono' ? ' (costo de factoring o descuento)' : ' (pago parcial)'}</>}
                  </div>
                  <div style={{ fontSize: 10.5, color: C.mut, fontWeight: 700, textTransform: 'uppercase', marginBottom: 6 }}>Cómo registrar el pago</div>
                  <span style={{ display: 'inline-flex', border: '1px solid #CFD6DE', borderRadius: 18, overflow: 'hidden', marginBottom: 8 }}><button onClick={() => setModo('completa')} style={seg(modo === 'completa')}>Cada factura completa</button><button onClick={() => setModo('repartir')} style={seg(modo === 'repartir')}>Repartir el monto</button></span>
                  {modo === 'repartir' && (
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginBottom: 8 }}>
                      <thead><tr>{['Factura', 'Saldo', 'Abonar ahora', 'Queda'].map(h => <th key={h} style={{ textAlign: h === 'Factura' ? 'left' : 'right', padding: '3px 6px', fontSize: 10, color: C.mut, textTransform: 'uppercase', borderBottom: '1px solid ' + C.border }}>{h}</th>)}</tr></thead>
                      <tbody>{elegidos.map(d => { const a = abonos.find(x => x.id === d.id) || { monto: 0 }; const queda = saldoDoc(d) - a.monto; return (
                        <tr key={d.id}><td style={{ padding: '4px 6px' }}><b>{d.folio}</b></td><td style={{ padding: '4px 6px', textAlign: 'right' }}>{clp(saldoDoc(d))}</td><td style={{ padding: '4px 6px', textAlign: 'right' }}><input value={a.monto ? a.monto.toLocaleString('es-CL') : ''} onChange={e => setAbonosManual(x => ({ ...x, [d.id]: e.target.value.replace(/\D/g, '') }))} style={{ width: 100, textAlign: 'right', padding: '4px 6px', border: '1px solid ' + C.border, borderRadius: 4, fontSize: 12 }} /></td><td style={{ padding: '4px 6px', textAlign: 'right' }}>{queda <= 0 ? <span style={PILL.conciliado}>pagada</span> : <span style={PILL.sugerido}>faltan {clp(queda)}</span>}</td></tr>) })}</tbody>
                    </table>
                  )}
                  <button onClick={conciliar} style={btn(C.green, '#fff', { width: '100%', padding: '9px 12px', fontSize: 13 })}>✓ Conciliar · {modo === 'completa' ? 'marcar ' + elegidos.length + (elegidos.length > 1 ? ' facturas pagadas' : ' factura pagada') : 'abonar ' + clp(sumaAb) + ' en ' + elegidos.length + (elegidos.length > 1 ? ' facturas' : ' factura')}</button>
                </>)}
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12, color: C.mut, marginTop: 12, alignItems: 'center' }}>
                  <span>No es una factura:</span>
                  <button onClick={marcarTraspaso} style={{ background: 'none', border: 'none', color: '#2A5FB0', cursor: 'pointer', fontSize: 12, padding: 0, fontWeight: par ? 700 : 500 }}>traspaso interno{par ? ' (calza con ' + par.banco + ' ' + fmtF(par.fecha).slice(0, 5) + ')' : ''}</button>
                  <button onClick={marcarSinDocumento} style={{ background: 'none', border: 'none', color: '#2A5FB0', cursor: 'pointer', fontSize: 12, padding: 0 }}>gasto sin documento</button>
                </div>
                {msg && <div style={{ marginTop: 10, fontSize: 12.5, color: msg.startsWith('Error') ? C.red : C.mut, fontWeight: 600 }}>{msg}</div>}
                <div style={{ marginTop: 14, borderTop: '1px dashed ' + C.border, paddingTop: 10, fontSize: 11.5, color: C.mut }}>Al conciliar: {tipoDoc === 'compra' ? 'la factura queda Pagada (o con su abono) en el Libro de Compras con fecha y banco, la OC ligada muestra su factura pagada y el abono llega a la compra del proyecto.' : 'la factura queda Pagada (o Factoring con su abono) en el Libro de Ventas con fecha y banco.'}</div>
              </>)}
            </>)
          })()}
        </div>
      </div>
    </div>
  )
}
