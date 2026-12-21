// ============================================================
// Alarmas de pagos y cobros (2026-12-17, pedido de Fernanda):
//  - OC a proveedores sin el número de factura del proveedor (pasados unos días).
//  - OC a crédito que vencen dentro de 15 días (o ya vencidas) y siguen sin pagar.
//  - Facturas de venta por cobrar que vencen dentro de 15 días (o ya vencidas),
//    con el texto del aviso al cliente.
// Funciones puras (sin red ni estado) usadas por Órdenes de Compra, Proveedores y
// Pagos, Facturas y el Dashboard; la función alertas-diarias repite el mismo cálculo
// en el servidor para el correo de cada mañana. Se prueban en alarmas.test.mjs.
// ============================================================
import { estadoFactura } from './ocFacturas.js'
import { diasParaVencer, hoyISO, sumarDias } from './vencimientos.js'

export const VENTANA_DIAS = 15
export const DIAS_GRACIA_FACTURA = 7

const num = v => { const n = Number(String(v == null ? '' : v).replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0 }
const itemTotal = it => Math.max(0, Math.round(Math.max(0, num(it.cantidad)) * Math.max(0, num(it.precio)) - Math.max(0, num(it.descuento))))
export const netoOC = oc => (oc.items && oc.items.length) ? oc.items.reduce((a, it) => a + itemTotal(it), 0) : ((oc.neto != null && oc.neto !== '') ? num(oc.neto) : Math.round(num(oc.monto) / 1.19))
export const totalOC = oc => netoOC(oc) + Math.round(netoOC(oc) * 0.19)

// Condición de pago de una OC a proveedor. Las OC antiguas no la traen: plazo 0 = contado, otro plazo = crédito.
export const formaPagoOC = oc => oc && oc.formaPago ? oc.formaPago : (oc && oc.plazo != null && num(oc.plazo) === 0 ? 'contado' : 'credito')
export const esContadoOC = oc => formaPagoOC(oc) === 'contado'
export const textoCondicionOC = oc => esContadoOC(oc) ? 'CONTADO' : 'CREDITO ' + (num(oc && oc.plazo) || 30) + ' DIAS'
export const vencimientoOC = oc => oc.vencimiento || (oc.fecha ? sumarDias(oc.fecha, esContadoOC(oc) ? 0 : num(oc.plazo) || 30) : '')
export const ocPendientePago = oc => !['Pagada', 'Cancelada', 'Anulada'].includes(oc.estadoPago) && totalOC(oc) > 0

// 1) OC emitidas hace `diasGracia` días o más que todavía no tienen factura del proveedor enlazada (las ya pagadas no se avisan).
export function ocsSinFacturaProveedor(ocs, { hoy = hoyISO(), diasGracia = DIAS_GRACIA_FACTURA } = {}) {
  return (ocs || []).filter(oc => {
    if (!oc || ['Anulada', 'Pagada', 'Cancelada'].includes(oc.estadoPago) || totalOC(oc) <= 0) return false
    if (estadoFactura(oc).estado !== 'sin') return false
    const d = diasParaVencer(oc.fecha, hoy) // negativo = días transcurridos desde la emisión
    return d !== null && -d >= diasGracia
  }).map(oc => ({ oc, diasDesdeEmision: -diasParaVencer(oc.fecha, hoy), total: totalOC(oc) }))
    .sort((a, b) => b.diasDesdeEmision - a.diasDesdeEmision)
}

// 2) OC a crédito sin pagar que vencen dentro de la ventana (dias ≤ 0 = vencida).
export function pagosProveedorPorVencer(ocs, { hoy = hoyISO(), ventana = VENTANA_DIAS } = {}) {
  return (ocs || []).filter(oc => oc && !esContadoOC(oc) && ocPendientePago(oc)).map(oc => {
    const vencimiento = vencimientoOC(oc)
    const dias = diasParaVencer(vencimiento, hoy)
    return { oc, vencimiento, dias, total: totalOC(oc), conFactura: estadoFactura(oc).estado !== 'sin' }
  }).filter(x => x.dias !== null && x.dias <= ventana).sort((a, b) => a.dias - b.dias)
}

// 3) Facturas de venta con saldo por cobrar que vencen dentro de la ventana (o ya vencidas).
// Las en Factoring también se avisan: el cliente le paga al factoring y la mora la asume Serein.
const brutoDe = x => { const bruto = num(x.monto); if (bruto > 0) return Math.round(bruto); const neto = num(x.neto); return x.iva === 'exenta' ? Math.round(neto) : Math.round(neto * 1.19) }
export const saldoCobroDe = x => {
  if (!x || x.estado === 'Anulada' || x.estado === 'Pagado') return 0
  const bruto = brutoDe(x)
  if (x.estado === 'Factoring') return bruto
  const abonado = (x.abonos || []).reduce((a, ab) => a + num(ab.monto), 0) + (x.ncAplicadas || []).reduce((a, nc) => a + num(nc.monto), 0)
  return Math.max(0, bruto - abonado)
}
export function cobrosPorVencer(facturasPorArea, { hoy = hoyISO(), ventana = VENTANA_DIAS } = {}) {
  const out = []
  Object.entries(facturasPorArea || {}).forEach(([area, lista]) => (lista || []).forEach(x => {
    if (!x || !x.vencimiento) return
    const saldo = saldoCobroDe(x)
    if (saldo <= 0) return
    const dias = diasParaVencer(x.vencimiento, hoy)
    if (dias === null || dias > ventana) return
    out.push({ factura: x, area, dias, saldo, factoring: x.estado === 'Factoring', avisado: ultimoAviso(x) })
  }))
  return out.sort((a, b) => a.dias - b.dias)
}
export const ultimoAviso = x => { const a = (x && x.avisosCobro) || []; return a.length ? a[a.length - 1] : null }

// Texto del aviso al cliente (correo o WhatsApp). Cortés, con lo que necesita para pagar.
const clp = n => '$' + Math.round(n || 0).toLocaleString('es-CL')
const fechaCL = s => /^\d{4}-\d{2}-\d{2}/.test(String(s || '')) ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : (s || '')
// ---------- Cobranza (2026-12-21, pedido de Fernanda) ----------
// Etapas según los días de atraso. Las mismas en la función alertas-diarias
// (que manda los correos automáticos cada mañana) y en el botón «Enviar cobranza».
//   por_vencer : todavía no vence (recordatorio).
//   vencida    : 1 a 7 días de atraso → pedir fecha de pago; avisar que a los 15 días va al Boletín Comercial.
//   segundo    : 8 a 14 días de atraso → segundo aviso, cuántos días quedan.
//   boletin    : 15 días o más → se informa al Boletín Comercial.
export const DIAS_BOLETIN = 15
export const etapaCobranza = dias => dias === null || dias === undefined ? null : dias >= 0 ? 'por_vencer' : dias > -8 ? 'vencida' : dias > -DIAS_BOLETIN ? 'segundo' : 'boletin'
export const nombreEtapaCobranza = e => ({ por_vencer: 'Recordatorio', vencida: 'Primer aviso', segundo: 'Segundo aviso', boletin: 'Aviso Boletín Comercial' }[e] || e || '')
export const DATOS_PAGO = { banco: 'Banco de Chile', tipo: 'Cuenta corriente', cuenta: '532147409', titular: 'Servicios de Revestimientos Industriales SpA', rut: '76.860.656-0' }

export function textoAvisoCobro(x, { hoy = hoyISO(), empresa = 'SEREIN Group', contacto = '', correoRespuesta = '' } = {}) {
  const dias = diasParaVencer(x.vencimiento, hoy)
  const saldo = saldoCobroDe(x)
  const etapa = etapaCobranza(dias)
  const bruto = brutoDe(x)
  const ref = `factura N° ${x.numero}${x.oc ? ` (OC ${x.oc})` : ''}, emitida el ${fechaCL(x.fecha_emision)} por ${clp(bruto)}${saldo < bruto ? ` (saldo pendiente ${clp(saldo)})` : ''}`
  const atraso = dias === null ? '' : -dias === 1 ? '1 día' : `${-dias} días`
  const faltan = dias === null ? 0 : Math.max(0, DIAS_BOLETIN + dias)
  const comprobante = `Si la factura ya se encuentra pagada, le agradeceremos enviarnos el comprobante de pago${correoRespuesta ? ` a ${correoRespuesta}` : ' respondiendo a este correo'}, para registrarlo y dejar sin efecto este aviso.`
  const pago = `Datos para transferencia: ${DATOS_PAGO.titular}, RUT ${DATOS_PAGO.rut}, ${DATOS_PAGO.banco}, ${DATOS_PAGO.tipo} ${DATOS_PAGO.cuenta}.`
  const factoring = x.estado === 'Factoring' ? `\nImportante: esta factura fue cedida a factoring, por lo que el pago debe hacerse a la entidad de factoring indicada en el documento, no a ${empresa}.\n` : ''
  let asunto, centro
  if (etapa === 'por_vencer') {
    asunto = `${empresa} · Factura N° ${x.numero} vence el ${fechaCL(x.vencimiento)}`
    centro = `Les recordamos que la ${ref} ${dias === 0 ? 'vence hoy' : `vence el ${fechaCL(x.vencimiento)} (en ${dias} día${dias === 1 ? '' : 's'})`}.\n\nAgradeceremos programar su pago dentro del plazo.`
  } else if (etapa === 'vencida') {
    asunto = `${empresa} · Factura N° ${x.numero} vencida: solicitud de fecha de pago`
    centro = `Les informamos que la ${ref} se encuentra VENCIDA desde el ${fechaCL(x.vencimiento)} (${atraso} de atraso).\n\nLe solicitamos indicarnos la fecha en que se realizará el pago.\n\nLe recordamos que, cumplidos ${DIAS_BOLETIN} días desde el vencimiento, la factura será informada en el Boletín Comercial.`
  } else if (etapa === 'segundo') {
    asunto = `${empresa} · Segundo aviso: factura N° ${x.numero} vencida hace ${atraso}`
    centro = `Les escribimos por segunda vez respecto de la ${ref}, VENCIDA desde el ${fechaCL(x.vencimiento)} (${atraso} de atraso), sin que hayamos recibido el pago ni una fecha comprometida.\n\nLe solicitamos indicarnos la fecha de pago a la brevedad.\n\nQuedan ${faltan} día${faltan === 1 ? '' : 's'} para que se cumplan los ${DIAS_BOLETIN} días de vencimiento, momento en que la factura será informada en el Boletín Comercial.`
  } else {
    asunto = `${empresa} · Factura N° ${x.numero}: ${DIAS_BOLETIN} días de vencimiento, informe al Boletín Comercial`
    centro = `La ${ref} se encuentra VENCIDA desde el ${fechaCL(x.vencimiento)} (${atraso} de atraso), cumpliendo el plazo de ${DIAS_BOLETIN} días informado en nuestros avisos anteriores.\n\nEn consecuencia, corresponde informar la factura en el Boletín Comercial, salvo que recibamos el pago o su comprobante en las próximas 48 horas.\n\nLe solicitamos regularizar el pago o indicarnos de inmediato la fecha en que se realizará.`
  }
  const cuerpo = `Estimados ${x.cliente || 'señores'}:\n\n${centro}\n${factoring}\n${comprobante}\n\n${x.estado === 'Factoring' ? '' : pago + '\n\n'}Ante cualquier consulta quedamos atentos.\n\nSaludos cordiales,\n${empresa}${contacto ? '\n' + contacto : ''}`
  return { asunto, cuerpo, dias, saldo, etapa }
}

// Clientes con facturas por cobrar que no tienen correo guardado en Clientes y
// Proveedores: sin correo no hay cobranza automática. Se agrupa por nombre.
const normNombre = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ')
export const correoDeCliente = (clientes, nombre) => { const c = (clientes || []).find(k => k && normNombre(k.nombre) === normNombre(nombre)); return c ? String(c.correo || '').trim() : '' }
export function clientesSinCorreo(cobros, clientes) {
  const porNombre = new Map()
  ;(cobros || []).forEach(c => {
    const nombre = String((c.factura && c.factura.cliente) || '').trim()
    if (!nombre || correoDeCliente(clientes, nombre)) return
    const k = normNombre(nombre)
    const prev = porNombre.get(k) || { cliente: nombre, facturas: 0, saldo: 0, vencidas: 0 }
    prev.facturas++; prev.saldo += c.saldo || 0; if (c.dias < 0) prev.vencidas++
    porNombre.set(k, prev)
  })
  return [...porNombre.values()].sort((a, b) => b.vencidas - a.vencidas || b.saldo - a.saldo)
}

// Resumen para la tarjeta del Dashboard y el correo diario.
export function resumenAlarmas({ ocs = [], facturas = {}, hoy = hoyISO() } = {}) {
  const sinFactura = ocsSinFacturaProveedor(ocs, { hoy })
  const pagos = pagosProveedorPorVencer(ocs, { hoy })
  const cobros = cobrosPorVencer(facturas, { hoy })
  return {
    sinFactura, pagos, cobros,
    pagosVencidos: pagos.filter(p => p.dias < 0), pagosPorVencer: pagos.filter(p => p.dias >= 0),
    cobrosVencidos: cobros.filter(c => c.dias < 0), cobrosPorVencer: cobros.filter(c => c.dias >= 0),
    totalPagos: pagos.reduce((a, p) => a + p.total, 0), totalCobros: cobros.reduce((a, c) => a + c.saldo, 0),
    hay: sinFactura.length + pagos.length + cobros.length > 0,
  }
}

// ---------- Pendientes de limpieza de datos (2026-12-21, pedido de Fernanda) ----------
// Datos a medias que ensucian los indicadores y las alarmas. Cada grupo dice quién lo
// resuelve y dónde. Mismo cálculo en alertas-diarias para el correo de la mañana.
export const DIAS_GRACIA_OT = 7
const ventaNetaOT = ot => { const cot = Number(ot.montoCotizado) || 0; const vs = ot.ventas || []; if (!vs.length) return cot; const fact = vs.reduce((a, v) => a + (Number(v.neta) || 0), 0); return ot.estado === 'Cerrada' ? fact : Math.max(cot, fact) }
const otConFactura = ot => (ot.ventas || []).some(v => String(v.folio || '').trim() && v.folio !== 's/f')
const otVigente = ot => ot && !ot.eliminada && !ot.porRevisar
const folioDe = s => String(s || '').replace(/\D/g, '')
export function pendientesLimpieza({ ots = [], ocs = [], facturas = {}, clientes = [], cotizaciones = [], hoy = hoyISO() } = {}) {
  const grupos = []
  // 1. OT activas sin monto de venta (con más de una semana de ingresadas).
  const sinMonto = (ots || []).filter(ot => otVigente(ot) && ot.estado !== 'Cerrada' && ventaNetaOT(ot) <= 0 && (!ot.fecha || (diasParaVencer(ot.fecha, hoy) !== null && -diasParaVencer(ot.fecha, hoy) >= DIAS_GRACIA_OT)))
  if (sinMonto.length) grupos.push({ clave: 'ot_sin_monto', titulo: 'OT activas sin monto de venta', encargado: 'Comercial / jefe de OT', destino: 'GESTION_OT', accion: 'Cargar la venta neta en la ficha de la OT (pestaña Comercial) o cerrarla si no va.', items: sinMonto.map(ot => ({ id: ot.id, etiqueta: ot.numero, detalle: [ot.cliente, ot.area, ot.fecha ? 'ingresó ' + fechaCL(ot.fecha) : ''].filter(Boolean).join(' · ') })) })
  // 2. OT cerradas con venta y sin ninguna factura.
  const cerradasSinFactura = (ots || []).filter(ot => otVigente(ot) && ot.estado === 'Cerrada' && !otConFactura(ot) && ((Number(ot.montoCotizado) || 0) > 0 || (ot.ventas || []).length))
  if (cerradasSinFactura.length) grupos.push({ clave: 'ot_cerrada_sin_factura', titulo: 'OT cerradas sin factura', encargado: 'Facturación', destino: 'GESTION_OT', accion: 'Facturar y anotar el folio en la OT (pestaña Comercial), o marcarla si no se factura.', items: cerradasSinFactura.map(ot => ({ id: ot.id, etiqueta: ot.numero, detalle: [ot.cliente, ot.area, clp(Number(ot.montoCotizado) || 0)].filter(Boolean).join(' · ') })) })
  // 3. OC a proveedores sin número de factura (7+ días).
  const sinFactura = ocsSinFacturaProveedor(ocs, { hoy })
  if (sinFactura.length) grupos.push({ clave: 'oc_sin_factura', titulo: 'OC sin factura del proveedor', encargado: 'Compras / Pagos', destino: 'ORDENES_COMPRA', accion: 'Anotar el número de factura en Órdenes de Compra (columna Factura) o anular la OC si no se concretó.', items: sinFactura.map(s => ({ id: s.oc.id, etiqueta: 'OC ' + s.oc.numero, detalle: [s.oc.proveedor, clp(s.total), 'hace ' + s.diasDesdeEmision + ' días'].filter(Boolean).join(' · ') })) })
  // 4. Clientes con facturas por cobrar y sin correo (la cobranza automática no les llega).
  const sinCorreo = clientesSinCorreo(cobrosPorVencer(facturas, { hoy }), clientes)
  if (sinCorreo.length) grupos.push({ clave: 'clientes_sin_correo', titulo: 'Clientes con facturas por cobrar sin correo', encargado: 'Finanzas / Comercial', destino: 'Santa Rosa', accion: 'Cargar el correo en Facturas › Cobranza › «Clientes sin correo» o en Clientes y Proveedores.', items: sinCorreo.map(k => ({ id: k.cliente, etiqueta: k.cliente, detalle: `${k.facturas} factura${k.facturas === 1 ? '' : 's'} · ${k.vencidas} vencida${k.vencidas === 1 ? '' : 's'} · ${clp(k.saldo)}` })) })
  // 5. Cotizaciones aprobadas que no tienen OT.
  const conOT = new Set((ots || []).filter(otVigente).flatMap(ot => [folioDe(ot.cotizacion), folioDe(ot.numero)]).filter(Boolean))
  const aprobadasSinOT = (cotizaciones || []).filter(c => c && c.estado === 'Aprobada' && folioDe(c.folio) && !conOT.has(folioDe(c.folio)))
  if (aprobadasSinOT.length) grupos.push({ clave: 'cot_aprobada_sin_ot', titulo: 'Cotizaciones aprobadas sin OT', encargado: 'Comercial', destino: 'COTIZADOR', accion: 'Generar la OT desde la cotización («Crear OT») o cambiar el estado si no se concretó.', items: aprobadasSinOT.map(c => ({ id: c.id, etiqueta: 'COT ' + c.folio, detalle: [c.cliente, c.fecha ? fechaCL(c.fecha) : ''].filter(Boolean).join(' · ') })) })
  return grupos
}
