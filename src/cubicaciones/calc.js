// Módulo Cubicaciones · lógica de cálculo (funciones puras).
// Una cubicación tiene marcas; cada marca tiene dos bloques (exterior e
// interior); cada bloque tiene líneas; cada línea tiene casillas que se
// multiplican entre sí y un «× veces». En cualquier casilla se puede escribir
// «pi» (vale Math.PI) o una expresión simple con coma decimal.
export const MIN_CASILLAS = 4
export const MIN_LINEAS = 4

// Lee una casilla: '2,45' → 2.45 · 'pi' → π · '2pi' / '2*pi' / 'pi/2' → se entiende · vacío → null (no participa).
export function valorCasilla(txt) {
  const s = String(txt ?? '').trim().toLowerCase().replace(/\s+/g, '').replace(/π/g, 'pi')
  if (!s) return null
  if (s === 'pi') return Math.PI
  // Expresión acotada: números con coma o punto, pi, * / + - y paréntesis. Nada más.
  if (!/^[0-9.,pi*\/+\-()]+$/.test(s)) return NaN
  const expr = s.replace(/(\d)(?=pi)/g, '$1*').replace(/pi(?=\d|\()/g, 'pi*').replace(/pi/g, String(Math.PI)).replace(/,/g, '.')
  try {
    // eslint-disable-next-line no-new-func
    const v = Function('"use strict"; return (' + expr + ')')()
    return Number.isFinite(v) ? v : NaN
  } catch (e) { return NaN }
}

// Producto de las casillas con valor × veces. Casillas vacías no cuentan; una casilla inválida invalida la línea (NaN).
export function totalLinea(linea) {
  const vals = (linea.casillas || []).map(valorCasilla).filter(v => v !== null)
  if (!vals.length) return 0
  if (vals.some(v => Number.isNaN(v))) return NaN
  const veces = valorCasilla(linea.veces ?? 1)
  const f = veces === null ? 1 : veces
  if (Number.isNaN(f)) return NaN
  return vals.reduce((a, b) => a * b, 1) * f
}
export const totalBloque = lineas => (lineas || []).reduce((a, l) => { const t = totalLinea(l); return Number.isNaN(t) || Number.isNaN(a) ? NaN : a + t }, 0)

// Totales de una marca: por pieza y por cantidad, ext e int por separado.
export function totalesMarca(marca) {
  const piezas = Math.max(0, Number(String(marca.cantidad ?? 1).replace(',', '.')) || 0)
  const ext = totalBloque(marca.ext), int = totalBloque(marca.int)
  const s = x => (Number.isNaN(x) ? NaN : x)
  return { piezas, extPieza: s(ext), intPieza: s(int), extTotal: s(ext * piezas), intTotal: s(int * piezas), totalPieza: s(ext + int), total: s((ext + int) * piezas) }
}
export function totalesCubicacion(marcas) {
  const t = { piezas: 0, ext: 0, int: 0, total: 0, marcas: (marcas || []).length }
  for (const m of marcas || []) { const r = totalesMarca(m); if ([r.extTotal, r.intTotal].some(Number.isNaN)) continue; t.piezas += r.piezas; t.ext += r.extTotal; t.int += r.intTotal; t.total += r.total }
  return t
}

export const lineaVacia = () => ({ casillas: Array.from({ length: MIN_CASILLAS }, () => ''), veces: '1' })
export const bloqueVacio = () => Array.from({ length: MIN_LINEAS }, lineaVacia)
export const marcaVacia = nombre => ({ nombre: nombre || '', cantidad: '1', ext: bloqueVacio(), int: bloqueVacio(), fotos: [], nota: '' })

export const fmt = (n, d = 2) => (Number.isNaN(n) ? '¿?' : Number(n || 0).toLocaleString('es-CL', { minimumFractionDigits: d, maximumFractionDigits: d }))
export const fmtM2 = n => fmt(n) + ' m²'
