// CRM → WhatsApp: los chats que atiende el bot de cotizaciones
// (supabase/functions/whatsapp-bot). El equipo ve la conversación, responde
// a mano (eso deja el chat «derivado»: el bot calla) y puede devolverlo al bot
// o cerrarlo. Los mensajes viven en crm_interacciones (tipo 'whatsapp'); el
// estado por número en wsp_conversaciones.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './supabase.js'
import { SEREIN as S } from './theme-serein.js'
import { Bot, UserRound, Send, RotateCw, Paperclip, CheckCircle2, MessageCircle, FileText } from 'lucide-react'
import { fileToBase64 } from './protocolo-pdf.js'

const C = { azul: S.ink, gris: '#5B6472', borde: '#DFE4EA', verde: '#1B9E5D', naranja: S.orange, rojo: S.red || '#C0392B' }
const ESTADOS = { bot: ['Bot', '#E6F5EA', '#1B9E5D'], derivada: ['Con persona', '#FFF4D6', '#8A6A1E'], cerrada: ['Cerrada', '#EEF1F4', '#5B6472'] }
const fecha = s => { if (!s) return ''; const d = new Date(s); return d.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' }) }
const telBonito = t => '+' + String(t || '').replace(/\D/g, '')

export default function WhatsAppChats() {
  const [convs, setConvs] = useState([])
  const [sel, setSel] = useState(null)
  const [msgs, setMsgs] = useState([])
  const [texto, setTexto] = useState('')
  const [ocupado, setOcupado] = useState('')
  const [error, setError] = useState('')
  const [filtro, setFiltro] = useState('')
  const [prueba, setPrueba] = useState(null)
  const fin = useRef(null)

  const cargarConvs = async () => {
    const { data, error: e } = await supabase.from('wsp_conversaciones').select('*, clientes(nombre)').order('ultimo_mensaje_at', { ascending: false, nullsFirst: false }).limit(200)
    if (e) { setError(e.message); return }
    setConvs(data || [])
  }
  const cargarMsgs = async c => {
    if (!c) return
    const q = supabase.from('crm_interacciones').select('id,direccion,texto,fecha,wsp_autor,wsp_media_ruta,wsp_media_tipo').eq('tipo', 'whatsapp').order('fecha', { ascending: true }).limit(300)
    // Por teléfono: así se ven también las respuestas del bot anteriores a que exista el cliente.
    const { data, error: e } = c.cliente_id ? await q.or('cliente_id.eq.' + c.cliente_id + ',wsp_telefono.eq.' + c.telefono) : await q.eq('wsp_telefono', c.telefono)
    if (e) { setError(e.message); return }
    setMsgs(data || [])
    setTimeout(() => { try { fin.current && fin.current.scrollIntoView({ block: 'end' }) } catch (x) {} }, 50)
  }
  useEffect(() => { cargarConvs() }, [])
  useEffect(() => { cargarMsgs(sel) }, [sel && sel.id, sel && sel.cliente_id])
  // Tiempo real: cuando la función toca la conversación, se refrescan lista y chat.
  useEffect(() => {
    const ch = supabase.channel('wsp-chats').on('postgres_changes', { event: '*', schema: 'public', table: 'wsp_conversaciones' }, () => { cargarConvs(); if (sel) cargarMsgs(sel) }).subscribe()
    return () => { try { supabase.removeChannel(ch) } catch (x) {} }
  }, [sel && sel.id])
  useEffect(() => { if (sel) { const n = convs.find(c => c.id === sel.id); if (n && (n.estado !== sel.estado || n.cliente_id !== sel.cliente_id)) setSel(n) } }, [convs])

  const llamar = async body => {
    const { data, error: e } = await supabase.functions.invoke('whatsapp-bot', { body })
    if (e) throw new Error(e.message || 'No pude conectar con la función.')
    if (!data || data.ok === false) throw new Error((data && data.error) || 'Error desconocido.')
    return data
  }
  const enviar = async () => {
    const t = texto.trim(); if (!t || !sel) return
    setOcupado('enviando'); setError('')
    try { await llamar({ accion: 'enviar', telefono: sel.telefono, texto: t }); setTexto(''); await cargarConvs(); await cargarMsgs(sel) } catch (e) { setError(e.message) } finally { setOcupado('') }
  }
  const cambiarEstado = async estado => {
    if (!sel) return
    setOcupado(estado); setError('')
    try { await llamar({ accion: 'estado', telefono: sel.telefono, estado }); await cargarConvs() } catch (e) { setError(e.message) } finally { setOcupado('') }
  }
  const probar = async () => {
    setOcupado('probar'); setError(''); setPrueba(null)
    try { setPrueba(await llamar({ accion: 'probar', telefono: '56900000000' })) } catch (e) { setPrueba({ ok: false, error: e.message }) } finally { setOcupado('') }
  }
  // Cotización desde el chat (2026-12-21): el Dashboard escucha este evento, abre Cotizaciones
  // con el formulario prellenado (empresa, RUT, contacto, piezas, m², esquema) y guarda el
  // teléfono en la cotización para mandar el PDF de vuelta por este mismo WhatsApp.
  const crearCotizacion = () => {
    if (!sel) return
    window.dispatchEvent(new CustomEvent('serein:cotizar-wsp', { detail: { telefono: sel.telefono, nombre: nombreDe(sel), datos, clienteId: sel.cliente_id || null } }))
  }
  // Adjuntar un archivo (PDF, imagen) al chat: va por la función al WhatsApp del cliente.
  const adjuntar = async e => {
    const fl = e.target.files && e.target.files[0]; e.target.value = ''
    if (!fl || !sel) return
    if (fl.size > 15 * 1024 * 1024) { setError('El archivo pesa más de 15 MB: WhatsApp no lo acepta.'); return }
    setOcupado('adjuntando'); setError('')
    try { await llamar({ accion: 'enviar_documento', telefono: sel.telefono, base64: await fileToBase64(fl), filename: fl.name, mime: fl.type || 'application/octet-stream', caption: texto.trim() }); setTexto(''); await cargarConvs(); await cargarMsgs(sel) }
    catch (x) { setError(x.message) } finally { setOcupado('') }
  }
  const abrirAdjunto = async ruta => {
    const { data, error: e } = await supabase.storage.from('wsp').createSignedUrl(ruta, 300)
    if (e || !data) { setError('No pude abrir el adjunto.'); return }
    window.open(data.signedUrl, '_blank')
  }

  const lista = useMemo(() => {
    const q = filtro.trim().toLowerCase()
    return convs.filter(c => !q || (c.nombre_wa || '').toLowerCase().includes(q) || (c.clientes && c.clientes.nombre || '').toLowerCase().includes(q) || String(c.telefono).includes(q))
  }, [convs, filtro])
  const nombreDe = c => (c.clientes && c.clientes.nombre) || c.nombre_wa || telBonito(c.telefono)
  const datos = sel && sel.datos && typeof sel.datos === 'object' ? sel.datos : {}
  const filasDatos = [['Empresa', datos.empresa], ['Contacto', datos.contacto], ['Correo', datos.correo], ['Servicio', datos.servicio], ['Descripción', datos.descripcion], ['Cantidad', datos.cantidad], ['m² est.', datos.m2_estimado], ['Limpieza', datos.grado_limpieza], ['Pintura', datos.pintura], ['Plazo', datos.plazo], ['Lugar', datos.lugar], ['Notas', datos.notas]].filter(x => x[1] !== undefined && x[1] !== '' && x[1] !== null && x[1] !== 0)

  return (
    <div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
        <input value={filtro} onChange={e => setFiltro(e.target.value)} placeholder="Buscar nombre, empresa o número…" style={{ padding: '7px 10px', border: '1px solid ' + C.borde, fontSize: 13, minWidth: 240 }} />
        <button onClick={cargarConvs} title="Actualizar" style={{ background: '#fff', border: '1px solid ' + C.borde, padding: '7px 10px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}><RotateCw size={13} /> Actualizar</button>
        <button onClick={probar} disabled={!!ocupado} style={{ background: '#fff', border: '1px solid ' + C.borde, padding: '7px 10px', cursor: 'pointer', fontSize: 12.5 }}>{ocupado === 'probar' ? 'Probando…' : 'Probar conexión con Meta'}</button>
        {prueba && <span style={{ fontSize: 12.5, color: prueba.ok ? C.verde : C.rojo }}>{prueba.ok ? 'Conectado: ' + (prueba.nombre || '') + ' ' + (prueba.numero || '') + (prueba.calidad ? ' · calidad ' + prueba.calidad : '') : prueba.error}</span>}
        <span style={{ marginLeft: 'auto', fontSize: 12, color: C.gris }}>{convs.length} conversación(es)</span>
      </div>
      {error && <div style={{ background: '#FDECEC', color: C.rojo, padding: '8px 12px', fontSize: 12.5, marginBottom: 10 }}>{error}</div>}
      {convs.length === 0 && !error && (
        <div style={{ color: C.gris, padding: 24, textAlign: 'center', border: '1px dashed ' + C.borde, fontSize: 13 }}>
          Todavía no hay chats. Cuando el número de WhatsApp Business quede conectado a Meta, cada mensaje de un cliente aparecerá aquí y el bot tomará la cotización.
        </div>
      )}
      {convs.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 300px) 1fr', gap: 12, minHeight: 520 }}>
          <div style={{ border: '1px solid ' + C.borde, overflowY: 'auto', maxHeight: 640 }}>
            {lista.map(c => { const [et, bg, fg] = ESTADOS[c.estado] || ESTADOS.bot; const activo = sel && sel.id === c.id; return (
              <div key={c.id} onClick={() => setSel(c)} style={{ padding: '10px 12px', borderBottom: '1px solid ' + C.borde, cursor: 'pointer', background: activo ? '#FDF3EA' : '#fff' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                  <div style={{ fontWeight: 700, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nombreDe(c)}</div>
                  <span style={{ background: bg, color: fg, fontSize: 10.5, fontWeight: 700, padding: '2px 7px', whiteSpace: 'nowrap' }}>{et}</span>
                </div>
                <div style={{ fontSize: 11.5, color: C.gris, display: 'flex', justifyContent: 'space-between', marginTop: 2 }}><span>{telBonito(c.telefono)}</span><span>{fecha(c.ultimo_mensaje_at)}</span></div>
                {c.datos && c.datos.registrada && <div style={{ fontSize: 11, color: C.verde, marginTop: 2, display: 'flex', alignItems: 'center', gap: 4 }}><CheckCircle2 size={11} /> Cotización registrada</div>}
              </div>) })}
          </div>
          {!sel ? (
            <div style={{ border: '1px solid ' + C.borde, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.gris, fontSize: 13 }}><MessageCircle size={16} style={{ marginRight: 8 }} /> Elige una conversación</div>
          ) : (
            <div style={{ border: '1px solid ' + C.borde, display: 'flex', flexDirection: 'column', maxHeight: 640 }}>
              <div style={{ padding: '10px 12px', borderBottom: '1px solid ' + C.borde, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{nombreDe(sel)} <span style={{ color: C.gris, fontWeight: 400, fontSize: 12 }}>{telBonito(sel.telefono)}</span></div>
                <span style={{ background: (ESTADOS[sel.estado] || ESTADOS.bot)[1], color: (ESTADOS[sel.estado] || ESTADOS.bot)[2], fontSize: 11, fontWeight: 700, padding: '3px 8px' }}>{(ESTADOS[sel.estado] || ESTADOS.bot)[0]}</span>
                {datos.cotizacion_folio && <span style={{ background: '#E6F5EA', color: C.verde, fontSize: 11, fontWeight: 700, padding: '3px 8px' }}>Cotización N° {String(datos.cotizacion_folio)}</span>}
                <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                  <button disabled={!!ocupado} onClick={crearCotizacion} title="Abre Cotizaciones con los datos de este chat ya cargados; el PDF se puede mandar de vuelta por WhatsApp" style={{ background: C.azul, color: '#fff', border: 'none', padding: '5px 10px', cursor: 'pointer', fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><FileText size={12} /> {datos.cotizacion_folio ? 'Otra cotización' : 'Crear cotización'}</button>
                  {sel.estado !== 'bot' && <button disabled={!!ocupado} onClick={() => cambiarEstado('bot')} style={{ background: '#fff', border: '1px solid ' + C.borde, padding: '5px 10px', cursor: 'pointer', fontSize: 12, display: 'flex', gap: 5, alignItems: 'center' }}><Bot size={13} /> Devolver al bot</button>}
                  {sel.estado !== 'derivada' && <button disabled={!!ocupado} onClick={() => cambiarEstado('derivada')} style={{ background: '#fff', border: '1px solid ' + C.borde, padding: '5px 10px', cursor: 'pointer', fontSize: 12, display: 'flex', gap: 5, alignItems: 'center' }}><UserRound size={13} /> Lo atiendo yo</button>}
                  {sel.estado !== 'cerrada' && <button disabled={!!ocupado} onClick={() => cambiarEstado('cerrada')} style={{ background: '#fff', border: '1px solid ' + C.borde, padding: '5px 10px', cursor: 'pointer', fontSize: 12 }}>Cerrar</button>}
                </div>
              </div>
              {filasDatos.length > 0 && (
                <div style={{ padding: '8px 12px', borderBottom: '1px solid ' + C.borde, background: '#F7FAF8', fontSize: 12, display: 'flex', flexWrap: 'wrap', gap: '4px 16px' }}>
                  {filasDatos.map(([k, v]) => <span key={k}><span style={{ color: C.gris }}>{k}:</span> <b>{String(v)}</b></span>)}
                </div>
              )}
              <div style={{ flex: 1, overflowY: 'auto', padding: 12, background: '#EFE7DD', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {msgs.map(m => { const ent = m.direccion === 'entrante'; return (
                  <div key={m.id} style={{ alignSelf: ent ? 'flex-start' : 'flex-end', maxWidth: '78%', background: ent ? '#fff' : '#DCF8C6', padding: '7px 10px', borderRadius: 8, fontSize: 13, whiteSpace: 'pre-wrap', boxShadow: '0 1px 1px rgba(0,0,0,.08)' }}>
                    {m.wsp_media_ruta && <button onClick={() => abrirAdjunto(m.wsp_media_ruta)} style={{ background: 'none', border: 'none', color: '#027EB5', cursor: 'pointer', padding: 0, fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 4, marginBottom: 4 }}><Paperclip size={12} /> Ver adjunto</button>}
                    {m.texto}
                    <div style={{ fontSize: 10, color: '#8A939B', textAlign: 'right', marginTop: 3 }}>{!ent && (m.wsp_autor === 'bot' ? '🤖 bot · ' : m.wsp_autor ? m.wsp_autor + ' · ' : '')}{fecha(m.fecha)}</div>
                  </div>) })}
                <div ref={fin} />
              </div>
              <div style={{ padding: 10, borderTop: '1px solid ' + C.borde, display: 'flex', gap: 8 }}>
                <label title="Adjuntar PDF o imagen (se manda al WhatsApp del cliente; el texto escrito va como pie)" style={{ border: '1px solid ' + C.borde, padding: '8px 10px', cursor: ocupado ? 'default' : 'pointer', display: 'flex', alignItems: 'center', color: C.gris, opacity: ocupado ? 0.5 : 1 }}>
                  <Paperclip size={14} /><input type="file" accept="application/pdf,image/*" style={{ display: 'none' }} disabled={!!ocupado} onChange={adjuntar} />
                </label>
                <input value={texto} onChange={e => setTexto(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar() } }} placeholder={sel.estado === 'bot' ? 'Escribir aquí pausa el bot y deja el chat contigo…' : 'Responder al cliente…'} style={{ flex: 1, padding: '8px 10px', border: '1px solid ' + C.borde, fontSize: 13 }} />
                <button onClick={enviar} disabled={!!ocupado || !texto.trim()} style={{ background: C.naranja, color: '#fff', border: 'none', padding: '8px 14px', cursor: 'pointer', fontWeight: 600, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}><Send size={13} /> {ocupado === 'enviando' ? 'Enviando…' : 'Enviar'}</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
