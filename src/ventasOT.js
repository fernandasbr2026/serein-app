// ============================================================
// Automatismos de la OT (2026-12-16, pedido de Fernanda):
//  1. Las facturas del área (Facturas / Libro de Ventas) se reflejan solas en la
//     OT que indican (ot.ventas), sin doble digitación: estado Pagado / Factoring
//     / Pendiente, montos y fecha. Nunca se borra una venta escrita a mano.
//  2. Cuando lo facturado alcanza el monto de la OT → estado «Facturada»; cuando
//     además está todo cobrado → «Cerrada». Solo avanza, nunca retrocede, y
//     respeta un estado puesto a mano después (estadoFijado).
//  3. Cualquier escritura de producción (partidas, guías de despacho,
//     protocolos, fotos, marcas…) en una OT «Cotizada» la pasa a «En ejecución»
//     (en pantalla se muestra «En producción»).
//  4. Una OC del cliente que llega modificada por correo actualiza la OT que la
//     tiene (monto, NV, detalle) y guarda la versión anterior en historialOC.
// Funciones puras: sin red ni estado; se prueban en ventasOT.test.mjs.
// ============================================================

const hoyISO = () => new Date().toISOString().slice(0, 10)
const num = v => { const n = Number(String(v == null ? '' : v).replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0 }
const esFolioReal = f => !!(String(f || '').trim()) && String(f).trim() !== 's/f'
export const claveOT = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^ot/, '')
const claveFolio = s => String(s || '').trim().toLowerCase().replace(/^0+/, '')

// --- 3. Producción automática -------------------------------------------------
export const CAMPOS_PRODUCCION = ['partidas', 'despachos', 'protocolos', 'marcasEsperadas', 'fotos', 'esquema', 'servicios', 'm2', 'preparacion', 'itemsCot', 'cubicaciones', 'avance']
export function conAutoProduccion(ot, campos = []) {
  if (!ot || ot.estado !== 'Cotizada' || ot.porRevisar) return {}
  const lista = Array.isArray(campos) ? campos : Object.keys(campos || {})
  if (!lista.some(k => CAMPOS_PRODUCCION.includes(k))) return {}
  return { estado: 'En ejecución', inicioProduccion: ot.inicioProduccion || hoyISO(), estadoAuto: 'produccion' }
}

// --- 2. Facturada / Cerrada automáticas ---------------------------------------
const ORDEN = ['Cotizada', 'En ejecución', 'Terminada', 'Facturada', 'Cerrada']
export function autoEstadoOT(ot, hoy = hoyISO()) {
  if (!ot || ot.porRevisar || ot.eliminada || ot.estadoFijado) return {}
  const ventas = (ot.ventas || []).filter(v => esFolioReal(v.folio))
  const facturado = ventas.reduce((a, v) => a + (num(v.neta)), 0)
  const cotizado = num(ot.montoCotizado)
  if (facturado <= 0 || cotizado <= 0) return {}
  // Tolerancia: $1.000 o 0,5 % (redondeos de IVA / decimales de m²)
  const completa = facturado + Math.max(1000, cotizado * 0.005) >= cotizado
  if (!completa) return {}
  const abonado = (ot.abonos || []).reduce((a, x) => a + num(x.monto), 0)
  const todasCobradas = ventas.every(v => v.estadoPago === 'Pagado' || v.estadoPago === 'Factoring') || abonado + 1 >= facturado
  const actual = ORDEN.indexOf(ot.estado)
  if (todasCobradas && actual < ORDEN.indexOf('Cerrada')) return { estado: 'Cerrada', fechaCierre: ot.fechaCierre || hoy, estadoAuto: 'cerrada' }
  if (!todasCobradas && actual < ORDEN.indexOf('Facturada')) return { estado: 'Facturada', fechaFacturada: ot.fechaFacturada || hoy, estadoAuto: 'facturada' }
  return {}
}
// Todo junto, para los puntos de escritura de OTModule: produce la OT con sus automatismos aplicados.
export function conAutomatismos(ot, campos = []) {
  if (!ot) return ot
  const a = { ...ot, ...conAutoProduccion(ot, campos) }
  return { ...a, ...autoEstadoOT(a) }
}

// OC / NV escritas en la factura → se anotan en la OT si la OT no las tiene.
// Si la OT ya tiene otra OC distinta, se agrega separada por « / » (misma
// convención que al fusionar OT en OTModule); nunca se pisa lo escrito a mano.
const limpio = v => { const s = String(v == null ? '' : v).trim(); return s === '—' ? '' : s }
const normOC = s => limpio(s).toUpperCase().replace(/[^A-Z0-9]/g, '')
export function ocNvDesdeFactura(ot, f) {
  const cambios = {}
  const ocF = limpio(f && f.oc), nvF = limpio(f && f.nv)
  if (ocF) {
    const actual = limpio(ot.oc)
    const partes = actual ? actual.split('/').map(s => s.trim()).filter(Boolean) : []
    if (!partes.some(p => normOC(p) === normOC(ocF))) cambios.oc = [...partes, ocF].join(' / ')
  }
  if (nvF && !limpio(ot.nv)) cambios.nv = nvF
  return cambios
}

// --- 1. Facturas del área → ot.ventas -----------------------------------------
const mapEstado = e => e === 'Pagado' ? 'Pagado' : e === 'Factoring' ? 'Factoring' : 'Pendiente'
// facturasPorArea = { 'Santa Rosa': [...], 'Istria': [...], 'Proyectos': [...] } (estado de Dashboard).
// abonosFn(ot, venta, nuevoEstado, fecha) = abonosAlCambiarPago de OTModule (abono automático al pagar).
export function sincronizarVentasConOT(ots, facturasPorArea, { abonosFn = null, hoy = hoyISO() } = {}) {
  const cambios = []
  const porOT = new Map()
  Object.entries(facturasPorArea || {}).forEach(([area, lista]) => (lista || []).forEach(x => {
    if (!x || !esFolioReal(x.numero) || !String(x.ot || '').trim()) return
    const k = claveOT(x.ot); if (!k) return
    if (!porOT.has(k)) porOT.set(k, [])
    porOT.get(k).push({ ...x, _area: area })
  }))
  if (!porOT.size) return { ots, cambios }
  let huboCambio = false
  const out = (ots || []).map(ot => {
    if (!ot || ot.eliminada) return ot
    const facs = porOT.get(claveOT(ot.numero)); if (!facs || !facs.length) return ot
    let ventas = [...(ot.ventas || [])]
    let abonos = ot.abonos || []
    let datos = ot
    let tocada = false
    facs.forEach(f => {
      const idx = ventas.findIndex(v => claveFolio(v.folio) === claveFolio(f.numero))
      const anulada = f.estado === 'Anulada'
      const neto = Math.round(num(f.neto)), bruto = Math.round(num(f.monto) || (f.iva === 'exenta' ? neto : neto * 1.19))
      const estadoPago = mapEstado(f.estado)
      if (!anulada) {
        const dn = ocNvDesdeFactura(datos, f)
        if (Object.keys(dn).length) { datos = { ...datos, ...dn }; tocada = true; cambios.push({ ot: ot.numero, folio: String(f.numero).trim(), accion: 'OC/NV anotadas', ...dn }) }
      }
      if (idx < 0) {
        if (anulada) return
        const v = { id: 'vt' + Date.now() + Math.random().toString(36).slice(2, 6), folio: String(f.numero).trim(), fecha: f.fecha_emision || hoy, neta: neto, iva: bruto - neto, totalBruto: bruto, estadoPago, observacion: 'Desde Facturas · ' + f._area, origen: 'facturas', facturaId: f.id || null, factoringId: f.factoringId || null, vencimiento: f.vencimiento || '', oc: limpio(f.oc), nv: limpio(f.nv) }
        ventas.push(v); tocada = true
        if (abonosFn && estadoPago === 'Pagado') abonos = abonosFn({ ...ot, ventas, abonos }, v, 'Pagado', f.fecha_pago || hoy)
        cambios.push({ ot: ot.numero, folio: v.folio, accion: 'agregada', estadoPago })
        return
      }
      const v = ventas[idx]
      if (anulada) {
        if (v.origen === 'facturas') { ventas = ventas.filter((_, j) => j !== idx); tocada = true; if (abonosFn) abonos = abonosFn({ ...ot, abonos }, v, 'Pendiente'); cambios.push({ ot: ot.numero, folio: v.folio, accion: 'quitada (anulada)' }) }
        return
      }
      const nv = { ...v }
      if (v.estadoPago !== estadoPago) { nv.estadoPago = estadoPago; if (abonosFn) abonos = abonosFn({ ...ot, ventas, abonos }, nv, estadoPago, f.fecha_pago || hoy) }
      if (f.factoringId && v.factoringId !== f.factoringId) nv.factoringId = f.factoringId
      if (f.vencimiento && v.vencimiento !== f.vencimiento) nv.vencimiento = f.vencimiento
      if (v.origen === 'facturas' && neto > 0 && num(v.neta) !== neto) { nv.neta = neto; nv.iva = bruto - neto; nv.totalBruto = bruto }
      if (JSON.stringify(nv) !== JSON.stringify(v)) { ventas[idx] = nv; tocada = true; cambios.push({ ot: ot.numero, folio: v.folio, accion: 'actualizada', estadoPago }) }
    })
    if (!tocada) return ot
    huboCambio = true
    const base = { ...datos, ventas, abonos }
    return { ...base, ...autoEstadoOT(base, hoy) }
  })
  return { ots: huboCambio ? out : ots, cambios }
}

// --- 4. OC del cliente modificada → OT -----------------------------------------
// doc = fila de correo_documentos ya confirmada que reemplaza a otra (reemplaza_id).
export function aplicarOCRevisada(ot, doc) {
  if (!ot || !doc || !doc.reemplaza_id) return null
  const yaAplicado = ot.ocDocId === doc.id || (ot.origenOC && ot.origenOC.docId === doc.id)
  if (yaAplicado || ot.estado === 'Cerrada') return null
  const antes = { docId: ot.ocDocId || (ot.origenOC && ot.origenOC.docId) || null, numero_oc: ot.oc, nv: ot.nv, montoCotizado: ot.montoCotizado, esquema: ot.esquema, fecha: (ot.origenOC && ot.origenOC.fecha) || null, total: (ot.origenOC && ot.origenOC.total) || null }
  const cambios = {}
  const neto = Math.round(num(doc.neto))
  if (neto > 0 && num(ot.montoCotizado) !== neto) cambios.montoCotizado = neto
  if (doc.nv && String(doc.nv).trim() && doc.nv !== ot.nv) cambios.nv = doc.nv
  if (doc.detalle && (!ot.esquema || ot.esquema === '—' || ot.esquema === antes.esquema && ot.origenOC)) { if (doc.detalle !== ot.esquema) cambios.esquema = doc.detalle }
  const diferencias = Object.keys(cambios)
  return {
    ot: { ...ot, ...cambios, ocDocId: doc.id, origenOC: { docId: doc.id, numero_oc: doc.numero_oc, fecha: doc.fecha_correo || doc.fecha_documento || null, buzon: doc.buzon || null, total: doc.total || null, revision: true }, historialOC: [...(ot.historialOC || []), { ...antes, reemplazadaEn: new Date().toISOString(), porDoc: doc.id }] },
    resumen: { ot: ot.numero, oc: doc.numero_oc, antes: antes.montoCotizado, ahora: cambios.montoCotizado != null ? cambios.montoCotizado : ot.montoCotizado, campos: diferencias },
  }
}
