// Prorrateo de compras entre varias OT / centros de costo (2026-12-11).
// Lógica pura, sin React: la usan el formulario de compra de Proyectos
// (maqueta 1, tabla) y la imputación del Libro de Compras (maqueta 2, chips).
//
// Modelo: una compra prorrateada se guarda como UNA fila por proyecto en
// p.compras, cada una con su parte en `monto` (así todos los cálculos que ya
// existen —consumo por CC, costo real, IVA— suman solo su parte) y con
// `prorrateo = { id, total, partes: [{ ot, cc, pct, monto }] }` para mostrar
// la etiqueta «prorrateada 50 % de 2.450.000 · 3 OT» y poder quitar las tres
// juntas. En libro_compras la misma lista va en la columna `reparto` (jsonb)
// y ot_id / cc_ot quedan con la primera parte, para no romper lo que ya
// filtra por ot_id.

export const redondear = n => Math.round(Number(n) || 0)
const r2 = n => Math.round((Number(n) || 0) * 100) / 100

// Reparte `total` en partes iguales (en pesos enteros; la última absorbe el resto).
export function repartirIguales(total, n) {
  if (!(n > 0)) return []
  const t = redondear(total), base = Math.floor(t / n)
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? t - base * (n - 1) : base))
}
// Reparte `total` proporcional a `pesos` (p. ej. m² de cada OT). Si algún peso
// falta o es 0, cae a partes iguales (igual que repartirPorM2 de las OC).
export function repartirProporcional(total, pesos) {
  const ps = (pesos || []).map(x => Number(x) || 0)
  if (!ps.length) return []
  if (ps.some(x => !(x > 0))) return repartirIguales(total, ps.length)
  const t = redondear(total), suma = ps.reduce((a, b) => a + b, 0)
  const partes = ps.map(x => Math.floor((t * x) / suma))
  partes[partes.length - 1] = t - partes.slice(0, -1).reduce((a, b) => a + b, 0)
  return partes
}
export const pctDe = (monto, total) => (total > 0 ? r2((Number(monto) || 0) * 100 / total) : 0)
export const montoDePct = (pct, total) => redondear((Number(pct) || 0) * (Number(total) || 0) / 100)

// Filas = [{ ot, cc, pct, monto }]. Al cambiar el % o el monto de una fila se
// recalcula su pareja; la ÚLTIMA fila se ajusta sola para cuadrar con el total
// (salvo que sea la que se está editando, entonces no se toca nada más).
export function aplicarCambio(filas, idx, campo, valor, total) {
  const t = redondear(total)
  const fs = filas.map(f => ({ ...f }))
  if (!fs[idx]) return fs
  if (campo === 'pct') { const p = r2(valor); fs[idx].pct = p; fs[idx].monto = montoDePct(p, t) }
  else if (campo === 'monto') { const m = redondear(valor); fs[idx].monto = m; fs[idx].pct = pctDe(m, t) }
  else fs[idx][campo] = valor
  return ajustarUltima(fs, t, idx)
}
export function ajustarUltima(filas, total, excepto = -1) {
  const fs = filas.map(f => ({ ...f }))
  const u = fs.length - 1
  if (u < 0 || u === excepto || !(total > 0)) return fs
  const resto = redondear(total) - fs.slice(0, u).reduce((a, f) => a + redondear(f.monto), 0)
  fs[u].monto = resto
  fs[u].pct = pctDe(resto, total)
  return fs
}
export function conMontos(filas, montos, total) {
  return filas.map((f, i) => ({ ...f, monto: montos[i] || 0, pct: pctDe(montos[i] || 0, total) }))
}
export const sumaMontos = filas => (filas || []).reduce((a, f) => a + redondear(f.monto), 0)
export const sumaPct = filas => r2((filas || []).reduce((a, f) => a + (Number(f.pct) || 0), 0))

// Devuelve '' si el reparto es válido o el motivo si no.
export function validarReparto(filas, total) {
  const t = redondear(total)
  if (!(t > 0)) return 'Falta el monto neto de la compra.'
  if (!filas || filas.length < 2) return 'Un prorrateo necesita al menos dos OT.'
  if (filas.some(f => !String(f.ot || '').trim())) return 'Hay una fila sin OT.'
  if (filas.some(f => !String(f.cc || '').trim())) return 'Hay una fila sin centro de costo.'
  const otCc = filas.map(f => String(f.ot).trim() + '|' + String(f.cc).trim())
  if (new Set(otCc).size !== otCc.length) return 'Hay dos filas con la misma OT y el mismo centro de costo: júntalas en una.'
  if (filas.some(f => !(redondear(f.monto) > 0))) return 'Todas las partes deben ser mayores que cero.'
  if (sumaMontos(filas) !== t) return 'La suma de las partes (' + sumaMontos(filas).toLocaleString('es-CL') + ') no coincide con el neto (' + t.toLocaleString('es-CL') + ').'
  return ''
}

export const nuevoIdProrrateo = () => 'pr' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

// Convierte las filas del editor en las compras a guardar, una por parte, con
// los datos comunes de la factura (proveedor, folio, fecha…). `base` NO trae
// monto ni cc. `abonado` de la base se reparte en la misma proporción.
export function partesACompras(filas, base, total, id = nuevoIdProrrateo()) {
  const t = redondear(total)
  const partes = filas.map(f => ({ ot: String(f.ot).trim(), cc: String(f.cc).trim(), pct: pctDe(f.monto, t), monto: redondear(f.monto) }))
  const abon = redondear(base.abonado)
  const abonos = abon > 0 ? repartirProporcional(abon, partes.map(p => p.monto)) : partes.map(() => 0)
  return partes.map((p, i) => ({ ...base, cc: p.cc, monto: p.monto, abonado: abonos[i], prorrateo: { id, total: t, partes } }))
}

// Etiqueta para la fila de compras: «prorrateada 50 % de 2.450.000 · 3 OT».
export function etiquetaProrrateo(c) {
  if (!c || !c.prorrateo) return ''
  const pr = c.prorrateo
  return 'prorrateada ' + (pctDe(c.monto, pr.total) || 0).toLocaleString('es-CL', { maximumFractionDigits: 1 }) + ' % de ' + redondear(pr.total).toLocaleString('es-CL') + ' · ' + (pr.partes || []).length + ' OT'
}
// Resumen corto del reparto: «1031 50 % · 1034 30 % · 959 20 %».
export const resumenReparto = partes => (partes || []).map(p => p.ot + ' ' + (Number(p.pct) || 0).toLocaleString('es-CL', { maximumFractionDigits: 1 }) + ' %').join(' · ')
// Detalle largo para el título (tooltip): una línea por parte.
export const detalleReparto = partes => (partes || []).map(p => 'OT ' + p.ot + ' · ' + p.cc + ' · ' + (Number(p.pct) || 0).toLocaleString('es-CL', { maximumFractionDigits: 1 }) + ' % · ' + redondear(p.monto).toLocaleString('es-CL')).join('\n')

// Parte que le toca a una OT dentro de un reparto (para la ficha de OT del libro).
export function parteDeOT(reparto, otNumero) {
  const n = String(otNumero || '').trim()
  return (reparto || []).filter(p => String(p.ot).trim() === n).reduce((a, p) => a + redondear(p.monto), 0)
}
