// Registros Fotográficos · acceso a la base (tabla public.registros_fotograficos;
// fotos en el bucket «fotos-ot», carpeta registros/). Nada pasa por app_state.
import { supabase } from '../supabase.js'
import { comprimir } from '../cubicaciones/api.js'

const sel = async q => { const { data, error } = await q; if (error) throw error; return data || [] }
export const errorLegible = e => {
  const m = (e && e.message) || String(e || '')
  if (/relation .*registros_fotograficos|PGRST205|does not exist/i.test(m)) return 'El módulo todavía no está habilitado en la base: falta correr «2026-12-16-registros-fotograficos.sql» en Supabase.'
  return m
}

export const listar = () => sel(supabase.from('registros_fotograficos').select('*').order('actualizado_en', { ascending: false }).limit(500))
export const listarDeOT = otNumero => sel(supabase.from('registros_fotograficos').select('*').eq('ot_numero', String(otNumero)).order('marca'))
export async function crear(datos) {
  const { data: u } = await supabase.auth.getUser()
  const { data, error } = await supabase.from('registros_fotograficos').insert({ ...datos, creado_por: u?.user?.email || null }).select().single()
  if (error) throw error
  return data
}
export async function guardar(id, datos) {
  const { data, error } = await supabase.from('registros_fotograficos').update(datos).eq('id', id).select().single()
  if (error) throw error
  return data
}
export async function eliminar(reg) {
  const rutas = todasLasFotos(reg.etapas).map(f => f.path).filter(Boolean)
  if (rutas.length) await supabase.storage.from('fotos-ot').remove(rutas).catch(() => {})
  const { error } = await supabase.from('registros_fotograficos').delete().eq('id', reg.id)
  if (error) throw error
}

// Sube una foto comprimida y devuelve la ficha que se guarda en el registro.
// La URL firmada dura 5 años (igual que las fotos de los protocolos) para que
// el protocolo y el PDF la puedan usar tal cual.
export async function subirFoto(registroId, file, { modo = 'auto', fecha = null, hora = null } = {}) {
  const esPdf = /pdf$/i.test(file.type || '') || /\.pdf$/i.test(file.name || '')
  const blob = esPdf ? file : await comprimir(file)
  const ext = esPdf ? 'pdf' : 'jpg'
  const path = `registros/${registroId}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`
  const { error } = await supabase.storage.from('fotos-ot').upload(path, blob, { contentType: esPdf ? 'application/pdf' : 'image/jpeg', upsert: false })
  if (error) throw error
  const { data } = await supabase.storage.from('fotos-ot').createSignedUrl(path, 60 * 60 * 24 * 365 * 5)
  const { data: u } = await supabase.auth.getUser()
  const ahora = new Date()
  return {
    path, url: data?.signedUrl || '', nombre: file.name || ('foto.' + ext),
    subida: ahora.toISOString(),
    fecha: modo === 'manual' && fecha ? fecha : ahora.toISOString().slice(0, 10),
    hora: modo === 'manual' && hora ? hora : String(ahora.getHours()).padStart(2, '0') + ':' + String(ahora.getMinutes()).padStart(2, '0'),
    modo, por: u?.user?.email || null,
  }
}
export async function quitarFoto(path) { if (path) await supabase.storage.from('fotos-ot').remove([path]).catch(() => {}) }

export function todasLasFotos(etapas) {
  const e = etapas || {}
  return [
    ...((e.ambiental && e.ambiental.fotos) || []),
    ...((e.granallado && e.granallado.fotos) || []),
    ...(e.capas || []).flatMap(c => c.fotos || []),
    ...((e.final && e.final.fotos) || []),
    ...(e.certificados || []),
  ]
}

// Le pasa la foto del instrumento a la IA (función leer-ambiental) y devuelve {humedad, tAmbiente, tPieza, ptoRocio, hora, confianza, notas}.
export async function leerAmbiental(file) {
  const blob = await comprimir(file, 1600)
  const base64 = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(blob) })
  const { data, error } = await supabase.functions.invoke('leer-ambiental', { body: { archivos: [{ base64, mimeType: blob.type || 'image/jpeg', filename: file.name || 'ambiental.jpg' }] } })
  if (error) throw error
  if (!data || !data.ok) throw new Error((data && data.error) || 'La IA no pudo leer la foto.')
  return data.datos
}
