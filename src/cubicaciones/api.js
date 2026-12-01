// Módulo Cubicaciones · acceso a la base (tablas public.cubicaciones y
// public.cubicacion_marcas; fotos en el bucket «fotos-ot», carpeta
// cubicaciones/). Nada pasa por app_state.
import { supabase } from '../supabase.js'
import { totalesMarca, totalesCubicacion } from './calc.js'

const sel = async q => { const { data, error } = await q; if (error) throw error; return data || [] }
export const errorLegible = e => {
  const m = (e && e.message) || String(e || '')
  if (/relation .*cubicacion|PGRST205|does not exist/i.test(m)) return 'El módulo de cubicaciones todavía no está habilitado en la base: falta correr «2026-12-01-cubicaciones.sql» en Supabase. Detalle: ' + m
  return m
}

export const listar = () => sel(supabase.from('cubicaciones').select('*').order('fecha', { ascending: false }).order('creado_en', { ascending: false }).limit(500))
export const listarDeOT = otNumero => sel(supabase.from('cubicaciones').select('*').eq('ot_numero', String(otNumero)).order('fecha', { ascending: false }))
export async function cargar(id) {
  const [cab, marcas] = await Promise.all([sel(supabase.from('cubicaciones').select('*').eq('id', id)), sel(supabase.from('cubicacion_marcas').select('*').eq('cubicacion_id', id).order('orden'))])
  return { cab: cab[0] || null, marcas }
}
export async function crear(datos) {
  const { data: u } = await supabase.auth.getUser()
  const { data, error } = await supabase.from('cubicaciones').insert({ ...datos, creado_por: u?.user?.id || null }).select().single()
  if (error) throw error
  return data
}
export async function guardarCabecera(id, datos) { const { error } = await supabase.from('cubicaciones').update(datos).eq('id', id); if (error) throw error }
export async function eliminar(id) { const { error } = await supabase.from('cubicaciones').delete().eq('id', id); if (error) throw error }
// Elimina la cubicación completa: primero las fotos del bucket, luego la fila (las marcas caen en cascada).
export async function eliminarCompleta(id) {
  const marcas = await sel(supabase.from('cubicacion_marcas').select('fotos').eq('cubicacion_id', id))
  const rutas = marcas.flatMap(m => (m.fotos || []).map(f => f.path)).filter(Boolean)
  if (rutas.length) await supabase.storage.from('fotos-ot').remove(rutas).catch(() => {})
  await eliminar(id)
}

// Guarda todas las marcas de una cubicación (borra las que ya no están) y actualiza los totales de la cabecera.
export async function guardarMarcas(cubicacionId, marcas) {
  const filas = marcas.map((m, i) => { const t = totalesMarca(m); const s = x => (Number.isNaN(x) ? 0 : x); return { id: m.id || undefined, cubicacion_id: cubicacionId, orden: i, nombre: m.nombre || '', cantidad: t.piezas, ext: m.ext || [], int: m.int || [], fotos: m.fotos || [], nota: m.nota || null, ext_pieza: s(t.extPieza), int_pieza: s(t.intPieza), ext_total: s(t.extTotal), int_total: s(t.intTotal), total: s(t.total) } })
  const conId = filas.filter(f => f.id), sinId = filas.filter(f => !f.id).map(({ id, ...r }) => r)
  const ids = []
  if (conId.length) { const { data, error } = await supabase.from('cubicacion_marcas').upsert(conId).select('id'); if (error) throw error; ids.push(...(data || []).map(x => x.id)) }
  if (sinId.length) { const { data, error } = await supabase.from('cubicacion_marcas').insert(sinId).select('id'); if (error) throw error; ids.push(...(data || []).map(x => x.id)) }
  const existentes = await sel(supabase.from('cubicacion_marcas').select('id').eq('cubicacion_id', cubicacionId))
  const sobran = existentes.map(x => x.id).filter(id => !ids.includes(id))
  if (sobran.length) { const { error } = await supabase.from('cubicacion_marcas').delete().in('id', sobran); if (error) throw error }
  const t = totalesCubicacion(marcas)
  await guardarCabecera(cubicacionId, { total_piezas: t.piezas, total_ext: t.ext, total_int: t.int, total_m2: t.total })
  return ids
}

// Fotos: se achican a 1400 px y suben como JPEG; se guarda la ruta y se muestran con URL firmada.
export function comprimir(file, max = 1400) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onerror = reject
    r.onload = e => {
      const img = new Image()
      img.onload = () => {
        let w = img.width, h = img.height
        if (w > h && w > max) { h = Math.round(h * max / w); w = max } else if (h >= w && h > max) { w = Math.round(w * max / h); h = max }
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(img, 0, 0, w, h)
        cv.toBlob(b => (b ? resolve(b) : reject(new Error('No pude procesar la foto'))), 'image/jpeg', 0.82)
      }
      img.onerror = () => reject(new Error('La imagen no se pudo leer'))
      img.src = e.target.result
    }
    r.readAsDataURL(file)
  })
}
export async function subirFoto(cubicacionId, file) {
  const blob = await comprimir(file)
  const path = `cubicaciones/${cubicacionId}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`
  const { error } = await supabase.storage.from('fotos-ot').upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (error) throw error
  const { data: u } = await supabase.auth.getUser()
  return { path, nombre: file.name || 'foto.jpg', fecha: new Date().toISOString(), por: u?.user?.email || null }
}
export async function urlFoto(path) {
  const { data, error } = await supabase.storage.from('fotos-ot').createSignedUrl(path, 60 * 60 * 24)
  if (error) throw error
  return data.signedUrl
}
export async function quitarFoto(path) { await supabase.storage.from('fotos-ot').remove([path]).catch(() => {}) }
export const usuarioActual = async () => { const { data } = await supabase.auth.getUser(); return data?.user || null }
