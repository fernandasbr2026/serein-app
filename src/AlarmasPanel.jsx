// ============================================================
// Pantallas de las alarmas de pagos y cobros (2026-12-17). El cálculo vive en alarmas.js.
//  - PanelAlarmas: tarjeta roja/naranja arriba del Dashboard (solo gerencia).
//  - AlarmasPagosProveedor: en Proveedores y Pagos › Resumen: OC a crédito que vencen en 15 días
//    (o vencidas) y OC sin factura del proveedor, con botón para mandar el resumen por correo ahora.
//  - CobrosPorVencer: en Facturas: facturas que vencen en 15 días (o vencidas) con el aviso al
//    cliente por correo (función aviso-cobro-cliente), WhatsApp o copiando el texto.
// ============================================================
import React, { useState } from 'react'
import { AlertTriangle, Mail, MessageCircle, Copy, Send } from 'lucide-react'
import { SEREIN } from './theme-serein.js'
import { supabase } from './supabase.js'
import { resumenAlarmas, pagosProveedorPorVencer, ocsSinFacturaProveedor, cobrosPorVencer, textoAvisoCobro, VENTANA_DIAS } from './alarmas.js'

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
export function CobrosPorVencer({ lista = [], area, clientes = [], onAviso = () => {} }) {
  const cobros = cobrosPorVencer({ [area]: lista })
  const [abierto, setAbierto] = useState(true)
  const [msg, setMsg] = useState(null)
  const [enviando, setEnviando] = useState(null)
  if (!cobros.length) return null
  const clienteDe = x => (clientes || []).find(c => c && (c.nombre || '').trim().toLowerCase() === (x.cliente || '').trim().toLowerCase()) || null
  const registrar = (x, via, para) => onAviso(x, { fecha: hoyISO(), via, para: para || '' })
  const porCorreo = async x => {
    const cli = clienteDe(x)
    let para = (cli && cli.correo || '').trim()
    if (!para) { para = (window.prompt(`No hay correo guardado para ${x.cliente || 'este cliente'} (Clientes y Proveedores). ¿A qué correo se manda el aviso?`) || '').trim(); if (!para) return }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(para)) { setMsg({ ok: false, txt: 'Ese correo no se ve válido: ' + para }); return }
    const t = textoAvisoCobro(x)
    if (!window.confirm(`Se enviará a ${para}:\n\n${t.asunto}\n\n${t.cuerpo}\n\n¿Enviar?`)) return
    setEnviando(x.id); setMsg(null)
    try {
      const { data, error } = await supabase.functions.invoke('aviso-cobro-cliente', { body: { para, asunto: t.asunto, cuerpo: t.cuerpo, factura: x.numero, cliente: x.cliente } })
      if (error) throw error
      if (!data || !data.ok) throw new Error((data && data.error) || 'No se pudo enviar.')
      registrar(x, 'correo', para)
      setMsg({ ok: true, txt: `Aviso de la factura ${x.numero} enviado a ${para}.` })
    } catch (e) { setMsg({ ok: false, txt: 'No se pudo enviar: ' + ((e && e.message) || String(e)) }) }
    setEnviando(null)
  }
  const porWhatsApp = x => {
    const cli = clienteDe(x)
    let tel = (cli && cli.telefono || '').replace(/\D/g, '')
    if (!tel) { tel = (window.prompt(`No hay teléfono guardado para ${x.cliente || 'este cliente'}. ¿A qué número (con 56) se manda el WhatsApp?`) || '').replace(/\D/g, ''); if (!tel) return }
    if (tel.length === 9) tel = '56' + tel
    const t = textoAvisoCobro(x)
    window.open('https://wa.me/' + tel + '?text=' + encodeURIComponent(t.cuerpo), '_blank', 'noopener')
    registrar(x, 'whatsapp', '+' + tel)
  }
  const copiar = async x => {
    const t = textoAvisoCobro(x)
    try { await navigator.clipboard.writeText(t.asunto + '\n\n' + t.cuerpo); setMsg({ ok: true, txt: 'Texto copiado: pégalo en el correo o mensaje.' }); registrar(x, 'copiado', '') } catch (e) { window.prompt('Copia el texto:', t.cuerpo) }
  }
  const vencidas = cobros.filter(c => c.dias < 0)
  return (
    <div style={{ background: '#fff', border: '1px solid #DFE4EA', borderTop: '3px solid ' + (vencidas.length ? C.rojo : C.naranja), marginBottom: 16 }}>
      <div style={{ padding: '10px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, cursor: 'pointer' }} onClick={() => setAbierto(!abierto)}>
        <span style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 14, textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 8, color: vencidas.length ? C.rojo : '#C2570B' }}><AlertTriangle size={16} /> Por cobrar en {VENTANA_DIAS} días ({cobros.length}) · {clp(cobros.reduce((a, c) => a + c.saldo, 0))}{vencidas.length ? ` · ${vencidas.length} vencida${vencidas.length === 1 ? '' : 's'}` : ''}</span>
        <span style={{ fontSize: 12, color: C.gris }}>{abierto ? 'ocultar ▲' : 'mostrar ▼'}</span>
      </div>
      {abierto && (
        <div style={{ padding: '0 16px 12px' }}>
          {msg && <div style={{ fontSize: 12.5, color: msg.ok ? C.verde : C.rojo, fontWeight: 600, marginBottom: 6 }}>{msg.txt}</div>}
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead><tr style={{ borderBottom: '1px solid #E4E8ED' }}>{['Factura', 'Cliente', 'OT / OC', 'Vence', 'Saldo', 'Último aviso', 'Avisar al cliente'].map(h => <th key={h} style={{ textAlign: 'left', padding: '5px 6px', fontSize: 10.5, color: C.gris, textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>)}</tr></thead>
              <tbody>
                {cobros.map(c => {
                  const x = c.factura
                  return (
                    <tr key={x.id} style={{ borderBottom: '1px solid #F2F4F7', background: c.dias < 0 ? '#FCEBEA' : 'transparent' }}>
                      <td style={{ padding: '6px', fontWeight: 600, whiteSpace: 'nowrap' }}>{x.numero}{c.factoring && <span title="Cedida a factoring" style={{ marginLeft: 6, fontSize: 10, background: '#FDECDD', color: '#C2570B', padding: '1px 5px', fontWeight: 700 }}>FACTORING</span>}</td>
                      <td style={{ padding: '6px' }}>{x.cliente || '—'}</td>
                      <td style={{ padding: '6px', color: C.gris, whiteSpace: 'nowrap' }}>{[x.ot, x.oc ? 'OC ' + x.oc : ''].filter(Boolean).join(' · ') || '—'}</td>
                      <td style={{ padding: '6px', color: colorDias(c.dias), fontWeight: 600, whiteSpace: 'nowrap' }}>{fechaCL(x.vencimiento)}<div style={{ fontSize: 11, fontWeight: 500 }}>{textoDias(c.dias)}</div></td>
                      <td style={{ padding: '6px', fontWeight: 600, whiteSpace: 'nowrap' }}>{clp(c.saldo)}</td>
                      <td style={{ padding: '6px', color: C.gris, fontSize: 11.5, whiteSpace: 'nowrap' }}>{c.avisado ? `${fechaCL(c.avisado.fecha)} · ${c.avisado.via}${c.avisado.para ? ' · ' + c.avisado.para : ''}` : '—'}</td>
                      <td style={{ padding: '6px', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', gap: 5 }}>
                          <button type="button" onClick={() => porCorreo(x)} disabled={enviando === x.id} title="Enviar el aviso por correo desde el ERP" style={btn({ background: C.azul, color: '#fff', border: 'none' })}><Mail size={12} /> {enviando === x.id ? 'Enviando…' : 'Correo'}</button>
                          <button type="button" onClick={() => porWhatsApp(x)} title="Abrir WhatsApp con el texto listo" style={btn({ color: '#128C7E', borderColor: '#128C7E' })}><MessageCircle size={12} /> WhatsApp</button>
                          <button type="button" onClick={() => copiar(x)} title="Copiar el texto del aviso" style={btn()}><Copy size={12} /></button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div style={{ fontSize: 11, color: C.gris, marginTop: 6 }}>El correo sale desde el remitente del ERP con copia a administración y queda anotado en «Último aviso». El correo y teléfono del cliente se toman de Clientes y Proveedores; si faltan, se piden al momento.</div>
        </div>
      )}
    </div>
  )
}
