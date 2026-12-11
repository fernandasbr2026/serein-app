// Módulo Avance de Obra · importación de avance por archivo (R12).
// Funciones puras: leen el CSV del listado de taller (transcrito desde la foto
// de los formatos F01–F04), validan cada fila con las mismas reglas que el
// parte manual (aplicarParte de calc.js, acumulando dentro del mismo archivo)
// y detectan duplicados contra lo ya cargado. Nada de red aquí: la pantalla
// (PanelCarga) muestra la vista previa y recién al confirmar inserta.
import { aplicarParte, hoyISO } from './calc.js'

export const COLUMNAS = ['ot', 'n_parte', 'fecha', 'proceso', 'cantidad', 'unidad', 'zona', 'eje', 'marca', 'responsable', 'formato', 'observacion', 'foto']
const OBLIGATORIAS = ['ot', 'n_parte', 'fecha', 'proceso', 'cantidad', 'unidad', 'responsable']
export const PROCESOS_VALIDOS = ['ING', 'PER', 'SUM', 'COR', 'ARM', 'SOL', 'PIN', 'MON', 'INT', 'TER']

// CSV con separador «;», UTF-8 (con o sin BOM), comillas opcionales, decimales con coma.
export function leerCSV(texto) {
  const t = String(texto || '').replace(/^﻿/, '')
  const filas = []
  let fila = [], campo = '', enComillas = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (enComillas) {
      if (c === '"') { if (t[i + 1] === '"') { campo += '"'; i++ } else enComillas = false } else campo += c
    } else if (c === '"') enComillas = true
    else if (c === ';') { fila.push(campo); campo = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; fila.push(campo); filas.push(fila); fila = []; campo = '' }
    else campo += c
  }
  if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila) }
  const limpias = filas.filter(f => f.some(x => String(x).trim() !== ''))
  if (!limpias.length) return { columnas: [], filas: [] }
  const columnas = limpias[0].map(c => String(c).trim().toLowerCase())
  return { columnas, filas: limpias.slice(1).map((f, i) => ({ n: i + 2, ...Object.fromEntries(columnas.map((c, j) => [c, String(f[j] ?? '').trim()])) })) }
}

export const numCL = v => { const s = String(v ?? '').trim().replace(/\s/g, ''); if (!s) return NaN; const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s); return n }
const fechaOk = f => /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(Date.parse(f + 'T00:00:00Z'))
const norm = v => String(v ?? '').trim().toUpperCase()

// Valida el archivo completo. `procesos` son las filas de la base (snake_case),
// `partes` los ya cargados (para «ya existe»). Devuelve filas con estado
// 'ok' | 'rechazada' | 'existe' y su motivo. Las válidas se validan en orden,
// acumulando el avance dentro del archivo, igual que si se cargaran una a una.
export function validarImportacion({ columnas, filas }, { codigoOT, procesos, partes = [], hoy = hoyISO() }) {
  const faltan = OBLIGATORIAS.filter(c => !columnas.includes(c))
  if (faltan.length) return { error: 'Al archivo le faltan las columnas obligatorias: ' + faltan.join(', ') + '. Descarga la plantilla para ver el formato.', filas: [] }
  const ps = (procesos || []).map(p => ({ id: p.id, codigo: p.codigo, nombre: p.nombre, unidad: p.unidad, avance: Number(p.avance) || 0, cantidadTotal: Number(p.cantidad_total) || 0.000001, predecesor: p.predecesor }))
  const existentes = new Set((partes || []).filter(p => p.n_parte).map(p => claveDup(codigoOT, p.n_parte, (procesos || []).find(x => x.id === p.proceso_id)?.codigo)))
  const enArchivo = new Set()
  const out = []
  for (const f of filas) {
    const r = { n: f.n, datos: f, estado: 'ok', motivo: '' }
    const rechazar = m => { r.estado = 'rechazada'; r.motivo = m; out.push(r) }
    const vacias = OBLIGATORIAS.filter(c => !String(f[c] || '').trim())
    if (vacias.length) { rechazar('Falta ' + vacias.join(', ')); continue }
    if (norm(f.ot) !== norm(codigoOT)) { rechazar('La OT del archivo (' + f.ot + ') no es la OT abierta (' + codigoOT + ')'); continue }
    const cod = norm(f.proceso)
    if (!PROCESOS_VALIDOS.includes(cod)) { rechazar('Proceso desconocido: ' + f.proceso + ' (usa ' + PROCESOS_VALIDOS.join(' ') + ')'); continue }
    const p = ps.find(x => x.codigo === cod)
    if (!p) { rechazar('La OT no tiene el proceso ' + cod); continue }
    if (!fechaOk(f.fecha)) { rechazar('Fecha inválida: ' + f.fecha + ' (usa AAAA-MM-DD)'); continue }
    if (f.fecha > hoy) { rechazar('Fecha futura: ' + f.fecha); continue }
    const cant = numCL(f.cantidad)
    if (!(cant > 0)) { rechazar('Cantidad inválida: ' + f.cantidad + ' (debe ser un número mayor que cero)'); continue }
    if (p.unidad && f.unidad && norm(f.unidad) !== norm(p.unidad)) { rechazar('La unidad (' + f.unidad + ') no es la del proceso ' + cod + ' (' + p.unidad + ')'); continue }
    if (f.formato && !/^F0?[1-4]$/i.test(f.formato)) { rechazar('Formato inválido: ' + f.formato + ' (F01 a F04)'); continue }
    const clave = claveDup(codigoOT, f.n_parte, cod)
    if (existentes.has(clave)) { r.estado = 'existe'; r.motivo = 'Ya existe un parte N° ' + f.n_parte + ' de ' + cod + ' en esta OT'; out.push(r); continue }
    if (enArchivo.has(clave)) { rechazar('Repetida dentro del archivo (N° ' + f.n_parte + ' · ' + cod + ')'); continue }
    try { p.avance = aplicarParte(ps, cod, cant) } catch (e) { rechazar(e.message + ' (' + cod + ')'); continue }
    enArchivo.add(clave)
    r.parte = { proceso_id: p.id, proceso: cod, fecha: f.fecha, cantidad: cant, unidad: f.unidad || p.unidad || null, zona: f.zona || null, eje: f.eje || null, marca: f.marca || null, responsable: f.responsable, n_parte: f.n_parte, formato: f.formato ? 'F' + String(f.formato).replace(/\D/g, '').padStart(2, '0') : null, detalle: f.observacion || null, foto: f.foto || null }
    out.push(r)
  }
  return { error: '', filas: out, ok: out.filter(x => x.estado === 'ok').length, rechazadas: out.filter(x => x.estado === 'rechazada').length, existentes: out.filter(x => x.estado === 'existe').length }
}
export const claveDup = (ot, nParte, proceso) => [norm(ot), norm(nParte).replace(/^0+(?=\d)/, ''), norm(proceso)].join('|')

// CSV de salida (misma forma que la entrada) con separador «;» y BOM para que Excel lo abra bien.
export function aCSV(filasObj, columnas = COLUMNAS) {
  const esc = v => { const s = String(v ?? ''); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s }
  return '﻿' + [columnas.join(';'), ...filasObj.map(f => columnas.map(c => esc(f[c])).join(';'))].join('\r\n') + '\r\n'
}
// Plantilla con una fila de ejemplo por proceso y los totales vigentes como observación.
export function plantillaCSV(codigoOT, procesos, hoy = hoyISO()) {
  const filas = (procesos || []).map((p, i) => ({ ot: codigoOT, n_parte: String(i + 1).padStart(4, '0'), fecha: hoy, proceso: p.codigo, cantidad: '', unidad: p.unidad || '', zona: '', eje: '', marca: '', responsable: '', formato: '', observacion: 'total del proceso ' + Number(p.cantidad_total || 0).toLocaleString('es-CL') + ' ' + (p.unidad || '') + ' · lleva ' + Math.round((Number(p.avance) || 0) * 1000) / 10 + ' %', foto: '' }))
  return aCSV(filas)
}
// Las rechazadas vuelven como CSV para corregirlas, con el motivo al final.
export const rechazadasCSV = filas => aCSV(filas.filter(f => f.estado === 'rechazada').map(f => ({ ...f.datos, motivo: f.motivo })), [...COLUMNAS, 'motivo'])
export const nombreArchivoAvance = (codigoOT, hoy = hoyISO()) => 'avance_' + codigoOT + '_' + hoy + '.csv'
