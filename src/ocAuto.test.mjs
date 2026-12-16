import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clavesOC, mismaOC, mismoCliente, facturasDeOC, marcaAutomatica, estadoOCdeFactura, otDeOC, ocsSinOT, areaParaCliente, siguienteNumeroOT, construirOT, proyectoPosible } from './ocAuto.js'

test('claves de OC: ceros a la izquierda, prefijos y varios números', () => {
  assert.deepEqual([...clavesOC('03660')], ['3660'])
  assert.deepEqual([...clavesOC('OC 3660 / 3661')], ['3660', '3661'])
  assert.deepEqual([...clavesOC('OC-2211')], ['2211'])
  assert.deepEqual([...clavesOC('4500221870')], ['4500221870'])
  assert.equal(clavesOC('OC').size, 0)
  assert.equal(clavesOC('—').size, 0)
  assert.ok(mismaOC('03660', '3660'))
  assert.ok(mismaOC('OC 03660 y 03661', '3661'))
  assert.ok(!mismaOC('03660', '3661'))
  assert.ok(!mismaOC('', ''))
})

test('mismo cliente por RUT o por nombre', () => {
  assert.ok(mismoCliente({ rut: '76.412.330-K' }, { rut: '76412330-k' }))
  assert.ok(!mismoCliente({ rut: '76.412.330-K', nombre: 'Metalium' }, { rut: '77.000.000-1', nombre: 'Metalium' }))
  assert.ok(mismoCliente({ nombre: 'KRONOS MINING ING Y REVESTIMIENTOS LTDA' }, { nombre: 'Kronos Mining Ing y Revestimientos' }))
  assert.ok(!mismoCliente({ nombre: 'Fluintek' }, { nombre: 'Metalium SPA' }))
})

const facturas = {
  'Santa Rosa': [
    { id: 'f1', numero: '1915', oc: '03660', fecha_emision: '2026-12-14', neto: 68306, estado: 'Pendiente' },
    { id: 'f2', numero: '1900', oc: '03672', fecha_emision: '2026-11-26', neto: 252400, estado: 'Pendiente' },
    { id: 'f3', numero: '1700', oc: '03500', fecha_emision: '2026-09-01', neto: 1000, estado: 'Anulada' },
  ],
  Istria: [{ id: 'f4', numero: '2001', oc: 'OC 3660', fecha_emision: '2026-12-10', neto: 50000, estado: 'Pendiente' }],
  Proyectos: [{ id: 'f5', numero: '1908', oc: 'OC-2211', fecha_emision: '2026-12-11', neto: 2150000, estado: 'Pendiente' }],
}
const ventas = [
  { id: 'v1', document_number: 1915, oc: '3660', emission_date: '2026-12-14' },
  { id: 'v2', document_number: 1850, oc: '3500', emission_date: '2026-10-20', document_type: '61' },
]

test('facturas de una OC en las tres áreas y el libro, sin repetir ni anuladas', () => {
  const fs = facturasDeOC({ numero_oc: '3660' }, facturas, ventas)
  assert.deepEqual(fs.map(f => f.folio + '@' + f.origen), ['2001@Istria', '1915@Santa Rosa'])
  assert.deepEqual(facturasDeOC({ numero_oc: 'OC 2211' }, facturas, ventas).map(f => f.folio), ['1908'])
  assert.deepEqual(facturasDeOC({ numero_oc: '03500' }, facturas, ventas), [])
  assert.deepEqual(facturasDeOC({ numero_oc: '' }, facturas, ventas), [])
})

test('marca automática: solo OC sin marcar y con factura; respeta lo quitado a mano', () => {
  const base = { tipo: 'oc', estado: 'confirmado', numero_oc: '03660' }
  const m = marcaAutomatica(base, facturas, ventas)
  assert.equal(m.facturada, true); assert.equal(m.factura_folio, '2001'); assert.equal(m.factura_auto, true)
  assert.equal(m.factura_origen, 'Istria (+1 más)')
  assert.equal(marcaAutomatica({ ...base, facturada: true }, facturas, ventas), null)
  assert.equal(marcaAutomatica({ ...base, factura_quitada: true }, facturas, ventas), null)
  assert.equal(marcaAutomatica({ ...base, numero_oc: '9999' }, facturas, ventas), null)
  assert.equal(marcaAutomatica({ ...base, estado: 'descartado' }, facturas, ventas), null)
})

test('estado de la OC de una factura según lo que llegó por correo', () => {
  const docs = [
    { id: 'a', tipo: 'oc', estado: 'confirmado', numero_oc: '3660', rut_cliente: '76.1-1', cliente: 'Kronos' },
    { id: 'b', tipo: 'oc', estado: 'confirmado', numero_oc: '03500', rut_cliente: '76.1-1', cliente: 'Kronos' },
    { id: 'c', tipo: 'oc', estado: 'confirmado', numero_oc: '3500', rut_cliente: '77.2-2', cliente: 'Otro' },
    { id: 'd', tipo: 'oc', estado: 'descartado', numero_oc: '3672' },
  ]
  assert.equal(estadoOCdeFactura({ oc: '03660' }, docs).estado, 'cruzada')
  assert.equal(estadoOCdeFactura({ oc: '3500' }, docs).estado, 'revisar')
  assert.equal(estadoOCdeFactura({ oc: '3672' }, docs).estado, 'sin_oc')
  assert.equal(estadoOCdeFactura({ oc: '' }, docs).estado, 'sin_numero')
})

const ots = [
  { id: 'o1', numero: 'OT-2026-110', area: 'Istria', cliente: 'METALIUM SPA', rutCliente: '76.412.330-K', oc: '4500221800', fecha: '2026-11-01' },
  { id: 'o2', numero: 'OT-2026-112', area: 'Santa Rosa', cliente: 'KRONOS MINING', oc: 'OC 03660', fecha: '2026-12-01' },
  { id: 'o3', numero: 'OT-981', area: 'Santa Rosa', cliente: 'FLUINTEK', oc: '7781', fecha: '2026-12-02', eliminada: true },
]
const proyectos = [{ id: 'p1', ot: '673', cliente: 'C.C. JENSEN', oc: 'OC-2211' }]

test('OC → OT o proyecto que ya la tiene', () => {
  assert.equal(otDeOC({ numero_oc: '3660' }, ots, proyectos).numero, 'OT-2026-112')
  assert.equal(otDeOC({ numero_oc: '2211' }, ots, proyectos).tipo, 'proyecto')
  assert.equal(otDeOC({ numero_oc: '7781' }, ots, proyectos), null, 'una OT eliminada no cuenta')
  assert.equal(otDeOC({ numero_oc: '' }, ots, proyectos), null)
})

test('OC a las que les falta OT', () => {
  const docs = [
    { id: '1', tipo: 'oc', estado: 'confirmado', numero_oc: '4500221870', moneda: 'CLP' },
    { id: '2', tipo: 'oc', estado: 'confirmado', numero_oc: '3660' },
    { id: '3', tipo: 'oc', estado: 'por_revisar', numero_oc: '5555' },
    { id: '4', tipo: 'oc', estado: 'confirmado', numero_oc: '5556', ot_omitir: true },
    { id: '5', tipo: 'oc', estado: 'confirmado', numero_oc: '5557', ot_numero: 'OT-2026-120' },
    { id: '6', tipo: 'oc', estado: 'confirmado', numero_oc: '5558', ot_numero: 'pendiente:' + (Date.now() - 60000) },
    { id: '7', tipo: 'oc', estado: 'confirmado', numero_oc: '5559', ot_numero: 'pendiente:' + (Date.now() - 11 * 60000) },
    { id: '8', tipo: 'oc', estado: 'confirmado', numero_oc: '5560', moneda: 'USD' },
    { id: '9', tipo: 'cotizacion', estado: 'confirmado', numero_oc: '5561' },
    { id: '10', tipo: 'oc', estado: 'confirmado', numero_oc: '' },
  ]
  assert.deepEqual(ocsSinOT(docs, ots, proyectos).map(d => d.id), ['1', '7'])
})

test('área, número y OT construida', () => {
  const doc = { id: 'd1', tipo: 'oc', estado: 'confirmado', numero_oc: '4500221870', cliente: 'Metalium SpA', rut_cliente: '76412330-K', neto: 6420000, total: 7639800, detalle: 'Granallado 42 piezas', nv: '', ref_cotizacion: 'COT 981', fecha_documento: '2026-12-11', buzon: 'comercial@sereinspa.com' }
  assert.equal(areaParaCliente(doc, ots), 'Istria')
  assert.equal(areaParaCliente({ cliente: 'Nadie' }, ots), 'Santa Rosa')
  assert.equal(siguienteNumeroOT(ots, 2026), 'OT-2026-113')
  assert.equal(siguienteNumeroOT([], 2026), 'OT-2026-101')
  const ot = construirOT(doc, 'OT-2026-113', 'Istria', new Date('2026-12-16T03:00:00Z'))
  assert.equal(ot.numero, 'OT-2026-113'); assert.equal(ot.area, 'Istria'); assert.equal(ot.oc, '4500221870')
  assert.equal(ot.cotizacion, 'COT 981'); assert.equal(ot.montoCotizado, 6420000); assert.equal(ot.estado, 'Cotizada')
  assert.equal(ot.porRevisar, true); assert.equal(ot.origenOC.docId, 'd1'); assert.equal(ot.esquema, 'Granallado 42 piezas')
  assert.equal(proyectoPosible({ cliente: 'C.C. Jensen' }, proyectos).id, 'p1')
  assert.equal(proyectoPosible(doc, proyectos), null)
})
