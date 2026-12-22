// Seguimiento automático de cotizaciones (2026-12-22).
// Al marcar «Hacer seguimiento» en una cotización (rápida o por cálculo) el correo y el
// WhatsApp del cliente pasan a ser obligatorios y se guardan en la ficha del cliente
// (Clientes y Proveedores), así la próxima vez salen solos. La función
// seguimiento-cotizaciones manda cada mañana el recordatorio por correo, luego el
// mensaje de cierre con tres opciones y, sin respuesta, deja una fila «cierre» que acá
// se convierte en estado «Sin respuesta». Nada de esto escribe app_state desde el
// servidor: los cambios de estado los aplica el ERP como una edición normal.
import { supabase } from './supabase.js'

export const PLAZOS_SEG = { correo: 5, whatsapp: 12, correoNuevo: 3, whatsappNuevo: 8, cierre: 21 }
export const ESTADOS_SEG_ABIERTOS = ['Alta probabilidad de cierre', 'Baja probabilidad de cierre']
export const TEXTO_RESPUESTA = { si: 'Sí, avancemos', evaluando: 'Aún lo evalúa', no: 'No por ahora' }

export const correoValido = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim())
// Teléfono chileno al formato de Meta (569XXXXXXXX): acepta «+56 9 1234 5678», «912345678», «56912345678».
export const normTel = v => { let d = String(v || '').replace(/\D/g, ''); if (d.length === 9 && d.startsWith('9')) d = '56' + d; if (d.length === 8) d = '569' + d; return /^56\d{9}$/.test(d) ? d : '' }
export const telBonito = v => { const d = normTel(v); return d ? '+56 ' + d.slice(2, 3) + ' ' + d.slice(3, 7) + ' ' + d.slice(7) : String(v || '') }

const _n = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ')
// Cliente nuevo = nunca se le aprobó una cotización antes (los plazos son más cortos: 3 y 8 días).
export const esClienteNuevoEn = (cotizaciones, nombre, cotId) => { const n = _n(nombre); if (!n) return true; return !(cotizaciones || []).some(c => c && c.id !== cotId && _n(c.cliente) === n && c.estado === 'Aprobada') }
export const plazosDe = (f, nuevo) => ({ correo: Number(f.segPlazoCorreo) > 0 ? Number(f.segPlazoCorreo) : (nuevo ? PLAZOS_SEG.correoNuevo : PLAZOS_SEG.correo), whatsapp: Number(f.segPlazoWsp) > 0 ? Number(f.segPlazoWsp) : (nuevo ? PLAZOS_SEG.whatsappNuevo : PLAZOS_SEG.whatsapp) })

// Qué le falta a la cotización para poder guardarse. '' = nada.
export function validarSeguimiento(f) {
  if (!f || !String(f.cliente || '').trim()) return 'Falta el nombre del cliente.'
  if (!f.seguimiento) return ''
  if (!correoValido(f.correoCliente)) return 'Para el seguimiento automático falta un correo válido del cliente (o desmarca «Hacer seguimiento»).'
  if (!normTel(f.wspTelefono)) return 'Para el seguimiento automático falta el WhatsApp del cliente: 9 dígitos, por ejemplo 9 1234 5678 (o desmarca «Hacer seguimiento»).'
  return ''
}

// Toma el correo y el teléfono de la ficha del cliente si la cotización aún no los tiene.
export const datosClienteParaCot = (cli, f) => ({ correoCliente: f.correoCliente || (cli && cli.correo) || '', wspTelefono: f.wspTelefono || normTel(cli && cli.telefono) || '', atencion: f.atencion || (cli && cli.contacto) || '' })

// Filas de cotizaciones_seguimiento agrupadas por cotización + las que el ERP todavía no aplicó.
export async function cargarSeguimientos() {
  try {
    const { data } = await supabase.from('cotizaciones_seguimiento').select('id,cot_id,folio,etapa,canal,destino,respuesta,aplicado,enviado_at').order('enviado_at', { ascending: false }).limit(3000)
    const porCot = {}
    const pendientes = []
    for (const r of data || []) { (porCot[r.cot_id] = porCot[r.cot_id] || []).push(r); if (r.aplicado === false) pendientes.push(r) }
    return { porCot, pendientes }
  } catch (e) { return { porCot: {}, pendientes: [] } }
}
export async function marcarAplicados(ids) {
  if (!ids.length) return
  try { await supabase.from('cotizaciones_seguimiento').update({ aplicado: true, aplicado_at: new Date().toISOString() }).in('id', ids) } catch (e) {}
}
// Convierte las filas pendientes en cambios por cotización: cierre → «Sin respuesta»;
// respuesta no → «Rechazada»; sí / evaluando → se anota la respuesta y se deja a la vista.
export function cambiosDePendientes(pendientes, cotizaciones) {
  const cambios = {}, ids = []
  for (const r of pendientes || []) {
    const c = (cotizaciones || []).find(x => x && String(x.id) === String(r.cot_id))
    if (!c) continue // todavía no está en esta sesión: se intenta la próxima vez
    const abierta = ESTADOS_SEG_ABIERTOS.includes(c.estado)
    const prev = cambios[c.id] || {}
    if (r.etapa === 'cierre') { if (abierta) cambios[c.id] = { ...prev, estado: 'Sin respuesta', segCerradaEn: r.enviado_at } }
    else if (r.etapa === 'respuesta') {
      const base = { ...prev, respuestaCliente: r.respuesta, respuestaClienteEn: r.enviado_at }
      cambios[c.id] = r.respuesta === 'no' && abierta ? { ...base, estado: 'Rechazada', motivoRechazo: c.motivoRechazo || 'El cliente no avanza por ahora (respondió al seguimiento por WhatsApp)' } : base
    }
    ids.push(r.id)
  }
  return { cambios, ids }
}
// Resumen corto para la lista: «correo 12-01 · cierre 19-01 (correo)».
export function resumenSeguimiento(c, filas, cotizaciones) {
  if (!c || !c.seguimiento) return ''
  const f = (filas || []).slice().reverse()
  const dd = s => String(s || '').slice(8, 10) + '-' + String(s || '').slice(5, 7)
  const partes = []
  const co = f.find(r => r.etapa === 'correo'), wa = f.find(r => r.etapa === 'whatsapp'), ci = f.find(r => r.etapa === 'cierre')
  const p = plazosDe(c, esClienteNuevoEn(cotizaciones, c.cliente, c.id))
  partes.push(co ? 'correo ✓ ' + dd(co.enviado_at) : 'correo al día ' + p.correo)
  partes.push(wa ? 'cierre ✓ ' + dd(wa.enviado_at) + (wa.canal === 'correo' ? ' (por correo)' : ' (WhatsApp)') : 'cierre al día ' + p.whatsapp)
  if (ci) partes.push('sin respuesta ' + dd(ci.enviado_at))
  return partes.join(' · ')
}
