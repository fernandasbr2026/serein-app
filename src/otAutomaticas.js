// ============================================================
// Creación automática de OT desde las OC del cliente que llegan por correo (2026-12-16).
// Corre en el navegador de gerencia (Dashboard): al abrir el ERP y cada 10 minutos.
// Regla: OC confirmada (leída o confirmada a mano), en pesos, con número, que ninguna OT
// ni proyecto tenga, y que no se haya marcado «no crear OT» → nace una OT «por revisar»
// en Órdenes de trabajo. La OC guarda el número de la OT creada (correo_documentos.ot_numero)
// para no crearla dos veces; la reserva `pendiente:<ms>` evita que dos sesiones abiertas a la
// vez creen dos OT de la misma OC.
// ============================================================
import { supabase } from './supabase.js'
import { pullState, pushState } from './sync.js'
import { reservarNumeroOT } from './correlativos.js'
import { ocsSinOT, areaParaCliente, siguienteNumeroOT, construirOT, otDeOC } from './ocAuto.js'
import { aplicarOCRevisada } from './ventasOT.js'

// Solo OC llegadas desde esta fecha: las anteriores ya se trabajaron a mano y crearlas hoy
// llenaría Órdenes de trabajo de OT viejas. Las viejas siguen visibles en Correos › Por cliente.
export const OC_AUTO_DESDE = '2026-12-01'
const MAX_POR_PASADA = 15
let corriendo = false

export async function crearOTsAutomaticas({ otsActuales = [], setOts, proyectos = [] }) {
  if (corriendo) return { creadas: [], motivo: 'en curso' }
  corriendo = true
  try {
    const { data, error } = await supabase.from('correo_documentos').select('*')
      .eq('tipo', 'oc').eq('estado', 'confirmado').eq('ot_omitir', false)
      .gte('fecha_correo', OC_AUTO_DESDE + 'T00:00:00Z').limit(500)
    if (error || !Array.isArray(data)) return { creadas: [], motivo: error ? error.message : 'sin datos' }
    // Base fresca de OT (misma receta que eliminar/restaurar en OTModule): nunca se escribe sobre una copia vieja.
    try { await pullState() } catch (e) {}
    let fresco = null
    try { fresco = JSON.parse(localStorage.getItem('serein_ots') || 'null') } catch (e) {}
    let base = Array.isArray(fresco) ? fresco : (otsActuales || [])
    // OC que llegaron modificadas (reemplazan a otra lectura): la OT que las tiene se pone al día
    // con el último monto / NV / detalle y guarda la versión anterior en historialOC (ventasOT.js).
    const actualizadas = []
    data.filter(d => d.reemplaza_id).forEach(d => {
      const ot = (d.ot_id && base.find(o => o.id === d.ot_id)) || otDeOC(d, base, []) || null
      if (!ot || ot.eliminada) return
      const r = aplicarOCRevisada(ot, d)
      if (!r) return
      base = base.map(o => o.id === ot.id ? r.ot : o)
      actualizadas.push(r.resumen)
      if (!d.ot_id || !d.ot_numero) anotarEnOC(d.id, { ot_id: ot.id, ot_numero: ot.numero })
    })
    const candidatas = ocsSinOT(data, base, proyectos)
    if (!candidatas.length) {
      if (actualizadas.length) { try { localStorage.setItem('serein_ots', JSON.stringify(base)) } catch (e) {} setOts(base); pushState() }
      return { creadas: [], actualizadas }
    }
    const creadas = []
    for (const d of candidatas.slice(0, MAX_POR_PASADA)) {
      // Reserva atómica: solo gana la sesión que encuentra ot_numero tal como lo leyó (null o una reserva vencida).
      const marca = 'pendiente:' + Date.now()
      let q = supabase.from('correo_documentos').update({ ot_numero: marca }).eq('id', d.id)
      q = d.ot_numero ? q.eq('ot_numero', d.ot_numero) : q.is('ot_numero', null)
      const { data: res, error: e1 } = await q.select('id')
      if (e1 || !res || !res.length) continue
      const numero = await reservarNumeroOT(siguienteNumeroOT(base))
      const ot = construirOT(d, numero, areaParaCliente(d, base))
      const { error: e2 } = await supabase.from('correo_documentos').update({ ot_numero: numero, ot_id: ot.id, ot_creada_en: new Date().toISOString() }).eq('id', d.id).eq('ot_numero', marca)
      if (e2) continue // la reserva vence sola a los 10 min y se vuelve a intentar
      base = [ot, ...base]
      creadas.push(ot)
    }
    if (creadas.length || actualizadas.length) {
      try { localStorage.setItem('serein_ots', JSON.stringify(base)) } catch (e) {}
      setOts(base)
      pushState()
    }
    return { creadas, actualizadas }
  } catch (e) {
    return { creadas: [], motivo: String(e && e.message || e) }
  } finally { corriendo = false }
}

// Lo que se anota en la OC cuando la persona resuelve la OT automática desde Órdenes de trabajo.
export async function anotarEnOC(docId, cambios) {
  if (!docId) return
  try { await supabase.from('correo_documentos').update({ ...cambios, actualizado_en: new Date().toISOString() }).eq('id', docId) } catch (e) {}
}
