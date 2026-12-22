// ============================================================
// Pantallas de las alarmas de pagos y cobros (2026-12-17). El cálculo vive en alarmas.js.
//  - PanelAlarmas: tarjeta roja/naranja arriba del Dashboard (solo gerencia).
//  - AlarmasPagosProveedor: en Proveedores y Pagos › Resumen: OC a crédito que vencen en 15 días
//    (o vencidas) y OC sin factura del proveedor, con botón para mandar el resumen por correo ahora.
//  - CobrosPorVencer: en Facturas: facturas que vencen en 15 días (o vencidas) con el aviso al
//    cliente por correo (función aviso-cobro-cliente), WhatsApp o copiando el texto.
// ============================================================
import React, { useEffect, useState } from 'react'
import { AlertTriangle, Mail, MessageCircle, Copy, Send, Save, ListChecks, ChevronDown, ChevronUp, Search } from 'lucide-react'
import { SEREIN } from './theme-serein.js'
import { supabase } from './supabase.js'
import { resumenAlarmas, pagosProveedorPorVencer, ocsSinFacturaProveedor, cobrosPorVencer, textoAvisoCobro, VENTANA_DIAS, etapaCobranza, nombreEtapaCobranza, clientesSinCorreo, correoDeCliente, DIAS_BOLETIN, pendientesLimpieza } from './alarmas.js'

const C = { naranja: SEREIN.orange, carbon: SEREIN.text, verde: SEREIN.green, rojo: SEREIN.red, gris: SEREIN.textFaint, azul: SEREIN.ink }
const clp = n => '$' + Math.round(n || 0).toLocaleString('es-CL')
const fechaCL = s => /^\d{4}-\d{2}-\d{2}/.test(String(s || '')) ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : (s || '—')
const textoDias = d => d === null || d === undefined ? '' : d < 0 ? `vencida hace ${-d} día${-d === 1 ? '' : 's'}` : d === 0 ? 'vence hoy' : `vence en ${d} día${d === 1 ? '' : 's'}`
const colorDias = d => d < 0 ? C.rojo : d <= 5 ? '#D9600A' : C.naranja
const btn = (extra = {}) => ({ background: '#fff', border: '1px solid #DFE4EA', padding: '5px 10px', cursor: 'pointer', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5, color: C.carbon, ...extra })
const hoyISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') }

// ---------- Dashboard ----------
export function PanelAlarmas({ ocs = [], facturas = {}, onIr = () => {} }) {
  const r = resumenAlarmas({ ocs, facturas })
  if (!r.hay) return null
  const grave = r.pagosVencidos.length + r.cobrosVencidos.length > 0
  const col = grave ? C.rojo : C.naranja
  const Item = ({ n, txt, destino }) => n > 0 ? (
    <button type="button" onClick={() => onIr(destino)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left', padding: 0, fontSize: 13, color: C.carbon, display: 'flex', gap: 6, alignItems: 'baseline' }}>
      <b style={{ fontFamily: SEREIN.fontDisplay, fontSize: 18, color: col, minWidth: 26 }}>{n}</b><span>{txt}</span><span style={{ color: C.azul, fontSize: 12, textDecoration: 'underline' }}>ver</span>
    </button>
  ) : null
  return (
    <div style={{ background: '#fff', border: '1px solid #DFE4EA', borderLeft: `5px solid ${col}`, padding: '12px 16px', marginBottom: 16, display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: SEREIN.fontDisplay, fontWeight: 600, textTransform: 'uppercase', fontSize: 13, color: col }}><AlertTriangle size={17} /> Alarmas de pagos y cobros</div>
      <Item n={r.pagosVencidos.length} txt={`pago${r.pagosVencidos.length === 1 ? '' : 's'} a proveedor vencido${r.pagosVencidos.length === 1 ? '' : 's'} (${clp(r.pagosVencidos.reduce((a, p) => a + p.total, 0))})`} destino="PAGOS" />
      <Item n={r.pagosPorVencer.length} txt={`pago${r.pagosPorVencer.length === 1 ? '' : 's'} a proveedor en los próximos ${VENTANA_DIAS} días (${clp(r.pagosPorVencer.reduce((a, p) => a + p.total, 0))})`} destino="PAGOS" />
      <Item n={r.sinFactura.length} txt={`OC sin factura del proveedor`} destino="ORDENES_COMPRA" />
      <Item n={r.cobrosVencidos.length} txt={`factura${r.cobrosVencidos.length === 1 ? '' : 's'} de cliente vencida${r.cobrosVencidos.length === 1 ? '' : 's'} sin cobrar (${clp(r.cobrosVencidos.reduce((a, c) => a + c.saldo, 0))})`} destino={r.cobrosVencidos[0] ? r.cobrosVencidos[0].area : 'Santa Rosa'} />
      <Item n={r.cobrosPorVencer.length} txt={`cobro${r.cobrosPorVencer.length === 1 ? '' : 's'} por vencer en ${VENTANA_DIAS} días (${clp(r.cobrosPorVencer.reduce((a, c) => a + c.saldo, 0))})`} destino={r.cobrosPorVencer[0] ? r.cobrosPorVencer[0].area : 'Santa Rosa'} />
    </div>
  )
}

// ---------- Limpieza de datos (2026-12-21) ----------
// Tarjeta con los datos a medias, agrupados por quién los resuelve. Cada persona ve solo
// los grupos de los módulos a los que tiene acceso (puedeVer); con «ver» salta al módulo.
export function PendientesLimpieza({ ots = [], ocs = [], facturas = {}, clientes = [], cotizaciones = [], puedeVer = () => true, onIr = () => {} }) {
  const [abierto, setAbierto] = useState(false)
  const [verGrupo, setVerGrupo] = useState('')
  const grupos = pendientesLimpieza({ ots, ocs, facturas, clientes, cotizaciones }).filter(g => puedeVer(g.destino))
  if (!grupos.length) return null
  const total = grupos.reduce((a, g) => a + g.items.length, 0)
  return (
    <div style={{ background: '#fff', border: '1px solid #DFE4EA', borderLeft: '5px solid #B7791F', marginBottom: 16 }}>
      <div onClick={() => setAbierto(!abierto)} style={{ padding: '10px 16px', display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', cursor: 'pointer' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: SEREIN.fontDisplay, fontWeight: 600, textTransform: 'uppercase', fontSize: 13, color: '#8A5A0B' }}><ListChecks size={17} /> Datos por limpiar · {total}</div>
        {grupos.map(g => <span key={g.clave} style={{ fontSize: 12.5, color: C.carbon }}><b style={{ color: '#B7791F' }}>{g.items.length}</b> {g.titulo.toLowerCase()} <span style={{ fontSize: 11, color: C.gris }}>→ {g.encargado}</span></span>)}
        <span style={{ marginLeft: 'auto', fontSize: 12, color: C.gris, display: 'flex', alignItems: 'center', gap: 4 }}>{abierto ? <>ocultar <ChevronUp size={13} /></> : <>ver detalle <ChevronDown size={13} /></>}</span>
      </div>
      {abierto && (
        <div style={{ padding: '0 16px 12px', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 10 }}>
          {grupos.map(g => (
            <div key={g.clave} style={{ border: '1px solid #EADBC2', background: '#FFFBF3', padding: '10px 12px', fontSize: 12.5 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
                <div style={{ fontWeight: 700 }}>{g.titulo} <span style={{ color: '#B7791F' }}>({g.items.length})</span></div>
                <button type="button" onClick={() => onIr(g.destino)} style={btn({ padding: '3px 8px', fontSize: 11.5 })}>ir al módulo</button>
              </div>
              <div style={{ fontSize: 11.5, color: C.gris, margin: '3px 0 6px' }}><b style={{ color: C.carbon }}>Encargado:</b> {g.encargado} · {g.accion}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {g.items.slice(0, verGrupo === g.clave ? 500 : 8).map(it => <span key={it.id} title={it.detalle} style={{ border: '1px solid #EADBC2', background: '#fff', padding: '2px 7px', fontSize: 11.5, whiteSpace: 'nowrap' }}><b>{it.etiqueta}</b>{it.detalle ? <span style={{ color: C.gris }}> · {it.detalle.length > 42 ? it.detalle.slice(0, 40) + '…' : it.detalle}</span> : null}</span>)}
                {g.items.length > 8 && <button type="button" onClick={() => setVerGrupo(verGrupo === g.clave ? '' : g.clave)} style={{ background: 'none', border: 'none', color: C.azul, cursor: 'pointer', fontSize: 11.5, textDecoration: 'underline', padding: '2px 4px' }}>{verGrupo === g.clave ? 'ver menos' : `y ${g.items.length - 8} más`}</button>}
              </div>
            </div>
          ))}
          <div style={{ gridColumn: '1 / -1', fontSize: 11, color: C.gris }}>Estos pendientes también van en el correo de alarmas de cada mañana, con su encargado. Desaparecen solos cuando el dato queda cargado.</div>
        </div>
      )}
    </div>
  )
}

// ---------- Proveedores y Pagos ----------
export function AlarmasPagosProveedor({ ocs = [] }) {
  const pagos = pagosProveedorPorVencer(ocs)
  const sinFactura = ocsSinFacturaProveedor(ocs)
  const [msg, setMsg] = useState(null)
  const [enviando, setEnviando] = useState(false)
  if (!pagos.length && !sinFactura.length) return null
  const enviar = async () => {
    setEnviando(true); setMsg(null)
    try {
      const { data, error } = await supabase.functions.invoke('alertas-diarias', { body: { enviar: true } })
      if (error) throw error
      if (!data || !data.ok) throw new Error((data && data.error) || 'No se pudo enviar.')
      setMsg({ ok: true, txt: data.enviado ? 'Correo enviado con el resumen de alarmas.' : 'No había nada que avisar.' })
    } catch (e) { setMsg({ ok: false, txt: 'No se pudo enviar: ' + ((e && e.message) || String(e)) }) }
    setEnviando(false)
  }
  const vencidos = pagos.filter(p => p.dias < 0)
  return (
    <div style={{ background: '#fff', border: '1px solid #DFE4EA', borderTop: '3px solid ' + (vencidos.length ? C.rojo : C.naranja), marginBottom: 16, padding: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
        <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 14, textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 8, color: vencidos.length ? C.rojo : '#C2570B' }}><AlertTriangle size={16} /> OC a crédito que vencen en {VENTANA_DIAS} días ({pagos.length}) · {clp(pagos.reduce((a, p) => a + p.total, 0))}</div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {msg && <span style={{ fontSize: 12, color: msg.ok ? C.verde : C.rojo, fontWeight: 600 }}>{msg.txt}</span>}
          <button type="button" onClick={enviar} disabled={enviando} style={btn({ background: C.azul, color: '#fff', border: 'none' })}><Send size={13} /> {enviando ? 'Enviando…' : 'Enviar resumen por correo'}</button>
        </div>
      </div>
      <div style={{ fontSize: 11.5, color: C.gris, marginBottom: 8 }}>El resumen se manda solo cada mañana al correo de administración; con el botón se manda ahora. Estas OC son las de condición «crédito» que siguen sin marcarse como pagadas.</div>
      {pagos.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 8, marginBottom: sinFactura.length ? 12 : 0 }}>
          {pagos.map(p => (
            <div key={p.oc.id} style={{ border: '1px solid #DFE4EA', borderLeft: '4px solid ' + colorDias(p.dias), padding: '8px 10px', fontSize: 12.5, background: p.dias < 0 ? '#FCEBEA' : '#FFF7F0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><b>OC {p.oc.numero}</b><b style={{ color: colorDias(p.dias) }}>{clp(p.total)}</b></div>
              <div style={{ color: C.carbon, marginTop: 2 }}>{p.oc.proveedor || '(sin proveedor)'}</div>
              <div style={{ color: colorDias(p.dias), fontWeight: 600, marginTop: 2 }}>{fechaCL(p.vencimiento)} · {textoDias(p.dias)}</div>
              <div style={{ color: p.conFactura ? C.gris : C.rojo, fontSize: 11.5, marginTop: 2 }}>{p.conFactura ? 'Factura del proveedor registrada' : 'Sin factura del proveedor'}</div>
            </div>
          ))}
        </div>
      )}
      {sinFactura.length > 0 && (
        <div style={{ fontSize: 12.5 }}>
          <div style={{ fontWeight: 600, color: '#C2570B', marginBottom: 4 }}>OC sin número de factura del proveedor ({sinFactura.length}):</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {sinFactura.slice(0, 30).map(s => <span key={s.oc.id} title={`emitida hace ${s.diasDesdeEmision} días`} style={{ border: '1px solid #F7C89E', background: '#FDECDD', padding: '3px 8px', fontSize: 12 }}>OC {s.oc.numero} · {s.oc.proveedor || '—'} · {clp(s.total)} · {s.diasDesdeEmision} d</span>)}
            {sinFactura.length > 30 && <span style={{ color: C.gris }}>y {sinFactura.length - 30} más</span>}
          </div>
          <div style={{ fontSize: 11.5, color: C.gris, marginTop: 4 }}>Se anota en Órdenes de Compra, columna «Factura» (o llega sola desde el Libro de Compras).</div>
        </div>
      )}
    </div>
  )
}

// ---------- Facturas ----------
// Cobranza (2026-12-21): botón «Enviar cobranza» por factura y para todas las vencidas,
// con el texto por etapa (fecha de pago, Boletín Comercial a los 15 días, comprobante si
// ya pagó). Los clientes sin correo se listan aparte para cargarlo ahí mismo: con el
// correo guardado, la función alertas-diarias manda la cobranza sola cada mañana.
const emailOk = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim())
const colorEtapa = e => e === 'revision' ? '#5B4A8A' : e === 'boletin' ? C.rojo : e === 'segundo' ? '#B3261E' : e === 'vencida' ? '#D9600A' : C.naranja
export function CobrosPorVencer({ lista = [], area, clientes = [], onAviso = () => {}, onGuardarCorreo = null }) {
  const cobros = cobrosPorVencer({ [area]: lista })
  const [abierto, setAbierto] = useState(true)
  const [msg, setMsg] = useState(null)
  const [enviando, setEnviando] = useState(null)
  // Borrador editable del correo de cobranza (Fernanda pidió corregir el texto y elegir el tono antes de enviar).
  const [borrador, setBorrador] = useState(null)
  const [autos, setAutos] = useState([])
  const [correosNuevos, setCorreosNuevos] = useState({})
  const [guardando, setGuardando] = useState('')
  // Envíos automáticos (y los hechos desde el ERP) quedan en cobranza_envios: se muestran como «Último aviso».
  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        const { data } = await supabase.from('cobranza_envios').select('numero,etapa,enviado_at,correo,via').eq('area', area).order('enviado_at', { ascending: false }).limit(600)
        if (vivo && Array.isArray(data)) setAutos(data)
      } catch (e) { /* sin tabla todavía: no pasa nada */ }
    })()
    return () => { vivo = false }
  }, [area, lista.length])
  if (!cobros.length) return null
  const registrar = (x, via, para, etapa) => onAviso(x, { fecha: hoyISO(), via, para: para || '', etapa: etapa || '' })
  const ultimoDe = c => {
    const x = c.factura
    const manual = c.avisado ? { fecha: c.avisado.fecha, via: c.avisado.via, para: c.avisado.para, etapa: c.avisado.etapa } : null
    const auto = autos.find(a => String(a.numero) === String(x.numero))
    const autoN = auto ? { fecha: String(auto.enviado_at || '').slice(0, 10), via: auto.via === 'auto' ? 'automático' : 'correo', para: auto.correo, etapa: auto.etapa } : null
    if (manual && autoN) return manual.fecha >= autoN.fecha ? manual : autoN
    return manual || autoN
  }
  const pedirCorreo = x => {
    let para = correoDeCliente(clientes, x.cliente)
    if (!para) { para = (window.prompt(`No hay correo guardado para ${x.cliente || 'este cliente'}. ¿A qué correo se manda la cobranza? (Para que salga sola cada mañana, cárgalo abajo en «Clientes sin correo».)`) || '').trim(); if (!para) return '' }
    if (!emailOk(para)) { setMsg({ ok: false, txt: 'Ese correo no se ve válido: ' + para }); return '' }
    return para
  }
  const mandar = async (x, para, { confirmar = true, texto = null } = {}) => {
    const t = texto ? { ...textoAvisoCobro(x), ...texto } : textoAvisoCobro(x)
    if (confirmar && !window.confirm(`Se enviará a ${para}:\n\n${t.asunto}\n\n${t.cuerpo}\n\n¿Enviar?`)) return false
    const { data, error } = await supabase.functions.invoke('aviso-cobro-cliente', { body: { para, asunto: t.asunto, cuerpo: t.cuerpo, factura: x.numero, cliente: x.cliente, etapa: t.etapa, area, facturaId: x.id, saldo: t.saldo, dias: t.dias } })
    if (error) throw error
    if (!data || !data.ok) throw new Error((data && data.error) || 'No se pudo enviar.')
    registrar(x, 'correo', para, t.etapa)
    return true
  }
  // Abre el borrador: tono sugerido por los días de atraso, texto editable.
  const porCorreo = x => {
    const para = pedirCorreo(x); if (!para) return
    const t = textoAvisoCobro(x)
    setMsg(null); setBorrador({ x, para, tono: t.tono, asunto: t.asunto, cuerpo: t.cuerpo })
  }
  const cambiarTono = tono => setBorrador(b => { if (!b) return b; const t = textoAvisoCobro(b.x, { tono }); return { ...b, tono, asunto: t.asunto, cuerpo: t.cuerpo } })
  const enviarBorrador = async () => {
    const b = borrador; if (!b) return
    if (!b.asunto.trim() || !b.cuerpo.trim()) { setMsg({ ok: false, txt: 'El asunto y el texto no pueden quedar vacíos.' }); return }
    setEnviando(b.x.id); setMsg(null)
    try { if (await mandar(b.x, b.para, { confirmar: false, texto: { asunto: b.asunto.trim(), cuerpo: b.cuerpo } })) { setMsg({ ok: true, txt: `Cobranza de la factura ${b.x.numero} enviada a ${b.para} (${b.tono}).` }); setBorrador(null) } }
    catch (e) { setMsg({ ok: false, txt: 'No se pudo enviar: ' + ((e && e.message) || String(e)) }) }
    setEnviando(null)
  }
  const vencidas = cobros.filter(c => c.dias < 0)
  // Buscador por cliente (Fernanda, 2026-12-22: «para no tener que subir y bajar para encontrar a uno»).
  // Filtra solo la tabla; los contadores del título y «Para revisar hoy» siguen siendo de todas.
  const [buscaCli, setBuscaCli] = useState('')
  const normB = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
  const visibles = cobros.filter(c => !normB(buscaCli) || normB(c.factura.cliente).includes(normB(buscaCli)) || String(c.factura.numero || '').includes(buscaCli.trim()))
  const saldoVisible = visibles.reduce((a, c) => a + c.saldo, 0)
  const porCliente = {}
  cobros.forEach(c => { const n = String(c.factura.cliente || '').trim(); if (!n) return; porCliente[n] = porCliente[n] || { n, saldo: 0, facturas: 0, vencidas: 0 }; porCliente[n].saldo += c.saldo; porCliente[n].facturas++; if (c.dias < 0) porCliente[n].vencidas++ })
  const clientesCobro = Object.values(porCliente).sort((a, b) => b.saldo - a.saldo)
  const hoy = hoyISO()
  const paraTodas = vencidas.filter(c => correoDeCliente(clientes, c.factura.cliente) && !(ultimoDe(c) && ultimoDe(c).fecha === hoy))
  // «Para revisar hoy» (Fernanda, 2026-12-22: quiere ver cada correo antes de que salga): facturas vencidas
  // con correo cuya etapa actual (día 1 / 7 / 15) todavía no se ha mandado por ninguna vía. Nada sale solo.
  const etapaEnviada = (c, et) => (c.avisado && c.avisado.etapa === et) || autos.some(a => String(a.numero) === String(c.factura.numero) && a.etapa === et)
  const porRevisar = vencidas.filter(c => { const et = etapaCobranza(c.dias); return et !== 'revision' && correoDeCliente(clientes, c.factura.cliente) && !etapaEnviada(c, et) })
  const enviarTodas = async () => {
    if (!paraTodas.length) { setMsg({ ok: false, txt: 'No hay facturas vencidas con correo del cliente pendientes de aviso hoy.' }); return }
    const resumen = paraTodas.map(c => `· ${c.factura.numero} · ${c.factura.cliente} · ${clp(c.saldo)} · ${nombreEtapaCobranza(etapaCobranza(c.dias))}`).join('\n')
    if (!window.confirm(`Se enviará la cobranza de ${paraTodas.length} factura(s) vencida(s), cada una al correo guardado del cliente:\n\n${resumen}\n\n¿Enviar todas?`)) return
    setEnviando('todas'); setMsg(null)
    let ok = 0; const errores = []
    for (const c of paraTodas) {
      try { await mandar(c.factura, correoDeCliente(clientes, c.factura.cliente), { confirmar: false }); ok++ } catch (e) { errores.push(c.factura.numero + ': ' + ((e && e.message) || String(e))) }
    }
    setMsg({ ok: errores.length === 0, txt: `${ok} cobranza(s) enviada(s).${errores.length ? ' Fallaron: ' + errores.join(' · ') : ''}` })
    setEnviando(null)
  }
  const porWhatsApp = x => {
    const cli = (clientes || []).find(c => c && (c.nombre || '').trim().toLowerCase() === (x.cliente || '').trim().toLowerCase()) || null
    let tel = (cli && cli.telefono || '').replace(/\D/g, '')
    if (!tel) { tel = (window.prompt(`No hay teléfono guardado para ${x.cliente || 'este cliente'}. ¿A qué número (con 56) se manda el WhatsApp?`) || '').replace(/\D/g, ''); if (!tel) return }
    if (tel.length === 9) tel = '56' + tel
    const t = textoAvisoCobro(x)
    window.open('https://wa.me/' + tel + '?text=' + encodeURIComponent(t.cuerpo), '_blank', 'noopener')
    registrar(x, 'whatsapp', '+' + tel, t.etapa)
  }
  const copiar = async x => {
    const t = textoAvisoCobro(x)
    try { await navigator.clipboard.writeText(t.asunto + '\n\n' + t.cuerpo); setMsg({ ok: true, txt: 'Texto copiado: pégalo en el correo o mensaje.' }); registrar(x, 'copiado', '', t.etapa) } catch (e) { window.prompt('Copia el texto:', t.cuerpo) }
  }
  const sinCorreo = clientesSinCorreo(cobros, clientes)
  const guardarCorreo = async nombre => {
    const v = String(correosNuevos[nombre] || '').trim()
    if (!emailOk(v)) { setMsg({ ok: false, txt: 'Escribe un correo válido para ' + nombre + '.' }); return }
    if (!onGuardarCorreo) return
    setGuardando(nombre)
    try { await onGuardarCorreo(nombre, v); setMsg({ ok: true, txt: `Correo de ${nombre} guardado en Clientes y Proveedores. Desde mañana la cobranza le llega sola.` }); setCorreosNuevos(p => ({ ...p, [nombre]: '' })) }
    catch (e) { setMsg({ ok: false, txt: 'No se pudo guardar: ' + ((e && e.message) || String(e)) }) }
    setGuardando('')
  }
  return (
    <div style={{ background: '#fff', border: '1px solid #DFE4EA', borderTop: '3px solid ' + (vencidas.length ? C.rojo : C.naranja), marginBottom: 16 }}>
      <div style={{ padding: '10px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, cursor: 'pointer' }} onClick={() => setAbierto(!abierto)}>
        <span style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 14, textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 8, color: vencidas.length ? C.rojo : '#C2570B' }}><AlertTriangle size={16} /> Cobranza · {vencidas.length} vencida{vencidas.length === 1 ? '' : 's'} · {cobros.length - vencidas.length} por vencer en {VENTANA_DIAS} días · {clp(cobros.reduce((a, c) => a + c.saldo, 0))}</span>
        <span style={{ fontSize: 12, color: C.gris }}>{abierto ? 'ocultar ▲' : 'mostrar ▼'}</span>
      </div>
      {abierto && (
        <div style={{ padding: '0 16px 12px' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
            <button type="button" onClick={enviarTodas} disabled={!!enviando || !vencidas.length} title="Manda la cobranza de cada factura vencida al correo guardado del cliente (una por factura)" style={btn({ background: C.rojo, color: '#fff', border: 'none', opacity: vencidas.length ? 1 : 0.5 })}><Send size={13} /> {enviando === 'todas' ? 'Enviando…' : `Enviar cobranza a todas las vencidas (${paraTodas.length})`}</button>
            <span style={{ fontSize: 11.5, color: C.gris }}>Ningún correo de cobranza sale solo: cada mañana el ERP prepara los que tocan (amable al día 1, se reitera al día 7, formal al día 15 advirtiendo las gestiones al superar los {DIAS_BOLETIN} días; desde el día 21 queda para revisión interna) y acá se revisan, se corrigen y se envían.</span>
          </div>
          {porRevisar.length > 0 && (
            <div style={{ border: '1px solid #BFD3EC', background: '#F3F8FD', padding: '8px 12px', marginBottom: 10 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: '#1F5FA8', marginBottom: 4 }}>Para revisar hoy · {porRevisar.length} correo{porRevisar.length === 1 ? '' : 's'} de cobranza listo{porRevisar.length === 1 ? '' : 's'} (no se mandan hasta que los apruebes)</div>
              {porRevisar.map(c => { const x = c.factura; const et = etapaCobranza(c.dias); return (
                <div key={x.id || x.numero} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5, padding: '4px 0', borderTop: '1px solid #E2ECF7' }}>
                  <b>Factura {x.numero}</b><span>{x.cliente}</span><span style={{ color: C.gris }}>{clp(c.saldo)} · {-c.dias} día{-c.dias === 1 ? '' : 's'} de atraso</span>
                  <span style={{ fontSize: 10.5, fontWeight: 700, color: '#fff', background: colorEtapa(et), padding: '2px 7px' }}>{nombreEtapaCobranza(et)}</span>
                  <span style={{ color: C.gris, fontSize: 11.5 }}>{correoDeCliente(clientes, x.cliente)}</span>
                  <button type="button" onClick={() => porCorreo(x)} disabled={!!enviando} style={btn({ background: C.azul, color: '#fff', border: 'none', marginLeft: 'auto' })}><Mail size={12} /> Revisar y enviar</button>
                </div>) })}
            </div>
          )}
          {msg && <div style={{ fontSize: 12.5, color: msg.ok ? C.verde : C.rojo, fontWeight: 600, marginBottom: 6 }}>{msg.txt}</div>}
          {borrador && (
            <div style={{ border: '1px solid ' + (borrador.tono === 'formal' ? C.rojo : C.naranja), background: '#FFFDFB', padding: '10px 12px', marginBottom: 10 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
                <b style={{ fontSize: 13 }}>Cobranza · factura {borrador.x.numero} · {borrador.x.cliente}</b>
                <span style={{ fontSize: 12, color: C.gris }}>para {borrador.para}</span>
                <span style={{ marginLeft: 'auto', display: 'flex', gap: 4, alignItems: 'center' }}>
                  <span style={{ fontSize: 11, color: C.gris }}>Tono:</span>
                  <button type="button" onClick={() => cambiarTono('amable')} style={btn(borrador.tono === 'amable' ? { background: C.naranja, color: '#fff', border: 'none' } : {})}>Amable</button>
                  <button type="button" onClick={() => cambiarTono('formal')} style={btn(borrador.tono === 'formal' ? { background: C.rojo, color: '#fff', border: 'none' } : {})}>Formal</button>
                </span>
              </div>
              <input value={borrador.asunto} onChange={e => setBorrador(b => ({ ...b, asunto: e.target.value }))} style={{ width: '100%', boxSizing: 'border-box', border: '1px solid #DFE4EA', padding: '6px 8px', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }} />
              <textarea value={borrador.cuerpo} onChange={e => setBorrador(b => ({ ...b, cuerpo: e.target.value }))} rows={14} style={{ width: '100%', boxSizing: 'border-box', border: '1px solid #DFE4EA', padding: '8px', fontSize: 12.5, lineHeight: 1.45, fontFamily: 'inherit', resize: 'vertical' }} />
              <div style={{ fontSize: 11, color: C.gris, margin: '4px 0 8px' }}>Puedes corregir el texto antes de enviar. El tono se sugiere por los días de atraso: amable hasta el día 14, formal desde el 15. Cambiar el tono vuelve a escribir el texto.</div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" onClick={enviarBorrador} disabled={!!enviando} style={btn({ background: C.verde, color: '#fff', border: 'none' })}><Send size={12} /> {enviando === borrador.x.id ? 'Enviando…' : 'Enviar correo'}</button>
                <button type="button" onClick={() => setBorrador(null)} style={btn()}>Cancelar</button>
              </div>
            </div>
          )}
          {cobros.length > 0 && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8, padding: '8px 10px', background: '#F6F7F9', border: '1px solid #E4E8ED' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 5, border: '1px solid #DFE4EA', background: '#fff', padding: '4px 8px' }}><Search size={13} color={C.gris} />
                <input list="dl-cobro-clientes" value={buscaCli} onChange={e => setBuscaCli(e.target.value)} placeholder="Buscar cliente o N° de factura…" aria-label="Buscar cliente" style={{ border: 'none', outline: 'none', fontSize: 12.5, width: 230, background: 'transparent' }} />
                {buscaCli && <button type="button" onClick={() => setBuscaCli('')} title="Ver todas" style={{ border: 'none', background: 'none', cursor: 'pointer', color: C.gris, fontSize: 14, lineHeight: 1, padding: 0 }}>×</button>}
              </label>
              <datalist id="dl-cobro-clientes">{clientesCobro.map(k => <option key={k.n} value={k.n} />)}</datalist>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {clientesCobro.slice(0, 10).map(k => { const act = normB(k.n) === normB(buscaCli); return (
                  <button key={k.n} type="button" onClick={() => setBuscaCli(act ? '' : k.n)} title={`${k.facturas} factura${k.facturas === 1 ? '' : 's'} · ${k.vencidas} vencida${k.vencidas === 1 ? '' : 's'} · saldo ${clp(k.saldo)}`} style={btn(act ? { background: C.carbon, color: '#fff', border: 'none' } : { background: '#fff' })}>
                    {k.n.length > 24 ? k.n.slice(0, 22) + '…' : k.n}<span style={{ marginLeft: 5, fontSize: 10.5, fontWeight: 700, color: act ? '#fff' : (k.vencidas ? C.rojo : C.gris) }}>{k.facturas}</span>
                  </button>) })}
              </div>
              {buscaCli && <span style={{ fontSize: 12, color: C.gris, marginLeft: 'auto' }}>{visibles.length} factura{visibles.length === 1 ? '' : 's'} · saldo <b style={{ color: C.carbon }}>{clp(saldoVisible)}</b></span>}
            </div>
          )}
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead><tr style={{ borderBottom: '1px solid #E4E8ED' }}>{['Factura', 'Cliente', 'OT / OC', 'Vence', 'Saldo', 'Etapa', 'Último aviso', 'Cobranza'].map(h => <th key={h} style={{ textAlign: 'left', padding: '5px 6px', fontSize: 10.5, color: C.gris, textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>)}</tr></thead>
              <tbody>
                {visibles.length === 0 && buscaCli && <tr><td colSpan={8} style={{ padding: 12, textAlign: 'center', color: C.gris }}>Ningún cliente ni factura coincide con «{buscaCli}».</td></tr>}
                {visibles.map(c => {
                  const x = c.factura
                  const et = etapaCobranza(c.dias)
                  const u = ultimoDe(c)
                  const correo = correoDeCliente(clientes, x.cliente)
                  return (
                    <tr key={x.id} style={{ borderBottom: '1px solid #F2F4F7', background: c.dias < 0 ? '#FCEBEA' : 'transparent' }}>
                      <td style={{ padding: '6px', fontWeight: 600, whiteSpace: 'nowrap' }}>{x.numero}{c.factoring && <span title="Cedida a factoring" style={{ marginLeft: 6, fontSize: 10, background: '#FDECDD', color: '#C2570B', padding: '1px 5px', fontWeight: 700 }}>FACTORING</span>}</td>
                      <td style={{ padding: '6px' }}>{x.cliente || '—'}<div style={{ fontSize: 11, color: correo ? C.gris : C.rojo }}>{correo || 'sin correo'}</div></td>
                      <td style={{ padding: '6px', color: C.gris, whiteSpace: 'nowrap' }}>{[x.ot, x.oc ? 'OC ' + x.oc : ''].filter(Boolean).join(' · ') || '—'}</td>
                      <td style={{ padding: '6px', color: colorDias(c.dias), fontWeight: 600, whiteSpace: 'nowrap' }}>{fechaCL(x.vencimiento)}<div style={{ fontSize: 11, fontWeight: 500 }}>{textoDias(c.dias)}</div></td>
                      <td style={{ padding: '6px', fontWeight: 600, whiteSpace: 'nowrap' }}>{clp(c.saldo)}</td>
                      <td style={{ padding: '6px', whiteSpace: 'nowrap' }}><span style={{ fontSize: 10.5, fontWeight: 700, color: '#fff', background: colorEtapa(et), padding: '2px 7px' }}>{nombreEtapaCobranza(et)}</span></td>
                      <td style={{ padding: '6px', color: C.gris, fontSize: 11.5, whiteSpace: 'nowrap' }}>{u ? `${fechaCL(u.fecha)} · ${u.via}${u.etapa ? ' · ' + nombreEtapaCobranza(u.etapa) : ''}${u.para ? ' · ' + u.para : ''}` : '—'}</td>
                      <td style={{ padding: '6px', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', gap: 5 }}>
                          <button type="button" onClick={() => porCorreo(x)} disabled={!!enviando} title="Abrir el correo de cobranza para revisarlo, corregirlo y enviarlo desde el ERP" style={btn({ background: C.azul, color: '#fff', border: 'none' })}><Mail size={12} /> {enviando === x.id ? 'Enviando…' : 'Enviar cobranza'}</button>
                          <button type="button" onClick={() => porWhatsApp(x)} title="Abrir WhatsApp con el texto listo" style={btn({ color: '#128C7E', borderColor: '#128C7E' })}><MessageCircle size={12} /></button>
                          <button type="button" onClick={() => copiar(x)} title="Copiar el texto de la cobranza" style={btn()}><Copy size={12} /></button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {sinCorreo.length > 0 && (
            <div style={{ marginTop: 12, border: '1px solid #F7C89E', background: '#FFF7F0', padding: '10px 12px' }}>
              <div style={{ fontWeight: 700, color: '#C2570B', fontSize: 13, marginBottom: 4 }}>Clientes sin correo ({sinCorreo.length}): la cobranza automática no les llega</div>
              <div style={{ fontSize: 11.5, color: C.gris, marginBottom: 8 }}>Escribe el correo de cobranza de cada cliente y guárdalo: queda en Clientes y Proveedores y desde la mañana siguiente recibe los avisos solo.</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 8 }}>
                {sinCorreo.map(k => (
                  <div key={k.cliente} style={{ display: 'flex', gap: 6, alignItems: 'center', background: '#fff', border: '1px solid #EADBCB', padding: '6px 8px' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{k.cliente}</div>
                      <div style={{ fontSize: 11, color: k.vencidas ? C.rojo : C.gris }}>{k.facturas} factura{k.facturas === 1 ? '' : 's'} · {k.vencidas} vencida{k.vencidas === 1 ? '' : 's'} · {clp(k.saldo)}</div>
                    </div>
                    <input value={correosNuevos[k.cliente] || ''} onChange={e => setCorreosNuevos(p => ({ ...p, [k.cliente]: e.target.value }))} onKeyDown={e => { if (e.key === 'Enter') guardarCorreo(k.cliente) }} placeholder="correo@cliente.cl" style={{ width: 160, padding: '5px 7px', border: '1px solid #DFE4EA', fontSize: 12 }} />
                    <button type="button" onClick={() => guardarCorreo(k.cliente)} disabled={guardando === k.cliente || !onGuardarCorreo} title="Guardar en Clientes y Proveedores" style={btn({ background: C.verde, color: '#fff', border: 'none' })}><Save size={12} /> {guardando === k.cliente ? '…' : 'Guardar'}</button>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div style={{ fontSize: 11, color: C.gris, marginTop: 6 }}>El correo sale desde el remitente del ERP con copia a administración; las respuestas y los comprobantes de pago llegan a esa casilla. Queda anotado en «Último aviso».</div>
        </div>
      )}
    </div>
  )
}
