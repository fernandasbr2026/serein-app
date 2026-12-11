// Módulo Avance de Obra + Portal Cliente · vista interna.
// Conformidad con la maqueta de Gerencia de Proyectos (documento del
// 2026-11-30): al abrir se ve la LISTA de todas las OT (E1); dentro de una OT
// el botón «Compartir con el cliente» está a la vista (E3) y las vistas
// siguen el orden de la maqueta (Comando · Modelo 3D · Procesos · EDP · Libro
// · Documentos y calidad · Registros · Carga · Configuración; Propuestas al
// final porque la maqueta no la tenía y producción sí).
//
// Reglas de arquitectura: nada de app_state ni sync.js (tablas propias en el
// esquema `avance`, ver api.js); todo cálculo sale de calc.js; se carga
// perezosamente desde Dashboard.jsx.
import React, { useState, useEffect, useMemo, useCallback, lazy, Suspense } from 'react'
import { Bell, Plus, RefreshCw, Eye, Columns2, PanelLeft, Upload, MessageSquare, Share2, ArrowLeft, Search, FileText, Copy, Mail, Link2 } from 'lucide-react'
import * as api from './api.js'
import { resumenOT, fmtPct, fmtCLP, fmtMM, fmtFecha, hoyISO, sumarDias, dias, avancePorZona, puntosCurva, PLANTILLA_PROCESOS, PARTIDAS, PARTIDAS_NOMBRE } from './calc.js'
import { S, Card, Eyebrow, Pill, Btn, inp, Campo, Nota, Aviso, Switch, Luz, Estanque, Barras, Dona, Curva, Kpi, TabsNum, colorProceso, COLOR_PARTIDA, EstilosMaqueta, useFuentesMaqueta } from './ui.jsx'
import VistaCliente from './VistaCliente.jsx'
import { PanelProcesos, PanelEDP, PanelLibro, PanelDocumentos, PanelRegistros, PanelCarga, PanelPropuestas } from './AvancePaneles.jsx'
import { informeAvance, informeEDP } from './informes.js'
import ChatMaestro from './ChatMaestro.jsx'
// Three.js solo se descarga al abrir la pestaña 3D.
const Modelo3D = lazy(() => import('./Modelo3D.jsx'))

// Orden de la maqueta; Propuestas (solo producción) va al final para no mover la numeración 01-09.
const TABS = [{ id: 'comando', t: 'Comando' }, { id: 'modelo', t: 'Modelo 3D' }, { id: 'procesos', t: 'Procesos y liberaciones' }, { id: 'edp', t: 'EDP' }, { id: 'libro', t: 'Libro de obra' }, { id: 'docs', t: 'Documentos y calidad' }, { id: 'registros', t: 'Registros' }, { id: 'carga', t: 'Carga de avance' }, { id: 'config', t: 'Configuración' }, { id: 'propuestas', t: 'Propuestas' }]
const num = v => { const n = Number(String(v ?? '').replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0 }
const ENTRADA = 'https://app.sereinspa.com'

export default function AvanceModule({ ots: otsERP = [], email }) {
  const [lista, setLista] = useState([])
  const [otId, setOtId] = useState('') // '' = lista de OT (E1: nunca una OT preseleccionada)
  const [datos, setDatos] = useState(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('comando')
  const [vista, setVista] = useState('interna') // 'interna' | 'ambas' | 'cliente'
  const [wizard, setWizard] = useState(false)
  const [compartir, setCompartir] = useState(false)
  const [userId, setUserId] = useState(null)
  const [ultima, setUltima] = useState(null)
  const [actualizando, setActualizando] = useState(false)
  const [ultimoResultado, setUltimoResultado] = useState(null)
  const [chat, setChat] = useState(false)

  useFuentesMaqueta()
  useEffect(() => { api.usuarioActual().then(u => setUserId(u?.id || null)) }, [])
  const cargarLista = useCallback(async () => {
    try { const rows = await api.listaOts(); setLista(rows); setError(''); return rows } catch (e) { setError(api.errorLegible(e)); return [] } finally { setCargando(false) }
  }, [])
  useEffect(() => { cargarLista() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const recargar = useCallback(() => {
    if (!otId) { setDatos(null); return }
    api.cargarOT(otId).then(d => { setDatos(d); setUltima(new Date()); setError('') }).catch(e => setError(api.errorLegible(e)))
  }, [otId])
  useEffect(() => { recargar(); if (!otId) cargarLista() }, [otId, recargar]) // eslint-disable-line react-hooks/exhaustive-deps
  // Refresco de respaldo cada 60 s + tiempo real: cualquier cambio en las tablas de la OT recarga (con un pequeño retardo para agrupar ráfagas).
  useEffect(() => { const id = setInterval(recargar, 60000); return () => clearInterval(id) }, [recargar])
  useEffect(() => {
    if (!otId) return
    let t = null
    const parar = api.escucharOT(otId, () => { clearTimeout(t); t = setTimeout(recargar, 700) })
    return () => { clearTimeout(t); parar() }
  }, [otId, recargar])
  const abrir = id => { setOtId(id); setTab('comando'); setUltimoResultado(null); setChat(false); setCompartir(false) }
  const volver = () => { setOtId(''); setChat(false); setCompartir(false) }
  const actualizarProyecto = async () => {
    if (!otId || actualizando) return
    setActualizando(true); setUltimoResultado(null)
    try {
      const r = await api.actualizarProyecto(otId)
      const pl = (n, u, p) => n + ' ' + (n === 1 ? u : p)
      const partes = [pl(r.propuestas, 'propuesta nueva', 'propuestas nuevas'), pl(r.archivos_leidos, 'archivo de Drive leído', 'archivos de Drive leídos') + (r.archivos_en_carpeta ? ' (' + r.archivos_en_carpeta + ' en la carpeta)' : ''), pl(r.correos, 'correo', 'correos')]
      if (r.duplicadas) partes.push(r.duplicadas + ' ya propuestas antes')
      setUltimoResultado({ ok: true, texto: partes.join(' · ') + (r.avisos && r.avisos.length ? '\n' + r.avisos.join('\n') : '') })
      setTab('propuestas')
    } catch (e) { setUltimoResultado({ ok: false, texto: api.errorLegible(e) }) } finally { setActualizando(false); recargar() }
  }

  const res = useMemo(() => (datos && datos.ot ? resumenOT(datos) : null), [datos])
  const alertasNoLeidas = (datos?.alertas || []).filter(a => !a.leida).length
  const pendientesCliente = (datos?.aprobaciones || []).filter(a => a.estado === 'pend').length
  const nPropuestas = (datos?.propuestas || []).length
  const tabs = TABS.map(t => ({ ...t, n: t.id === 'libro' ? pendientesCliente : t.id === 'propuestas' ? nPropuestas : 0 }))

  if (cargando) return <div className="av-raiz" style={{ padding: 28, color: S.textFaint, fontSize: 13, minHeight: '60vh', fontFamily: S.fontMono }}><EstilosMaqueta />▸ Enlace con el módulo de avance…</div>

  // ---------- Lista de todas las OT (E1) ----------
  if (!otId) {
    return (
      <div className="av-raiz av-vista" style={{ padding: '20px 22px 60px', fontFamily: S.fontBody, color: S.text, minHeight: '100%', borderRadius: 4 }}>
        <EstilosMaqueta /><style>{'@keyframes girar{to{transform:rotate(360deg)}}'}</style>
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div><Eyebrow>SEREIN · Control de obra</Eyebrow><div style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 30, marginTop: 4, letterSpacing: '.04em', textTransform: 'uppercase', lineHeight: 1 }}>Proyectos <span style={{ color: S.orange }}>en avance</span></div></div>
          <Btn tipo="p" onClick={() => setWizard(true)}><Plus size={13} /> Nueva OT</Btn>
        </div>
        {error && <div style={{ marginTop: 12 }}><Aviso>{error}</Aviso></div>}
        <ListaOTs lista={lista} onAbrir={abrir} onNueva={() => setWizard(true)} />
        {wizard && <NuevaOT otsERP={otsERP} onCerrar={() => setWizard(false)} onCreada={async id => { setWizard(false); await cargarLista(); abrir(id); setTab('config') }} />}
      </div>
    )
  }

  // ---------- Una OT ----------
  const cabecera = (
    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
      <div style={{ minWidth: 0 }}>
        <button onClick={volver} style={{ border: 0, background: 'none', padding: 0, color: S.textSoft, fontSize: 12, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5, fontFamily: S.fontBody }}><ArrowLeft size={13} /> Todas las OT</button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4, flexWrap: 'wrap' }}>
          <div style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 26, lineHeight: 1, letterSpacing: '.04em', textTransform: 'uppercase' }}><span style={{ color: S.orange }}>{datos?.ot?.codigo}</span> · {datos?.ot?.nombre}</div>
          {datos?.ot && (datos.ot.portal_publicado ? <Pill tono="verde">portal publicado</Pill> : <Pill tono="gris">portal sin publicar</Pill>)}
          {datos?.ot?.terminada && <Pill tono="azul">terminada</Pill>}
        </div>
        {datos?.ot && res && (
          <div style={{ display: 'flex', flexWrap: 'wrap', border: '1px solid ' + S.line, background: S.panel2 + 'CC', marginTop: 10, width: 'fit-content', maxWidth: '100%' }}>
            {[['Cliente', datos.ot.cliente || 'Sin cliente'], ['Inicio vigente', fmtFecha(res.plazo?.inicio)], ['Término vigente', fmtFecha(res.plazo?.termino)], ['Día', (res.plazo?.diaActual ?? '—') + ' de ' + datos.ot.plazo_dias], ['Alcance', Number(datos.ot.kg_contrato || 0).toLocaleString('es-CL') + ' kg']].map(([k, v]) => (
              <span key={k} style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: '7px 14px 8px', borderRight: '1px solid ' + S.line, fontFamily: S.fontDisplay, fontSize: 9, letterSpacing: '.2em', color: S.textFaint, textTransform: 'uppercase' }}>{k}<b style={{ fontFamily: S.fontMono, fontSize: 12.5, letterSpacing: '.02em', color: S.text, fontWeight: 500, textTransform: 'none' }}>{v}</b></span>
            ))}
            <span style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 14px', fontFamily: S.fontMono, fontSize: 11 }}><span className="av-enlace"><i />ENLACE ACTIVO</span><span style={{ color: S.textFaint }}>{ultima ? ultima.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' }) : ''}</span></span>
          </div>
        )}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-end' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <Btn tipo="g" disabled={!datos?.ot} onClick={() => setCompartir(true)} title="Invita al cliente por correo o copia el enlace a su portal"><Share2 size={13} /> Compartir con el cliente</Btn>
          <Btn tipo="p" title="Relee la carpeta de Drive y los correos del cliente y deja propuestas para que confirmes" disabled={!datos?.ot || actualizando} onClick={actualizarProyecto}><RefreshCw size={13} style={actualizando ? { animation: 'girar 1s linear infinite' } : null} /> {actualizando ? 'Leyendo Drive y correos…' : 'Actualizar proyecto'}</Btn>
          <Btn disabled={!datos?.ot} onClick={() => datos?.ot && res && informeAvance({ datos, res, version: 'interna' })} title="Informe de avance en PDF (versión interna)"><FileText size={13} /> Informe</Btn>
          <Btn disabled={!datos?.ot} onClick={() => datos?.ot && res && informeAvance({ datos, res, version: 'cliente' })} title="Informe de avance en PDF tal como lo ve el cliente"><FileText size={13} /> Informe cliente</Btn>
          <Btn onClick={() => setTab('carga')}><Upload size={13} /> Cargar avance</Btn>
          <Btn tipo={chat ? 'p' : undefined} disabled={!datos?.ot} onClick={() => setChat(v => !v)} title="Pregunta en lenguaje natural sobre la OT; los cambios que pidas quedan como propuestas"><MessageSquare size={13} /> Chat</Btn>
          <Btn onClick={() => setTab('libro')} style={{ position: 'relative' }}><Bell size={13} /> Alertas{alertasNoLeidas > 0 && <span style={{ background: S.red, color: '#fff', borderRadius: 10, fontSize: 10, padding: '0 6px', marginLeft: 2, fontFamily: S.fontMono, boxShadow: '0 0 10px ' + S.red }}>{alertasNoLeidas}</span>}</Btn>
        </div>
        <div style={{ display: 'inline-flex', border: '1px solid ' + S.line }}>
          {[['interna', 'Interna', PanelLeft], ['ambas', 'Lado a lado', Columns2], ['cliente', 'Cliente', Eye]].map(([v, t, I]) => (
            <button key={v} onClick={() => setVista(v)} style={{ border: 0, padding: '6px 12px', fontSize: 11, fontWeight: 600, letterSpacing: '.14em', textTransform: 'uppercase', fontFamily: S.fontDisplay, display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer', background: vista === v ? S.orange : 'transparent', color: vista === v ? S.onOrange : S.textFaint }}><I size={12} /> {t}</button>
          ))}
        </div>
      </div>
    </div>
  )

  return (
    <div className="av-raiz" style={{ padding: '20px 22px 60px', fontFamily: S.fontBody, color: S.text, minHeight: '100%', borderRadius: 4 }}>
      <EstilosMaqueta /><style>{'@keyframes girar{to{transform:rotate(360deg)}}'}</style>
      {cabecera}
      {error && <div style={{ marginTop: 12 }}><Aviso>{error}</Aviso></div>}
      {ultimoResultado && tab !== 'propuestas' && <div style={{ marginTop: 12 }}><Aviso tono={ultimoResultado.ok ? 'verde' : 'rojo'}>{ultimoResultado.texto}</Aviso></div>}
      {datos?.ot && res && (
        <>
          <div style={{ marginTop: 14 }}><TabsNum tabs={tabs} sel={tab} onSel={setTab} /></div>
          <div style={{ display: 'grid', gridTemplateColumns: vista === 'ambas' ? 'minmax(0, 1.55fr) minmax(320px, 1fr)' : '1fr', gap: 18, marginTop: 16, alignItems: 'start' }}>
            {vista !== 'cliente' && (
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}><span style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 14 }}>Interno · tú editas</span><Nota>administrador y operadores</Nota></div>
                {tab === 'comando' && <PanelComando datos={datos} res={res} recargar={recargar} irA={setTab} />}
                {tab === 'propuestas' && <PanelPropuestas datos={datos} res={res} recargar={recargar} onActualizar={actualizarProyecto} actualizando={actualizando} ultimoResultado={ultimoResultado} />}
                {tab === 'procesos' && <PanelProcesos datos={datos} res={res} recargar={recargar} />}
                {tab === 'edp' && <PanelEDP datos={datos} res={res} recargar={recargar} onPDF={edp => informeEDP({ datos, res, edp })} />}
                {tab === 'libro' && <PanelLibro datos={datos} res={res} recargar={recargar} userId={userId} />}
                {tab === 'docs' && <PanelDocumentos datos={datos} recargar={recargar} />}
                {tab === 'registros' && <PanelRegistros datos={datos} />}
                {tab === 'modelo' && <Suspense fallback={<Nota>Cargando el modelo 3D…</Nota>}><Modelo3D datos={datos} res={res} geometria={datos.ot.geometria} onCambio={recargar} onGuardarGeometria={async g => { try { await api.actualizarOT(datos.ot.id, { geometria: g }); recargar() } catch (e) { setError(api.errorLegible(e)) } }} /></Suspense>}
                {tab === 'carga' && <PanelCarga datos={datos} res={res} recargar={recargar} userId={userId} />}
                {tab === 'config' && <PanelConfig datos={datos} res={res} recargar={recargar} otsERP={otsERP} onCompartir={() => setCompartir(true)} />}
              </div>
            )}
            {vista !== 'interna' && (
              <div style={{ position: vista === 'ambas' ? 'sticky' : 'static', top: 12, maxWidth: vista === 'cliente' ? 720 : 'none', margin: vista === 'cliente' ? '0 auto' : 0, width: '100%' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}><span style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 14 }}>Cliente · solo ve y responde</span><Nota>{datos.ot.portal_publicado ? 'así lo ve hoy' : 'así lo verá cuando publiques'}</Nota></div>
                <div style={{ border: '1px solid ' + S.orange, padding: 10, boxShadow: S.shadowMd, background: S.bg }}><VistaCliente datos={datos} resumen={res} modo="preview" usuario={datos.ot.cliente} /></div>
                <Nota style={{ marginTop: 8 }}><b style={{ color: S.text }}>La separación la hace la base de datos</b>, no la pantalla: el cliente recibe solo lo publicado y nada marcado interno, aunque conozca la dirección.</Nota>
              </div>
            )}
          </div>
        </>
      )}
      {chat && datos?.ot && <ChatMaestro otId={datos.ot.id} otCodigo={datos.ot.codigo} resumen={res} onCerrar={() => setChat(false)} onPropuestas={() => { recargar(); setTab('propuestas') }} />}
      {compartir && datos?.ot && res && <CompartirCliente datos={datos} res={res} recargar={recargar} onCerrar={() => setCompartir(false)} />}
    </div>
  )
}

/* ---------------- Lista de OT (E1) ---------------- */
function ListaOTs({ lista, onAbrir, onNueva }) {
  const [q, setQ] = useState('')
  const [filtro, setFiltro] = useState('curso') // curso | todas | terminadas | publicado
  const hoy = hoyISO()
  const filas = useMemo(() => lista.map(x => {
    let r = null
    try { r = resumenOT({ ot: x.ot, procesos: x.procesos || [], partidas: [], libro: x.libro || [], aprobaciones: [], partes: [] }, hoy) } catch (e) { r = null }
    return { ...x, r }
  }), [lista, hoy])
  const texto = q.trim().toLowerCase()
  const visibles = filas.filter(x => {
    if (filtro === 'curso' && x.ot.terminada) return false
    if (filtro === 'terminadas' && !x.ot.terminada) return false
    if (filtro === 'publicado' && !x.ot.portal_publicado) return false
    if (!texto) return true
    return [x.ot.codigo, x.ot.nombre, x.ot.cliente].some(v => String(v || '').toLowerCase().includes(texto))
  })
  const F = ({ k, t }) => <button onClick={() => setFiltro(k)} style={{ border: '1px solid ' + (filtro === k ? S.orange : S.line), background: filtro === k ? S.orange : 'transparent', color: filtro === k ? S.onOrange : S.textFaint, padding: '5px 12px', fontSize: 11, fontWeight: 600, letterSpacing: '.14em', textTransform: 'uppercase', cursor: 'pointer', fontFamily: S.fontDisplay }}>{t}</button>
  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: 420 }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: S.textFaint }} />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar por código, nombre o cliente" style={{ ...inp, paddingLeft: 30 }} />
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}><F k="curso" t="En curso" /><F k="publicado" t="Portal publicado" /><F k="terminadas" t="Terminadas" /><F k="todas" t="Todas" /></div>
        <Nota style={{ marginLeft: 'auto' }}>{visibles.length} de {lista.length} OT</Nota>
      </div>
      {lista.length === 0 && (
        <Card style={{ marginTop: 16 }}><div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 260 }}><div style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 16 }}>Todavía no hay proyectos en el módulo de avance</div><Nota style={{ marginTop: 4 }}>Crea la primera OT con el asistente: en 4 pasos defines el contrato, la carpeta de Drive y los correos del cliente. Los procesos se crean con la plantilla de Gerencia y después los ajustas.</Nota></div>
          <Btn tipo="p" onClick={onNueva}><Plus size={13} /> Nueva OT</Btn>
        </div></Card>
      )}
      {lista.length > 0 && visibles.length === 0 && <Nota style={{ marginTop: 16 }}>Ninguna OT coincide con el filtro.</Nota>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 14, marginTop: 14 }}>
        {visibles.map(x => {
          const o = x.ot, r = x.r
          const pend = Number(x.alertas_pendientes || 0) + Number(x.aprobaciones_pendientes || 0) + Number(x.propuestas_pendientes || 0)
          return (
            <div key={o.id} role="button" tabIndex={0} onClick={() => onAbrir(o.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onAbrir(o.id) } }}
              className="av-panel av-fila" style={{ padding: '14px 16px', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 10, opacity: o.terminada ? .75 : 1, animationDelay: (visibles.indexOf(x) * 60) + 'ms' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 16, lineHeight: 1.15 }}><span style={{ color: S.orange }}>{o.codigo}</span> · {o.nombre}</div>
                  <div style={{ fontSize: 12, color: S.textSoft, marginTop: 2 }}>{o.cliente || 'Sin cliente'}</div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-end' }}>
                  {o.portal_publicado ? <Pill tono="verde">portal publicado</Pill> : <Pill tono="gris">sin publicar</Pill>}
                  {o.terminada && <Pill tono="azul">terminada</Pill>}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                <div style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 30, lineHeight: 1, color: S.orange, textShadow: '0 0 18px #E8772288', fontVariantNumeric: 'tabular-nums' }}>{r ? fmtPct(r.real) : '—'}</div>
                <div style={{ flex: 1 }}>
                  <div style={{ height: 8, background: S.fog2, overflow: 'hidden', WebkitMask: 'repeating-linear-gradient(90deg,#000 0 5px,transparent 5px 7px)', mask: 'repeating-linear-gradient(90deg,#000 0 5px,transparent 5px 7px)' }}><div style={{ height: '100%', width: Math.round((r?.real || 0) * 100) + '%', background: S.orange }} /></div>
                  <div style={{ fontSize: 11, color: S.textFaint, marginTop: 4 }}>programa a hoy {r ? fmtPct(r.plan) : '—'}</div>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 12 }}>
                <div><Eyebrow>Término vigente</Eyebrow><b>{fmtFecha(r?.plazo?.termino)}</b></div>
                <div><Eyebrow>Último parte</Eyebrow><b>{x.ultimo_parte ? fmtFecha(x.ultimo_parte) : 'sin partes'}</b></div>
                <div><Eyebrow>Pendientes</Eyebrow>{pend > 0 ? <b style={{ color: S.red }}>{pend}</b> : <span style={{ color: S.textFaint }}>ninguno</span>}<span style={{ color: S.textFaint }}> {x.alertas_pendientes > 0 && `· ${x.alertas_pendientes} alertas`}{x.aprobaciones_pendientes > 0 && ` · ${x.aprobaciones_pendientes} del cliente`}{x.propuestas_pendientes > 0 && ` · ${x.propuestas_pendientes} propuestas`}</span></div>
                <div><Eyebrow>Acceso cliente</Eyebrow><b>{Number(x.clientes || 0) > 0 ? x.clientes + ' usuario' + (x.clientes > 1 ? 's' : '') : 'sin acceso'}</b></div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* ---------------- 01 · Comando ---------------- */
function PanelComando({ datos, res, recargar, irA }) {
  const ot = datos.ot, hoy = res.hoy
  const [enviandoCorreo, setEnviandoCorreo] = useState(false)
  const [msgCorreo, setMsgCorreo] = useState('')
  const libDe = (pid, tipo) => (datos.liberaciones || []).find(l => l.proceso_id === pid && l.tipo === tipo)
  // Curva: programa en 20 cortes del plazo vigente; real = serie agregada de los partes (avance.serie_avance) rematada con el avance de hoy. La misma función pinta la curva del cliente (R4: una sola cifra).
  const curva = useMemo(() => puntosCurva(res, datos.serie || []), [res, datos.serie])
  const alertas = (datos.alertas || []).slice(0, 6)
  const pendientes = (datos.aprobaciones || []).filter(a => a.estado === 'pend')
  // R8: por zona, cada proceso por separado (nunca se suman kg de procesos distintos).
  const zonas = useMemo(() => avancePorZona(datos.partes, datos.procesos).slice(0, 8), [datos.partes, datos.procesos])
  const ritmoTxt = res.ritmo ? res.ritmo.toLocaleString('es-CL', { maximumFractionDigits: 1 }) + ' t/sem' : '—'
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {res.sinPartesDesde && <Aviso tono="naranja">Sin partes desde el {fmtFecha(res.sinPartesDesde)} ({res.diasSinPartes} días). El ritmo medido se mantiene en {ritmoTxt}: carga los partes de taller para que la proyección vuelva a moverse.</Aviso>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
        <Kpi acento l="Avance físico" v={fmtPct(res.real)} s={'programa a hoy ' + fmtPct(res.plan) + ' · ' + (res.real >= res.plan ? '+' : '') + ((res.real - res.plan) * 100).toLocaleString('es-CL', { maximumFractionDigits: 1 }) + ' pts'}>
          <div style={{ marginTop: 8 }}><Barras datos={res.procesos.map(p => ({ l: p.codigo, v: p.avance, t: fmtPct(p.avance), color: colorProceso(p) }))} alto={40} /></div>
        </Kpi>
        <Kpi l="Plazo" v={res.plazo ? res.plazo.diaActual + ' / ' + ot.plazo_dias : '—'} s={res.plazo ? 'días · término ' + fmtFecha(res.plazo.termino) + (res.plazo.renovacion ? ' · renovado' : '') : 'falta el inicio'} />
        <Kpi l="Ritmo medido" v={ritmoTxt} s={res.sinPartesDesde ? 'sin partes desde ' + fmtFecha(res.sinPartesDesde) : res.ritmoRequerido && Number.isFinite(res.ritmoRequerido) ? 'necesario ' + res.ritmoRequerido.toLocaleString('es-CL', { maximumFractionDigits: 1 }) + ' t/sem' : 'se mide con los partes'} />
        <Kpi l="Término proyectado" v={res.proy.termino ? fmtFecha(res.proy.termino) : '—'} s={res.proy.termino ? (res.atraso > 0 ? res.atraso + ' días de atraso · multa ' + fmtMM(res.multa) : 'dentro del plazo') : 'necesita ritmo medido'} />
        <Kpi oscuro l="Cobrable (bruto)" v={fmtMM(res.bruto)} s={(datos.edp || []).length + ' EDP · espera del cliente ' + res.espera + ' días'} />
      </div>

      <Card title="Cadena de procesos" right={<Btn tipo="s" onClick={() => irA('procesos')}>Editar procesos →</Btn>}>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(1, datos.procesos.length)}, 1fr)`, gap: 6 }}>
          {res.procesos.map((rp, i) => { const p = datos.procesos[i]; const col = colorProceso(p); return (
            <div key={p.id} className="av-fila" style={{ textAlign: 'center', border: '1px solid ' + S.line, borderTop: '2px solid ' + col, background: S.panel2, padding: '7px 3px 6px', position: 'relative', animationDelay: (i * 50) + 'ms' }}>
              {i < datos.procesos.length - 1 && <span style={{ position: 'absolute', right: -8, top: 14, width: 6, height: 6, borderTop: '1.5px solid ' + S.textSoft, borderRight: '1.5px solid ' + S.textSoft, transform: 'rotate(45deg)', zIndex: 2 }} />}
              <div style={{ fontFamily: S.fontDisplay, fontWeight: 800, color: col, fontSize: 12 }}>{p.codigo}</div>
              <div style={{ display: 'flex', justifyContent: 'center' }}><Estanque p={rp} plan={res.plazo ? Math.max(0, Math.min(1, (dias(sumarDias(rp.planInicio, res.plazo.desplazamiento), hoy)) / Math.max(1, dias(rp.planInicio, rp.planFin)))) : 0} color={col} alto={86} /></div>
              <div style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 13 }}>{fmtPct(rp.avance)}</div>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 7, marginTop: 3 }}><Luz estado={libDe(p.id, 'interna')?.estado} etiqueta="INT" /><Luz estado={libDe(p.id, 'externa')?.estado} etiqueta="EXT" /></div>
            </div>) })}
        </div>
      </Card>

      <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 14 }}>
        <Card title="Curva de avance · programa (gris) vs. real (naranja)" right={res.plazo ? 'del ' + fmtFecha(res.plazo.inicio) + ' al ' + fmtFecha(res.plazo.termino) : ''}>
          <Curva puntos={curva} alto={120} />
          <div style={{ display: 'flex', gap: 14, marginTop: 6, fontSize: 11, color: S.textSoft }}><span><i style={{ display: 'inline-block', width: 14, height: 2, background: S.plan, verticalAlign: 'middle', marginRight: 5 }} />programa</span><span><i style={{ display: 'inline-block', width: 14, height: 3, background: S.orange, verticalAlign: 'middle', marginRight: 5 }} />real</span><span style={{ marginLeft: 'auto' }}>índice de cumplimiento {res.spi.toLocaleString('es-CL', { maximumFractionDigits: 2 })}</span></div>
        </Card>
        <Card title="Plazo consumido" right={res.plazo?.diasDetencion ? res.plazo.diasDetencion + ' días de detención' : null}>
          <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
            <Dona pct={res.plazo?.plazoConsumido || 0} color={res.atraso > 0 ? S.red : S.orange} texto={fmtPct(res.plazo?.plazoConsumido || 0)} />
            <div style={{ fontSize: 12, color: S.textSoft, lineHeight: 1.6 }}>Inicio vigente <b style={{ color: S.text }}>{fmtFecha(res.plazo?.inicio)}</b><br />Término vigente <b style={{ color: S.text }}>{fmtFecha(res.plazo?.termino)}</b><br />Multa por día <b style={{ color: S.text }}>{fmtCLP(ot.multa_dia)}</b></div>
          </div>
        </Card>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        <Card title="Alertas y pendientes" right={<><Btn tipo="s" disabled={enviandoCorreo} title="Manda por correo a Gerencia las alertas críticas y los avisos que aún no se enviaron (el cron lo hace solo cada hora)" onClick={async () => { setEnviandoCorreo(true); setMsgCorreo(''); try { const r = await api.enviarAlertasCorreo(); setMsgCorreo(r.correos ? r.correos + ' correo' + (r.correos === 1 ? '' : 's') + ' enviado' + (r.correos === 1 ? '' : 's') + ' (' + r.enviadas + ' alertas)' : 'Nada pendiente de enviar' + (r.creadas ? ' · ' + r.creadas + ' alerta(s) de vencimiento creadas' : '') + (r.actualizadas ? ' · ' + r.actualizadas + ' actualizada(s)' : '')) } catch (e) { setMsgCorreo('ERROR: ' + api.errorLegible(e)) } finally { setEnviandoCorreo(false); recargar() } }}>{enviandoCorreo ? 'Enviando…' : 'Enviar avisos ahora'}</Btn><Btn tipo="s" onClick={() => irA('libro')}>Libro de obra →</Btn></>}>
          {msgCorreo && <div style={{ fontSize: 11.5, color: msgCorreo.startsWith('ERROR') ? S.red : S.green, marginBottom: 6 }}>{msgCorreo}</div>}
          {(datos.propuestas || []).length > 0 && <div onClick={() => irA('propuestas')} style={{ cursor: 'pointer', marginBottom: 8, padding: '9px 12px', border: '1px solid ' + S.orange, background: S.orangeSoft, fontSize: 12.5, boxShadow: '0 0 18px #E8772222' }}><b>{datos.propuestas.length} propuesta{datos.propuestas.length === 1 ? '' : 's'} del sistema</b> esperan tu confirmación · ver →</div>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            {pendientes.map(a => { const vencida = a.vence && a.vence < hoy; return (
              <div key={a.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 10px', border: '1px solid ' + S.line, background: S.panel2 }}>
                <span style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, background: vencida ? S.red : S.amber, boxShadow: '0 0 8px ' + (vencida ? S.red : S.amber) }} />
                <div style={{ fontSize: 12 }}>{vencida ? 'Vencida: ' : 'Esperando al cliente: '}<b>{a.libro_obra?.titulo || a.clase}</b><div style={{ color: S.textFaint, fontSize: 11 }}>{a.vence ? 'respuesta hasta ' + fmtFecha(a.vence) + (vencida ? ' · ' + dias(a.vence, hoy) + ' días de atraso del cliente' : '') : 'sin plazo'}</div></div>
              </div>) })}
            {alertas.map(a => (
              <div key={a.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 10px', border: '1px solid ' + S.line, background: S.panel2, opacity: a.leida ? .6 : 1 }}>
                <span style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, background: a.nivel === 'critico' ? S.red : a.nivel === 'aviso' ? S.amber : S.green, boxShadow: '0 0 8px ' + (a.nivel === 'critico' ? S.red : a.nivel === 'aviso' ? S.amber : S.green) }} />
                <div style={{ fontSize: 12, flex: 1 }}>{a.titulo}{a.cuerpo && <div style={{ color: S.textSoft }}>{a.cuerpo}</div>}<div style={{ color: S.textFaint, fontSize: 11 }}>{new Date(a.actualizado_en || a.creado_en).toLocaleString('es-CL')}{a.correo_enviado ? ' · correo enviado' : ''}</div></div>
                {!a.leida && <Btn tipo="s" onClick={async () => { await api.marcarAlertaLeida(a.id); recargar() }}>Leída</Btn>}
              </div>
            ))}
            {pendientes.length === 0 && alertas.length === 0 && <Nota>Sin alertas. Las respuestas del cliente y los plazos vencidos aparecerán aquí.</Nota>}
          </div>
        </Card>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Card title="Zonas con avance cargado" right={<Btn tipo="s" onClick={() => irA('carga')}>Cargar avance →</Btn>}>
            {zonas.length === 0 ? <Nota>Cuando cargues partes con zona o eje, aquí verás cuánto lleva cada una, proceso por proceso.</Nota> : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
                {zonas.map(z => (
                  <div key={z.zona} style={{ border: '1px solid ' + S.line, padding: '8px 10px', background: S.panel2 }}>
                    <b style={{ fontFamily: S.fontDisplay }}>{z.zona}</b>
                    <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
                      {z.procesos.map(p => <div key={p.codigo} style={{ fontSize: 11, color: S.textSoft, display: 'flex', justifyContent: 'space-between', gap: 6 }}><span style={{ fontFamily: S.fontDisplay, fontWeight: 700, color: colorProceso(datos.procesos.find(x => x.codigo === p.codigo) || {}) }}>{p.codigo}</span><span>{p.cantidad.toLocaleString('es-CL', { maximumFractionDigits: 1 })} {p.unidad}</span></div>)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
          <Card title="Últimos registros" right={<Btn tipo="s" onClick={() => irA('registros')}>Todos →</Btn>}>
            {(datos.registros || []).slice(0, 5).map(r => <div key={r.id} style={{ fontSize: 12, padding: '4px 0', borderBottom: '1px solid ' + S.lineSoft }}><b>{fmtFecha(r.fecha).slice(0, 5)}</b> · {r.titulo}{r.detalle && <span style={{ color: S.textSoft }}> · {r.detalle}</span>}</div>)}
            {(datos.registros || []).length === 0 && <Nota>Sin registros todavía.</Nota>}
          </Card>
        </div>
      </div>
    </div>
  )
}

/* ---------------- 09 · Configuración ---------------- */
function PanelConfig({ datos, res, recargar, otsERP, onCompartir }) {
  const ot = datos.ot
  const [f, setF] = useState(() => ({ codigo: ot.codigo, nombre: ot.nombre, cliente: ot.cliente || '', fecha_inicio_contractual: ot.fecha_inicio_contractual, plazo_dias: ot.plazo_dias, kg_contrato: ot.kg_contrato, precio_contrato: ot.precio_contrato, suma_partidas: ot.suma_partidas, anticipo: ot.anticipo, retencion_pct: Math.round(Number(ot.retencion_pct) * 10000) / 100, amortizacion: ot.amortizacion, amortizacion_pct: Math.round(Number(ot.amortizacion_pct) * 10000) / 100, multa_dia: ot.multa_dia, inicio_fabricacion: ot.inicio_fabricacion || '', drive_folder_id: ot.drive_folder_id || '', remitentes: (ot.remitentes_cliente || []).join(', '), correo_cliente: ot.correo_cliente || '' }))
  const [msg, setMsg] = useState('')
  const [creandoCarpeta, setCreandoCarpeta] = useState(false)
  const [perfiles, setPerfiles] = useState([])
  const [partidas, setPartidas] = useState(() => Object.fromEntries((datos.partidas || []).map(p => [p.id, p.monto])))
  useEffect(() => { api.listarPerfilesInternos().then(setPerfiles).catch(() => {}) }, [])
  const set = k => e => setF(s => ({ ...s, [k]: e.target.value }))
  const run = async (fn, ok) => { setMsg(''); try { await fn(); setMsg(ok || 'Guardado'); recargar(); setTimeout(() => setMsg(''), 2500) } catch (e) { setMsg('ERROR: ' + api.errorLegible(e)) } }
  const guardarContrato = () => run(() => api.actualizarOT(ot.id, { codigo: (f.codigo || ot.codigo).trim(), nombre: f.nombre, cliente: f.cliente || null, fecha_inicio_contractual: f.fecha_inicio_contractual, plazo_dias: Math.max(1, Math.round(num(f.plazo_dias))), kg_contrato: num(f.kg_contrato), precio_contrato: num(f.precio_contrato), suma_partidas: num(f.suma_partidas), anticipo: num(f.anticipo), retencion_pct: num(f.retencion_pct) / 100, amortizacion: f.amortizacion, amortizacion_pct: num(f.amortizacion_pct) / 100, multa_dia: num(f.multa_dia), inicio_fabricacion: f.inicio_fabricacion || null }))
  const guardarFuentes = () => run(() => api.actualizarOT(ot.id, { drive_folder_id: f.drive_folder_id || null, remitentes_cliente: f.remitentes.split(/[,;\s]+/).map(s => s.trim()).filter(Boolean), correo_cliente: f.correo_cliente || null }))
  const guardarPartidas = () => run(() => Promise.all((datos.partidas || []).map(p => api.guardarPartida(p.id, { monto: num(partidas[p.id]) }))), 'Montos de partida guardados')
  const sumaPartidas = (datos.partidas || []).reduce((a, p) => a + num(partidas[p.id]), 0)
  const miembroDe = uid => (datos.miembros || []).find(m => m.user_id === uid)
  const col2 = { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {msg && <Aviso tono={msg.startsWith('ERROR') ? 'rojo' : 'verde'}>{msg}</Aviso>}
      <Card title="Portal del cliente" right={ot.portal_publicado ? <Pill tono="verde">publicado</Pill> : <Pill tono="gris">sin publicar</Pill>}>
        <div style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
            <Switch on={ot.portal_publicado} onChange={v => run(() => api.actualizarOT(ot.id, { portal_publicado: v }), v ? 'Portal publicado: el cliente con acceso ya puede ver la obra' : 'Portal despublicado')} />
            <div style={{ fontSize: 12.5, flex: 1, minWidth: 240 }}><b>Portal publicado.</b> Mientras esté apagado, el cliente no ve nada aunque tenga usuario. Lo que ve está en la vista «Cliente».</div>
          </div>
          <div style={{ borderTop: '1px solid ' + S.lineSoft, paddingTop: 10 }}>
            <Eyebrow style={{ marginBottom: 8 }}>Qué ve el cliente (R9)</Eyebrow>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
              {[
                ['ver_modelo_3d', 'Modelo 3D', 'Pestaña con el modelo girable, color por proceso, filtro y leyenda. Sin «Subir IFC» ni «Geometría».'],
                ['ver_tablero', 'Tablero de estadísticas', 'Medidor de avance, plazo, curva programa vs. real, cadena de procesos con kg y kg fabricados / despachados / montados.'],
                ['ver_proyeccion_edp', 'Proyección de EDP', 'Estimación de los próximos estados de pago según los kg avanzados.'],
                ['mostrar_proyeccion_cliente', 'Término proyectado y ritmo', 'APAGADO por defecto: con esto apagado el cliente no ve ninguna mención de atraso, multa ni ritmo.'],
              ].map(([k, t, dsc]) => (
                <div key={k} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', border: '1px solid ' + S.line, background: S.panel2, padding: '9px 11px' }}>
                  <Switch on={k === 'mostrar_proyeccion_cliente' ? !!ot[k] : ot[k] !== false} onChange={v => run(() => api.actualizarOT(ot.id, { [k]: v }), (v ? 'El cliente ahora ve: ' : 'El cliente ya no ve: ') + t.toLowerCase())} />
                  <div style={{ fontSize: 12.5, flex: 1 }}><b>{t}.</b> <span style={{ color: S.textSoft }}>{dsc}</span></div>
                </div>
              ))}
            </div>
            <Nota style={{ marginTop: 6 }}>Apagar un interruptor quita ese bloque del portal al instante. La separación de lo interno la sigue haciendo la base de datos.</Nota>
          </div>
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
            <Switch on={!!ot.terminada} onChange={v => run(() => api.actualizarOT(ot.id, { terminada: v }), v ? 'OT marcada como terminada' : 'OT de vuelta en curso')} />
            <div style={{ fontSize: 12.5, flex: 1, minWidth: 240 }}><b>Obra terminada.</b> Sale del filtro «En curso» de la lista; nada se borra.</div>
          </div>
        </div>
      </Card>
      <AccesoCliente datos={datos} recargar={recargar} onCompartir={onCompartir} />

      <Card title="Datos del contrato" right={<Btn tipo="p" onClick={guardarContrato}>Guardar contrato</Btn>}>
        <div style={col2}>
          <Campo label="Código"><input value={f.codigo} onChange={set('codigo')} style={inp} /></Campo>
          <Campo label="Nombre de la obra"><input value={f.nombre} onChange={set('nombre')} style={inp} /></Campo>
          <Campo label="Cliente"><input value={f.cliente} onChange={set('cliente')} style={inp} list="avance-clientes" /><datalist id="avance-clientes">{[...new Set(otsERP.map(o => o.cliente).filter(Boolean))].map(c => <option key={c} value={c} />)}</datalist></Campo>
          <Campo label="Inicio contractual"><input type="date" value={f.fecha_inicio_contractual} onChange={set('fecha_inicio_contractual')} style={inp} /></Campo>
          <Campo label="Plazo (días)"><input inputMode="numeric" value={f.plazo_dias} onChange={set('plazo_dias')} style={inp} /></Campo>
          <Campo label="Inicio de fabricación (para medir el ritmo)"><input type="date" value={f.inicio_fabricacion} onChange={set('inicio_fabricacion')} style={inp} /></Campo>
          <Campo label="Kg de contrato"><input inputMode="decimal" value={f.kg_contrato} onChange={set('kg_contrato')} style={inp} /></Campo>
          <Campo label="Precio contrato (neto)"><input inputMode="decimal" value={f.precio_contrato} onChange={set('precio_contrato')} style={inp} /></Campo>
          <Campo label="Suma de partidas a precio lista"><input inputMode="decimal" value={f.suma_partidas} onChange={set('suma_partidas')} style={inp} /></Campo>
          <Campo label="Anticipo (neto)"><input inputMode="decimal" value={f.anticipo} onChange={set('anticipo')} style={inp} /></Campo>
          <Campo label="Retención %"><input inputMode="decimal" value={f.retencion_pct} onChange={set('retencion_pct')} style={inp} /></Campo>
          <Campo label="Amortización del anticipo"><select value={f.amortizacion} onChange={set('amortizacion')} style={inp}><option value="total">Total (todo el periodo hasta cubrirlo)</option><option value="proporcional">Proporcional (% de cada EDP)</option></select></Campo>
          <Campo label="% si es proporcional"><input inputMode="decimal" value={f.amortizacion_pct} onChange={set('amortizacion_pct')} style={inp} disabled={f.amortizacion !== 'proporcional'} /></Campo>
          <Campo label="Multa por día de atraso"><input inputMode="decimal" value={f.multa_dia} onChange={set('multa_dia')} style={inp} /></Campo>
        </div>
        <Nota style={{ marginTop: 8 }}>Factor contrato = precio ÷ suma de partidas = <b>{num(f.suma_partidas) > 0 ? (num(f.precio_contrato) / num(f.suma_partidas)).toFixed(4) : '—'}</b>. El ritmo se mide desde el inicio de fabricación (o desde el primer parte de taller si queda vacío) hasta el último parte, nunca hasta hoy.</Nota>
      </Card>

      <Card title="Partidas del contrato (precio lista)" right={<><span>suma {fmtCLP(sumaPartidas)}</span><Btn tipo="p" onClick={guardarPartidas}>Guardar partidas</Btn></>}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 10 }}>
          {(datos.partidas || []).map(p => <Campo key={p.id} label={<span><i style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: COLOR_PARTIDA[p.codigo], marginRight: 5 }} />{p.nombre}</span>}><input inputMode="decimal" value={partidas[p.id] ?? ''} onChange={e => setPartidas(s => ({ ...s, [p.id]: e.target.value }))} style={inp} /></Campo>)}
        </div>
      </Card>

      <Card title="Fuentes que lee el sistema" right={<Btn tipo="p" onClick={guardarFuentes}>Guardar fuentes</Btn>}>
        <div style={col2}>
          <Campo label="Carpeta de Drive (id o enlace)" style={{ gridColumn: '1 / 3' }}>
            <div style={{ display: 'flex', gap: 6 }}>
              <input value={f.drive_folder_id} onChange={set('drive_folder_id')} style={{ ...inp, flex: 1 }} placeholder="Pulsa «Crear carpeta» o pega un enlace" />
              <Btn tipo="s" disabled={creandoCarpeta} title="Crea la carpeta de esta OT dentro de Proyectos en la Unidad compartida del ERP, con sus subcarpetas" onClick={async () => { setCreandoCarpeta(true); setMsg(''); try { const r = await api.crearCarpetaDrive(ot.id); setF(s => ({ ...s, drive_folder_id: r.enlace })); setMsg((r.nueva ? 'Carpeta creada en Drive: ' : 'La carpeta ya existía en Drive: ') + r.nombre); recargar() } catch (e) { setMsg('ERROR: ' + api.errorLegible(e)) } finally { setCreandoCarpeta(false) } }}>{creandoCarpeta ? 'Creando…' : f.drive_folder_id ? 'Ver / reparar' : 'Crear carpeta'}</Btn>
              {f.drive_folder_id && <a href={/^https?:/.test(f.drive_folder_id) ? f.drive_folder_id : 'https://drive.google.com/drive/folders/' + f.drive_folder_id} target="_blank" rel="noreferrer" style={{ alignSelf: 'center', fontSize: 12, color: S.orangeDark, whiteSpace: 'nowrap' }}>Abrir en Drive</a>}
            </div>
          </Campo>
          <Campo label="Correo de contacto del cliente"><input value={f.correo_cliente} onChange={set('correo_cliente')} style={inp} /></Campo>
          <Campo label="Remitentes del cliente a leer (separados por coma)" style={{ gridColumn: '1 / -1' }}><input value={f.remitentes} onChange={set('remitentes')} style={inp} placeholder="ito@cliente.cl, obras@cliente.cl" /></Campo>
        </div>
        <Nota style={{ marginTop: 8 }}>Última lectura: {ot.ultima_lectura ? new Date(ot.ultima_lectura).toLocaleString('es-CL') : 'nunca'}. «Actualizar proyecto» lee esta carpeta (y sus subcarpetas) y estos remitentes, y te propone eventos, documentos y ajustes para confirmar. Las carpetas creadas por el sistema viven en la Unidad compartida del ERP → Proyectos.</Nota>
      </Card>

      <Card title="Quién puede entrar a esta OT (equipo SEREIN)" right="admin edita todo · operador carga avance y eventos">
        {perfiles.length === 0 ? <Nota>No pude leer la lista de usuarios del ERP.</Nota> : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 8 }}>
            {perfiles.filter(p => !['subcontrato', 'taller_externo', 'cliente'].includes(p.tipo || '')).map(p => { const m = miembroDe(p.id); return (
              <div key={p.id} style={{ display: 'flex', gap: 8, alignItems: 'center', border: '1px solid ' + S.line, padding: '6px 10px', fontSize: 12, background: S.panel2 }}>
                <span style={{ flex: 1 }}>{p.nombre || p.id}<div style={{ fontSize: 10.5, color: S.textFaint }}>{p.tipo || 'interno'}</div></span>
                <select value={m?.rol || ''} onChange={e => run(() => api.fijarMiembro(ot.id, p.id, e.target.value), 'Acceso actualizado')} style={{ ...inp, width: 'auto', padding: '3px 6px' }}><option value="">sin acceso</option><option value="operador">operador</option><option value="admin">admin</option></select>
              </div>) })}
          </div>
        )}
        <Nota style={{ marginTop: 8 }}>Gerencia de Proyectos y Administración son administradores de todas las OT, existentes y nuevas, sin asignación por obra (perfil «administra Avance de obra»).</Nota>
      </Card>
    </div>
  )
}

/* ---------------- Asistente «Nueva OT» (4 pasos) ---------------- */
function NuevaOT({ otsERP, onCerrar, onCreada }) {
  const [paso, setPaso] = useState(0)
  const [f, setF] = useState({ codigo: '', nombre: '', cliente: '', fecha_inicio_contractual: hoyISO(), plazo_dias: '120', kg_contrato: '', precio_contrato: '', suma_partidas: '', anticipo: '', retencion_pct: '10', amortizacion: 'total', amortizacion_pct: '30', multa_dia: '', drive_folder_id: '', remitentes: '', correo_cliente: '', partidas: { prov: '', mon: '', pin: '', int: '', ter: '' } })
  const [err, setErr] = useState('')
  const [creando, setCreando] = useState(false)
  const set = k => e => setF(s => ({ ...s, [k]: e.target.value }))
  const elegirOT = e => { const o = otsERP.find(x => String(x.numero) === e.target.value); if (!o) return; setF(s => ({ ...s, codigo: /^ot/i.test(String(o.numero)) ? String(o.numero).toUpperCase() : 'OT' + o.numero, cliente: o.cliente || s.cliente, nombre: s.nombre || o.nombre || o.proyecto || o.descripcion || '' })) }
  const pasos = ['OT y contrato', 'Carpeta de Drive', 'Correo del cliente', 'Confirmar']
  const validar = () => {
    if (paso === 0) { if (!f.codigo.trim()) return 'Falta el código de la OT'; if (!f.nombre.trim()) return 'Falta el nombre de la obra'; if (!f.fecha_inicio_contractual) return 'Falta el inicio contractual'; if (!(num(f.plazo_dias) > 0)) return 'El plazo debe ser mayor que cero' }
    return ''
  }
  const siguiente = () => { const e = validar(); if (e) { setErr(e); return } setErr(''); setPaso(p => p + 1) }
  const crear = async () => {
    setCreando(true); setErr('')
    try {
      const kg = num(f.kg_contrato)
      const procesos = PLANTILLA_PROCESOS.map((p, i) => ({ codigo: p.codigo, nombre: p.nombre, orden: i + 1, duracion_sem: p.duracion_sem, peso_edp: p.peso_edp, partida: p.partida, unidad: p.unidad, cantidad_total: p.cantidad === 'kg' ? (kg || 1) : p.cantidad === '100' ? 100 : 1, plan_inicio: sumarDias(f.fecha_inicio_contractual, p.ini), plan_fin: sumarDias(f.fecha_inicio_contractual, p.fin), predecesor: p.predecesor, req_lib_externa: p.req_lib_externa, libera_externo: p.libera_externo, visible_cliente: true }))
      const partidas = PARTIDAS.map(c => ({ codigo: c, nombre: PARTIDAS_NOMBRE[c], monto: num(f.partidas[c]) }))
      const suma = num(f.suma_partidas) || partidas.reduce((a, p) => a + p.monto, 0)
      const id = await api.crearOT({ codigo: f.codigo.trim(), nombre: f.nombre.trim(), cliente: f.cliente.trim() || null, fecha_inicio_contractual: f.fecha_inicio_contractual, plazo_dias: Math.round(num(f.plazo_dias)), kg_contrato: kg, precio_contrato: num(f.precio_contrato), suma_partidas: suma, anticipo: num(f.anticipo), retencion_pct: num(f.retencion_pct) / 100, amortizacion: f.amortizacion, amortizacion_pct: num(f.amortizacion_pct) / 100, multa_dia: num(f.multa_dia), drive_folder_id: f.drive_folder_id.trim() || null, remitentes_cliente: f.remitentes.split(/[,;\s]+/).map(s => s.trim()).filter(Boolean), correo_cliente: f.correo_cliente.trim() || null, partidas, procesos })
      // La carpeta de Drive se crea sola dentro de Proyectos (Unidad compartida del ERP), salvo que haya pegado un enlace propio.
      if (!f.drive_folder_id.trim()) { try { await api.crearCarpetaDrive(id) } catch (e) { console.warn('carpeta Drive', e) } }
      await onCreada(id)
    } catch (e) { setErr(api.errorLegible(e)) } finally { setCreando(false) }
  }
  const g3 = { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }
  return (
    <div onClick={onCerrar} style={{ position: 'fixed', inset: 0, background: '#0B0B0Aeb', backdropFilter: 'blur(8px)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()} className="av-raiz" style={{ background: S.panel, border: '1px solid ' + S.orange, width: 'min(860px, 100%)', maxHeight: '92vh', overflow: 'auto', boxShadow: S.shadowMd, fontFamily: S.fontBody, color: S.text, backgroundImage: 'none' }}>
        <div style={{ padding: '16px 22px', borderBottom: '1px solid ' + S.line, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div><Eyebrow>Nueva OT en el módulo de avance</Eyebrow><div style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 18 }}>{pasos[paso]}</div></div>
          <div style={{ display: 'flex', gap: 6 }}>{pasos.map((p, i) => <span key={p} style={{ padding: '4px 9px', border: '1px solid ' + (i === paso ? S.orange : i < paso ? '#46EFA055' : S.line), fontFamily: S.fontMono, fontWeight: 600, fontSize: 10, color: i === paso ? S.orange : i < paso ? S.green : S.textFaint }}>{i + 1} · {p.toUpperCase()}</span>)}</div>
        </div>
        <div style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {paso === 0 && (<>
            <div style={g3}>
              <Campo label="Tomar de una OT del ERP (opcional)"><select onChange={elegirOT} defaultValue="" style={inp}><option value="">Elegir…</option>{otsERP.slice().sort((a, b) => Number(b.numero) - Number(a.numero)).slice(0, 300).map(o => <option key={o.id || o.numero} value={o.numero}>{o.numero} · {o.cliente || ''}</option>)}</select></Campo>
              <Campo label="Código"><input value={f.codigo} onChange={set('codigo')} style={inp} placeholder="OT1030" /></Campo>
              <Campo label="Cliente"><input value={f.cliente} onChange={set('cliente')} style={inp} /></Campo>
              <Campo label="Nombre de la obra" style={{ gridColumn: '1 / -1' }}><input value={f.nombre} onChange={set('nombre')} style={inp} placeholder="Nave industrial · Galpón 2" /></Campo>
              <Campo label="Inicio contractual"><input type="date" value={f.fecha_inicio_contractual} onChange={set('fecha_inicio_contractual')} style={inp} /></Campo>
              <Campo label="Plazo (días)"><input inputMode="numeric" value={f.plazo_dias} onChange={set('plazo_dias')} style={inp} /></Campo>
              <Campo label="Kg de contrato"><input inputMode="decimal" value={f.kg_contrato} onChange={set('kg_contrato')} style={inp} /></Campo>
              <Campo label="Precio contrato (neto)"><input inputMode="decimal" value={f.precio_contrato} onChange={set('precio_contrato')} style={inp} /></Campo>
              <Campo label="Anticipo (neto)"><input inputMode="decimal" value={f.anticipo} onChange={set('anticipo')} style={inp} /></Campo>
              <Campo label="Multa por día"><input inputMode="decimal" value={f.multa_dia} onChange={set('multa_dia')} style={inp} /></Campo>
              <Campo label="Retención %"><input inputMode="decimal" value={f.retencion_pct} onChange={set('retencion_pct')} style={inp} /></Campo>
              <Campo label="Amortización del anticipo"><select value={f.amortizacion} onChange={set('amortizacion')} style={inp}><option value="total">Total</option><option value="proporcional">Proporcional</option></select></Campo>
              <Campo label="% si es proporcional"><input inputMode="decimal" value={f.amortizacion_pct} onChange={set('amortizacion_pct')} style={inp} disabled={f.amortizacion !== 'proporcional'} /></Campo>
            </div>
            <Eyebrow>Partidas del contrato a precio lista (puedes dejarlas en cero y completarlas después)</Eyebrow>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 10 }}>{PARTIDAS.map(c => <Campo key={c} label={PARTIDAS_NOMBRE[c]}><input inputMode="decimal" value={f.partidas[c]} onChange={e => setF(s => ({ ...s, partidas: { ...s.partidas, [c]: e.target.value } }))} style={inp} /></Campo>)}</div>
          </>)}
          {paso === 1 && (<>
            <Campo label="Carpeta de Drive (opcional: si la dejas vacía, el sistema la crea solo en Proyectos)"><input value={f.drive_folder_id} onChange={set('drive_folder_id')} style={inp} placeholder="Se crea sola al guardar" /></Campo>
            <Nota>Es la carpeta que el sistema leerá (contrato, planos, calidad). Puedes dejarla vacía y agregarla después en Configuración.</Nota>
          </>)}
          {paso === 2 && (<>
            <Campo label="Correo de contacto del cliente"><input value={f.correo_cliente} onChange={set('correo_cliente')} style={inp} /></Campo>
            <Campo label="Remitentes del cliente cuyos correos se leerán (separados por coma)"><input value={f.remitentes} onChange={set('remitentes')} style={inp} placeholder="ito@cliente.cl, obras@cliente.cl" /></Campo>
            <Nota>Solo se leerán correos de estos remitentes, y nada se aplicará sin tu confirmación.</Nota>
          </>)}
          {paso === 3 && (
            <div style={{ fontSize: 13, lineHeight: 1.7 }}>
              Se creará <b>{f.codigo} · {f.nombre}</b>{f.cliente ? ' para ' + f.cliente : ''}, inicio {fmtFecha(f.fecha_inicio_contractual)}, plazo {f.plazo_dias} días, con los <b>10 procesos de la plantilla</b> (ING → PER → SUM → COR → ARM → SOL → PIN → MON → INT → TER), sus liberaciones interna y externa, las 5 partidas y el evento de inicio en el libro de obra.<br />
              Quien la crea y Gerencia de Proyectos quedan como administradores; el resto del equipo interno del ERP queda con acceso (gerencia como admin, los demás como operadores). El portal del cliente nace <b>sin publicar</b>.
              <Nota style={{ marginTop: 6 }}>Las cantidades totales de los procesos en kg toman los kg de contrato; las de m² y pedestales quedan en 1 para que las completes en «Procesos y liberaciones» antes de cargar avance.</Nota>
            </div>
          )}
          {err && <Aviso>{err}</Aviso>}
        </div>
        <div style={{ padding: '14px 22px', borderTop: '1px solid ' + S.line, display: 'flex', justifyContent: 'space-between' }}>
          <Btn onClick={onCerrar}>Cancelar</Btn>
          <div style={{ display: 'flex', gap: 8 }}>
            {paso > 0 && <Btn onClick={() => setPaso(p => p - 1)}>Atrás</Btn>}
            {paso < 3 ? <Btn tipo="p" onClick={siguiente}>Siguiente</Btn> : <Btn tipo="p" disabled={creando} onClick={crear}>{creando ? 'Creando…' : 'Crear OT'}</Btn>}
          </div>
        </div>
      </div>
    </div>
  )
}

/* ---------------- Acceso del cliente (lista en Configuración) ---------------- */
const estadoInvitacion = (i, ahora = Date.now()) => i.revocado_en ? ['revocada', 'gris'] : i.usado_en ? ['usada', 'verde'] : new Date(i.vence).getTime() < ahora ? ['vencida', 'rojo'] : ['vigente', 'naranja']
function AccesoCliente({ datos, recargar, onCompartir }) {
  const ot = datos.ot
  const clientes = (datos.miembros || []).filter(m => m.rol === 'cliente')
  const invitaciones = datos.invitaciones || []
  const [msg, setMsg] = useState(null)
  const [trab, setTrab] = useState(false)
  const llamar = async (body) => {
    setTrab(true); setMsg(null)
    try { const r = await api.invitarCliente({ ot_id: ot.id, ...body }); setMsg({ ok: true, texto: r.mensaje, usuario: r.usuario, clave: r.clave_inicial, enlace: r.enlace }); recargar() }
    catch (e) { setMsg({ ok: false, texto: api.errorLegible(e) }) } finally { setTrab(false) }
  }
  return (
    <Card title="Acceso del cliente al portal" right={<><span>{clientes.length ? clientes.length + ' con acceso' : 'sin acceso'} · {invitaciones.filter(i => estadoInvitacion(i)[0] === 'vigente').length} invitaciones vigentes</span>{onCompartir && <Btn tipo="p" onClick={onCompartir}><Share2 size={12} /> Compartir con el cliente</Btn>}</>}>
      {clientes.length === 0 && invitaciones.length === 0 && <Nota>Nadie del cliente tiene acceso todavía. Pulsa «Compartir con el cliente» para enviarle la invitación por correo o copiar el enlace.</Nota>}
      {clientes.map(m => (
        <div key={m.user_id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '6px 0', borderBottom: '1px solid ' + S.lineSoft, fontSize: 12.5, flexWrap: 'wrap' }}>
          <span style={{ flex: 1, minWidth: 200 }}><b>{m.nombre || m.usuario}</b> <span style={{ color: S.textSoft }}>· entra con {m.usuario}</span>{m.debe_cambiar_clave ? <Pill tono="ambar" style={{ marginLeft: 6 }}>debe cambiar su clave al entrar</Pill> : <Pill tono="verde" style={{ marginLeft: 6 }}>clave propia</Pill>}</span>
          <Btn tipo="s" disabled={trab} onClick={() => llamar({ accion: 'reiniciar', usuario: m.usuario })}>Reiniciar clave</Btn>
          <Btn tipo="s" disabled={trab} onClick={() => { if (window.confirm('¿Quitar el acceso de ' + m.usuario + '? Podrás invitarlo de nuevo.')) llamar({ accion: 'revocar', usuario: m.usuario }) }} style={{ color: S.red }}>Revocar</Btn>
        </div>
      ))}
      {invitaciones.map(i => { const [est, tono] = estadoInvitacion(i); return (
        <div key={i.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '6px 0', borderBottom: '1px solid ' + S.lineSoft, fontSize: 12.5, flexWrap: 'wrap' }}>
          <span style={{ flex: 1, minWidth: 200 }}>Invitación {i.correo ? <>a <b>{i.correo}</b></> : <>por <b>enlace</b></>}{i.nombre ? ' · ' + i.nombre : ''} <span style={{ color: S.textFaint }}>· {new Date(i.creado_en).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' })}{i.enviado_correo ? ' · correo enviado' : ''}{est === 'vigente' ? ' · vence ' + new Date(i.vence).toLocaleDateString('es-CL') : ''}</span> <Pill tono={tono}>{est}</Pill></span>
          {est !== 'usada' && est !== 'revocada' && <Btn tipo="s" disabled={trab} onClick={() => llamar({ accion: 'reenviar', invitacion_id: i.id })}>{i.correo ? 'Reenviar' : 'Nuevo enlace'}</Btn>}
          {est === 'vigente' && <Btn tipo="s" disabled={trab} onClick={() => llamar({ accion: 'revocar_invitacion', invitacion_id: i.id })} style={{ color: S.red }}>Revocar</Btn>}
        </div>) })}
      {msg && <div style={{ marginTop: 10 }}><Aviso tono={msg.ok ? 'verde' : 'rojo'}>{msg.texto}{msg.clave && <div style={{ marginTop: 8, fontFamily: S.fontDisplay, fontSize: 15 }}>Usuario: <b>{msg.usuario}</b> · Clave inicial: <b>{msg.clave}</b><div style={{ fontSize: 11.5, fontFamily: S.fontBody, fontWeight: 400, marginTop: 4 }}>Anótala ahora: no se vuelve a mostrar. El cliente deberá cambiarla en su primer ingreso.</div></div>}{msg.enlace && <div style={{ marginTop: 6, fontSize: 12, wordBreak: 'break-all' }}>Enlace nuevo: <b>{msg.enlace}</b></div>}</Aviso></div>}
      <Nota style={{ marginTop: 8 }}>El cliente entra por la misma dirección del ERP y solo ve el portal de su obra (lo decide la base de datos, no la pantalla). Mientras el portal esté sin publicar, no verá nada aunque tenga usuario.</Nota>
    </Card>
  )
}

/* ---------------- Compartir con el cliente (E3) ---------------- */
function CompartirCliente({ datos, res, recargar, onCerrar }) {
  const ot = datos.ot
  const [modo, setModo] = useState('correo') // correo | enlace
  const [correo, setCorreo] = useState(ot.correo_cliente || '')
  const [nombre, setNombre] = useState(ot.cliente || '')
  const [publicar, setPublicar] = useState(true)
  const [trab, setTrab] = useState(false)
  const [res2, setRes2] = useState(null) // { ok, texto, enlace, correo_enviado }
  const [copiado, setCopiado] = useState(false)
  const correoValido = /^\S+@\S+\.\S+$/.test(correo.trim())
  const enviar = async () => {
    if (modo === 'correo' && !correoValido) { setRes2({ ok: false, texto: 'Escribe un correo válido del cliente.' }); return }
    if (!ot.portal_publicado && !publicar) { setRes2({ ok: false, texto: 'Para compartir hay que publicar el portal: marca la casilla o cancela.' }); return }
    setTrab(true); setRes2(null)
    try {
      if (!ot.portal_publicado && publicar) await api.actualizarOT(ot.id, { portal_publicado: true })
      const r = await api.invitarCliente({ ot_id: ot.id, accion: 'invitar', correo: modo === 'correo' ? correo.trim() : null, nombre: nombre.trim() || null, enviar_correo: modo === 'correo' })
      setRes2({ ok: true, texto: r.mensaje, enlace: r.enlace, correo_enviado: r.correo_enviado })
      recargar()
    } catch (e) { setRes2({ ok: false, texto: api.errorLegible(e) }) } finally { setTrab(false) }
  }
  const copiar = async () => { try { await navigator.clipboard.writeText(res2.enlace); setCopiado(true); setTimeout(() => setCopiado(false), 2000) } catch (e) { setCopiado(false) } }
  const Opcion = ({ k, I, t, d }) => (
    <button onClick={() => setModo(k)} style={{ flex: 1, textAlign: 'left', border: '1px solid ' + (modo === k ? S.orange : S.line), background: modo === k ? S.orangeSoft : S.panel2, padding: '10px 12px', cursor: 'pointer', fontFamily: S.fontBody, color: S.text }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 700, fontSize: 13 }}><I size={14} color={S.orange} /> {t}</div><div style={{ fontSize: 11.5, color: S.textSoft, marginTop: 3 }}>{d}</div>
    </button>
  )
  return (
    <div onClick={onCerrar} style={{ position: 'fixed', inset: 0, background: '#0B0B0Aeb', backdropFilter: 'blur(8px)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()} className="av-raiz" style={{ background: S.panel, border: '1px solid ' + S.orange, width: 'min(980px, 100%)', maxHeight: '92vh', overflow: 'auto', boxShadow: S.shadowMd, fontFamily: S.fontBody, color: S.text, backgroundImage: 'none' }}>
        <div style={{ padding: '16px 22px', borderBottom: '1px solid ' + S.line, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <div><Eyebrow>{ot.codigo} · {ot.nombre}</Eyebrow><div style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 18 }}>Compartir con el cliente</div></div>
          <Btn onClick={onCerrar}>Cerrar</Btn>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.1fr) minmax(280px, .9fr)', gap: 18, padding: 22 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 10 }}>
              <Opcion k="correo" I={Mail} t="Enviar por correo" d="El sistema le manda la invitación con el enlace a su obra, desde SEREIN." />
              <Opcion k="enlace" I={Link2} t="Copiar enlace" d="Obtienes el enlace para mandarlo tú por WhatsApp u otro medio." />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: modo === 'correo' ? '1fr 1fr' : '1fr', gap: 10 }}>
              {modo === 'correo' && <Campo label="Correo del cliente"><input value={correo} onChange={e => setCorreo(e.target.value)} style={inp} placeholder="nombre@cliente.cl" type="email" /></Campo>}
              <Campo label="Nombre de quien recibe (saludo)"><input value={nombre} onChange={e => setNombre(e.target.value)} style={inp} placeholder={ot.cliente || 'Nombre'} /></Campo>
            </div>
            <div style={{ border: '1px solid ' + S.line, padding: '10px 12px', fontSize: 12.5, lineHeight: 1.6, background: S.panel2 }}>
              <b>Reglas del enlace.</b> Lleva directo al portal de esta OT; el cliente no ve otras obras ni el ERP. Es de <b>un solo uso y vence a los 7 días</b>: al abrirlo crea su contraseña y desde entonces entra con su usuario y clave en {ENTRADA.replace('https://', '')}. Puedes invitar a más de una persona del cliente. Queda registrado a quién se compartió y cuándo.
            </div>
            {!ot.portal_publicado && (
              <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5, border: '1px solid ' + S.orange, background: S.orangeSoft, padding: '10px 12px' }}>
                <input type="checkbox" checked={publicar} onChange={e => setPublicar(e.target.checked)} style={{ marginTop: 2 }} />
                <span><b>Publicar el portal al compartir.</b> Hoy está sin publicar: el cliente entraría y no vería la obra. A la derecha tienes la vista previa exacta de lo que verá.</span>
              </label>
            )}
            {res2 && <Aviso tono={res2.ok ? 'verde' : 'rojo'}>{res2.texto}{res2.enlace && (
              <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <code style={{ fontSize: 11.5, wordBreak: 'break-all', background: S.panel2, padding: '6px 8px', border: '1px solid ' + S.line, color: S.text, flex: 1, minWidth: 200, fontFamily: S.fontMono }}>{res2.enlace}</code>
                <Btn tipo="p" onClick={copiar}><Copy size={12} /> {copiado ? 'Copiado' : 'Copiar enlace'}</Btn>
              </div>)}</Aviso>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <Btn onClick={onCerrar}>{res2?.ok ? 'Listo' : 'Cancelar'}</Btn>
              <Btn tipo="p" disabled={trab} onClick={enviar}>{trab ? 'Enviando…' : modo === 'correo' ? 'Enviar invitación' : 'Generar enlace'}</Btn>
            </div>
            <AccesoCliente datos={datos} recargar={recargar} onCompartir={null} />
          </div>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}><span style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 13 }}>Lo que verá el cliente</span><Nota>{ot.portal_publicado ? 'portal publicado' : 'vista previa'}</Nota></div>
            <div style={{ border: '1px solid ' + S.orange, padding: 10, maxHeight: '64vh', overflow: 'auto', background: S.bg }}><VistaCliente datos={datos} resumen={res} modo="preview" usuario={nombre || ot.cliente} /></div>
          </div>
        </div>
      </div>
    </div>
  )
}
