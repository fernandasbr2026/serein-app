import { esNotaCreditoLibro, esFichaNC } from './notasCredito.js'
// ============================================================
// OC del cliente (leídas del correo) ↔ facturas de venta ↔ órdenes de trabajo
// (2026-12-16). Funciones puras, sin React ni Supabase, para que se puedan
// probar solas (ocAuto.test.mjs). Las usan CorreosModule (cruce de facturas y
// columna OT), FacturasModule (punto de la columna OC), OTModule (bandeja
// «Por revisar») y otAutomaticas.js (creación automática de OT).
// ============================================================

// Un número de OC se escribe de muchas formas: «03660», «3660», «OC 3660»,
// «OC-2211», «4500221870». Se compara por «claves»: cada trozo alfanumérico de
// 3 o más caracteres, en mayúsculas, y si es puramente numérico sin ceros a la
// izquierda (03660 = 3660). «OC» solo no es clave (es la palabra, no el número).
export function clavesOC(s) {
  const out = new Set()
  String(s || '').toUpperCase().split(/[^A-Z0-9]+/).forEach(t => {
    if (!t || t === 'OC' || t === 'OCS' || t === 'ORDEN' || t === 'COMPRA') return
    const k = /^\d+$/.test(t) ? t.replace(/^0+/, '') : t
    if (k.length >= 3) out.add(k)
  })
  return out
}
export function mismaOC(a, b) {
  const ka = clavesOC(a); if (!ka.size) return false
  for (const k of clavesOC(b)) if (ka.has(k)) return true
  return false
}
const rutKey = r => String(r || '').replace(/[.\s-]/g, '').toUpperCase().replace(/^0+/, '')
const nombreKey = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\b(spa|ltda|limitada|s\.?a\.?|eirl|e\.i\.r\.l\.|y cia|cia)\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
export function mismoCliente(a, b) {
  const ra = rutKey(a.rut), rb = rutKey(b.rut)
  if (ra && rb) return ra === rb
  const na = nombreKey(a.nombre), nb = nombreKey(b.nombre)
  if (!na || !nb) return false
  return na === nb || (na.length >= 6 && nb.length >= 6 && (na.startsWith(nb) || nb.startsWith(na)))
}

// ---------- OC ↔ facturas ----------
// `facturas` es el objeto por área del Dashboard: { 'Santa Rosa': [...], 'Istria': [...], 'Proyectos': [...] }.
// `ventas` son filas de libro_ventas (document_number, client_rut, emission_date, oculto, document_type).
// Devuelve la lista de facturas que llevan el número de esa OC, ordenadas por fecha, o [] si ninguna.
export function facturasDeOC(doc, facturas = {}, ventas = []) {
  const n = doc && doc.numero_oc
  if (!clavesOC(n).size) return []
  const out = []
  Object.keys(facturas || {}).forEach(area => (facturas[area] || []).forEach(f => {
    if (f.estado === 'Anulada' || esFichaNC(f)) return
    if (mismaOC(n, f.oc)) out.push({ origen: area, folio: String(f.numero || '').trim(), fecha: f.fecha_emision || '', neto: Number(f.neto || f.monto) || 0, id: f.id })
  }))
  ;(ventas || []).forEach(v => {
    if (v.oculto || esNotaCreditoLibro(v)) return
    if (v.oc && mismaOC(n, v.oc)) out.push({ origen: 'Libro de Ventas', folio: String(v.document_number || '').trim(), fecha: v.emission_date || '', neto: Number(v.neto) || 0, id: v.id })
  })
  // la misma factura puede estar en el área y en el libro: se deja una
  const vistos = new Set()
  return out.filter(x => { const k = x.folio; if (!k || vistos.has(k)) return false; vistos.add(k); return true })
    .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)))
}

// Marca que se guarda en correo_documentos cuando el cruce encontró la factura solo (facturada, factura_folio,
// factura_fecha, factura_auto, factura_origen). Devuelve null si no corresponde marcar:
// ya estaba marcada, la persona la quitó a mano (factura_quitada) o no hay factura con ese número.
export function marcaAutomatica(doc, facturas, ventas) {
  if (!doc || doc.tipo !== 'oc' || doc.estado === 'descartado') return null
  if (doc.facturada || doc.factura_quitada) return null
  const fs = facturasDeOC(doc, facturas, ventas)
  if (!fs.length) return null
  const f = fs[0]
  return { facturada: true, factura_folio: f.folio, factura_fecha: f.fecha || null, factura_auto: true, factura_origen: f.origen + (fs.length > 1 ? ' (+' + (fs.length - 1) + ' más)' : '') }
}

// ---------- factura → ¿llegó su OC por correo? ----------
// 'sin_numero' (la factura no tiene OC), 'cruzada' (una OC del correo con ese número),
// 'revisar' (dos o más OC distintas con ese número, p. ej. de dos clientes), 'sin_oc' (ninguna).
export function estadoOCdeFactura(factura, docsOC = []) {
  const n = factura && factura.oc
  if (!clavesOC(n).size) return { estado: 'sin_numero', docs: [] }
  const docs = (docsOC || []).filter(d => d.tipo === 'oc' && d.estado !== 'descartado' && mismaOC(n, d.numero_oc))
  if (!docs.length) return { estado: 'sin_oc', docs }
  const clientes = new Set(docs.map(d => rutKey(d.rut_cliente) || nombreKey(d.cliente)))
  return { estado: clientes.size > 1 ? 'revisar' : 'cruzada', docs }
}

// ---------- OC ↔ OT / proyecto ----------
export function otDeOC(doc, ots = [], proyectos = []) {
  const n = doc && doc.numero_oc
  if (!clavesOC(n).size) return null
  const ot = (ots || []).find(o => !o.eliminada && mismaOC(n, o.oc))
  if (ot) return { tipo: 'ot', numero: ot.numero, id: ot.id, porRevisar: !!ot.porRevisar, cliente: ot.cliente }
  const p = (proyectos || []).find(p => mismaOC(n, p.oc))
  if (p) return { tipo: 'proyecto', numero: 'Proy. ' + (p.ot || p.nombre || p.id), id: p.id, cliente: p.cliente }
  return null
}

// Un proyecto abierto del mismo cliente: la OC podría ser un estado de avance de ese proyecto y no una OT nueva.
export function proyectoPosible(doc, proyectos = []) {
  const yo = { rut: doc.rut_cliente, nombre: doc.cliente }
  return (proyectos || []).find(p => !p.cerrado && mismoCliente(yo, { rut: p.rut || p.rutCliente, nombre: p.cliente })) || null
}

// ¿A esta OC le falta OT? Confirmada (leída o confirmada a mano), con número, en pesos, sin OT ni proyecto
// que la tenga, no marcada «no crear OT» y no reservada por otra sesión hace menos de 10 minutos.
export function ocsSinOT(docs = [], ots = [], proyectos = [], ahora = Date.now()) {
  return (docs || []).filter(d => {
    if (d.tipo !== 'oc' || d.estado !== 'confirmado' || d.ot_omitir) return false
    if (!clavesOC(d.numero_oc).size) return false
    if ((d.moneda || 'CLP') !== 'CLP') return false
    if (d.ot_numero) {
      const m = String(d.ot_numero).match(/^pendiente:(\d+)$/)
      if (!m || ahora - Number(m[1]) < 10 * 60 * 1000) return false
    }
    return !otDeOC(d, ots, proyectos)
  })
}

// Área de la OT nueva: la de la OT más reciente del mismo cliente; si no tiene, Santa Rosa.
export function areaParaCliente(doc, ots = [], porDefecto = 'Santa Rosa') {
  const yo = { rut: doc.rut_cliente, nombre: doc.cliente }
  const mias = (ots || []).filter(o => !o.eliminada && o.area && mismoCliente(yo, { rut: o.rutCliente, nombre: o.cliente }))
    .sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')))
  return mias.length ? mias[0].area : porDefecto
}

// Siguiente número con el formato del módulo de OT (OT-AAAA-NNN), igual que calcula OTModule.
export function siguienteNumeroOT(ots = [], anio = new Date().getFullYear()) {
  const nums = (ots || []).filter(o => /^OT-\d{4}-\d+$/.test(o.numero || '')).map(o => parseInt((o.numero.match(/(\d+)$/) || [0, 0])[1], 10))
  return 'OT-' + anio + '-' + String(Math.max(100, ...nums) + 1).padStart(3, '0')
}

// La OT que se crea sola a partir de la OC. Nace «por revisar»: no cuenta en totales ni se ve en el
// portal del cliente hasta que alguien la confirma en Órdenes de trabajo.
export function construirOT(doc, numero, area, ahora = new Date()) {
  const ref = String(doc.ref_cotizacion || '').replace(/\D/g, '')
  return {
    id: 'ot' + ahora.getTime() + Math.floor(Math.random() * 1000), numero, area,
    fecha: ahora.toISOString().slice(0, 10),
    cliente: doc.cliente || '—', rutCliente: doc.rut_cliente || '',
    cotizacion: ref ? 'COT ' + ref : '—', oc: String(doc.numero_oc || '').trim(), nv: doc.nv || '',
    m2: 0, montoCotizado: Number(doc.neto) || 0,
    preparacion: '—', esquema: String(doc.detalle || '').trim() || '—',
    estado: 'Cotizada', ventas: [], costos: [],
    porRevisar: true, creadaAuto: true,
    origenOC: { docId: doc.id, numero_oc: doc.numero_oc, fecha: doc.fecha_documento || String(doc.fecha_correo || '').slice(0, 10), buzon: doc.buzon || '', total: Number(doc.total) || 0 },
  }
}
