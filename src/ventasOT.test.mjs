import test from 'node:test'
import assert from 'node:assert/strict'
import { ocNvDesdeFactura, sincronizarVentasConOT, autoEstadoOT, conAutoProduccion, conAutomatismos, aplicarOCRevisada, claveOT } from './ventasOT.js'

const abonosStub = (ot, v, estado, fecha) => estado === 'Pagado' ? [...(ot.abonos || []), { id: 'ab' + v.folio, monto: v.neta, fecha, auto: true, ventaRef: v.id }] : (ot.abonos || []).filter(a => a.ventaRef !== v.id)

test('claveOT iguala OT-995, ot 995 y 995', () => {
  assert.equal(claveOT('OT-995'), '995'); assert.equal(claveOT('ot 995'), '995'); assert.equal(claveOT('995'), '995'); assert.equal(claveOT('OT-2026-131'), '2026131')
})

test('producción automática: solo desde Cotizada y solo con campos de producción', () => {
  assert.deepEqual(conAutoProduccion({ estado: 'Cotizada' }, ['cliente']), {})
  assert.equal(conAutoProduccion({ estado: 'Cotizada' }, ['partidas']).estado, 'En ejecución')
  assert.equal(conAutoProduccion({ estado: 'Cotizada' }, { protocolos: [] }).estado, 'En ejecución')
  assert.deepEqual(conAutoProduccion({ estado: 'Cotizada', porRevisar: true }, ['despachos']), {})
  assert.deepEqual(conAutoProduccion({ estado: 'Facturada' }, ['despachos']), {})
})

test('Facturada al completar el monto, Cerrada al cobrar todo; nunca retrocede ni pisa un estado fijado', () => {
  const ot = { estado: 'En ejecución', montoCotizado: 1000000, ventas: [{ folio: '101', neta: 600000, estadoPago: 'Pendiente' }] }
  assert.deepEqual(autoEstadoOT(ot), {})
  const facturada = { ...ot, ventas: [...ot.ventas, { folio: '102', neta: 400000, estadoPago: 'Pendiente' }] }
  assert.equal(autoEstadoOT(facturada, '2026-12-16').estado, 'Facturada')
  const cobrada = { ...facturada, ventas: facturada.ventas.map(v => ({ ...v, estadoPago: 'Pagado' })) }
  const r = autoEstadoOT(cobrada, '2026-12-16'); assert.equal(r.estado, 'Cerrada'); assert.equal(r.fechaCierre, '2026-12-16')
  assert.deepEqual(autoEstadoOT({ ...cobrada, estado: 'Cerrada' }), {})
  assert.deepEqual(autoEstadoOT({ ...cobrada, estado: 'En ejecución', estadoFijado: true }), {})
  // tolerancia: $1.000 por redondeos
  assert.equal(autoEstadoOT({ estado: 'En ejecución', montoCotizado: 1000500, ventas: [{ folio: '1', neta: 1000000 }] }).estado, 'Facturada')
  // sin folio real no cuenta
  assert.deepEqual(autoEstadoOT({ estado: 'En ejecución', montoCotizado: 100, ventas: [{ folio: 's/f', neta: 100 }] }), {})
})

test('conAutomatismos aplica los dos pasos', () => {
  const o = conAutomatismos({ estado: 'Cotizada', montoCotizado: 100, ventas: [] }, ['partidas'])
  assert.equal(o.estado, 'En ejecución')
})

test('facturas del área → ot.ventas: crea, actualiza estado y abono, quita anuladas propias, respeta manuales', () => {
  const ots = [{ id: 'o1', numero: 'OT-995', estado: 'En ejecución', montoCotizado: 2000000, ventas: [{ id: 'vm', folio: '500', neta: 1000000, estadoPago: 'Pendiente' }], abonos: [] }, { id: 'o2', numero: 'OT-996', estado: 'Cotizada', ventas: [] }]
  const facturas = { 'Istria': [
    { id: 'f1', numero: '500', ot: 'OT-995', neto: 1000000, monto: 1190000, estado: 'Pagado', fecha_emision: '2026-12-01', fecha_pago: '2026-12-10' },
    { id: 'f2', numero: '501', ot: '995', neto: 1000000, monto: 1190000, estado: 'Factoring', factoringId: 'fx1', vencimiento: '2027-01-15', fecha_emision: '2026-12-05' },
    { id: 'f3', numero: '777', ot: 'OT-999', neto: 5, monto: 6, estado: 'Pendiente' },
  ] }
  const r = sincronizarVentasConOT(ots, facturas, { abonosFn: abonosStub, hoy: '2026-12-16' })
  const o1 = r.ots[0]
  assert.equal(o1.ventas.length, 2)
  assert.equal(o1.ventas[0].estadoPago, 'Pagado'); assert.equal(o1.ventas[0].id, 'vm')
  assert.equal(o1.abonos.length, 1); assert.equal(o1.abonos[0].monto, 1000000)
  assert.equal(o1.ventas[1].folio, '501'); assert.equal(o1.ventas[1].estadoPago, 'Factoring'); assert.equal(o1.ventas[1].factoringId, 'fx1'); assert.equal(o1.ventas[1].origen, 'facturas')
  assert.equal(o1.estado, 'Cerrada', 'facturado completo y todo cobrado (pagado + factoring)')
  assert.equal(r.ots[1], ots[1], 'la OT sin facturas no se toca')
  assert.equal(r.cambios.length, 2)
  // segunda pasada: nada cambia
  const r2 = sincronizarVentasConOT(r.ots, facturas, { abonosFn: abonosStub, hoy: '2026-12-16' })
  assert.equal(r2.ots, r.ots); assert.equal(r2.cambios.length, 0)
  // anulada: quita la que vino de facturas, deja la manual
  const fact3 = { 'Istria': facturas['Istria'].map(f => ({ ...f, estado: 'Anulada' })) }
  const r3 = sincronizarVentasConOT(r.ots, fact3, { abonosFn: abonosStub, hoy: '2026-12-16' })
  assert.equal(r3.ots[0].ventas.length, 1); assert.equal(r3.ots[0].ventas[0].id, 'vm')
})

test('OC revisada actualiza monto, NV y guarda historial; no repite ni toca cerradas', () => {
  const ot = { id: 'o1', numero: 'OT-995', estado: 'En ejecución', oc: '4500221870', nv: '', montoCotizado: 6420000, esquema: 'Granallado 42 piezas', origenOC: { docId: 'd1', total: 7639800 } }
  const doc = { id: 'd2', reemplaza_id: 'd1', numero_oc: '4500221870', neto: 7100000, total: 8449000, nv: 'NV-77', detalle: 'Granallado 46 piezas', fecha_correo: '2026-12-16T10:00:00Z' }
  const r = aplicarOCRevisada(ot, doc)
  assert.equal(r.ot.montoCotizado, 7100000); assert.equal(r.ot.nv, 'NV-77'); assert.equal(r.ot.esquema, 'Granallado 46 piezas')
  assert.equal(r.ot.historialOC.length, 1); assert.equal(r.ot.historialOC[0].montoCotizado, 6420000); assert.equal(r.ot.ocDocId, 'd2')
  assert.deepEqual(r.resumen.campos.sort(), ['esquema', 'montoCotizado', 'nv'])
  assert.equal(aplicarOCRevisada(r.ot, doc), null)
  assert.equal(aplicarOCRevisada({ ...ot, estado: 'Cerrada' }, doc), null)
  assert.equal(aplicarOCRevisada(ot, { ...doc, reemplaza_id: null }), null)
})

test('OC y NV de la factura se anotan en la OT sin pisar lo escrito', () => {
  assert.deepEqual(ocNvDesdeFactura({ oc: '', nv: '' }, { oc: '4500123', nv: 'NV-77' }), { oc: '4500123', nv: 'NV-77' })
  assert.deepEqual(ocNvDesdeFactura({ oc: '4500123', nv: 'NV-1' }, { oc: '4500123', nv: 'NV-77' }), {})
  assert.deepEqual(ocNvDesdeFactura({ oc: '4500123', nv: '' }, { oc: 'OC 4500999', nv: '' }), { oc: '4500123 / OC 4500999' })
  assert.deepEqual(ocNvDesdeFactura({ oc: '—', nv: '—' }, { oc: '', nv: '' }), {})
  const ots = [{ id: 'a', numero: 'OT-900', estado: 'En ejecución', montoCotizado: 100000, ventas: [], oc: '', nv: '' }]
  const r = sincronizarVentasConOT(ots, { 'Santa Rosa': [{ id: 'f1', numero: '2201', ot: '900', oc: '4500321', nv: 'NV-5', neto: '50000', estado: 'Pendiente', fecha_emision: '2026-12-01' }] }, { hoy: '2026-12-17' })
  assert.equal(r.ots[0].oc, '4500321'); assert.equal(r.ots[0].nv, 'NV-5'); assert.equal(r.ots[0].ventas[0].oc, '4500321')
  assert.ok(r.cambios.some(c => c.accion === 'OC/NV anotadas'))
  const r2 = sincronizarVentasConOT(r.ots, { 'Santa Rosa': [{ id: 'f1', numero: '2201', ot: '900', oc: '4500321', nv: 'NV-5', neto: '50000', estado: 'Pendiente', fecha_emision: '2026-12-01' }] }, { hoy: '2026-12-17' })
  assert.equal(r2.ots, r.ots, 'segunda pasada no cambia nada')
})
