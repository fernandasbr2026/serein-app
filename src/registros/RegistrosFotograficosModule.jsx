// Módulo Registros Fotográficos · maqueta 2 elegida por Fernanda (2026-12-16):
// «una marca por pantalla». Lista de registros por OT → marca con sus etapas
// desplegables (ambiental, granallado, capa 1, capa 2…, pintura terminada y
// certificados) → botón grande de cámara que guarda fecha y hora solas
// (o a mano, si Jocelyn lo cambia). La OT se busca escribiendo, como en
// Cubicaciones; la marca se escribe a mano (se sugieren las que ya existen).
// Después, desde la pestaña Calidad de la OT, la marca se carga al protocolo
// (ver RegistrosParaProtocolos.jsx). Tabla propia: nada pasa por app_state.
import React, { useState, useEffect, useMemo, useRef } from 'react'
import { Plus, Camera, Trash2, ArrowLeft, Search, ChevronDown, ChevronUp, X, Check, Image as ImageIcon, FileText, Sparkles } from 'lucide-react'
import * as api from './api.js'
import { etapasVacias, normalizarEtapas, avance, totalFotos, aplicarLecturaIA } from './aplicar.js'
import { useEsMovil } from '../ui.jsx'

const T = { o: '#F77716', od: '#D9600A', os: '#FDECDD', ink: '#101315', fog: '#F2F4F7', fog2: '#E2E7EC', line: '#DFE4EA', t: '#191C20', ts: '#5A636E', tf: '#9AA3AD', g: '#1B9E5D', gs: '#E6F7EE', r: '#C5453D', rs: '#FDECEA', b: '#2B5FB3', bs: '#EAF1FB', disp: "'Archivo', sans-serif" }
const inp = { border: '1px solid ' + T.line, borderRadius: 8, padding: '9px 10px', fontSize: 14, background: '#fff', color: T.t, width: '100%', boxSizing: 'border-box', fontFamily: 'inherit' }
const Lbl = ({ children, style }) => <div style={{ fontFamily: T.disp, fontWeight: 700, fontSize: 10.5, letterSpacing: '.09em', textTransform: 'uppercase', color: T.tf, marginBottom: 4, ...style }}>{children}</div>
const Pill = ({ tono = 'gris', children, style }) => { const c = { verde: [T.gs, T.g], naranja: [T.os, T.od], azul: [T.bs, T.b], gris: [T.fog2, T.ts], rojo: [T.rs, T.r] }[tono]; return <span style={{ background: c[0], color: c[1], borderRadius: 999, padding: '3px 9px', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', ...style }}>{children}</span> }
const Btn = ({ tipo, children, style, ...p }) => <button type="button" {...p} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, border: '1px solid ' + (tipo === 'primario' ? T.o : tipo === 'verde' ? T.g : tipo === 'rojo' ? T.r : T.line), background: tipo === 'primario' ? T.o : tipo === 'verde' ? T.g : tipo === 'rojo' ? T.r : '#fff', color: tipo ? '#fff' : T.t, borderRadius: 8, padding: '8px 12px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', ...style }}>{children}</button>
const fmtFecha = s => { if (!s) return ''; const [y, m, d] = String(s).slice(0, 10).split('-'); return d + '-' + m + '-' + y }
const otTexto = o => (o ? (String(o.numero).match(/^ot/i) ? o.numero : 'OT ' + o.numero) + (o.cliente ? ' · ' + o.cliente : '') : '')
const ahoraHora = () => { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') }
const hoyISO = () => new Date().toISOString().slice(0, 10)

export default function RegistrosFotograficosModule({ ots = [], email = '', otInicial = null }) {
  const movil = useEsMovil(760)
  const [lista, setLista] = useState([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [abierto, setAbierto] = useState(null) // registro abierto
  const [nuevo, setNuevo] = useState(otInicial ? { ot: otInicial } : null)
  const [buscar, setBuscar] = useState('')
  const recargar = async () => { setCargando(true); try { setLista(await api.listar()); setError('') } catch (e) { setError(api.errorLegible(e)) } setCargando(false) }
  useEffect(() => { recargar() }, [])

  const porOT = useMemo(() => {
    const q = buscar.trim().toLowerCase()
    const vis = lista.filter(r => !q || [r.ot_numero, r.cliente, r.marca, ...(r.tags || [])].join(' ').toLowerCase().includes(q))
    const g = {}; vis.forEach(r => { (g[r.ot_numero] = g[r.ot_numero] || []).push(r) })
    return Object.entries(g).sort((a, b) => Math.max(...b[1].map(x => Date.parse(x.actualizado_en))) - Math.max(...a[1].map(x => Date.parse(x.actualizado_en))))
  }, [lista, buscar])

  const alGuardar = reg => { setLista(l => l.some(x => x.id === reg.id) ? l.map(x => x.id === reg.id ? reg : x) : [reg, ...l]); setAbierto(reg) }
  const alEliminar = id => { setLista(l => l.filter(x => x.id !== id)); setAbierto(null) }

  const ancho = movil ? '100%' : 760
  if (abierto) return <div style={{ maxWidth: ancho, margin: '0 auto' }}><Registro reg={abierto} ots={ots} email={email} onVolver={() => setAbierto(null)} onGuardado={alGuardar} onEliminado={alEliminar} movil={movil} /></div>
  if (nuevo) return <div style={{ maxWidth: ancho, margin: '0 auto' }}><NuevoRegistro ots={ots} lista={lista} inicial={nuevo} email={email} onCancelar={() => setNuevo(null)} onCreado={r => { setNuevo(null); alGuardar(r) }} /></div>

  return (<div style={{ maxWidth: ancho, margin: '0 auto', padding: movil ? '0 0 90px' : '0 0 24px' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
      <div><div style={{ fontFamily: T.disp, fontWeight: 800, fontSize: 20 }}>Registros fotográficos</div><div style={{ fontSize: 12.5, color: T.ts }}>Fotos por OT y marca de cada etapa del trabajo. Después se cargan solas en el protocolo.</div></div>
      {!movil && <Btn tipo="primario" onClick={() => setNuevo({})}><Plus size={15} /> Nuevo registro</Btn>}
    </div>
    <div style={{ position: 'relative', marginBottom: 12 }}><Search size={15} style={{ position: 'absolute', left: 10, top: 11, color: T.tf }} /><input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscar OT, cliente o marca…" style={{ ...inp, paddingLeft: 32 }} /></div>
    {error && <div style={{ background: T.rs, color: T.r, borderRadius: 8, padding: '10px 12px', fontSize: 13, marginBottom: 10 }}>{error}</div>}
    {cargando && <div style={{ color: T.ts, fontSize: 13 }}>Cargando…</div>}
    {!cargando && !error && porOT.length === 0 && <div style={{ background: '#fff', border: '1px dashed ' + T.line, borderRadius: 12, padding: 24, textAlign: 'center', color: T.ts, fontSize: 13 }}>{lista.length ? 'Ningún registro coincide con la búsqueda.' : 'Todavía no hay registros. Pulsa «Nuevo registro», elige la OT y escribe la marca.'}</div>}
    {porOT.map(([otNum, regs]) => (<div key={otNum} style={{ marginBottom: 14 }}>
      <Lbl style={{ marginBottom: 6 }}>{otNum} · {regs[0].cliente || ''}</Lbl>
      {regs.map(r => { const av = avance(r.etapas); const listo = av.hechas >= 5 || r.estado === 'listo'; const usado = (r.usado_en || []).length > 0
        return (<button key={r.id} type="button" onClick={() => setAbierto(r)} style={{ display: 'block', width: '100%', textAlign: 'left', background: '#fff', border: '1px solid ' + (listo ? T.line : T.o), borderRadius: 12, padding: '10px 12px', marginBottom: 8, cursor: 'pointer', fontFamily: 'inherit' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}><span style={{ fontWeight: 700, fontSize: 15 }}>Marca {r.marca || '—'}{(r.tags || []).length ? <span style={{ fontWeight: 500, color: T.ts, fontSize: 12 }}> · {r.tags.join(' · ')}</span> : null}</span>{usado ? <Pill tono="azul">en {r.usado_en[r.usado_en.length - 1].docNro || 'protocolo'}</Pill> : listo ? <Pill tono="verde">listo</Pill> : <Pill tono="naranja">{av.hechas}/{av.total}</Pill>}</div>
          <div style={{ fontSize: 12, color: T.ts, marginTop: 2 }}>{totalFotos(r.etapas)} fotos · {etapaEnCurso(r.etapas)} · {fmtFecha(r.actualizado_en)} {String(r.actualizado_en || '').slice(11, 16)}</div>
          <div style={{ height: 6, borderRadius: 999, background: T.fog2, marginTop: 6, overflow: 'hidden' }}><div style={{ width: (av.hechas / av.total * 100) + '%', height: '100%', background: T.g }} /></div>
        </button>) })}
    </div>))}
    {movil && <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, padding: '10px 14px 16px', background: 'linear-gradient(transparent, #F2F4F7 30%)', zIndex: 20 }}><Btn tipo="primario" onClick={() => setNuevo({})} style={{ width: '100%', padding: 14, fontSize: 15, borderRadius: 14 }}><Plus size={18} /> Nuevo registro</Btn></div>}
  </div>)
}

function etapaEnCurso(etapas) {
  const e = normalizarEtapas(etapas)
  if (!e.ambiental.fotos.length && !e.ambiental.hora) return 'Falta la foto ambiental'
  if (!e.granallado.fotos.length) return 'Falta el granallado'
  const cap = e.capas.findIndex(c => !c.fotos.length)
  if (cap >= 0) return 'Falta ' + (e.capas[cap].nombre || 'capa ' + (cap + 1)).toLowerCase()
  if (!e.final.fotos.length) return 'Falta la pintura terminada'
  return 'Completo'
}

// ---------- Nuevo registro ----------
function NuevoRegistro({ ots, lista, inicial, email, onCancelar, onCreado }) {
  const [ot, setOt] = useState(inicial.ot || null)
  const [buscarOT, setBuscarOT] = useState('')
  const [marca, setMarca] = useState('')
  const [tags, setTags] = useState('')
  const [esquema, setEsquema] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [err, setErr] = useState('')
  const otsFiltradas = buscarOT.trim() ? ots.filter(o => otTexto(o).toLowerCase().includes(buscarOT.trim().toLowerCase())).slice(0, 12) : []
  useEffect(() => { if (ot && !esquema) setEsquema(ot.esquema && ot.esquema !== '—' ? ot.esquema : '') }, [ot])
  // Sugerencias de marca: las esperadas de la OT (guía de despacho) y las de registros ya hechos; igual se puede escribir cualquiera.
  const sugeridas = useMemo(() => { if (!ot) return []; const ya = new Set(lista.filter(r => r.ot_numero === ot.numero).map(r => (r.marca || '').toLowerCase())); const esp = (ot.marcasEsperadas || []).map(m => m.marca).filter(Boolean); return [...new Set(esp)].filter(m => !ya.has(m.toLowerCase())).slice(0, 12) }, [ot, lista])
  const crear = async () => {
    if (!ot) { setErr('Elige la OT.'); return }
    if (!marca.trim()) { setErr('Escribe la marca (o el tag) de la pieza.'); return }
    setGuardando(true); setErr('')
    try {
      const r = await api.crear({ ot_numero: ot.numero, ot_id: ot.id || null, ot_area: ot.area || null, cliente: ot.cliente || null, marca: marca.trim(), tags: tags.split(/[;,]+/).map(s => s.trim()).filter(Boolean), esquema: esquema || null, etapas: etapasVacias(), estado: 'en_curso' })
      onCreado(r)
    } catch (e) { setErr(api.errorLegible(e)); setGuardando(false) }
  }
  return (<div style={{ background: '#fff', border: '1px solid ' + T.line, borderRadius: 12, padding: 16 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}><Btn onClick={onCancelar} style={{ padding: '6px 8px' }}><ArrowLeft size={16} /></Btn><div style={{ fontFamily: T.disp, fontWeight: 800, fontSize: 18 }}>Nuevo registro</div></div>
    <Lbl>OT</Lbl>
    {ot ? <div style={{ ...inp, display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: T.gs, borderColor: T.g }}><span><b>{otTexto(ot)}</b>{ot.esquema && ot.esquema !== '—' ? <span style={{ color: T.ts, fontSize: 12 }}> · {ot.esquema}</span> : null}</span><button type="button" onClick={() => setOt(null)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: T.ts }}><X size={16} /></button></div>
      : <div><input value={buscarOT} onChange={e => setBuscarOT(e.target.value)} style={inp} placeholder="Escribe el número o el cliente de la OT" autoFocus />
        {otsFiltradas.length > 0 && <div style={{ border: '1px solid ' + T.line, borderRadius: 8, marginTop: 4, overflow: 'hidden' }}>{otsFiltradas.map(o => <button key={o.id} type="button" onClick={() => { setOt(o); setBuscarOT('') }} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '9px 10px', border: 'none', borderBottom: '1px solid ' + T.fog, background: '#fff', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13 }}>{otTexto(o)}{o.area ? <span style={{ color: T.tf }}> · {o.area}</span> : null}</button>)}</div>}
        {buscarOT.trim() && !otsFiltradas.length && <div style={{ fontSize: 12, color: T.ts, marginTop: 4 }}>Ninguna OT coincide.</div>}</div>}
    <Lbl style={{ marginTop: 12 }}>Marca o tag de la pieza</Lbl>
    <input value={marca} onChange={e => setMarca(e.target.value)} style={inp} placeholder="Ej. V-12, INS-07, Viga eje 3…" />
    {sugeridas.length > 0 && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>{sugeridas.map(m => <button key={m} type="button" onClick={() => setMarca(m)} style={{ border: '1px solid ' + T.line, background: marca === m ? T.os : '#fff', borderRadius: 999, padding: '4px 10px', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>{m}</button>)}</div>}
    <div style={{ fontSize: 11.5, color: T.tf, marginTop: 4 }}>Se escribe a mano; las sugerencias salen de la guía de despacho de la OT.</div>
    <Lbl style={{ marginTop: 12 }}>Otros tags (opcional, separados por coma)</Lbl>
    <input value={tags} onChange={e => setTags(e.target.value)} style={inp} placeholder="Ej. lote 2, nave norte" />
    <Lbl style={{ marginTop: 12 }}>Esquema de pintura</Lbl>
    <input value={esquema} onChange={e => setEsquema(e.target.value)} style={inp} placeholder="Ej. SP10 + REZINC 2-3 mils + ACRITÓN 3-4 mils" />
    {err && <div style={{ color: T.r, fontSize: 12.5, marginTop: 10 }}>{err}</div>}
    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}><Btn onClick={onCancelar}>Cancelar</Btn><Btn tipo="primario" disabled={guardando} onClick={crear}>{guardando ? 'Creando…' : 'Crear y empezar a fotografiar'}</Btn></div>
  </div>)
}

// ---------- Un registro (una marca) ----------
function Registro({ reg, ots, email, onVolver, onGuardado, onEliminado, movil }) {
  const [etapas, setEtapas] = useState(() => normalizarEtapas(reg.etapas))
  const [abiertas, setAbiertas] = useState(() => { const e = normalizarEtapas(reg.etapas); const k = primeraPendiente(e); return { [k]: true } })
  const [subiendo, setSubiendo] = useState(null) // clave de etapa
  const [estado, setEstado] = useState('guardado') // guardado | guardando | error
  const [msg, setMsg] = useState('')
  const timer = useRef(null)
  const etapasRef = useRef(etapas); etapasRef.current = etapas
  const [leyendo, setLeyendo] = useState(null) // clave del bloque que la IA está leyendo
  const ultimo = useRef(JSON.stringify(normalizarEtapas(reg.etapas)))
  useEffect(() => { setEtapas(normalizarEtapas(reg.etapas)); ultimo.current = JSON.stringify(normalizarEtapas(reg.etapas)) }, [reg.id])

  // Guardado: cada cambio escribe solo esta fila (debounce 600 ms). Las fotos se guardan al instante.
  const persistir = async (nuevas, inmediato = false) => {
    setEtapas(nuevas)
    clearTimeout(timer.current)
    const hacer = async () => {
      const j = JSON.stringify(nuevas); if (j === ultimo.current) return
      setEstado('guardando')
      try { const av = avance(nuevas); const cambios = { etapas: nuevas, estado: av.hechas >= 5 ? 'listo' : 'en_curso' }; const r = await api.guardar(reg.id, cambios); ultimo.current = j; setEstado('guardado'); onGuardado(r && r.id ? r : { ...reg, ...cambios, actualizado_en: new Date().toISOString() }) } catch (e) { setEstado('error'); setMsg(api.errorLegible(e)) }
    }
    if (inmediato) await hacer(); else timer.current = setTimeout(hacer, 600)
  }
  const setAmb = (k, v) => persistir({ ...etapas, ambiental: { ...etapas.ambiental, [k]: v } })
  const setCapa = (i, k, v) => persistir({ ...etapas, capas: etapas.capas.map((c, j) => j === i ? { ...c, [k]: v } : c) })
  const addCapa = () => { const n = etapas.capas.length + 1; persistir({ ...etapas, capas: [...etapas.capas, { nombre: 'Capa ' + n, producto: '', solicitado: '', modo: 'auto', fecha: '', hora: '', fotos: [], ambiental: { humedad: '', tAmbiente: '', tPieza: '', ptoRocio: '', leido: '', revisado: false, fotos: [] } }] }); setAbiertas(a => ({ ...a, ['capa' + (n - 1)]: true })) }
  const delCapa = i => { if (etapas.capas[i].fotos.length && !window.confirm('¿Quitar esta capa con sus ' + etapas.capas[i].fotos.length + ' fotos?')) return; etapas.capas[i].fotos.forEach(f => api.quitarFoto(f.path)); (etapas.capas[i].ambiental.fotos || []).forEach(f => api.quitarFoto(f.path)); persistir({ ...etapas, capas: etapas.capas.filter((_, j) => j !== i) }, true) }

  // Subida de fotos: la hora queda sola (auto) o la que esté escrita (manual) en esa etapa.
  const subir = async (clave, files, destino) => {
    const lista = [...(files || [])]; if (!lista.length) return
    setSubiendo(clave); setMsg('')
    const nuevas = []
    for (const f of lista) {
      try { nuevas.push(await api.subirFoto(reg.id, f, destino.modoFn ? destino.modoFn() : {})) } catch (e) { setMsg('No se pudo subir ' + (f.name || 'una foto') + ': ' + api.errorLegible(e)) }
    }
    setSubiendo(null)
    if (nuevas.length) await persistir(destino.poner(etapas, nuevas), true)
    if (nuevas.length && destino.leerIA) leerIA(clave, lista[0], destino.leerIA)
  }
  // La IA mira la foto del instrumento y precarga humedad, temperaturas y punto de rocío (marcados para revisar).
  const leerIA = async (clave, file, aplicar) => {
    setLeyendo(clave)
    try { const datos = await api.leerAmbiental(file); const e = etapasRef.current; const r = aplicar(e, b => aplicarLecturaIA(b, datos)); if (r) await persistir(r, true); if (datos && datos.confianza === 'baja') setMsg('La IA no leyó con claridad los valores del instrumento' + (datos.notas ? ': ' + datos.notas : '.') + ' Revísalos o escríbelos a mano.') }
    catch (e) { setMsg('No se pudo leer la foto con IA: ' + api.errorLegible(e) + ' Puedes escribir los valores a mano.') }
    setLeyendo(null)
  }
  const setCapaAmb = (i, k, v) => persistir({ ...etapas, capas: etapas.capas.map((c, j) => j === i ? { ...c, ambiental: { ...c.ambiental, [k]: v } } : c) })
  const reLeer = (clave, fotos, aplicar) => async () => { const f = fotos[fotos.length - 1]; if (!f) return; try { const b = await (await fetch(f.url)).blob(); await leerIA(clave, new File([b], f.nombre || 'ambiental.jpg', { type: b.type || 'image/jpeg' }), aplicar) } catch (e) { setMsg('No se pudo volver a leer la foto.') } }
  const quitar = async (foto, sacar) => { if (!window.confirm('¿Quitar esta foto?')) return; await api.quitarFoto(foto.path); await persistir(sacar(etapas), true) }
  const tog = k => setAbiertas(a => ({ ...a, [k]: !a[k] }))

  const modoDe = (obj) => () => ({ modo: obj.modo || 'auto', fecha: obj.fecha, hora: obj.hora })
  const pillFotos = (n, extra) => n ? <Pill tono="verde">{n} {n === 1 ? 'foto' : 'fotos'}{extra ? ' · ' + extra : ''}</Pill> : <Pill tono="gris">pendiente</Pill>
  const av = avance(etapas)
  const pend = primeraPendiente(etapas)
  const eliminarTodo = async () => { if (!window.confirm('¿Eliminar el registro de la marca ' + reg.marca + ' con sus ' + totalFotos(etapas) + ' fotos? No se puede deshacer.')) return; try { await api.eliminar({ ...reg, etapas }); onEliminado(reg.id) } catch (e) { setMsg(api.errorLegible(e)) } }

  return (<div style={{ paddingBottom: movil ? 24 : 0 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
      <Btn onClick={onVolver} style={{ padding: '6px 8px' }}><ArrowLeft size={16} /></Btn>
      <div style={{ flex: 1 }}><div style={{ fontFamily: T.disp, fontWeight: 800, fontSize: 18 }}>Marca {reg.marca} <span style={{ color: T.ts, fontWeight: 600, fontSize: 14 }}>· {reg.ot_numero}</span></div><div style={{ fontSize: 12, color: T.ts }}>{reg.cliente || ''}{reg.esquema ? ' · ' + reg.esquema : ''}{(reg.tags || []).length ? ' · ' + reg.tags.join(' · ') : ''}</div></div>
      <Pill tono={av.hechas >= 5 ? 'verde' : 'naranja'}>{av.hechas}/{av.total}</Pill>
      <span style={{ fontSize: 11.5, color: estado === 'error' ? T.r : T.tf }}>{estado === 'guardando' ? 'Guardando…' : estado === 'error' ? 'No se guardó' : 'Guardado'}</span>
    </div>
    {msg && <div style={{ background: T.rs, color: T.r, borderRadius: 8, padding: '8px 12px', fontSize: 12.5, marginBottom: 8 }}>{msg}</div>}
    {(reg.usado_en || []).length > 0 && <div style={{ background: T.bs, color: T.b, borderRadius: 8, padding: '8px 12px', fontSize: 12.5, marginBottom: 8 }}>Ya cargado en {reg.usado_en.map(u => u.docNro || u.tipo).join(', ')}. Si agregas fotos, vuelve a cargarlo desde el protocolo.</div>}

    <Etapa abiertas={abiertas} onToggle={tog} clave="ambiental" titulo="1 · Fotografía ambiental" enCurso={pend === 'ambiental'} estadoPill={pillFotos(etapas.ambiental.fotos.length, etapas.ambiental.hora)}>
      <SelHora obj={etapas.ambiental} onSet={setAmb} />
      <Lecturas obj={etapas.ambiental} onSet={setAmb} leyendo={leyendo === 'ambiental'} onReLeer={reLeer('ambiental', etapas.ambiental.fotos, (e, f) => ({ ...e, ambiental: f(e.ambiental).bloque }))} />
      <Fotos movil={movil} subiendo={subiendo} onSubir={subir} onQuitar={quitar} reg={reg} clave="ambiental" etiqueta="Ambiental" fotos={etapas.ambiental.fotos} modoFn={modoDe(etapas.ambiental)} leerIA={(e, f) => ({ ...e, ambiental: f(e.ambiental).bloque })} poner={(e, n) => { const f = n[0]; return { ...e, ambiental: { ...e.ambiental, fotos: [...e.ambiental.fotos, ...n], fecha: e.ambiental.fecha || f.fecha, hora: e.ambiental.hora || f.hora } } }} sacar={(e, f) => ({ ...e, ambiental: { ...e.ambiental, fotos: e.ambiental.fotos.filter(x => x.path !== f.path) } })} />
    </Etapa>
    <Etapa abiertas={abiertas} onToggle={tog} clave="granallado" titulo="2 · Granallado" enCurso={pend === 'granallado'} estadoPill={pillFotos(etapas.granallado.fotos.length)}>
      <Fotos movil={movil} subiendo={subiendo} onSubir={subir} onQuitar={quitar} reg={reg} clave="granallado" etiqueta="Granallado" fotos={etapas.granallado.fotos} modoFn={() => ({ modo: 'auto' })} poner={(e, n) => ({ ...e, granallado: { fotos: [...e.granallado.fotos, ...n] } })} sacar={(e, f) => ({ ...e, granallado: { fotos: e.granallado.fotos.filter(x => x.path !== f.path) } })} />
    </Etapa>
    {etapas.capas.map((c, i) => (<Etapa key={i} abiertas={abiertas} onToggle={tog} clave={'capa' + i} titulo={(3 + i) + ' · ' + (i === 0 ? 'Primera capa' : i === 1 ? 'Segunda capa' : c.nombre || ('Capa ' + (i + 1)))} enCurso={pend === 'capa' + i} estadoPill={pillFotos(c.fotos.length, c.producto)}>
      <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}><div style={{ flex: 2 }}><Lbl>Producto / esquema de la capa</Lbl><input value={c.producto || ''} onChange={e => setCapa(i, 'producto', e.target.value)} style={inp} placeholder="Ej. REZINC" /></div><div style={{ flex: 1 }}><Lbl>Espesor</Lbl><input value={c.solicitado || ''} onChange={e => setCapa(i, 'solicitado', e.target.value)} style={inp} placeholder="2 a 3 mils" /></div></div>
      <SelHora obj={c} onSet={(k, v) => setCapa(i, k, v)} />
      <div style={{ background: '#FAFBFC', border: '1px solid ' + T.fog2, borderRadius: 10, padding: 10, marginBottom: 10 }}>
        <Lbl>Condiciones ambientales antes de esta capa (por si acaso)</Lbl>
        <Lecturas obj={c.ambiental} onSet={(k, v) => setCapaAmb(i, k, v)} leyendo={leyendo === 'capaAmb' + i} onReLeer={reLeer('capaAmb' + i, c.ambiental.fotos, (e, f) => ({ ...e, capas: e.capas.map((x, j) => j === i ? { ...x, ambiental: f(x.ambiental).bloque } : x) }))} />
        <Fotos movil={movil} subiendo={subiendo} onSubir={subir} onQuitar={quitar} reg={reg} clave={'capaAmb' + i} etiqueta={'Ambiental ' + (i === 0 ? 'primera capa' : i === 1 ? 'segunda capa' : 'capa ' + (i + 1))} max={4} fotos={c.ambiental.fotos} modoFn={modoDe(c)} leerIA={(e, f) => ({ ...e, capas: e.capas.map((x, j) => j === i ? { ...x, ambiental: f(x.ambiental).bloque } : x) })} poner={(e, n) => ({ ...e, capas: e.capas.map((x, j) => j === i ? { ...x, ambiental: { ...x.ambiental, fotos: [...x.ambiental.fotos, ...n] } } : x) })} sacar={(e, f) => ({ ...e, capas: e.capas.map((x, j) => j === i ? { ...x, ambiental: { ...x.ambiental, fotos: x.ambiental.fotos.filter(y => y.path !== f.path) } } : x) })} />
      </div>
      <Fotos movil={movil} subiendo={subiendo} onSubir={subir} onQuitar={quitar} reg={reg} clave={'capa' + i} etiqueta={i === 0 ? 'Primera capa' : i === 1 ? 'Segunda capa' : 'Capa ' + (i + 1)} fotos={c.fotos} modoFn={modoDe(c)} poner={(e, n) => ({ ...e, capas: e.capas.map((x, j) => j === i ? { ...x, fotos: [...x.fotos, ...n], fecha: x.fecha || n[0].fecha, hora: x.hora || n[0].hora } : x) })} sacar={(e, f) => ({ ...e, capas: e.capas.map((x, j) => j === i ? { ...x, fotos: x.fotos.filter(y => y.path !== f.path) } : x) })} />
      {i > 0 && <button type="button" onClick={() => delCapa(i)} style={{ marginTop: 8, border: 'none', background: 'none', color: T.r, fontSize: 12, cursor: 'pointer', fontFamily: 'inherit', fontWeight: 600 }}>Quitar esta capa</button>}
    </Etapa>))}
    <Btn onClick={addCapa} style={{ width: '100%', marginBottom: 8, borderStyle: 'dashed' }}><Plus size={14} /> Agregar otra capa</Btn>
    <Etapa abiertas={abiertas} onToggle={tog} clave="final" titulo={(3 + etapas.capas.length) + ' · Pintura terminada y certificados'} enCurso={pend === 'final'} estadoPill={pillFotos(etapas.final.fotos.length, etapas.certificados.length ? etapas.certificados.length + ' cert.' : '')}>
      <Lbl>Pieza terminada</Lbl>
      <Fotos movil={movil} subiendo={subiendo} onSubir={subir} onQuitar={quitar} reg={reg} clave="final" etiqueta="Pintura terminada" fotos={etapas.final.fotos} modoFn={() => ({ modo: 'auto' })} poner={(e, n) => ({ ...e, final: { fotos: [...e.final.fotos, ...n] } })} sacar={(e, f) => ({ ...e, final: { fotos: e.final.fotos.filter(x => x.path !== f.path) } })} />
      <Lbl style={{ marginTop: 14 }}>Certificados de pintura (opcional · PDF o foto)</Lbl>
      <Fotos movil={movil} subiendo={subiendo} onSubir={subir} onQuitar={quitar} reg={reg} clave="cert" etiqueta="Certificado" accept="image/*,application/pdf" max={6} fotos={etapas.certificados} modoFn={() => ({ modo: 'auto' })} poner={(e, n) => ({ ...e, certificados: [...e.certificados, ...n] })} sacar={(e, f) => ({ ...e, certificados: e.certificados.filter(x => x.path !== f.path) })} />
    </Etapa>
    {av.hechas >= 5 && <div style={{ background: T.gs, color: '#146C40', borderRadius: 10, padding: '10px 12px', fontSize: 12.5, fontWeight: 600, marginTop: 4 }}><Check size={14} style={{ verticalAlign: -2 }} /> Esta marca está lista para cargarse en el protocolo de la {reg.ot_numero} (pestaña Calidad de la OT → «Cargar registro»).</div>}
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 16, gap: 8, flexWrap: 'wrap' }}>
      <button type="button" onClick={eliminarTodo} style={{ border: 'none', background: 'none', color: T.r, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}><Trash2 size={14} /> Eliminar registro</button>
      <Btn tipo="verde" onClick={async () => { await persistir(etapas, true); onVolver() }}>Guardar y volver</Btn>
    </div>
  </div>)
}

function SelHora({ obj, onSet }) {
return (<div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
  <Lbl style={{ margin: 0 }}>Hora</Lbl>
  <div style={{ display: 'inline-flex', border: '1px solid ' + T.line, borderRadius: 999, overflow: 'hidden', fontSize: 12, fontWeight: 700 }}>
    {[['auto', 'Automática'], ['manual', 'Manual']].map(([v, t]) => <button key={v} type="button" onClick={() => onSet('modo', v)} style={{ border: 'none', padding: '6px 12px', background: (obj.modo || 'auto') === v ? T.ink : '#fff', color: (obj.modo || 'auto') === v ? '#fff' : T.ts, cursor: 'pointer', fontFamily: 'inherit', fontWeight: 700 }}>{t}</button>)}
  </div>
  {(obj.modo || 'auto') === 'manual' ? <><input type="date" value={obj.fecha || ''} onChange={e => onSet('fecha', e.target.value)} style={{ ...inp, width: 150 }} /><input type="time" value={obj.hora || ''} onChange={e => onSet('hora', e.target.value)} style={{ ...inp, width: 110 }} /></>
    : <span style={{ fontSize: 12, color: T.ts }}>{obj.fecha ? fmtFecha(obj.fecha) + ' ' + (obj.hora || '') : 'se guarda al subir la foto'}</span>}
</div>)
}

function Fotos({ clave, fotos, poner, sacar, modoFn, etiqueta, accept = 'image/*', max = 12, movil, subiendo, onSubir, onQuitar, reg, leerIA = null }) {
  const refCam = useRef(null), refGal = useRef(null)
  return (<div>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      {fotos.map((f, i) => (<div key={f.path || i} style={{ position: 'relative', width: movil ? 88 : 104, height: movil ? 70 : 80 }}>
        {/\.pdf$/i.test(f.path || f.nombre || '') ? <a href={f.url} target="_blank" rel="noreferrer" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', border: '1px solid ' + T.line, borderRadius: 8, fontSize: 10.5, color: T.b, textDecoration: 'none', padding: 4, textAlign: 'center' }}><FileText size={18} />{(f.nombre || 'PDF').slice(0, 22)}</a>
          : <img src={f.url} alt={(reg.ot_numero + ' · Marca ' + reg.marca + ' · ' + etiqueta + ' · ' + fmtFecha(f.fecha) + ' ' + (f.hora || '') + (f.modo === 'manual' ? ' (hora manual)' : ' (hora automática)'))} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 8, display: 'block', cursor: 'zoom-in' }} />}
        <span style={{ position: 'absolute', left: 5, bottom: 5, background: 'rgba(0,0,0,.62)', color: '#fff', fontSize: 9.5, padding: '2px 6px', borderRadius: 999, fontWeight: 600, pointerEvents: 'none' }}>{f.hora || ''}{f.modo === 'manual' ? ' · manual' : ' · auto'}</span>
        <button type="button" onClick={() => onQuitar(f, e => sacar(e, f))} aria-label="Quitar foto" style={{ position: 'absolute', right: -6, top: -6, width: 20, height: 20, borderRadius: '50%', background: T.r, color: '#fff', border: '2px solid #fff', fontSize: 11, cursor: 'pointer', lineHeight: '14px', padding: 0 }}>×</button>
      </div>))}
      {fotos.length < max && <>
        <button type="button" disabled={subiendo === clave} onClick={() => refGal.current && refGal.current.click()} style={{ width: movil ? 88 : 104, height: movil ? 70 : 80, border: '2px dashed #CBD2DA', borderRadius: 8, background: '#FAFBFC', color: T.ts, fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2 }}>{subiendo === clave ? 'Subiendo…' : <><ImageIcon size={18} color={T.o} />Galería</>}</button>
        <input ref={refGal} type="file" accept={accept} multiple style={{ display: 'none' }} onChange={e => { onSubir(clave, e.target.files, { poner, modoFn, leerIA }); e.target.value = '' }} />
        <input ref={refCam} type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={e => { onSubir(clave, e.target.files, { poner, modoFn, leerIA }); e.target.value = '' }} />
      </>}
    </div>
    {fotos.length < max && accept === 'image/*' && <button type="button" disabled={subiendo === clave} onClick={() => refCam.current && refCam.current.click()} style={{ marginTop: 10, width: '100%', border: 'none', background: T.o, color: '#fff', fontWeight: 800, fontSize: 14, padding: 13, borderRadius: 12, cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}><Camera size={18} /> {subiendo === clave ? 'Subiendo…' : 'Tomar foto · ' + etiqueta.toLowerCase()}</button>}
  </div>)
}

function Etapa({ clave, titulo, estadoPill, children, enCurso, abiertas, onToggle }) {
return (<div style={{ border: '1px solid ' + (enCurso ? T.o : T.line), borderRadius: 12, marginBottom: 8, overflow: 'hidden', background: '#fff' }}>
  <button type="button" onClick={() => onToggle(clave)} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '11px 12px', border: 'none', background: enCurso ? '#FFFAF6' : '#FAFBFC', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 700, fontSize: 13.5, color: T.t, textAlign: 'left' }}><span>{titulo}</span><span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>{estadoPill}{abiertas[clave] ? <ChevronUp size={15} color={T.tf} /> : <ChevronDown size={15} color={T.tf} />}</span></button>
  {abiertas[clave] && <div style={{ padding: '10px 12px', borderTop: '1px solid ' + T.fog }}>{children}</div>}
</div>)
}

// Humedad, T° ambiente, T° pieza y punto de rocío. Si vinieron de la IA quedan marcados hasta que alguien los confirme.
function Lecturas({ obj = {}, onSet, leyendo, onReLeer }) {
  const ia = obj.leido === 'ia' && !obj.revisado
  const campo = (k, lbl) => <div style={{ flex: 1, minWidth: 70 }}><Lbl>{lbl}</Lbl><input value={obj[k] || ''} onChange={e => onSet(k, e.target.value)} style={{ ...inp, borderColor: ia && obj[k] ? T.o : T.line, background: ia && obj[k] ? '#FFFAF6' : '#fff' }} inputMode="decimal" placeholder="—" /></div>
  return (<div style={{ marginBottom: 8 }}>
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{campo('humedad', '% Humedad')}{campo('tAmbiente', 'T° amb.')}{campo('tPieza', 'T° pieza')}{campo('ptoRocio', 'Pto. rocío')}</div>
    {leyendo ? <div style={{ fontSize: 12, color: T.od, marginTop: 6, display: 'flex', alignItems: 'center', gap: 6 }}><Sparkles size={14} /> Leyendo la foto del instrumento con IA…</div>
      : ia ? <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 6, fontSize: 12 }}><span style={{ color: T.od, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}><Sparkles size={13} /> Leído de la foto{obj.lecturaIA && obj.lecturaIA.confianza !== 'alta' ? ' (revisar con cuidado)' : ''}: ¿está bien?</span><button type="button" onClick={() => onSet('revisado', true)} style={{ border: '1px solid ' + T.g, background: T.gs, color: '#146C40', borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>✓ Correcto</button><button type="button" onClick={onReLeer} style={{ border: '1px solid ' + T.line, background: '#fff', color: T.ts, borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Leer de nuevo</button></div>
      : <div style={{ fontSize: 11.5, color: T.tf, marginTop: 4 }}>{obj.leido === 'ia' ? 'Valores leídos de la foto y confirmados. ' : ''}Al subir la foto del instrumento, la IA llena estos valores sola; también se pueden escribir a mano.{(obj.fotos || []).length && !obj.leido ? <> <button type="button" onClick={onReLeer} style={{ border: 'none', background: 'none', color: T.b, cursor: 'pointer', fontFamily: 'inherit', fontSize: 11.5, padding: 0, fontWeight: 700 }}>Leer la foto con IA</button></> : null}</div>}
  </div>)
}

function primeraPendiente(e) {
  if (!e.ambiental.fotos.length) return 'ambiental'
  if (!e.granallado.fotos.length) return 'granallado'
  const i = e.capas.findIndex(c => !c.fotos.length); if (i >= 0) return 'capa' + i
  if (!e.final.fotos.length) return 'final'
  return 'final'
}
