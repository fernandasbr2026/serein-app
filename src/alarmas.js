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
export function textoAvisoCobro(x, { hoy = hoyISO(), empresa = 'SEREIN Group', contacto = '' } = {}) {
  const dias = diasParaVencer(x.vencimiento, hoy)
  const saldo = saldoCobroDe(x)
  const cuando = dias === null ? '' : dias < 0 ? `venció el ${fechaCL(x.vencimiento)} (hace ${-dias} día${-dias === 1 ? '' : 's'})` : dias === 0 ? `vence hoy, ${fechaCL(x.vencimiento)}` : `vence el ${fechaCL(x.vencimiento)} (en ${dias} día${dias === 1 ? '' : 's'})`
  const asunto = `${empresa} · Factura N° ${x.numero}${dias !== null && dias < 0 ? ' vencida' : ' por vencer'}`
  const factoring = x.estado === 'Factoring' ? `\nEsta factura fue cedida a factoring: el pago debe hacerse a la entidad de factoring indicada en la factura, no a ${empresa}.\n` : ''
  const cuerpo = `Estimados ${x.cliente || 'señores'}:\n\nLes recordamos que la factura N° ${x.numero}${x.oc ? ` (OC ${x.oc})` : ''}, emitida el ${fechaCL(x.fecha_emision)} por ${clp(brutoDe(x))}, ${cuando}.${saldo < brutoDe(x) ? ` Saldo pendiente: ${clp(saldo)}.` : ''}\n${factoring}\nSi el pago ya fue realizado, agradecemos enviarnos el comprobante para registrarlo. Ante cualquier consulta quedamos atentos.\n\nSaludos cordiales,\n${empresa}${contacto ? '\n' + contacto : ''}`
  return { asunto, cuerpo, dias, saldo }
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
