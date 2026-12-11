// Módulo Avance de Obra · lógica de cálculo (funciones puras, sin dependencias).
// Es la traducción a JavaScript del `calc.ts` entregado por Gerencia de
// Proyectos (paquete «SEREIN_modulo_avance»); los nombres y las reglas se
// mantienen iguales para que las 21 pruebas del paquete sigan valiendo
// (ver calc.test.mjs en esta misma carpeta). Toda cifra que muestre la
// pantalla debe salir de aquí, nunca calcularse a mano en el JSX.

const DAY = 86_400_000
export const toDate = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)) }
export const dias = (a, b) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / DAY)
export const sumarDias = (a, n) => new Date(toDate(a).getTime() + n * DAY).toISOString().slice(0, 10)
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x))
export const hoyISO = () => new Date().toISOString().slice(0, 10)

/* 1. Procesos y avance global ------------------------------------------ */
// Peso de avance físico: proporcional a la duración. 100 % = último proceso.
export const pesosPorDuracion = ps => {
  const t = ps.reduce((a, p) => a + Number(p.duracionSem || 0), 0)
  return ps.map(p => ({ ...p, peso: t > 0 ? (Number(p.duracionSem || 0) / t) * 100 : 0 }))
}
export const avanceGlobal = ps => {
  const t = ps.reduce((a, p) => a + p.peso, 0)
  return t > 0 ? ps.reduce((a, p) => a + p.peso * p.avance, 0) / t : 0
}
// Avance programado de un proceso a una fecha; `desplazamiento` = días que se corrió el inicio (renovación).
export const planProceso = (p, fecha, desplazamiento = 0) => {
  const ini = sumarDias(p.planInicio, desplazamiento), fin = sumarDias(p.planFin, desplazamiento)
  const dur = dias(ini, fin)
  return dur > 0 ? clamp(dias(ini, fecha) / dur) : (dias(ini, fecha) >= 0 ? 1 : 0)
}
export const planGlobal = (ps, fecha, desplazamiento = 0) => {
  const t = ps.reduce((a, p) => a + p.peso, 0)
  return t > 0 ? ps.reduce((a, p) => a + p.peso * planProceso(p, fecha, desplazamiento), 0) / t : 0
}
export const spi = (real, plan) => (plan > 0 ? real / plan : 1)

/* 2. Libro de obra → plazo vigente -------------------------------------- */
// 'ini' fija el inicio contractual; 'renov' (planos finales para fabricar)
// reinicia el plazo UNA sola vez; 'det' (detención) suma sus días al término
// y no cuenta como plazo consumido (sin `hasta` = en curso).
export function plazoVigente(eventos, plazoDias, hoy) {
  const ev = [...eventos].sort((a, b) => a.fecha.localeCompare(b.fecha))
  const evIni = ev.find(e => e.tipo === 'ini')
  if (!evIni) throw new Error('El libro de obra necesita un evento de inicio (ini).')
  let inicio = evIni.fecha
  const inicioContractual = inicio
  let renovacion = null, diasDetencion = 0, diasDetenidosALaFecha = 0
  const sinEfecto = []
  for (const e of ev) {
    if (e.tipo === 'renov') { if (renovacion) sinEfecto.push(e); else { renovacion = e.fecha; inicio = e.fecha } }
    if (e.tipo === 'det') {
      const fin = e.hasta || hoy
      diasDetencion += Math.max(0, dias(e.fecha, fin))
      diasDetenidosALaFecha += Math.max(0, dias(e.fecha, fin < hoy ? fin : hoy))
    }
  }
  const termino = sumarDias(inicio, plazoDias + diasDetencion)
  const diaActual = Math.max(0, dias(inicio, hoy) - diasDetenidosALaFecha)
  return {
    inicioContractual, inicio, termino, renovacion, diasDetencion, diaActual,
    plazoConsumido: plazoDias > 0 ? diaActual / plazoDias : 0,
    desplazamiento: dias(inicioContractual, inicio),
    sinEfecto,
  }
}

/* 3. Proyección de término y multa -------------------------------------- */
export function proyeccionTermino(tRestantes, ritmoTSemana, hoy, desfaseCierreDias = 14) {
  if (!(ritmoTSemana > 0)) return { finFabricacion: null, termino: null }
  const finFabricacion = sumarDias(hoy, Math.ceil((tRestantes / ritmoTSemana) * 7))
  return { finFabricacion, termino: sumarDias(finFabricacion, desfaseCierreDias) }
}
export const atrasoDias = (terminoProyectado, terminoVigente) => Math.max(0, dias(terminoVigente, terminoProyectado))
export const multaExpuesta = (atraso, multaDia) => atraso * multaDia
export const ritmoRequerido = (tRestantes, hoy, fechaObjetivo) => { const s = dias(hoy, fechaObjetivo) / 7; return s > 0 ? tRestantes / s : Infinity }

/* 4. EDP ----------------------------------------------------------------- */
export const PARTIDAS = ['prov', 'mon', 'pin', 'int', 'ter']
// Avance de cada partida = promedio ponderado por pesoEdp (valor), NO por duración.
export function avancePorPartida(ps) {
  const r = {}
  for (const c of PARTIDAS) {
    const src = ps.filter(p => p.partida === c)
    const t = src.reduce((a, p) => a + p.pesoEdp, 0)
    r[c] = src.length && t > 0 ? src.reduce((a, p) => a + p.pesoEdp * p.avance, 0) / t : 0
  }
  return r
}
export const brutoAcumulado = (partidas, avance, factor) =>
  partidas.reduce((a, p) => a + Number(p.monto) * (avance[p.codigo] ?? 0), 0) * factor

// Secuencia de EDP a partir del bruto acumulado en cada corte; el anticipo pendiente se arrastra.
export function secuenciaEDP(brutosAcumulados, prm) {
  let previo = 0, anticipoPendiente = prm.anticipo
  return brutosAcumulados.map((B, i) => {
    const periodo = B - previo
    const amort = Math.min(anticipoPendiente, prm.amortizacion === 'total' ? periodo : periodo * (prm.amortizacionPct ?? 0.3))
    anticipoPendiente -= amort
    const retencion = Math.max(0, (periodo - amort) * prm.retencionPct)
    const neto = Math.max(0, periodo - amort - retencion)
    previo = B
    return { n: i, brutoAcumulado: B, periodo, amortizacion: amort, retencion, neto, anticipoPendiente }
  })
}

/* 5. Aprobaciones del cliente ------------------------------------------- */
export const diasAtrasoCliente = (a, hoy) => (a.estado === 'pend' && a.vence ? Math.max(0, dias(a.vence, hoy)) : 0)
export const esperaClienteTotal = (as, hoy) => as.reduce((s, a) => s + diasAtrasoCliente(a, hoy), 0)
export const reglaAviso = accion => (accion === 'rej' || accion === 'com' ? { alerta: true, correo: true } : { alerta: true, correo: false })

/* 6. Parte diario (carga de avance) ------------------------------------- */
// Valida un parte diario. Devuelve el nuevo avance (0..1) o lanza el motivo.
export function aplicarParte(ps, codigo, cantidad) {
  const p = ps.find(x => x.codigo === codigo)
  if (!p) throw new Error('Proceso desconocido')
  if (!(cantidad > 0)) throw new Error('La cantidad debe ser mayor que cero')
  const nuevo = p.avance + cantidad / p.cantidadTotal
  if (nuevo > 1.0001) throw new Error('Supera el total del proceso')
  const pre = p.predecesor ? ps.find(x => x.codigo === p.predecesor) : undefined
  if (pre && nuevo > pre.avance + 1e-9) throw new Error('No puede superar al proceso anterior')
  return Math.min(1, nuevo)
}

/* 7. Resumen de una OT para la pantalla ---------------------------------- */
// Convierte las filas de la base (snake_case) al formato de las funciones de
// arriba y calcula todo lo que muestran la vista interna y la del cliente.
export function resumenOT({ ot, procesos, partidas, libro, aprobaciones, partes }, hoy = hoyISO()) {
  const ps = pesosPorDuracion((procesos || []).map(p => ({
    codigo: p.codigo, nombre: p.nombre, duracionSem: Number(p.duracion_sem), pesoEdp: Number(p.peso_edp),
    avance: Number(p.avance), planInicio: p.plan_inicio, planFin: p.plan_fin, partida: p.partida,
    unidad: p.unidad, cantidadTotal: Number(p.cantidad_total), predecesor: p.predecesor, visibleCliente: p.visible_cliente !== false,
  })))
  // El inicio contractual manda desde la ficha de la OT: si en Configuración se
  // corrige la fecha, el evento 'ini' del libro se lee con esa fecha.
  const eventos = (libro || []).filter(e => e.tipo !== 'ini' || !ot?.fecha_inicio_contractual).map(e => ({ fecha: e.fecha, hasta: e.hasta, tipo: e.tipo }))
  if (ot?.fecha_inicio_contractual) eventos.push({ fecha: ot.fecha_inicio_contractual, tipo: 'ini' })
  let plazo = null
  try { plazo = plazoVigente(eventos, Number(ot?.plazo_dias || 0), hoy) } catch (e) { plazo = null }
  const real = avanceGlobal(ps)
  const plan = plazo ? planGlobal(ps, hoy, plazo.desplazamiento) : 0
  // Ritmo de fabricación (R3 del documento de conformidad): toneladas
  // soldadas (la soldadura es la pieza fabricada) sobre el PERIODO CON PARTES,
  // nunca hasta hoy. El periodo va desde el inicio de fabricación de la OT (o
  // el primer parte de taller si no está fijado) hasta el último parte de
  // taller, con un mínimo de una semana. Así el ritmo no baja solo porque
  // pasen días sin cargar partes; en ese caso se avisa «Sin partes desde…».
  const kg = Number(ot?.kg_contrato || 0)
  const sol = ps.find(p => p.codigo === 'SOL')
  const avFab = sol ? sol.avance : 0
  const idsTaller = new Set((procesos || []).filter(p => ['COR', 'ARM', 'SOL'].includes(p.codigo)).map(p => p.id))
  const fechasTaller = (partes || []).filter(p => idsTaller.has(p.proceso_id)).map(p => String(p.fecha).slice(0, 10)).sort()
  const fechasTodas = (partes || []).map(p => String(p.fecha).slice(0, 10)).sort()
  const inicioFab = ot?.inicio_fabricacion ? String(ot.inicio_fabricacion).slice(0, 10) : (fechasTaller[0] || null)
  const finFab = fechasTaller.length ? fechasTaller[fechasTaller.length - 1] : null
  const semanas = inicioFab && finFab ? Math.max(7, dias(inicioFab, finFab)) / 7 : 0
  const ritmo = semanas > 0 && avFab > 0 ? (kg * avFab) / 1000 / semanas : 0
  const ultimoParte = fechasTodas.length ? fechasTodas[fechasTodas.length - 1] : null
  const diasSinPartes = ultimoParte ? Math.max(0, dias(ultimoParte, hoy)) : null
  const sinPartesDesde = ultimoParte && diasSinPartes > 7 ? ultimoParte : null
  const tRestantes = (kg * (1 - avFab)) / 1000
  const proy = proyeccionTermino(tRestantes, ritmo, hoy)
  const atraso = plazo && proy.termino ? atrasoDias(proy.termino, plazo.termino) : 0
  const avPartida = avancePorPartida(ps)
  const factor = Number(ot?.suma_partidas) > 0 ? Number(ot.precio_contrato) / Number(ot.suma_partidas) : 1
  const bruto = brutoAcumulado(partidas || [], avPartida, factor)
  const espera = esperaClienteTotal((aprobaciones || []).map(a => ({ estado: a.estado, vence: a.vence })), hoy)
  return {
    hoy, procesos: ps, plazo, real, plan, spi: spi(real, plan), ritmo, tRestantes, proy, atraso, inicioFab, finFab, ultimoParte, diasSinPartes, sinPartesDesde,
    multa: multaExpuesta(atraso, Number(ot?.multa_dia || 0)), avPartida, factor, bruto, espera,
    ritmoRequerido: plazo ? ritmoRequerido(tRestantes, hoy, sumarDias(plazo.termino, -14)) : null,
  }
}

/* 7b. Cifras que viajan al chat (R4) ------------------------------------ */
// El chat NO calcula: recibe estas cifras ya redondeadas desde el mismo
// resumenOT que pinta el tablero y las cita tal cual. La prueba automática
// compara este objeto con el resumen para que nunca difieran.
export function resumenCompacto(r) {
  if (!r) return null
  const n = x => (x == null || !Number.isFinite(Number(x)) ? null : Math.round(Number(x) * 10000) / 10000)
  const pct = x => (x == null ? null : fmtPct(x))
  return {
    avance_fisico: n(r.real), avance_fisico_texto: pct(r.real), programa_a_hoy: n(r.plan), programa_a_hoy_texto: pct(r.plan), spi: n(r.spi),
    plazo: r.plazo ? { inicio_contractual: r.plazo.inicioContractual, inicio_vigente: r.plazo.inicio, termino_vigente: r.plazo.termino, dia_actual: r.plazo.diaActual, plazo_consumido: n(r.plazo.plazoConsumido), plazo_consumido_texto: pct(r.plazo.plazoConsumido), renovado_el: r.plazo.renovacion || null, detenciones_dias: r.plazo.diasDetencion } : null,
    ritmo_t_sem: n(r.ritmo), ritmo_requerido_t_sem: Number.isFinite(r.ritmoRequerido) ? n(r.ritmoRequerido) : null, t_restantes: n(r.tRestantes), sin_partes_desde: r.sinPartesDesde || null,
    termino_proyectado: r.proy?.termino || null, atraso_proyectado_dias: r.atraso, multa_expuesta: n(r.multa), bruto_cobrable: n(r.bruto), factor_contrato: n(r.factor), espera_cliente_dias: r.espera,
    procesos: (r.procesos || []).map(p => ({ codigo: p.codigo, avance: n(p.avance), avance_texto: pct(p.avance) })),
  }
}

/* 7c. Proyección de EDP por kg avanzado (maqueta, pestaña EDP) ------------ */
// Cinco ventanas de EDP cada 28 días desde hoy. La fabricación avanza al
// ritmo medido; pintura, montaje e intumescente/terminación la siguen con
// desfases de 7, 21 y 35 días (supuestos de la maqueta). El bruto de cada
// ventana sale de las partidas a precio lista × factor contrato y la cascada
// (amortización del anticipo, retención) es la misma de secuenciaEDP.
export function proyeccionEDP({ res, ot, partidas, edp }, ventanas = 5, cadaDias = 28) {
  if (!res || !(res.ritmo > 0)) return []
  const kg = Number(ot?.kg_contrato || 0); if (!(kg > 0)) return []
  const r = res.ritmo, f = res.factor || 1
  const prov = res.procesos.filter(p => p.partida === 'prov')
  const pesoProv = prov.reduce((a, p) => a + p.pesoEdp, 0)
  const prov0 = pesoProv > 0 ? prov.reduce((a, p) => a + p.pesoEdp * p.avance, 0) / pesoProv : 0
  const sol = res.procesos.find(p => p.codigo === 'SOL'), fab0 = sol ? sol.avance : 0
  const monto = c => Number(((partidas || []).find(p => p.codigo === c) || {}).monto || 0)
  const prm = { anticipo: Number(ot?.anticipo || 0), retencionPct: Number(ot?.retencion_pct || 0), amortizacion: ot?.amortizacion || 'total', amortizacionPct: Number(ot?.amortizacion_pct || 0.3) }
  const previos = (edp || []).map(e => Number(e.bruto_acumulado))
  const brutos = []
  const filas = []
  for (let i = 1; i <= ventanas; i++) {
    const fecha = sumarDias(res.hoy, cadaDias * i), dd = cadaDias * i
    const t = k => clamp((r / 7) * (dd - k) / (kg / 1000))
    const fabF = Math.min(1, fab0 + (r / 7) * dd / (kg / 1000)), pinF = t(7), monF = t(21), intF = t(35)
    const provF = fab0 < 1 ? prov0 + (1 - prov0) * (fabF - fab0) / (1 - fab0) : 1
    const B = f * (monto('prov') * provF + monto('mon') * monF + monto('pin') * pinF + (monto('int') + monto('ter')) * intF)
    brutos.push(Math.max(B, brutos[brutos.length - 1] || 0, previos[previos.length - 1] || 0))
    filas.push({ n: previos.length + i, fecha, kgFabricados: fabF * kg, kgMontados: monF * kg })
  }
  const sec = secuenciaEDP([...previos, ...brutos], prm).slice(previos.length)
  return filas.map((fl, i) => ({ ...fl, brutoAcumulado: sec[i].brutoAcumulado, periodo: sec[i].periodo, amortizacion: sec[i].amortizacion, retencion: sec[i].retencion, neto: sec[i].neto }))
}

/* 7d. Avance por zona, por proceso (R8: nunca se suman procesos distintos) */
export function avancePorZona(partes, procesos) {
  const porId = Object.fromEntries((procesos || []).map(p => [p.id, p]))
  const m = {}
  for (const pt of partes || []) {
    const p = porId[pt.proceso_id]; if (!p) continue
    const z = pt.zona || 'Sin zona'
    const zona = (m[z] = m[z] || { zona: z, procesos: {}, ultimo: null })
    const q = (zona.procesos[p.codigo] = zona.procesos[p.codigo] || { codigo: p.codigo, nombre: p.nombre, unidad: p.unidad, cantidad: 0, orden: p.orden || 0 })
    q.cantidad += Number(pt.cantidad || 0)
    if (!zona.ultimo || pt.fecha > zona.ultimo) zona.ultimo = pt.fecha
  }
  return Object.values(m).map(z => ({ zona: z.zona, ultimo: z.ultimo, procesos: Object.values(z.procesos).sort((a, b) => a.orden - b.orden) })).sort((a, b) => (b.ultimo || '').localeCompare(a.ultimo || ''))
}

/* 7e. Kg por hito y puntos de la curva (tablero del cliente, R9) ---------- */
// Fabricados = soldadura (la pieza existe), despachados = con pintura
// anticorrosiva terminada (PIN: sale de planta hacia obra), montados = MON.
// Todo sobre los kg de contrato; sin inventar un proceso de despacho.
export function kgPorHito(res, ot) {
  const kg = Number(ot?.kg_contrato || 0)
  const av = c => { const p = (res?.procesos || []).find(x => x.codigo === c); return p ? Number(p.avance) || 0 : 0 }
  return { total: kg, fabricados: kg * av('SOL'), despachados: kg * av('PIN'), montados: kg * av('MON') }
}
// Puntos para <Curva>: programa en 20 cortes del plazo vigente y real desde
// la serie agregada de partes (avance.serie_avance) rematada con el avance de
// hoy, que es la cifra del tablero. Interna y cliente usan esta misma función.
export function puntosCurva(res, serie = [], hoy = res?.hoy) {
  if (!res?.plazo) return []
  const ini = res.plazo.inicio, fin = res.plazo.termino, total = Math.max(1, dias(ini, fin))
  const x = f => Math.max(0, Math.min(1, dias(ini, f) / total))
  const pts = []
  for (let i = 0; i <= 20; i++) { const f = sumarDias(ini, Math.round((total * i) / 20)); pts.push({ x: i / 20, plan: planGlobal(res.procesos, f, res.plazo.desplazamiento), real: null }) }
  pts.push({ x: 0, plan: null, real: 0 })
  for (const s of serie || []) if (s && s.fecha && s.fecha <= hoy) pts.push({ x: x(s.fecha), plan: null, real: Math.max(0, Math.min(1, Number(s.real) || 0)) })
  pts.push({ x: x(hoy), plan: null, real: res.real })
  return pts.sort((a, b) => a.x - b.x || (a.real == null ? -1 : 1))
}
// Estado de un proceso para la cadena del cliente (R9).
export const estadoProceso = av => (av >= 0.9999 ? 'terminado' : av > 0 ? 'en curso' : 'por iniciar')

/* 8. Plantilla de procesos para una OT nueva ------------------------------ */
// Diez procesos en orden; duraciones y pesos EDP del paquete (estimados por
// Gerencia; se editan por OT). Las fechas del programa son días desde el
// inicio contractual, tomadas del plan de referencia.
export const PLANTILLA_PROCESOS = [
  { codigo: 'ING', nombre: 'Ingeniería de detalle', duracion_sem: 3, peso_edp: 8, partida: 'prov', unidad: '%', cantidad: '100', predecesor: null, ini: 0, fin: 72, libera_externo: 'Cliente / ingeniería', req_lib_externa: true },
  { codigo: 'PER', nombre: 'Pernos de anclaje', duracion_sem: 0.5, peso_edp: 4, partida: 'prov', unidad: 'pedestales', cantidad: null, predecesor: null, ini: 27, fin: 77, libera_externo: 'Topografía cliente', req_lib_externa: true },
  { codigo: 'SUM', nombre: 'Suministro de material', duracion_sem: 2, peso_edp: 42, partida: 'prov', unidad: 'kg', cantidad: 'kg', predecesor: null, ini: 11, fin: 87, libera_externo: null, req_lib_externa: false },
  { codigo: 'COR', nombre: 'Corte', duracion_sem: 2, peso_edp: 10, partida: 'prov', unidad: 'kg', cantidad: 'kg', predecesor: 'SUM', ini: 27, fin: 97, libera_externo: null, req_lib_externa: false },
  { codigo: 'ARM', nombre: 'Armado', duracion_sem: 6.5, peso_edp: 16, partida: 'prov', unidad: 'kg', cantidad: 'kg', predecesor: 'COR', ini: 31, fin: 102, libera_externo: 'ITO cliente', req_lib_externa: true },
  { codigo: 'SOL', nombre: 'Soldadura', duracion_sem: 8.5, peso_edp: 20, partida: 'prov', unidad: 'kg', cantidad: 'kg', predecesor: 'ARM', ini: 36, fin: 107, libera_externo: 'ITO cliente', req_lib_externa: true },
  { codigo: 'PIN', nombre: 'Granallado y anticorrosivo', duracion_sem: 2.5, peso_edp: 100, partida: 'pin', unidad: 'm²', cantidad: null, predecesor: 'SOL', ini: 41, fin: 115, libera_externo: 'ITO cliente', req_lib_externa: true },
  { codigo: 'MON', nombre: 'Montaje', duracion_sem: 4.5, peso_edp: 100, partida: 'mon', unidad: 'kg', cantidad: 'kg', predecesor: 'PIN', ini: 58, fin: 123, libera_externo: 'Cliente', req_lib_externa: true },
  { codigo: 'INT', nombre: 'Protección intumescente', duracion_sem: 2, peso_edp: 100, partida: 'int', unidad: 'm²', cantidad: null, predecesor: 'MON', ini: 97, fin: 130, libera_externo: 'Mandante / arquitectos', req_lib_externa: true },
  { codigo: 'TER', nombre: 'Pintura de terminación en obra', duracion_sem: 2, peso_edp: 100, partida: 'ter', unidad: 'm²', cantidad: null, predecesor: 'INT', ini: 107, fin: 133, libera_externo: 'ITO cliente', req_lib_externa: true },
]
export const PARTIDAS_NOMBRE = { prov: 'Provisión estructura', mon: 'Montaje estructura', pin: 'Pintura anticorrosiva', int: 'Protección intumescente', ter: 'Pintura terminación' }
export const TIPOS_EVENTO = { ini: 'Inicio contractual', renov: 'Planos finales para fabricar (renueva el plazo)', det: 'Detención', com: 'Comunicación', pla: 'Planos / ingeniería', tra: 'Transmittal', ava: 'Avance' }

export const fmtPct = x => (Number(x || 0) * 100).toLocaleString('es-CL', { maximumFractionDigits: 1 }) + ' %'
export const fmtCLP = n => '$' + Math.round(Number(n || 0)).toLocaleString('es-CL')
export const fmtMM = n => '$' + (Number(n || 0) / 1e6).toLocaleString('es-CL', { maximumFractionDigits: 1 }) + ' MM'
export const fmtFecha = s => { if (!s) return '—'; const [y, m, d] = String(s).slice(0, 10).split('-'); return d + '-' + m + '-' + y }
