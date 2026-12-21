import test from 'node:test'
import assert from 'node:assert/strict'
import { ocsSinFacturaProveedor, pagosProveedorPorVencer, cobrosPorVencer, textoAvisoCobro, resumenAlarmas, etapaCobranza, clientesSinCorreo, correoDeCliente, pendientesLimpieza, formaPagoOC, textoCondicionOC, vencimientoOC, saldoCobroDe } from './alarmas.js'

const HOY = '2026-12-17'
const ocs = [
  { id: 'a', numero: '600', proveedor: 'Sherwin', fecha: '2026-12-01', neto: 1000000, plazo: 30, vencimiento: '2026-12-31', estadoPago: 'Pendiente', facturas: [] },           // crédito, vence en 14 días, sin factura
  { id: 'b', numero: '601', proveedor: 'Granallas', fecha: '2026-11-01', neto: 500000, plazo: 30, vencimiento: '2026-12-01', estadoPago: 'Pendiente', facturas: [{ folio: '88', neto: 500000 }] }, // vencida, con factura
  { id: 'c', numero: '602', proveedor: 'Ferretería', fecha: '2026-12-15', neto: 20000, plazo: 0, estadoPago: 'Pendiente', facturas: [] },                                       // contado, reciente
  { id: 'd', numero: '603', proveedor: 'Transporte', fecha: '2026-12-01', neto: 300000, formaPago: 'credito', plazo: 60, vencimiento: '2027-01-30', estadoPago: 'Pendiente', facturas: [] }, // crédito, vence en 44 días
  { id: 'e', numero: '604', proveedor: 'Pagada', fecha: '2026-11-01', neto: 300000, plazo: 30, vencimiento: '2026-12-01', estadoPago: 'Pagada', facturas: [] },
  { id: 'f', numero: '605', proveedor: 'Anulada', fecha: '2026-11-01', neto: 300000, plazo: 30, estadoPago: 'Anulada', facturas: [] },
]

test('condición de pago: plazo 0 = contado; formaPago manda; vencimiento coherente', () => {
  assert.equal(formaPagoOC(ocs[2]), 'contado'); assert.equal(textoCondicionOC(ocs[2]), 'CONTADO')
  assert.equal(formaPagoOC(ocs[0]), 'credito'); assert.equal(textoCondicionOC(ocs[0]), 'CREDITO 30 DIAS')
  assert.equal(formaPagoOC({ formaPago: 'contado', plazo: 30 }), 'contado')
  assert.equal(vencimientoOC({ fecha: '2026-12-01', plazo: 0 }), '2026-12-01')
  assert.equal(vencimientoOC({ fecha: '2026-12-01', plazo: 30 }), '2026-12-31')
})

test('OC sin factura del proveedor: solo las de 7+ días, con monto, no anuladas', () => {
  const r = ocsSinFacturaProveedor(ocs, { hoy: HOY })
  assert.deepEqual(r.map(x => x.oc.numero), ['600', '603'])
  assert.equal(r[0].diasDesdeEmision, 16)
})

test('pagos a proveedores por vencer: crédito, sin pagar, dentro de 15 días o vencidas', () => {
  const r = pagosProveedorPorVencer(ocs, { hoy: HOY })
  assert.deepEqual(r.map(x => [x.oc.numero, x.dias, x.conFactura]), [['601', -16, true], ['600', 14, false]])
  assert.equal(r[1].total, 1190000)
})

const facturas = { 'Istria': [
  { id: 1, numero: '1001', cliente: 'KRONOS', ot: 'OT-995', oc: '4500', fecha_emision: '2026-11-20', vencimiento: '2026-12-20', neto: 1000000, monto: 1190000, estado: 'Pendiente', abonos: [] },
  { id: 2, numero: '1002', cliente: 'VIMAN', fecha_emision: '2026-11-01', vencimiento: '2026-12-01', neto: 100000, monto: 119000, estado: 'Factoring', factoringId: 'f1' },
  { id: 3, numero: '1003', cliente: 'X', fecha_emision: '2026-11-01', vencimiento: '2026-12-05', neto: 100000, monto: 119000, estado: 'Pagado' },
  { id: 4, numero: '1004', cliente: 'Y', fecha_emision: '2026-12-01', vencimiento: '2027-02-01', neto: 100000, monto: 119000, estado: 'Pendiente' },
  { id: 5, numero: '1005', cliente: 'Z', fecha_emision: '2026-11-01', vencimiento: '2026-12-10', neto: 100000, monto: 119000, estado: 'Pendiente', abonos: [{ monto: 119000 }] },
] }

test('cobros por vencer: saldo pendiente, ventana de 15 días, factoring incluido, pagadas y abonadas fuera', () => {
  const r = cobrosPorVencer(facturas, { hoy: HOY })
  assert.deepEqual(r.map(x => [x.factura.numero, x.dias, x.factoring]), [['1002', -16, true], ['1001', 3, false]])
  assert.equal(saldoCobroDe(facturas.Istria[4]), 0)
})

test('texto de la cobranza por etapa', () => {
  const t = textoAvisoCobro(facturas.Istria[0], { hoy: HOY })
  assert.equal(t.etapa, 'por_vencer'); assert.match(t.asunto, /Factura N° 1001 vence el 20\/12\/2026/)
  assert.match(t.cuerpo, /vence el 20\/12\/2026 \(en 3 días\)/); assert.match(t.cuerpo, /\$1\.190\.000/); assert.match(t.cuerpo, /OC 4500/); assert.match(t.cuerpo, /comprobante de pago/)
  const v = textoAvisoCobro(facturas.Istria[1], { hoy: HOY })
  assert.equal(v.etapa, 'boletin'); assert.match(v.asunto, /Boletín Comercial/); assert.match(v.cuerpo, /16 días de atraso/); assert.match(v.cuerpo, /cedida a factoring/)
  assert.ok(!/Datos para transferencia/.test(v.cuerpo), 'factoring: sin datos de pago de Serein')
  const base = { ...facturas.Istria[1], estado: 'Emitida', vencimiento: '2026-12-14' } // 3 días de atraso
  const p1 = textoAvisoCobro(base, { hoy: HOY })
  assert.equal(p1.etapa, 'vencida'); assert.match(p1.asunto, /solicitud de fecha de pago/); assert.match(p1.cuerpo, /fecha en que se realizará el pago/); assert.match(p1.cuerpo, /15 días desde el vencimiento, la factura será informada en el Boletín Comercial/); assert.match(p1.cuerpo, /Datos para transferencia/)
  const p2 = textoAvisoCobro({ ...base, vencimiento: '2026-12-07' }, { hoy: HOY }) // 10 días
  assert.equal(p2.etapa, 'segundo'); assert.match(p2.asunto, /Segundo aviso/); assert.match(p2.cuerpo, /Quedan 5 días/)
  assert.equal(etapaCobranza(-15), 'boletin'); assert.equal(etapaCobranza(-8), 'segundo'); assert.equal(etapaCobranza(-1), 'vencida'); assert.equal(etapaCobranza(0), 'por_vencer')
})

test('clientes sin correo', () => {
  const cobros = cobrosPorVencer(facturas, { hoy: HOY })
  const sin = clientesSinCorreo(cobros, [{ nombre: facturas.Istria[0].cliente, correo: 'pagos@cliente.cl' }])
  assert.ok(sin.every(k => k.cliente !== facturas.Istria[0].cliente))
  assert.equal(correoDeCliente([{ nombre: ' ACME  SPA ', correo: 'a@b.cl' }], 'acme spa'), 'a@b.cl')
})

test('resumen', () => {
  const r = resumenAlarmas({ ocs, facturas, hoy: HOY })
  assert.equal(r.hay, true); assert.equal(r.pagosVencidos.length, 1); assert.equal(r.pagosPorVencer.length, 1)
  assert.equal(r.cobrosVencidos.length, 1); assert.equal(r.cobrosPorVencer.length, 1); assert.equal(r.sinFactura.length, 2)
  assert.equal(resumenAlarmas({ hoy: HOY }).hay, false)
})

test('pendientes de limpieza por encargado', () => {
  const g = pendientesLimpieza({ hoy: HOY, ocs, facturas, clientes: [],
    ots: [{ id: 1, numero: 'OT-1', estado: 'En producción', fecha: '2026-12-01', montoCotizado: 0 }, { id: 2, numero: 'OT-2', estado: 'En producción', fecha: HOY, montoCotizado: 0 }, { id: 3, numero: 'OT-3', estado: 'Cerrada', montoCotizado: 1000, ventas: [] }, { id: 4, numero: 'OT-4', estado: 'Cerrada', montoCotizado: 1000, ventas: [{ folio: '12', neta: 1000 }], cotizacion: 'COT 900' }, { id: 5, numero: 'OT-5', eliminada: true, estado: 'En producción', fecha: '2026-01-01' }],
    cotizaciones: [{ id: 'c1', folio: '900', estado: 'Aprobada' }, { id: 'c2', folio: '901', estado: 'Aprobada' }, { id: 'c3', folio: '902', estado: 'Rechazada' }] })
  const por = Object.fromEntries(g.map(x => [x.clave, x.items.map(i => i.etiqueta)]))
  assert.deepEqual(por.ot_sin_monto, ['OT-1'])            // OT-2 es nueva (gracia), OT-5 eliminada
  assert.deepEqual(por.ot_cerrada_sin_factura, ['OT-3'])
  assert.equal(por.oc_sin_factura.length, 2)
  assert.deepEqual(por.cot_aprobada_sin_ot, ['COT 901'])  // la 900 tiene OT-4
  assert.ok(g.every(x => x.encargado && x.destino && x.accion))
})
