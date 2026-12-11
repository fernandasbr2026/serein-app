// Lectores de cartolas bancarias (2026-12-11), calibrados con archivos reales de
// Scotiabank (.xls), Santander (.xlsx), Itaú (.xls) y Banco de Chile (PDF).
// Lógica pura: reciben filas (Excel) o trozos de texto con posición (PDF) y
// devuelven { banco, movimientos: [{ fecha, glosa, nDoc, tipo, monto, saldo }], saldoInicial, saldoFinal, desde, hasta }.
import { detectarBanco, norm } from './conciliacion.js'

// «1.234.567», «1,234,567», «$ 5,000,000», «-2562», «1.234,50» → número entero (pesos).
export function parseNumero(v) {
  if (v == null) return 0
  if (typeof v === 'number') return Math.round(v)
  let s = String(v).replace(/[$\s]/g, '').replace(/^\((.*)\)$/, '-$1')
  if (!s || s === '-') return 0
  const neg = s.startsWith('-'); s = s.replace(/^-/, '')
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '')
  else if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.')
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.')
  else s = s.replace(/[^\d.]/g, '')
  const n = Math.round(parseFloat(s) || 0)
  return neg ? -n : n
}

// dd/mm/yyyy, dd-mm-yyyy, yyyymmdd, yyyy-mm-dd, dd/mm (con año aparte) → 'yyyy-mm-dd' o ''.
export function parseFecha(v, anio) {
  const s = String(v == null ? '' : v).trim()
  let m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/)
  if (m) return (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0')
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[0]
  m = s.match(/^(20\d{2})(\d{2})(\d{2})$/); if (m) return m[1] + '-' + m[2] + '-' + m[3]
  m = s.match(/^(\d{1,2})[\/.-](\d{1,2})$/); if (m && anio) return anio + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0')
  return ''
}
const anioDeTexto = t => { const m = String(t || '').match(/\b(20\d{2})\b/g); return m ? m[m.length - 1] : '' }

const CAB = {
  fecha: ['fecha'],
  glosa: ['descripcion', 'detalle', 'glosa', 'movimiento', 'concepto'],
  ndoc: ['n° doc', 'n doc', 'nro doc', 'documento', 'numero de', 'n° documento', 'operacion'],
  cargo: ['cargo', 'giro', 'debito', 'egreso', 'cheque'],
  abono: ['abono', 'deposito', 'credito', 'ingreso'],
  saldo: ['saldo'],
  monto: ['monto', 'importe'],
  tipo: ['cargo/abono', 'tipo'],
}
// Las filas de SheetJS pueden venir con huecos: se rellenan para poder recorrerlas.
const celdas = row => Array.from(row || [], c => norm(c).trim())
const ix = (hdr, claves, excluir = []) => { for (const k of claves) { const i = hdr.findIndex(h => h.includes(k) && !excluir.some(x => h.includes(x))); if (i >= 0) return i } return -1 }

// Busca la fila de cabecera (la primera con «fecha» y una columna de glosa) entre las primeras 60 filas.
export function encontrarCabecera(filas) {
  for (let i = 0; i < Math.min(filas.length, 60); i++) {
    const h = celdas(filas[i])
    if (h.some(c => c.includes('fecha')) && h.some(c => CAB.glosa.some(k => c.includes(k)))) {
      // Itaú parte la cabecera en dos filas («Depósitos» / «o abonos»): se pegan.
      const sig = celdas(filas[i + 1])
      const dosFilas = sig.length && !parseFecha(sig[h.findIndex(c => c.includes('fecha'))]) && sig.some(c => /abono|cargo|operacion/.test(c))
      const hdr = dosFilas ? h.map((c, j) => (c + ' ' + (sig[j] || '')).trim()) : h
      return { fila: i, hdr, salto: dosFilas ? 2 : 1 }
    }
  }
  return null
}

export function leerCartolaExcel(filas, nombreArchivo = '') {
  const cab = encontrarCabecera(filas)
  // Solo el encabezado (antes de la tabla): las glosas nombran otros bancos («Transf a Serein Itaú» en la cartola Santander).
  const texto = filas.slice(0, cab ? cab.fila : 40).map(r => (r || []).join(' ')).join('\n')
  if (!cab) return { banco: detectarBanco(nombreArchivo + ' ' + texto), movimientos: [], error: 'No encontré la fila de cabecera (Fecha / Descripción / Cargos / Abonos).' }
  const { hdr } = cab
  const tieneScotia = hdr.some(c => c === 'cargos') && hdr.some(c => c === 'abonos') && /desde|hasta|fecha consulta/.test(norm(texto))
  // Firmas de formato (van primero: el nombre del archivo Santander no dice «Santander» y el encabezado tampoco)
  let banco = hdr.some(c => c.includes('cargo/abono')) ? 'Santander' : hdr.some(c => c.includes('saldo diario')) ? 'Itaú' : ''
  if (!banco) banco = detectarBanco(nombreArchivo) || detectarBanco(texto) || (tieneScotia ? 'Scotiabank' : '')
  const ci = {
    fecha: ix(hdr, CAB.fecha), glosa: ix(hdr, CAB.glosa), ndoc: ix(hdr, CAB.ndoc, ['descripcion']),
    cargo: ix(hdr, CAB.cargo, ['cargo/abono']), abono: ix(hdr, CAB.abono), saldo: ix(hdr, CAB.saldo), monto: ix(hdr, CAB.monto), tipo: ix(hdr, CAB.tipo, ['tipo de', 'movimiento']),
  }
  // Periodo / año para fechas sin año (Itaú) y para informar
  const m = texto.match(/(\d{2}\/\d{2}\/\d{4})\s*[-–a]\s*(\d{2}\/\d{2}\/\d{4})/) || texto.match(/desde:?\s*(\d{2}\/\d{2}\/\d{4}).*?hasta:?\s*(\d{2}\/\d{2}\/\d{4})/i)
  const desde = m ? parseFecha(m[1]) : (() => { const d = texto.match(/Desde\s+(\d{8})/i); return d ? parseFecha(d[1]) : '' })()
  const hasta = m ? parseFecha(m[2]) : (() => { const d = texto.match(/Hasta\s+(\d{8})/i); return d ? parseFecha(d[1]) : '' })()
  const anio = (hasta || desde || '').slice(0, 4) || anioDeTexto(texto) || String(new Date().getFullYear())
  const out = []
  for (let r = cab.fila + cab.salto; r < filas.length; r++) {
    const row = filas[r]; if (!row) continue
    const fecha = parseFecha(row[ci.fecha], anio)
    // Santander agrega después del detalle un «Resumen comisiones» (repite la comisión) y «Saldos diarios»: ahí se corta.
    if (!fecha && out.length && /resumen|saldos diarios|^total/.test(norm(row.find(c => c != null && String(c).trim()) || ''))) break
    if (!fecha) continue
    const glosa = String(row[ci.glosa] ?? '').replace(/\s+/g, ' ').trim()
    if (!glosa) continue
    let tipo = '', monto = 0
    const cargo = ci.cargo >= 0 ? parseNumero(row[ci.cargo]) : 0
    const abono = ci.abono >= 0 ? parseNumero(row[ci.abono]) : 0
    if (cargo) { tipo = 'Cargo'; monto = Math.abs(cargo) }
    else if (abono) { tipo = 'Abono'; monto = Math.abs(abono) }
    else if (ci.monto >= 0) {
      const v = parseNumero(row[ci.monto]); monto = Math.abs(v)
      const t = ci.tipo >= 0 ? norm(row[ci.tipo]).trim() : ''
      tipo = t.startsWith('a') ? 'Abono' : t.startsWith('c') ? 'Cargo' : v < 0 ? 'Cargo' : 'Abono'
    }
    if (!monto) continue
    out.push({ fecha, glosa, nDoc: ci.ndoc >= 0 ? String(row[ci.ndoc] ?? '').trim() : '', tipo, monto, saldo: ci.saldo >= 0 ? parseNumero(row[ci.saldo]) : null })
  }
  // Saldos para cuadrar: Santander trae SALDO INICIAL / SALDO FINAL en una fila de títulos + fila de valores.
  let saldoInicial = null, saldoFinal = null
  for (let i = 0; i < Math.min(filas.length, 40); i++) {
    const h = celdas(filas[i]); const si = h.indexOf('saldo inicial'), sf = h.indexOf('saldo final')
    if (si >= 0 && sf >= 0 && filas[i + 1]) { saldoInicial = parseNumero(filas[i + 1][si]); saldoFinal = parseNumero(filas[i + 1][sf]); break }
  }
  const sa = texto.match(/Saldo anterior[^\n]*\n[^\n]*?(-?\$?\s?[\d.,]+)\s*$/im)
  if (saldoInicial == null && sa) saldoInicial = parseNumero(sa[1])
  // Sin saldos declarados, se deducen de la columna de saldo (Scotiabank): sirve para el cuadre.
  if (saldoFinal == null && out.length && out[out.length - 1].saldo != null) saldoFinal = out[out.length - 1].saldo
  if (saldoInicial == null && out.length && out[0].saldo != null) saldoInicial = out[0].saldo + (out[0].tipo === 'Cargo' ? out[0].monto : -out[0].monto)
  // Los tres bancos listan del más antiguo al más nuevo; el orden estable conserva el del archivo dentro del día.
  return { banco, movimientos: out, saldoInicial, saldoFinal, desde, hasta }
}

// PDF: `paginas` = [[{ x, y, str }]] (trozos de texto con posición, como los entrega pdf.js).
// Busca la cabecera con las columnas CARGOS / ABONOS / SALDO y asigna cada número por su posición x.
export function leerCartolaPDF(paginas, nombreArchivo = '') {
  const todoTexto = paginas.map(p => p.map(i => i.str).join(' ')).join('\n')
  // El banco se busca en el encabezado (antes de la tabla), no en las glosas: «TRASPASO A:Serein Scotiabank» es una glosa del Chile.
  const p1 = paginas[0] || []
  const yCab = (p1.find(i => /^fecha$|detalle de transaccion/i.test(norm(i.str))) || {}).y
  const cab = (yCab != null ? p1.filter(i => i.y > yCab) : p1.slice(0, 40)).map(i => i.str).join(' ')
  const firmaChile = /DETALLE DE TRANSACCION/i.test(todoTexto) && /MONTO CHEQUES/i.test(todoTexto)
  const banco = detectarBanco(nombreArchivo) || (firmaChile ? 'Banco de Chile' : '') || detectarBanco(cab) || detectarBanco(todoTexto)
  const out = []
  let saldoInicial = null, saldoFinal = null
  const pd = todoTexto.match(/DESDE[\s:]*(\d{2}\/\d{2}\/\d{4})/i), ph = todoTexto.match(/HASTA[\s:]*(\d{2}\/\d{2}\/\d{4})/i)
  const fechasCab = /DESDE/i.test(cab) ? (cab.match(/\d{2}\/\d{2}\/\d{4}/g) || []) : []
  const per = !pd && todoTexto.match(/(\d{2}\/\d{2}\/\d{4})\s*[-–a]\s*(\d{2}\/\d{2}\/\d{4})/)
  const desde = pd ? parseFecha(pd[1]) : per ? parseFecha(per[1]) : parseFecha(fechasCab[0] || ''), hasta = ph ? parseFecha(ph[1]) : per ? parseFecha(per[2]) : parseFecha(fechasCab[1] || '')
  const anio = (hasta || desde || '').slice(0, 4) || anioDeTexto(todoTexto) || String(new Date().getFullYear())
  let cols = null
  for (const items of paginas) {
    // columnas de la cabecera (se recalculan por página; si no hay, se usan las anteriores)
    // borde derecho de cada título de columna (los montos van alineados a la derecha)
    const der = i => i.x + (i.w || 0)
    const xDe = re => { const it = items.find(i => re.test(norm(i.str))); return it ? der(it) : null }
    const xC = xDe(/^monto cheques|^cargos|^giros|cargos$/), xA = xDe(/^monto depositos|^abonos|^depositos|abonos$/), xS = xDe(/^saldo$|^saldo diario/)
    if (xC != null && xA != null) cols = { xC, xA, xS: xS != null ? xS : xA + (xA - xC) }
    // renglones
    const filas = new Map()
    for (const it of items) { if (!it.str || !it.str.trim()) continue; const y = Math.round(it.y / 2) * 2; if (!filas.has(y)) filas.set(y, []); filas.get(y).push(it) }
    for (const y of [...filas.keys()].sort((a, b) => b - a)) {
      const ren = filas.get(y).sort((a, b) => a.x - b.x)
      const primero = ren[0].str.trim()
      const fecha = parseFecha(primero, anio)
      if (!fecha) continue
      const resto = ren.slice(1)
      const esNum = s => /^-?\$?\s?\d{1,3}(\.\d{3})+$|^-?\$?\s?\d{1,3}(,\d{3})+$|^-?\d{1,6}$/.test(s.trim())
      const nums = resto.filter(i => esNum(i.str)), textos = resto.filter(i => !esNum(i.str))
      const glosa = textos.map(i => i.str).join(' ').replace(/\s+/g, ' ').trim()
      if (/^SALDO INICIAL/i.test(glosa)) { saldoInicial = parseNumero((nums[nums.length - 1] || {}).str); continue }
      if (/^SALDO FINAL/i.test(glosa)) { saldoFinal = parseNumero((nums[nums.length - 1] || {}).str); continue }
      if (!glosa || !nums.length) continue
      let tipo = '', monto = 0, saldo = null
      if (cols) {
        for (const n of nums) {
          const v = Math.abs(parseNumero(n.str)), d = der(n)
          const dist = [['C', Math.abs(d - cols.xC)], ['A', Math.abs(d - cols.xA)], ['S', Math.abs(d - cols.xS)]].sort((p, q) => p[1] - q[1])[0][0]
          if (dist === 'S') saldo = parseNumero(n.str); else { tipo = dist === 'A' ? 'Abono' : 'Cargo'; monto = v }
        }
      } else {
        const vals = nums.map(n => parseNumero(n.str)); monto = Math.abs(vals[0]); saldo = vals.length > 1 ? vals[vals.length - 1] : null
        tipo = vals[0] < 0 || /^(pago|traspaso a|giro|cheque|comision|impuesto|interes)/i.test(glosa) ? 'Cargo' : 'Abono'
      }
      if (!monto) continue
      // sucursal al final de la glosa (Banco de Chile): INTERNET / CENTRAL / OF. PANAMERICAN
      let sucursal = ''; const sm = glosa.match(/\b(INTERNET|CENTRAL|LEASING|OF\.\s*[A-ZÑÁÉÍÓÚ.]+(?:\s+[A-ZÑÁÉÍÓÚ.]+)?)\s*$/); let g = glosa
      if (sm) { sucursal = sm[1].trim(); g = glosa.slice(0, sm.index).trim() || glosa }
      out.push({ fecha, glosa: g, sucursal, nDoc: '', tipo, monto, saldo })
    }
  }
  return { banco, movimientos: out, saldoInicial, saldoFinal, desde, hasta, conColumnas: !!cols }
}

// Cuadre: saldo inicial + abonos − cargos = saldo final.
export function cuadre(res) {
  if (!res || res.saldoInicial == null || res.saldoFinal == null) return null
  const cargos = res.movimientos.filter(m => m.tipo === 'Cargo').reduce((a, m) => a + m.monto, 0)
  const abonos = res.movimientos.filter(m => m.tipo === 'Abono').reduce((a, m) => a + m.monto, 0)
  const calc = res.saldoInicial + abonos - cargos
  return { cargos, abonos, calc, esperado: res.saldoFinal, ok: calc === res.saldoFinal }
}

// Movimientos que ya están guardados (misma fecha, banco, tipo, monto y glosa) para no duplicar al reimportar.
export const claveMov = m => [m.banco || '', String(m.fecha || '').slice(0, 10), m.tipo_movimiento || m.tipo, Math.round(Number(m.monto) || 0), norm(m.glosa).replace(/\s+/g, ' ').trim()].join('|')
export function quitarRepetidos(nuevos, existentes) {
  const vistos = new Map(); for (const e of existentes) vistos.set(claveMov(e), (vistos.get(claveMov(e)) || 0) + 1)
  const out = [], rep = []
  for (const n of nuevos) { const k = claveMov(n); if (vistos.get(k) > 0) { vistos.set(k, vistos.get(k) - 1); rep.push(n) } else out.push(n) }
  return { nuevos: out, repetidos: rep }
}
