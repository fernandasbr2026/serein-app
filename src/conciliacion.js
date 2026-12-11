// Conciliación bancaria (2026-12-11): cruza cada movimiento de la cartola con
// facturas de compra (cargos) o de venta (abonos). Lógica pura, sin React.
//
// Documento normalizado: { id, tipo: 'compra'|'venta', folio, rut, nombre, fecha, total, abonado, estado, factoring }
// Movimiento: { id, banco, cuenta, fecha, glosa, descripcion, tipo_movimiento: 'Cargo'|'Abono', monto, conciliacion }
// conciliacion = { tipo: 'facturas'|'traspaso'|'sin_documento', docs: [{ tipo, id, folio, rut, monto }], par_id, modo, fecha, por }

export const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
export const rutN = s => String(s || '').replace(/[^0-9kK]/g, '').toUpperCase().replace(/^0+/, '')
const red = n => Math.round(Number(n) || 0)
export const saldoDoc = d => Math.max(0, red(d.total) - red(d.abonado))

// RUT escrito dentro de una glosa: 76.555.111-2, 76555111-2, 765551112.
export function rutEnGlosa(glosa) {
  const m = String(glosa || '').match(/\b(\d{1,2}\.?\d{3}\.?\d{3})-?([\dkK])\b/)
  return m ? rutN(m[1] + m[2]) : ''
}

const PALABRAS_VACIAS = new Set(['spa', 'sa', 's.a', 'ltda', 'limitada', 'eirl', 'e.i.r.l', 'cia', 'compania', 'de', 'del', 'la', 'el', 'los', 'las', 'y', 'e', 'chile', 'pago', 'pagos', 'transferencia', 'transf', 'a', 'proveedor', 'abono', 'deposito', 'internet', 'otros', 'bancos', 'banco', 'en', 'linea', 'cta', 'cte', 'tef'])
export const tokens = s => norm(s).replace(/[^a-z0-9ñ ]+/g, ' ').split(' ').filter(t => t.length >= 3 && !PALABRAS_VACIAS.has(t) && !/^\d+$/.test(t))

// Cuántas palabras significativas del nombre del documento aparecen en la glosa.
export function afinidadNombre(glosa, nombre) {
  const g = new Set(tokens(glosa)), n = tokens(nombre)
  if (!n.length || !g.size) return 0
  const hits = n.filter(t => g.has(t) || [...g].some(x => x.length >= 5 && (x.startsWith(t) || t.startsWith(x)))).length
  return hits / n.length
}

export const diasEntre = (a, b) => Math.abs((new Date(String(a).slice(0, 10)) - new Date(String(b).slice(0, 10))) / 864e5)

// Combinaciones de hasta `max` documentos cuyo saldo suma exactamente `objetivo`.
export function combinacionQueSuma(docs, objetivo, max = 4) {
  const ds = docs.filter(d => saldoDoc(d) > 0 && saldoDoc(d) <= objetivo).slice(0, 25)
  const exacto = ds.find(d => saldoDoc(d) === objetivo)
  if (exacto) return [exacto]
  let mejor = null
  const rec = (i, suma, elegidos) => {
    if (mejor) return
    if (suma === objetivo && elegidos.length >= 2) { mejor = elegidos.slice(); return }
    if (suma >= objetivo || elegidos.length >= max) return
    for (let j = i; j < ds.length; j++) { elegidos.push(ds[j]); rec(j + 1, suma + saldoDoc(ds[j]), elegidos); elegidos.pop(); if (mejor) return }
  }
  rec(0, 0, [])
  return mejor || []
}

// Propone facturas para un movimiento. Devuelve { docs, exacta, motivo, candidatas }.
//  - Cargo → facturas de compra (tipo 'compra'); Abono → de venta (tipo 'venta').
//  - Primero por RUT en la glosa, luego por nombre; filtra pendientes con saldo; fecha a ±60 días.
export function sugerir(mov, documentos, opciones = {}) {
  const dias = opciones.dias || 60
  const tipo = mov.tipo_movimiento === 'Abono' ? 'venta' : 'compra'
  const monto = red(mov.monto)
  const glosa = (mov.descripcion || '') + ' ' + (mov.glosa || '')
  const rut = rutEnGlosa(glosa)
  const esFactoring = tipo === 'venta' && /factoring|security|tanner|incofin|eurocapital|progreso|finameris|bci factoring/.test(norm(glosa))
  const base = documentos.filter(d => d.tipo === tipo && !/anulad/i.test(d.estado || '') && saldoDoc(d) > 0 && (!d.fecha || !mov.fecha || diasEntre(d.fecha, mov.fecha) <= dias))
  let candidatas = []
  let motivo = ''
  if (rut) { candidatas = base.filter(d => rutN(d.rut) === rut); if (candidatas.length) motivo = 'RUT' }
  if (!candidatas.length) {
    const conAf = base.map(d => ({ d, af: afinidadNombre(glosa, d.nombre) })).filter(x => x.af >= 0.5).sort((a, b) => b.af - a.af)
    candidatas = conAf.map(x => x.d); if (candidatas.length) motivo = 'nombre'
  }
  if (!candidatas.length && esFactoring) { candidatas = base.filter(d => d.factoring || /factor/i.test(d.estado || '')); if (candidatas.length) motivo = 'factoring' }
  if (!candidatas.length) {
    // último recurso: una sola factura pendiente con el monto exacto, en cualquier contraparte
    const mismas = base.filter(d => saldoDoc(d) === monto)
    if (mismas.length === 1) { candidatas = mismas; motivo = 'monto exacto' }
  }
  if (!candidatas.length) return { docs: [], exacta: false, motivo: '', candidatas: [] }
  const porFecha = [...candidatas].sort((a, b) => diasEntre(a.fecha, mov.fecha) - diasEntre(b.fecha, mov.fecha))
  const combo = combinacionQueSuma(porFecha, monto)
  if (combo.length) return { docs: combo, exacta: true, motivo: motivo + ' + monto', candidatas: porFecha }
  if (esFactoring || motivo === 'factoring') {
    // el factoring abona menos que la factura (descuenta su costo): toma las que caben
    const elegidas = []; let suma = 0
    for (const d of porFecha) { if (suma + saldoDoc(d) <= monto * 1.08) { elegidas.push(d); suma += saldoDoc(d) } }
    if (elegidas.length) return { docs: elegidas, exacta: false, motivo: 'factoring · abona menos que la factura', candidatas: porFecha }
  }
  return { docs: porFecha.slice(0, 1), exacta: false, motivo: motivo + ' · el monto no coincide', candidatas: porFecha }
}

// Traspaso entre cuentas propias: glosa de traspaso y un movimiento contrario del mismo monto en otra cuenta, a ±3 días.
export function esGlosaTraspaso(glosa) { return /traspaso|transferencia entre|entre cuentas|cta propia|cuenta propia|serein/.test(norm(glosa)) }
export function parTraspaso(mov, movimientos) {
  if (!esGlosaTraspaso(mov.glosa + ' ' + (mov.descripcion || ''))) return null
  const contrario = mov.tipo_movimiento === 'Cargo' ? 'Abono' : 'Cargo'
  return movimientos.find(m => m.id !== mov.id && m.tipo_movimiento === contrario && red(m.monto) === red(mov.monto) && (m.banco !== mov.banco || (m.cuenta || '') !== (mov.cuenta || '')) && diasEntre(m.fecha, mov.fecha) <= 3 && !(m.conciliacion && m.conciliacion.tipo === 'traspaso' && m.conciliacion.par_id !== mov.id)) || null
}

// Reparte el monto del banco entre los documentos elegidos.
//  modo 'completa': cada documento recibe su saldo completo (la diferencia con el banco se informa).
//  modo 'repartir': llena en orden hasta agotar el monto del banco (el último queda parcial).
export function repartirPago(montoBanco, docs, modo = 'completa') {
  const t = red(montoBanco)
  if (modo === 'completa') return docs.map(d => ({ id: d.id, monto: saldoDoc(d) }))
  let resto = t
  return docs.map(d => { const m = Math.min(saldoDoc(d), Math.max(0, resto)); resto -= m; return { id: d.id, monto: m } })
}
export const sumaAbonos = abonos => (abonos || []).reduce((a, x) => a + red(x.monto), 0)

// Estado del movimiento para la lista y los contadores.
export function estadoMovimiento(mov, sug) {
  if (mov.conciliacion && mov.conciliacion.tipo) return mov.conciliacion.tipo === 'facturas' ? 'conciliado' : mov.conciliacion.tipo
  if (sug && sug.docs.length) return sug.exacta ? 'sugerido' : 'parcial'
  return 'sin_calce'
}
export function resumen(movs, sugDe) {
  const r = { total: 0, conciliados: 0, sugeridos: 0, sin_calce: 0 }
  for (const m of movs) { r.total++; const e = estadoMovimiento(m, sugDe(m)); if (e === 'conciliado' || e === 'traspaso' || e === 'sin_documento') r.conciliados++; else if (e === 'sugerido' || e === 'parcial') r.sugeridos++; else r.sin_calce++ }
  return r
}

// Detecta el banco por el texto de la cartola, el nombre del archivo o la cabecera.
export function detectarBanco(texto) {
  const t = norm(texto)
  if (/santander/.test(t)) return 'Santander'
  if (/(^|[^a-z])bci([^a-z]|$)|credito e inversiones/.test(t)) return 'BCI'
  if (/bancoestado|banco estado|banco del estado/.test(t)) return 'BancoEstado'
  if (/scotiabank/.test(t)) return 'Scotiabank'
  if (/itau|itaú/.test(t)) return 'Itaú'
  if (/security/.test(t)) return 'Security'
  if (/banco de chile|bancochile|banchile|edwards/.test(t)) return 'Banco de Chile'
  return ''
}

// Lector genérico de texto de cartola (PDF de cualquier banco): líneas con fecha y montos.
// Devuelve movimientos con tipo estimado; la persona confirma en la previa.
export function parseCartolaGenerica(texto, anio) {
  const out = []
  const lineas = String(texto || '').split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
  for (const l of lineas) {
    const f = l.match(/^(\d{2})[\/-](\d{2})(?:[\/-](\d{2,4}))?\s+(.*)$/)
    if (!f) continue
    const yy = f[3] ? (f[3].length === 2 ? '20' + f[3] : f[3]) : String(anio || new Date().getFullYear())
    const fecha = yy + '-' + f[2] + '-' + f[1]
    let resto = f[4]
    const nums = []
    for (let k = 0; k < 3; k++) { const mm = resto.match(/(-?\$?\s?\d{1,3}(?:\.\d{3})+|-?\$?\s?\d+)(?:,\d+)?\s*$/); if (!mm) break; nums.unshift(mm[1]); resto = resto.slice(0, mm.index).trim() }
    if (!nums.length) continue
    const glosa = resto.replace(/\s{2,}/g, ' ').trim()
    if (!glosa || /saldo (inicial|final|anterior)/i.test(glosa)) continue
    const vals = nums.map(n => parseInt(String(n).replace(/[^\d-]/g, ''), 10) || 0)
    // con 2 o 3 números: [cargo?, abono?, saldo]; con 1: monto. Negativo = cargo.
    let monto = 0, tipo = 'Cargo'
    if (vals.length === 1) { monto = Math.abs(vals[0]); tipo = vals[0] < 0 ? 'Cargo' : (/abono|deposito|transferencia de|traspaso de|devoluc/.test(norm(glosa)) ? 'Abono' : 'Cargo') }
    else { const sinSaldo = vals.slice(0, -1).filter(v => v !== 0); monto = Math.abs(sinSaldo[0] || vals[0]); const idx = vals.findIndex(v => v !== 0); tipo = vals.length === 3 ? (idx === 0 ? 'Cargo' : 'Abono') : (vals[0] < 0 ? 'Cargo' : (/abono|deposito|transferencia de|traspaso de|devoluc/.test(norm(glosa)) ? 'Abono' : 'Cargo')) }
    if (monto > 0) out.push({ fecha, glosa, tipo, monto })
  }
  return { movimientos: out, saldoInicial: null, saldoFinal: null }
}
