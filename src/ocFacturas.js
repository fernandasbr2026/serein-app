import { esNotaCreditoLibro } from './notasCredito.js'
// Enlace automático OC ↔ factura del proveedor (Libro de Compras). Lógica pura (2026-12-11).
// Fernanda: «que las facturas de las compras se sincronicen con las OC que se van emitiendo,
// para saber si llegó o no la factura». La verdad sigue en `oc.facturas` (ver OrdenesCompraModule).
export const rutN = r => String(r || '').replace(/[.\s-]/g, '').toUpperCase()
const n = v => Number(v) || 0
const dias = (a, b) => (!a || !b) ? 0 : Math.round((new Date(b) - new Date(a)) / 86400000)

export const facturasDe = oc => (oc && Array.isArray(oc.facturas)) ? oc.facturas : []
export const netoOC = oc => { const it = oc.items || []; return it.length ? it.reduce((a, x) => a + n(x.cantidad) * n(x.precio), 0) : n(oc.neto != null ? oc.neto : oc.monto) }
const esNC = esNotaCreditoLibro
const usable = r => !esNC(r) && !r.oculto

// Factura del libro ya ligada a alguna OC (por id del libro, o por folio+RUT si se escribió a mano).
export const ocDeFila = (ocs, r) => (ocs || []).find(o => facturasDe(o).some(f =>
  (f.libroId != null && String(f.libroId) === String(r.id)) ||
  (f.libroId == null && String(f.folio || '').trim() === String(r.document_number || '').trim() && rutN(f.rut || o.rut) === rutN(r.provider_rut))))

export const filaAFactura = (r, extra = {}) => ({ libroId: r.id, folio: String(r.document_number || ''), fecha: r.emission_date || '', neto: n(r.neto), rut: r.provider_rut || '', ...extra })

// Estado de facturación de una OC: 'sin' | 'parcial' | 'completa' | 'excede'
export function estadoFactura(oc) {
  const fs = facturasDe(oc); if (!fs.length) return { estado: 'sin', suma: 0, neto: netoOC(oc), facturas: fs }
  const suma = fs.reduce((a, f) => a + n(f.neto), 0), neto = netoOC(oc)
  const tol = Math.max(1000, neto * 0.02)
  const estado = fs.some(f => n(f.neto) === 0) || neto <= 0 ? 'completa' : suma < neto - tol ? 'parcial' : suma > neto + tol ? 'excede' : 'completa'
  return { estado, suma, neto, facturas: fs }
}

// Propone, para cada factura del libro sin OC, la OC que le corresponde.
//  - mismo RUT (obligatorio), OC no anulada y no facturada completa
//  - fecha de la OC hasta `diasAntes` después de la factura (una OC no se emite mucho después de la factura)
//  - «segura» si el neto que falta por facturar coincide (±2 % o $1.000) y es la única OC así
//  - si no, «posible» (misma empresa, monto distinto): se muestra para ligar con un clic
export function sugerirEnlaces(ocs, libro, { diasAntes = 7, diasDespues = 120 } = {}) {
  const seguras = [], posibles = []
  const faltante = {}
  for (const o of ocs || []) { const e = estadoFactura(o); faltante[o.id] = Math.max(0, e.neto - e.suma) }
  const pendientes = (libro || []).filter(r => usable(r) && !ocDeFila(ocs, r)).sort((a, b) => String(a.emission_date).localeCompare(String(b.emission_date)))
  const abierta = o => o.estadoPago !== 'Anulada' && faltante[o.id] > 0
  const enFecha = (o, r) => !o.fecha || !r.emission_date || (dias(o.fecha, r.emission_date) >= -diasAntes && dias(o.fecha, r.emission_date) <= diasDespues)
  const candidatas = r => { const rut = rutN(r.provider_rut); return rut ? (ocs || []).filter(o => rutN(o.rut) === rut && abierta(o) && enFecha(o, r)) : [] }
  // Pasada 1: enlaces seguros (consumen lo que falta por facturar de su OC).
  const restantes = []
  for (const r of pendientes) {
    const cands = candidatas(r)
    const exactas = cands.filter(o => Math.abs(faltante[o.id] - n(r.neto)) <= Math.max(1000, faltante[o.id] * 0.02))
    if (exactas.length === 1) { const o = exactas[0]; seguras.push({ fila: r, oc: o, motivo: 'RUT + monto' }); faltante[o.id] = Math.max(0, faltante[o.id] - n(r.neto)) }
    else restantes.push({ r, variasExactas: exactas.length > 1 })
  }
  // Pasada 2: lo que quedó se propone contra las OC que siguen abiertas tras la pasada 1.
  for (const { r, variasExactas } of restantes) {
    const cands = candidatas(r); if (!cands.length) continue
    const orden = cands.slice().sort((a, b) => Math.abs(dias(a.fecha, r.emission_date)) - Math.abs(dias(b.fecha, r.emission_date)))
    posibles.push({ fila: r, oc: orden[0], otras: orden.slice(1), motivo: variasExactas ? 'varias OC con ese monto' : 'mismo proveedor, monto distinto' })
  }
  return { seguras, posibles }
}

// Aplica los enlaces seguros sobre la lista de OC (devuelve la lista nueva y cuántos cambió).
// También completa el `libroId` de las facturas escritas a mano por folio cuando ya llegaron al libro.
export function aplicarEnlaces(ocs, libro, enlaces) {
  let cambios = 0
  const porOC = {}
  for (const e of enlaces || []) { (porOC[e.oc.id] = porOC[e.oc.id] || []).push(e.fila) }
  const nuevas = (ocs || []).map(o => {
    let fs = facturasDe(o), tocada = false
    // folios manuales que ya existen en el libro
    fs = fs.map(f => {
      if (f.libroId != null) return f
      const r = (libro || []).find(x => String(x.document_number || '').trim() === String(f.folio || '').trim() && rutN(x.provider_rut) === rutN(f.rut || o.rut))
      if (!r) return f
      tocada = true; return { ...f, ...filaAFactura(r), auto: true }
    })
    for (const r of porOC[o.id] || []) { if (!fs.some(f => String(f.libroId) === String(r.id))) { fs = [...fs, filaAFactura(r, { auto: true, ligadaEn: new Date().toISOString().slice(0, 10) })]; tocada = true } }
    if (!tocada) return o
    cambios++; return { ...o, facturas: fs }
  })
  return { ocs: nuevas, cambios }
}

// Texto corto de las OT de una OC para la lista: «641», «641 · 663», «Mensual», ''.
export function otsDeOC(oc) {
  if (oc.mensual === true || (oc.mensual == null && oc.categoria === 'EPP')) return { texto: 'Mensual', ots: [] }
  const ots = (oc.asignaciones || []).map(a => String(a.ot || '').trim()).filter(Boolean)
  return { texto: [...new Set(ots)].join(' · '), ots: [...new Set(ots)] }
}
