// ============================================================
// Notas de crédito (2026-12-22)
// ============================================================
// Fernanda: «se sube la factura 1623 por 2 millones y luego la NC 123 por 2 millones
// que la anula, pero el sistema lee la 123 como ingreso igual». Pasaba por tres lados:
//  1) Los libros solo reconocían como nota de crédito el tipo «61» escrito exacto. Defontana,
//     el SII en texto y la carga manual traen «(61) Nota de Credito Compras Electrónica»,
//     «Nota de Crédito Electrónica», «NC»… y todas esas se sumaban como venta o compra.
//  2) En Facturas (las fichas por área) no existía la nota de crédito: el formulario rechaza
//     montos negativos, así que la NC se cargaba como una factura positiva más.
//  3) Donde la NC sí estaba ligada a su factura (ncAplicadas), algunos totales la contaban
//     dos veces (una vez como rebaja de la factura y otra como ficha negativa) o ninguna.
// Acá queda UN solo criterio para todos los módulos.
import { num } from './numeros.js'
import { codigoTipo } from './revisionContable.js'

// ---------- Filas de los libros (libro_ventas / libro_compras) ----------
// Reconoce el 61 en cualquier forma: '61', '(61) Nota de Credito…', 'Nota de crédito', 'NC'.
export const esNotaCreditoLibro = r => codigoTipo(r && r.document_type) === '61'
export const signoLibro = r => (esNotaCreditoLibro(r) ? -1 : 1)

// ---------- Fichas de Facturas por área (serein_facturas) ----------
// Una ficha es nota de crédito si se marcó como tal (tipoDoc 61 / notaCredito) o si viene
// con el neto o el monto en negativo (así llegaban desde el Libro de Ventas).
export const esFichaNC = x => !!x && (String(x.tipoDoc || '') === '61' || x.notaCredito === true || num(x.neto) < 0 || num(x.monto) < 0)

// Folios de NC que ya están ligados a alguna factura de la lista (en su ncAplicadas): esa NC
// ya rebaja a su factura, así que su ficha propia no debe volver a restar en los totales.
export function foliosNCAplicados(lista) {
  const s = new Set()
  ;(lista || []).forEach(x => (x && x.ncAplicadas || []).forEach(n => { const f = String(n.folio || '').trim(); if (f) s.add(f) }))
  return s
}
const folioDe = x => String((x && x.numero) || '').trim()

// Neto de venta que aporta cada ficha a los totales (venta del área, por cliente, por mes…):
//  - factura anulada: 0
//  - factura con NC ligadas: su neto menos el neto de esas NC
//  - NC ligada a una factura de la lista: 0 (ya está descontada arriba)
//  - NC suelta (su factura no está cargada): su neto en negativo
export function netoVentaDe(x, aplicados) {
  if (!x) return 0
  if (esFichaNC(x)) return aplicados && aplicados.has(folioDe(x)) ? 0 : -Math.abs(Math.round(num(x.neto)))
  if (x.estado === 'Anulada') return 0
  return Math.round(num(x.neto)) - (x.ncAplicadas || []).reduce((a, n) => a + Math.round(num(n.neto)), 0)
}
// Igual que netoVentaDe, pero en bruto (con IVA). `montoDe` es la función que calcula el bruto de
// una ficha (montoFacturaDe en FacturasModule): se pasa para no duplicarla acá.
export function brutoVentaDe(x, aplicados, montoDe) {
  if (!x) return 0
  const bruto = Math.round(num(montoDe ? montoDe(x) : x.monto))
  if (esFichaNC(x)) return aplicados && aplicados.has(folioDe(x)) ? 0 : -Math.abs(bruto)
  if (x.estado === 'Anulada') return 0
  return bruto - (x.ncAplicadas || []).reduce((a, n) => a + Math.round(num(n.bruto != null ? n.bruto : n.monto)), 0)
}
// Suma del neto de venta de una lista de fichas, ya con las NC bien contadas.
export const netoVentaLista = lista => { const ap = foliosNCAplicados(lista); return (lista || []).reduce((a, x) => a + netoVentaDe(x, ap), 0) }

// ¿Esta factura se considera cobrada? (Pagado, Factoring o pagada por factoring). Una NC nunca
// se «cobra»: su efecto ya está en la factura que rebaja.
export const esFacturaCobrada = x => !!x && !esFichaNC(x) && (x.estado === 'Pagado' || x.estado === 'Factoring' || /factor/i.test(x.medioPago || ''))

// Al registrar una NC contra una factura de la misma lista, la factura guarda la rebaja en
// ncAplicadas (mismo formato que usa el Libro de Ventas: folio, neto, bruto).
export function aplicarNCEnLista(lista, nc) {
  const folioNC = folioDe(nc)
  const objetivo = String(nc.anulaFolio || '').trim()
  const entrada = { folio: folioNC, neto: Math.abs(Math.round(num(nc.neto))), bruto: Math.abs(Math.round(num(nc.monto))), origen: 'manual' }
  return (lista || []).map(x => {
    if (!x || esFichaNC(x)) return x
    const sinEsta = (x.ncAplicadas || []).filter(n => String(n.folio || '').trim() !== folioNC)
    const esObjetivo = objetivo && folioDe(x) === objetivo
    if (!esObjetivo && sinEsta.length === (x.ncAplicadas || []).length) return x
    return { ...x, ncAplicadas: esObjetivo ? [...sinEsta, entrada] : sinEsta }
  })
}
