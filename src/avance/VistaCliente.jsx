// Módulo Avance de Obra · lo que ve el cliente (R9, revisión 3 del documento
// de conformidad, 10-12-2026). Se usa en dos lugares con el mismo código:
// (1) dentro del ERP, como «así lo verá el cliente» (modo 'preview', los
// botones no hacen nada), y (2) en ClienteObraApp.jsx para el usuario real del
// cliente (modo 'cliente'). Misma experiencia que la maqueta, en modo lectura:
// pestañas 01 Resumen · 02 Modelo 3D · 03 Procesos · 04 Aprobaciones · 05 Libro
// de obra · 06 Documentos · 07 Estados de pago. Lo que se muestra lo deciden los
// interruptores de la OT («Qué ve el cliente»); la barrera real la pone la base
// de datos: el cliente no puede pedir lo interno aunque conozca la dirección.
import React, { useState, useMemo, lazy, Suspense } from 'react'
import { fmtPct, fmtFecha, fmtMM, fmtCLP, TIPOS_EVENTO, proyeccionEDP, puntosCurva, kgPorHito, estadoProceso, dias } from './calc.js'
import { S, colorProceso, Card, Eyebrow, Pill, Nota, Dona, Curva, Cifra, Kpi, TabsNum, Luz } from './ui.jsx'
const Modelo3D = lazy(() => import('./Modelo3D.jsx'))

const h5 = { margin: '0 0 6px', fontFamily: S.fontDisplay, fontSize: 11, fontWeight: 700, letterSpacing: '.18em', textTransform: 'uppercase', color: S.text }
const barra = (pct, color, alto = 8) => (
  <span style={{ display: 'block', height: alto, background: S.fog2, overflow: 'hidden', WebkitMask: 'repeating-linear-gradient(90deg,#000 0 5px,transparent 5px 7px)', mask: 'repeating-linear-gradient(90deg,#000 0 5px,transparent 5px 7px)' }}>
    <i style={{ display: 'block', height: '100%', width: Math.round(Math.max(0, Math.min(1, pct)) * 100) + '%', background: color, transition: 'width 1.4s cubic-bezier(.2,.8,.2,1)' }} />
  </span>
)
const fmtKg = n => Math.round(Number(n) || 0).toLocaleString('es-CL')
const ESTADO_APROB = { pend: ['Esperando tu respuesta', 'naranja'], ok: ['Aprobado', 'verde'], com: ['Aprobado con comentarios', 'ambar'], rej: ['Rechazado', 'rojo'], resp: ['Respondido', 'gris'] }

export function filtrarParaCliente(datos) {
  if (!datos) return datos
  return {
    ...datos,
    procesos: (datos.procesos || []).filter(p => p.visible_cliente !== false),
    libro: (datos.libro || []).filter(e => !e.interno),
    documentos: (datos.documentos || []).filter(d => !d.interno),
    aprobaciones: (datos.aprobaciones || []).filter(a => !(a.libro_obra && a.libro_obra.interno)),
    edp: (datos.edp || []).filter(e => e.estado !== 'borrador'),
    registros: (datos.registros || []).filter(r => !r.interno),
  }
}

export default function VistaCliente({ datos, resumen, modo = 'preview', onResponder, usuario }) {
  const [tab, setTab] = useState('resumen')
  const [resp, setResp] = useState(null) // { id, accion }
  const [comentario, setComentario] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [err, setErr] = useState('')
  const d = useMemo(() => filtrarParaCliente(datos), [datos])
  const r = resumen
  const ot = d?.ot
  const curva = useMemo(() => (r ? puntosCurva(r, datos?.serie || []) : []), [r, datos?.serie])
  if (!datos || !ot) return null
  const pendientes = d.aprobaciones.filter(a => a.estado === 'pend')
  const historial = d.aprobaciones.filter(a => a.estado !== 'pend').sort((a, b) => String(b.libro_obra?.fecha || '').localeCompare(String(a.libro_obra?.fecha || '')))
  // R9: término proyectado, atraso, multa y ritmo solo si la OT tiene encendido ese interruptor (apagado por defecto).
  const verProyeccion = !!ot.mostrar_proyeccion_cliente
  const verTablero = ot.ver_tablero !== false
  const ver3D = ot.ver_modelo_3d !== false
  const verProyEDP = ot.ver_proyeccion_edp !== false
  const estadoPlazo = !r?.plazo ? null : verProyeccion && r.atraso > 0 ? { t: 'Con atraso proyectado', bg: S.redSoft, fg: S.red } : { t: 'Término vigente ' + fmtFecha(r.plazo.termino), bg: S.greenSoft, fg: S.green }
  const proyEDP = verProyEDP ? proyeccionEDP({ res: r, ot, partidas: datos.partidas, edp: d.edp }) : []
  const esPreview = modo === 'preview'
  const procesosRes = (r?.procesos || []).filter(p => p.visibleCliente)
  const filaDe = codigo => d.procesos.find(p => p.codigo === codigo) || {}
  const libExt = pid => (datos.liberaciones || []).find(l => l.proceso_id === pid && l.tipo === 'externa')
  const kg = kgPorHito(r, ot)
  const hoy = r?.hoy
  const quien = uid => { const m = (datos.miembros || []).find(x => x.user_id === uid); return m ? (m.nombre || m.usuario) : 'Cliente' }
  const respuestasDe = id => (datos.respuestas || []).filter(x => x.aprobacion_id === id)

  const tabs = [
    { id: 'resumen', t: 'Resumen' },
    ...(ver3D ? [{ id: 'modelo', t: 'Modelo 3D' }] : []),
    { id: 'procesos', t: 'Procesos' },
    { id: 'aprobaciones', t: 'Aprobaciones', n: pendientes.length },
    { id: 'libro', t: 'Libro de obra' },
    { id: 'docs', t: 'Documentos' },
    { id: 'edp', t: 'Estados de pago' },
  ]
  const tabActual = tabs.some(t => t.id === tab) ? tab : 'resumen'

  const enviar = async () => {
    if (!resp || !onResponder) return
    if (resp.accion !== 'ok' && !comentario.trim()) { setErr('Para comentar o rechazar debes escribir el motivo.'); return }
    setEnviando(true); setErr('')
    try { await onResponder(resp.id, resp.accion, comentario.trim()); setResp(null); setComentario('') } catch (e) { setErr(e.message || String(e)) } finally { setEnviando(false) }
  }

  // Una aprobación pendiente con sus tres respuestas (R6: comentar y rechazar exigen texto).
  const Pendiente = ({ a }) => {
    const vencida = a.vence && hoy && a.vence < hoy
    return (
      <div style={{ marginBottom: 8, padding: '8px 10px', border: '1px solid ' + (vencida ? S.red + '66' : S.line), background: S.panel2 }}>
        <div><b>{a.libro_obra?.titulo || a.clase}</b> <span style={{ color: S.textSoft }}>· {a.clase}</span></div>
        <div style={{ fontSize: 11.5, color: vencida ? S.red : S.textFaint, fontFamily: S.fontMono, marginTop: 2 }}>
          {a.libro_obra?.fecha ? 'enviado el ' + fmtFecha(a.libro_obra.fecha) : ''}{a.vence ? (vencida ? ' · venció el ' + fmtFecha(a.vence) + ' (' + dias(a.vence, hoy) + ' días) · aún puedes responder' : ' · responder hasta el ' + fmtFecha(a.vence)) : ''}
        </div>
        {resp && resp.id === a.id ? (
          <div style={{ marginTop: 6 }}>
            <div style={{ fontSize: 11.5, color: S.textSoft, marginBottom: 4 }}>{resp.accion === 'ok' ? 'Puedes agregar un comentario (opcional).' : 'Escribe el motivo (obligatorio).'}</div>
            <textarea value={comentario} onChange={e => setComentario(e.target.value)} rows={3} style={{ width: '100%', boxSizing: 'border-box', border: '1px solid ' + S.line, padding: 8, fontSize: 12.5, fontFamily: S.fontBody, background: S.panel, color: S.text }} />
            {err && <div style={{ color: S.red, fontSize: 11.5, marginTop: 4 }}>{err}</div>}
            <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
              <button disabled={enviando} onClick={enviar} style={{ flex: 1, background: S.orange, color: S.onOrange, border: 0, padding: 8, fontWeight: 700, cursor: 'pointer', fontFamily: S.fontDisplay, letterSpacing: '.12em', textTransform: 'uppercase', fontSize: 11 }}>{enviando ? 'Enviando…' : 'Enviar respuesta'}</button>
              <button disabled={enviando} onClick={() => { setResp(null); setErr('') }} style={{ background: 'transparent', color: S.textSoft, border: '1px solid ' + S.line, padding: '7px 10px', cursor: 'pointer', fontFamily: S.fontDisplay, letterSpacing: '.12em', textTransform: 'uppercase', fontSize: 11 }}>Cancelar</button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
            {[['ok', 'Aprobar'], ['com', 'Con comentarios'], ['rej', 'Rechazar']].map(([ac, t]) => (
              <button key={ac} disabled={esPreview} onClick={() => setResp({ id: a.id, accion: ac })} title={esPreview ? 'En esta vista previa los botones no hacen nada' : ''}
                style={{ flex: 1, textAlign: 'center', padding: 7, fontSize: 10.5, fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase', fontFamily: S.fontDisplay, cursor: esPreview ? 'default' : 'pointer', background: 'transparent', color: ac === 'ok' ? S.green : ac === 'com' ? S.amber : S.red, border: '1px solid ' + (ac === 'ok' ? S.green : ac === 'com' ? S.amber : S.red), opacity: esPreview ? 0.85 : 1 }}>{t}</button>
            ))}
          </div>
        )}
      </div>
    )
  }

  // ---------- 01 Resumen: tablero de estadísticas ----------
  const Resumen = () => (
    <>
      {pendientes.length > 0 && (
        <Card title={'Necesitamos tu respuesta · ' + pendientes.length} style={{ borderColor: S.orange, boxShadow: '0 0 18px #E8772222' }} right={<button onClick={() => setTab('aprobaciones')} style={{ background: 'none', border: 0, color: S.orange, cursor: 'pointer', fontFamily: S.fontMono, fontSize: 11 }}>ver todas →</button>}>
          {pendientes.slice(0, 2).map(a => <Pendiente key={a.id} a={a} />)}
        </Card>
      )}
      {verTablero ? (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 10 }}>
            <Card title="Avance de la obra">
              <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', width: 132, height: 132, flex: 'none' }}>
                  <Dona pct={r?.real || 0} tam={132} grosor={12} texto="" />
                  <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
                    <div style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 26, lineHeight: 1, color: S.text, fontVariantNumeric: 'tabular-nums', textShadow: '0 0 18px #E8772266' }}><Cifra texto={fmtPct(r?.real || 0)} /></div>
                    <div style={{ fontSize: 8.5, color: S.textFaint, letterSpacing: '.16em', textTransform: 'uppercase', marginTop: 4, fontFamily: S.fontDisplay }}>avance físico</div>
                  </div>
                </div>
                <div style={{ flex: 1, minWidth: 120, fontSize: 12, color: S.textSoft, lineHeight: 1.7 }}>
                  Programado a hoy <b style={{ color: S.text, fontFamily: S.fontMono }}>{fmtPct(r?.plan || 0)}</b><br />
                  Diferencia <b style={{ color: (r?.real || 0) >= (r?.plan || 0) ? S.green : S.amber, fontFamily: S.fontMono }}>{((r?.real || 0) >= (r?.plan || 0) ? '+' : '') + (((r?.real || 0) - (r?.plan || 0)) * 100).toLocaleString('es-CL', { maximumFractionDigits: 1 })} pts</b><br />
                  <span style={{ fontSize: 11, color: S.textFaint }}>100 % = pintura de terminación en obra</span>
                </div>
              </div>
            </Card>
            <Card title="Plazo">
              {r?.plazo ? (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 12 }}>
                    <div><Eyebrow>Inicio vigente</Eyebrow><b style={{ fontFamily: S.fontMono }}>{fmtFecha(r.plazo.inicio)}</b></div>
                    <div><Eyebrow>Término vigente</Eyebrow><b style={{ fontFamily: S.fontMono }}>{fmtFecha(r.plazo.termino)}</b></div>
                  </div>
                  <div style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 24, marginTop: 10, lineHeight: 1 }}><Cifra texto={'día ' + r.plazo.diaActual} /> <span style={{ color: S.textFaint, fontSize: 14, fontWeight: 600 }}>de {ot.plazo_dias}</span></div>
                  <div style={{ marginTop: 8 }}>{barra(r.plazo.plazoConsumido, S.orange, 10)}</div>
                  <div style={{ fontSize: 11, color: S.textFaint, marginTop: 4, fontFamily: S.fontMono }}>plazo consumido {fmtPct(r.plazo.plazoConsumido)}{r.plazo.diasDetencion ? ' · ' + r.plazo.diasDetencion + ' días de detención sumados al término' : ''}{r.plazo.renovacion ? ' · plazo renovado el ' + fmtFecha(r.plazo.renovacion) : ''}</div>
                </>
              ) : <Nota>Plazo en definición.</Nota>}
            </Card>
          </div>
          <Card title="Curva de avance · programa (gris) vs. real (naranja)" right={r?.plazo ? 'del ' + fmtFecha(r.plazo.inicio) + ' al ' + fmtFecha(r.plazo.termino) : ''}>
            <Curva puntos={curva} alto={120} />
            <div style={{ display: 'flex', gap: 14, marginTop: 6, fontSize: 11, color: S.textSoft, flexWrap: 'wrap' }}><span><i style={{ display: 'inline-block', width: 14, height: 2, background: S.plan, verticalAlign: 'middle', marginRight: 5 }} />programa</span><span><i style={{ display: 'inline-block', width: 14, height: 3, background: S.orange, verticalAlign: 'middle', marginRight: 5 }} />real</span><span style={{ marginLeft: 'auto', fontFamily: S.fontMono }}>punto naranja = hoy</span></div>
          </Card>
          <Card title="Cadena de procesos" right="color por proceso · % y cantidad de cada uno">
            <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(${procesosRes.length > 6 ? 88 : 120}px, 1fr))`, gap: 6 }}>
              {procesosRes.map((p, i) => { const f = filaDe(p.codigo); const col = colorProceso(f); const est = estadoProceso(p.avance); return (
                <div key={p.codigo} className="av-fila" title={p.nombre} style={{ border: '1px solid ' + S.line, borderTop: '2px solid ' + col, background: S.panel2, padding: '7px 6px 6px', textAlign: 'center', animationDelay: (i * 50) + 'ms', position: 'relative' }}>
                  {i < procesosRes.length - 1 && <span style={{ position: 'absolute', right: -7, top: 12, width: 6, height: 6, borderTop: '1.5px solid ' + S.textSoft, borderRight: '1.5px solid ' + S.textSoft, transform: 'rotate(45deg)', zIndex: 2 }} />}
                  <div style={{ fontFamily: S.fontDisplay, fontWeight: 800, color: col, fontSize: 12.5 }}>{p.codigo}</div>
                  <div style={{ fontSize: 9.5, color: S.textSoft, height: 24, overflow: 'hidden', lineHeight: 1.2 }}>{p.nombre}</div>
                  <div style={{ margin: '4px 0' }}>{barra(p.avance, col, 6)}</div>
                  <div style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 14 }}>{fmtPct(p.avance)}</div>
                  <div style={{ fontSize: 10, color: S.textFaint, fontFamily: S.fontMono }}>{fmtKg(p.cantidadTotal * p.avance)} / {fmtKg(p.cantidadTotal)} {p.unidad}</div>
                  <div style={{ marginTop: 3 }}><Pill tono={est === 'terminado' ? 'verde' : est === 'en curso' ? 'naranja' : 'gris'} style={{ fontSize: 9 }}>{est}</Pill></div>
                </div>
              ) })}
            </div>
          </Card>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
            <Kpi acento l="Kg fabricados" v={fmtKg(kg.fabricados) + ' kg'} s={'de ' + fmtKg(kg.total) + ' kg de contrato · soldadura'} />
            <Kpi l="Kg despachados" v={fmtKg(kg.despachados) + ' kg'} s="con pintura anticorrosiva terminada, hacia obra" />
            <Kpi l="Kg montados" v={fmtKg(kg.montados) + ' kg'} s="montaje en obra" />
          </div>
          {verProyeccion && r?.proy?.termino && (
            <Card title="Proyección">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, fontSize: 12.5 }}>
                <div><Eyebrow>Término proyectado</Eyebrow><b style={{ fontFamily: S.fontMono }}>{fmtFecha(r.proy.termino)}</b></div>
                <div><Eyebrow>Atraso proyectado</Eyebrow><b style={{ color: r.atraso > 0 ? S.red : S.green, fontFamily: S.fontMono }}>{r.atraso} días</b></div>
                <div><Eyebrow>Ritmo medido</Eyebrow><b style={{ fontFamily: S.fontMono }}>{r.ritmo.toLocaleString('es-CL', { maximumFractionDigits: 1 })} t/sem</b></div>
              </div>
            </Card>
          )}
        </>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          {[['Avance', fmtPct(r?.real || 0)], ['Término vigente', fmtFecha(r?.plazo?.termino)], ['EDP presentados', String(d.edp.length)]].map(([l, v]) => (
            <div key={l} className="av-panel" style={{ padding: '9px 10px' }}>
              <Eyebrow>{l}</Eyebrow>
              <div style={{ fontFamily: S.fontDisplay, fontSize: 20, fontWeight: 800, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{v}</div>
            </div>
          ))}
        </div>
      )}
    </>
  )

  // ---------- 03 Procesos ----------
  const Procesos = () => (
    <Card title="Cadena de procesos" right="ING → TER · liberaciones publicadas">
      {procesosRes.length === 0 && <Nota>Sin procesos visibles.</Nota>}
      {procesosRes.map(p => { const f = filaDe(p.codigo); const col = colorProceso(f); const est = estadoProceso(p.avance); const le = libExt(f.id); return (
        <div key={p.codigo} style={{ display: 'grid', gridTemplateColumns: '44px 1fr 60px', gap: 10, alignItems: 'center', padding: '7px 0', borderBottom: '1px solid ' + S.lineSoft }}>
          <span style={{ fontFamily: S.fontDisplay, fontWeight: 800, color: col, fontSize: 12.5, letterSpacing: '.06em' }}>{p.codigo}</span>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12.5, flexWrap: 'wrap' }}><span>{p.nombre}</span><span style={{ color: S.textFaint, fontFamily: S.fontMono, fontSize: 11 }}>{fmtKg(p.cantidadTotal * p.avance)} / {fmtKg(p.cantidadTotal)} {p.unidad}</span></div>
            <div style={{ marginTop: 4 }}>{barra(p.avance, col)}</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4, flexWrap: 'wrap' }}>
              <Pill tono={est === 'terminado' ? 'verde' : est === 'en curso' ? 'naranja' : 'gris'}>{est}</Pill>
              {f.req_lib_externa && le && le.estado && le.estado !== 'na' && <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 11, color: S.textSoft }}><Luz estado={le.estado} etiqueta="EXT" /> {f.libera_externo ? 'libera ' + f.libera_externo : 'liberación externa'}</span>}
            </div>
          </div>
          <span style={{ textAlign: 'right', fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 15 }}>{fmtPct(p.avance)}</span>
        </div>
      ) })}
    </Card>
  )

  // ---------- 04 Aprobaciones ----------
  const Aprobaciones = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <Card title={'Esperan tu respuesta · ' + pendientes.length} style={pendientes.length ? { borderColor: S.orange } : null}>
        {pendientes.length === 0 && <Nota>Nada pendiente. Cuando SEREIN te pida aprobar planos, transmittals o protocolos, aparecerán aquí.</Nota>}
        {pendientes.map(a => <Pendiente key={a.id} a={a} />)}
      </Card>
      <Card title="Historial de respuestas" pad={false}>
        {historial.length === 0 && <Nota style={{ padding: 12 }}>Todavía no has respondido ninguna solicitud.</Nota>}
        {historial.map(a => { const [t, tono] = ESTADO_APROB[a.estado] || ESTADO_APROB.resp; const rs = respuestasDe(a.id); const ult = rs[0]; return (
          <div key={a.id} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10, padding: '9px 14px', borderBottom: '1px solid ' + S.lineSoft, fontSize: 12.5 }}>
            <div style={{ minWidth: 0 }}>
              <div><b>{a.libro_obra?.titulo || a.clase}</b> <span style={{ color: S.textSoft }}>· {a.clase}</span></div>
              <div style={{ fontSize: 11, color: S.textFaint, fontFamily: S.fontMono, marginTop: 2 }}>{a.libro_obra?.fecha ? 'enviado ' + fmtFecha(a.libro_obra.fecha) : ''}{a.vence ? ' · vencía ' + fmtFecha(a.vence) : ''}{ult ? ' · respondió ' + quien(ult.user_id) + ' el ' + new Date(ult.creado_en).toLocaleDateString('es-CL') : ''}</div>
              {ult?.comentario && <div style={{ color: S.textSoft, marginTop: 3, fontStyle: 'italic' }}>«{ult.comentario}»</div>}
            </div>
            <Pill tono={tono} style={{ alignSelf: 'start' }}>{t}</Pill>
          </div>
        ) })}
      </Card>
    </div>
  )

  // ---------- 05 Libro ----------
  const Libro = () => (
    <Card title="Libro de obra" pad={false}>
      {d.libro.length === 0 && <Nota style={{ padding: 12 }}>Todavía no hay eventos publicados.</Nota>}
      {d.libro.map((e, i) => (
        <div key={e.id} className="av-fila" style={{ display: 'grid', gridTemplateColumns: '74px 1fr auto', gap: 10, padding: '9px 14px', borderBottom: '1px solid ' + S.lineSoft, fontSize: 12.5, animationDelay: (Math.min(i, 12) * 40) + 'ms' }}>
          <div><div style={{ fontFamily: S.fontMono, color: S.orange, fontSize: 11.5 }}>{fmtFecha(e.fecha).slice(0, 5)}</div><div style={{ fontSize: 10.5, color: S.textFaint }}>{String(e.fecha).slice(0, 4)}{e.hasta ? ' → ' + fmtFecha(e.hasta).slice(0, 5) : ''}</div></div>
          <div><div style={{ fontWeight: 600 }}>{e.titulo}</div>{e.detalle && <div style={{ color: S.textSoft }}>{e.detalle}</div>}</div>
          <Pill tono="gris">{TIPOS_EVENTO[e.tipo] || e.tipo}</Pill>
        </div>
      ))}
    </Card>
  )

  // ---------- 06 Documentos ----------
  const Documentos = () => {
    const porPaso = {}
    for (const doc of d.documentos) (porPaso[doc.paso || 'Otro'] = porPaso[doc.paso || 'Otro'] || []).push(doc)
    return (
      <Card title="Documentos publicados" right="planos, transmittals, certificados y protocolos">
        {d.documentos.length === 0 && <Nota>SEREIN todavía no ha publicado documentos para tu obra. Los protocolos y planos aparecerán aquí a medida que se liberen.</Nota>}
        {Object.entries(porPaso).map(([paso, docs]) => (
          <div key={paso} style={{ marginBottom: 10 }}>
            <Eyebrow style={{ marginBottom: 4 }}>{paso}</Eyebrow>
            {docs.map(doc => (
              <div key={doc.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '5px 0', borderBottom: '1px solid ' + S.lineSoft, fontSize: 12.5 }}>
                <span style={{ flex: 1, minWidth: 0 }}>{doc.url ? <a href={doc.url} target="_blank" rel="noreferrer" style={{ color: S.orange, fontWeight: 600, textDecoration: 'none' }}>{doc.titulo}</a> : <b>{doc.titulo}</b>}{doc.descripcion && <div style={{ color: S.textSoft, fontSize: 11.5 }}>{doc.descripcion}</div>}</span>
                {doc.url && <a href={doc.url} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}><Pill tono="verde">Descargar</Pill></a>}
              </div>
            ))}
          </div>
        ))}
      </Card>
    )
  }

  // ---------- 07 Estados de pago ----------
  const EDP = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <Card title="Estados de pago" pad={false}>
        {d.edp.length === 0 && <Nota style={{ padding: 12 }}>Todavía no hay estados de pago presentados.</Nota>}
        {d.edp.map(e => (
          <div key={e.id} style={{ display: 'grid', gridTemplateColumns: '56px 1fr auto auto', gap: 10, alignItems: 'center', padding: '8px 14px', borderBottom: '1px solid ' + S.lineSoft, fontSize: 12.5, fontVariantNumeric: 'tabular-nums' }}>
            <b style={{ fontFamily: S.fontDisplay }}>N°{e.numero}</b>
            <span><span style={{ color: S.textSoft, fontFamily: S.fontMono, fontSize: 11 }}>{fmtFecha(e.fecha)}</span> · bruto acumulado {fmtMM(e.bruto_acumulado)}</span>
            <b style={{ fontFamily: S.fontDisplay, color: S.orange }}>{fmtCLP(e.neto)}</b>
            <Pill tono={e.estado === 'pagado' ? 'verde' : e.estado === 'aprobado' ? 'azul' : 'naranja'}>{e.estado}</Pill>
          </div>
        ))}
      </Card>
      {proyEDP.length > 0 && (
        <Card title="Proyección de estados de pago" right="estimación según los kg avanzados">
          {proyEDP.map(f => (
            <div key={f.n} style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: 10, padding: '5px 0', borderTop: '1px solid ' + S.lineSoft, fontVariantNumeric: 'tabular-nums', fontSize: 12.5 }}>
              <span><b>EDP N°{f.n}</b> <span style={{ color: S.textFaint, fontSize: 11, fontFamily: S.fontMono }}>{fmtFecha(f.fecha)}</span></span>
              <span style={{ color: S.textSoft, fontSize: 11.5 }}>{fmtKg(f.kgFabricados)} kg</span>
              <span style={{ fontFamily: S.fontDisplay, fontWeight: 700, color: f.neto > 0 ? S.orange : S.textFaint }}>{fmtMM(f.neto)}</span>
            </div>
          ))}
        </Card>
      )}
    </div>
  )

  return (
    <div className="av-raiz" style={{ overflow: 'hidden', fontFamily: S.fontBody, color: S.text }}>
      <div style={{ background: S.panel, padding: '12px 14px', borderBottom: '1px solid ' + S.line, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontFamily: S.fontDisplay, fontSize: 15, fontWeight: 800, letterSpacing: '.04em', textTransform: 'uppercase' }}><span style={{ color: S.orange }}>{ot.codigo}</span> · {ot.nombre}</div>
          <div style={{ color: S.textFaint, fontSize: 11, fontFamily: S.fontMono, letterSpacing: '.04em' }}>SEREIN GROUP · {ot.cliente || 'Cliente'}{usuario && usuario !== ot.cliente ? ' · ' + usuario : ''}</div>
        </div>
        {estadoPlazo && <span style={{ background: estadoPlazo.bg, color: estadoPlazo.fg, border: '1px solid ' + estadoPlazo.fg + '55', padding: '3px 9px', fontSize: 10.5, fontWeight: 600, fontFamily: S.fontMono }}>{estadoPlazo.t}</span>}
      </div>
      <div style={{ padding: '0 14px' }}><TabsNum tabs={tabs} sel={tabActual} onSel={setTab} /></div>
      <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {tabActual === 'resumen' && <Resumen />}
        {tabActual === 'modelo' && ver3D && (
          <Suspense fallback={<Nota>Cargando el modelo 3D…</Nota>}>
            <Modelo3D datos={{ ...datos, procesos: d.procesos }} res={r} geometria={ot.geometria} puedeEditar={false} alto={esPreview ? 360 : 460} />
          </Suspense>
        )}
        {tabActual === 'procesos' && <Procesos />}
        {tabActual === 'aprobaciones' && <Aprobaciones />}
        {tabActual === 'libro' && <Libro />}
        {tabActual === 'docs' && <Documentos />}
        {tabActual === 'edp' && <EDP />}
        <div style={{ fontSize: 11, color: S.textFaint, textAlign: 'center' }}>Dudas sobre plazos, precios o adicionales: escríbenos a SEREIN. Esta vista muestra solo lo publicado para tu obra.</div>
      </div>
    </div>
  )
}
