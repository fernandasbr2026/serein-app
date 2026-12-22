import { useMemo, useState, useEffect } from 'react'
import { esNotaCreditoLibro, signoLibro, esFichaNC, foliosNCAplicados, netoVentaDe, netoVentaLista } from './notasCredito.js'
import { calcularResumenFin } from './FinanzasModule.jsx'
import { totales as totalesCot } from './CotizacionesModule.jsx'
import { ocTotal } from './OrdenesCompraModule.jsx'
import { supabase } from './supabase.js'
import { AlertTriangle, TrendingUp, TrendingDown, Wallet, Landmark, Receipt, Sparkles, CheckCircle2, ShieldAlert, Info, Factory, Users, Building2, FileText, Gauge } from 'lucide-react'
import * as XLSX from 'xlsx'
import { SEREIN } from './theme-serein.js'

// Paleta reskineada a la identidad Serein 2026 — mismas claves de siempre,
// solo cambian los valores hex. Nada de la logica de abajo (calculos,
// filtros, useMemo) se toca.
const C = { navy: SEREIN.ink, carbon: SEREIN.text, orange: SEREIN.orange, azul: SEREIN.blue, verde: SEREIN.green, rojo: SEREIN.red, ambar: '#B8720C', teal: '#0E7A8F', gray: SEREIN.textFaint, line: SEREIN.line, soft: SEREIN.fog }
const SEV = { ok: C.verde, warn: C.ambar, crit: C.rojo }
const clp = n => '$' + Math.round(+n || 0).toLocaleString('es-CL')
const pad2 = x => (x < 10 ? '0' + x : '' + x)
const hoyStr = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') }
function addDias(f, n) { if (!f) return null; const d = new Date(('' + f).slice(0, 10) + 'T00:00:00'); if (isNaN(d)) return null; d.setDate(d.getDate() + (+n || 0)); return d.toISOString().slice(0, 10) }
function fechaCL(f) { if (!f) return '-'; const s = ('' + f).slice(0, 10); const p = s.split('-'); return p.length === 3 ? p[2] + '-' + p[1] + '-' + p[0] : s }
const num = n => (+n || 0)

function Card({ titulo, icon: Ico, children, borde }) {
  return (<div style={{ background: SEREIN.paper, border: '1px solid ' + C.line, borderTop: '2px solid ' + (borde || C.orange), borderRadius: 14, boxShadow: SEREIN.shadow, padding: '16px 18px', marginBottom: 18 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
      {Ico && <Ico size={16} color={borde || C.navy} />}
      <span style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 700, fontSize: 13.5, textTransform: 'uppercase', letterSpacing: 0.4, color: C.carbon }}>{titulo}</span>
    </div>
    {children}
  </div>)
}

// Tarjeta de una cifra con su estado (Bien / Atención / Revisar) y una línea que explica qué es, para que
// quien entra al consolidado entienda cada número sin preguntar.
function SemCard({ label, valor, sub, sev, ayuda }) {
  const col = SEV[sev] || C.navy
  const est = { ok: ['Bien', SEREIN.greenSoft], warn: ['Atención', SEREIN.orangeSoft], crit: ['Revisar', SEREIN.redSoft] }[sev]
  return (<div className="kpi-card" title={ayuda} style={{ background: SEREIN.paper, border: '1px solid ' + C.line, borderRadius: 14, boxShadow: SEREIN.shadow, padding: '14px 16px', minWidth: 0 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
      <span style={{ fontSize: 11, color: C.gray, textTransform: 'uppercase', letterSpacing: 0.5, fontWeight: 600 }}>{label}</span>
      {est && <span style={{ fontSize: 10.5, fontWeight: 700, color: col, background: est[1], borderRadius: 20, padding: '2px 8px', whiteSpace: 'nowrap' }}>{est[0]}</span>}
    </div>
    <div className="kpi-v" style={{ fontSize: 20, fontWeight: 800, color: col, fontFamily: SEREIN.fontDisplay, lineHeight: 1.1, whiteSpace: 'nowrap' }}>{valor}</div>
    {sub && <div style={{ fontSize: 11.5, color: C.gray, marginTop: 3 }}>{sub}</div>}
    {ayuda && <div style={{ fontSize: 11.5, color: C.gray, marginTop: 6, lineHeight: 1.4 }}>{ayuda}</div>}
  </div>)
}

// Título de sección con una frase que explica qué se está mirando; `id` permite saltar desde la barra de navegación.
export function SeccionTitulo({ id, icon: Ico, titulo, ayuda, color }) {
  const col = color || C.orange
  return (<div id={id} style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '30px 0 12px', scrollMarginTop: 16 }}>
    {Ico && <span style={{ width: 38, height: 38, borderRadius: 11, background: SEREIN.orangeSoft, color: col, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Ico size={19} strokeWidth={1.75} /></span>}
    <div style={{ minWidth: 0 }}>
      <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 700, fontSize: 18, color: C.navy, letterSpacing: -0.2 }}>{titulo}</div>
      {ayuda && <div style={{ fontSize: 12.5, color: C.gray, marginTop: 1 }}>{ayuda}</div>}
    </div>
  </div>)
}

// Encabezado del consolidado: qué es, cómo leer los colores y un menú para saltar a cada parte.
export function ConsolidadoIntro() {
  const ir = id => { const el = document.getElementById(id); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const nav = [['cons-resumen', 'En pocas palabras'], ['cons-alertas', 'Alertas'], ['cons-libros', 'Resultado'], ['cons-caja', 'Caja y 7 días'], ['cons-rentab', 'Rentabilidad'], ['cons-operacion', 'Operación'], ['cons-clientes', 'Clientes y calendario'], ['cons-areas', 'Por área']]
  const leyenda = [[C.verde, 'Bien'], [C.ambar, 'Atención'], [C.rojo, 'Revisar']]
  return (<div>
    <div style={{ background: SEREIN.paper, border: '1px solid ' + C.line, borderRadius: 14, boxShadow: SEREIN.shadow, padding: '16px 18px' }}>
      <div style={{ fontSize: 13.5, color: C.carbon, lineHeight: 1.5 }}>Una sola vista de cómo va Serein: lo que vendimos y cobramos, la caja que hay, lo que viene en los próximos días y lo que hay que atender. Baja por la pantalla o salta directo a una parte:</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
        {nav.map(([id, t]) => <button key={id} onClick={() => ir(id)} style={{ border: '1px solid ' + C.line, background: '#fff', color: C.carbon, borderRadius: 20, padding: '5px 12px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>{t}</button>)}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', alignItems: 'center', marginTop: 12, fontSize: 12, color: C.gray }}>
        <span>Colores:</span>
        {leyenda.map(([col, t]) => <span key={t} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><span style={{ width: 9, height: 9, borderRadius: '50%', background: col }} />{t}</span>)}
      </div>
    </div>
    <SeccionTitulo id="cons-kpis" icon={TrendingUp} titulo="Cómo vamos" ayuda="Ventas, cobros y deuda de todo el grupo, según las facturas y los libros." />
    <div style={{ fontSize: 12, color: C.gray, margin: '-4px 0 12px', lineHeight: 1.6 }}><b>Venta neta:</b> lo facturado sin IVA · <b>Cobrado:</b> lo que ya se pagó (incluye factoring) · <b>Por cobrar:</b> facturas aún sin pagar · <b>Pérdida factoring:</b> costo de adelantar facturas · <b>Carga financiera:</b> deuda vigente en créditos y leasing · <b>% factorizado:</b> parte de la venta adelantada con factoring.</div>
  </div>)
}

function Fila({ label, valor, color, fuerte }) {
  return (<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', padding: '5px 0', borderBottom: '1px solid ' + C.soft }}>
    <span style={{ fontSize: 12.5, color: C.gray }}>{label}</span>
    <span style={{ fontSize: fuerte ? 15 : 13.5, fontWeight: fuerte ? 700 : 600, color: color || C.carbon }}>{valor}</span>
  </div>)
}

// ============ MOTOR DE DATOS (solo lectura, con fallbacks) ============
function useDatos({ cc, facturas, ots, proyectos, cotizaciones, clientes, params, fin, pp, ppmPct }) {
  return useMemo(() => {
    const hoy = hoyStr()
    const en7 = addDias(hoy, 7)
    const en30 = addDias(hoy, 30)
    const mes = hoy.slice(0, 7)
    let resumen = { deudaVigente: 0, totalCuotasMes: 0, interesMes: 0, cuotasVencidas: [], cuotasMes: [] }
    try { resumen = calcularResumenFin(fin || {}, mes) || resumen } catch (e) { }
    const areasFact = ['Santa Rosa', 'Istria', 'Proyectos']
    const facs = areasFact.flatMap(a => ((facturas || {})[a] || []).map(f => ({ ...f, area: a })))
    const vencDe = f => f.vencimiento || f.fechaVencimiento || f.fecha_venc || ((f.fecha_emision || f.fecha) ? addDias(f.fecha_emision || f.fecha, num(f.plazo) || 30) : null)
    const brutoF = f => num(f.monto) || (num(f.neto) + Math.round(num(f.neto) * 0.19))
    const facPend = facs.filter(f => f.estado !== 'Pagado' && f.estado !== 'Anulada' && f.estado !== 'Factoring' && !/factor/i.test(f.medioPago || ''))
    const facVencidas = facPend.filter(f => { const v = vencDe(f); return v && v < hoy })
    const montoVencidas = facVencidas.reduce((a, f) => a + brutoF(f), 0)

    // OT
    const meOT = o => (num(o.montoCotizado) > 0 ? num(o.montoCotizado) : (o.ventas || []).reduce((a, v) => a + num(v.neta), 0))
    const L = ots || []
    const otAbiertas = L.filter(o => ['Cotizada', 'En ejecución'].includes(o.estado))
    const otProceso = L.filter(o => o.estado === 'En ejecución')
    const otTerminadas = L.filter(o => o.estado === 'Terminada')
    const otFacturadas = L.filter(o => ['Facturada', 'Cerrada'].includes(o.estado))
    const facturadoDe = o => (o.ventas || []).reduce((acc, v) => acc + num(v.neta), 0)
      const otPorFacturar = L.filter(o => ['Terminada', 'Facturada'].includes(o.estado)).map(o => Math.max(0, meOT(o) - facturadoDe(o))).filter(s => s > 0)
      const montoPorFacturar = otPorFacturar.reduce((a, s) => a + s, 0)
    const prodMod = m => L.filter(o => o.area === m).length

    // Cobros 7 dias
    const cobros = (pp && pp.cobros || []).filter(c => c.estado === 'Pendiente' || c.estado === 'Factoring')
    const cobros7 = cobros.filter(c => { const v = c.fecha_estimada || c.fecha_vencimiento || c.vencimiento || c.fecha; return v && v >= hoy && v <= en7 }).reduce((a, c) => a + num(c.total), 0)
      + facPend.filter(f => { const v = vencDe(f); return v && v >= hoy && v <= en7 }).reduce((a, f) => a + brutoF(f), 0)
    const pagos7 = num(cc.pagar7)
    const caja = num(cc.caja)
    const saldo7 = caja + cobros7 - pagos7
    // Antes se llamaba saldo30 y la tarjeta decia "Saldo 30 dias", pero
    // nunca estuvo acotado a 30 dias — suma TODO lo pendiente (cc.saldoProy
    // no filtra por fecha) mas la caja actual. en30 se calculaba pero
    // jamas se uso para filtrar nada. Se renombra para que el nombre ya
    // no prometa un plazo que el calculo no respeta.
    const saldoTotal = caja + num(cc.saldoProy)

    // Embudo comercial
    // El monto de una cotización solo queda guardado en el objeto (total/montoCotizado) cuando
    // se creó desde el Cotizador por cálculo; las cotizaciones "rápidas" no lo persisten, así que
    // hay que recurrir a totales(c) (mismo cálculo que usa CotizacionesModule) como último recurso.
    const montoCot = c => num(c.total) || num(c.montoCotizado) || totalesCot(c).total
    const cots = cotizaciones || []
    const cotAprob = cots.filter(c => /aprob/i.test(c.estado || ''))
    const funnel = [
      { et: 'Cotizaciones', n: cots.length, monto: cots.reduce((a, c) => a + montoCot(c), 0) },
      { et: 'Aprobadas', n: cotAprob.length, monto: cotAprob.reduce((a, c) => a + montoCot(c), 0) },
      { et: 'OT', n: L.length, monto: L.reduce((a, o) => a + meOT(o), 0) },
      { et: 'Facturas', n: facs.filter(f => !esFichaNC(f)).length, monto: netoVentaLista(facs) },
      { et: 'Cobros', n: facs.filter(f => f.estado === 'Pagado' && !esFichaNC(f)).length, monto: (() => { const ap = foliosNCAplicados(facs); return facs.filter(f => f.estado === 'Pagado').reduce((a, f) => a + netoVentaDe(f, ap), 0) })() }
    ]

    // Clientes
    const nombreCli = o => (o.cliente || '-').toString().trim()
    const mapa = {}
    L.forEach(o => { const k = nombreCli(o); if (!mapa[k]) mapa[k] = { cliente: k, venta: 0, deuda: 0, atraso: 0 }; mapa[k].venta += meOT(o) })
    facPend.forEach(f => { const k = (f.cliente || '-').toString().trim(); if (!mapa[k]) mapa[k] = { cliente: k, venta: 0, deuda: 0, atraso: 0 }; mapa[k].deuda += brutoF(f) })
    facVencidas.forEach(f => { const k = (f.cliente || '-').toString().trim(); if (mapa[k]) mapa[k].atraso += brutoF(f) })
    const cli = Object.values(mapa)
    const topVenta = cli.slice().sort((a, b) => b.venta - a.venta).filter(x => x.venta > 0).slice(0, 5)
    const topDeuda = cli.slice().sort((a, b) => b.deuda - a.deuda).filter(x => x.deuda > 0).slice(0, 5)
    const topAtraso = cli.slice().sort((a, b) => b.atraso - a.atraso).filter(x => x.atraso > 0).slice(0, 5)

    // Factoring
    const facList = (params && params.factoring) || []
    const tasaProm = facList.length ? facList.reduce((a, f) => a + num(f.tasa), 0) / facList.length : 0

    // Calendario financiero
    const eventos = []
    ;(fin && fin.gastos || []).filter(g => g.estado !== 'Pagado' && g.estado !== 'Anulado' && g.vencimiento).forEach(g => eventos.push({ fecha: g.vencimiento, tipo: 'Proveedor/Gasto', desc: g.nombre || g.categoria || 'Gasto', monto: num(g.neto) + num(g.iva) }))
    ;(fin && fin.obligaciones || []).forEach(o => (o.cuotas || []).filter(c => c.estado !== 'Pagada' && c.vencimiento).forEach(c => eventos.push({ fecha: c.vencimiento, tipo: /leasing/i.test(o.tipo || o.institucion || '') ? 'Leasing' : 'Crédito', desc: o.institucion || 'Cuota', monto: num(c.total) })))
    ;(pp && pp.ocs || []).filter(o => !['Pagada', 'Anulada'].includes(o.estadoPago) && (o.vencimiento || o.fecha)).forEach(o => eventos.push({ fecha: o.vencimiento || o.fecha, tipo: 'Proveedor OC', desc: o.proveedor || o.numero || 'OC', monto: ocTotal(o) }))
    facPend.filter(f => vencDe(f)).forEach(f => eventos.push({ fecha: vencDe(f), tipo: 'Factura por cobrar', desc: (f.cliente || 'Cliente') + ' ' + (f.numero || ''), monto: brutoF(f), entrada: true }))
    eventos.sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''))
    const proximos = eventos.filter(e => e.fecha >= hoy).slice(0, 12)

    return {
      hoy, en7, en30, resumen, facVencidas, montoVencidas,
      otAbiertas: otAbiertas.length, otProceso: otProceso.length, otTerminadas: otTerminadas.length, otFacturadas: otFacturadas.length, otPorFacturarN: otPorFacturar.length,
      montoPorFacturar, prodSR: prodMod('Santa Rosa'), prodIS: prodMod('Istria'), prodPR: prodMod('Proyectos'),
      cobros7, pagos7, caja, saldo7, saldoTotal, funnel, topVenta, topDeuda, topAtraso, tasaProm, proximos
    }
  }, [cc, facturas, ots, proyectos, cotizaciones, clientes, params, fin, pp, ppmPct])
}

// ============ VENTAS ANUALES + INFORME EXCEL POR PERIODO ============
function VentasInformePanel({ facturas }) {
  const AR = ['Santa Rosa', 'Istria', 'Proyectos']
  const facs = AR.flatMap(a => ((facturas || {})[a] || []).map(f => ({ ...f, area: a })))
  const fechaDe = f => ('' + (f.fecha_emision || f.fecha || '')).slice(0, 10)
  const netoDe = f => num(f.neto) || (num(f.monto) ? Math.round(num(f.monto) / 1.19) : 0)
  const anio = new Date().getFullYear()
  const meses = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
  const porMes = meses.map((_, m) => facs.filter(f => { const dd = fechaDe(f); return dd.slice(0, 4) === String(anio) && (+dd.slice(5, 7)) === m + 1 }).reduce((a, f) => a + netoDe(f), 0))
  const ventasAnio = porMes.reduce((a, v) => a + v, 0)
  const [tipo, setTipo] = useState('mes')
  const [ref, setRef] = useState(hoyStr())
  const enRango = fechaStr => {
    if (tipo === 'todo') return true
    if (!fechaStr) return false
    const dd = new Date(fechaStr + 'T00:00:00'), r = new Date(ref + 'T00:00:00')
    if (isNaN(dd.getTime())) return false
    if (tipo === 'anio') return dd.getFullYear() === r.getFullYear()
    if (tipo === 'mes') return dd.getFullYear() === r.getFullYear() && dd.getMonth() === r.getMonth()
    if (tipo === 'semestre') { const h = m => m < 6 ? 0 : 1; return dd.getFullYear() === r.getFullYear() && h(dd.getMonth()) === h(r.getMonth()) }
    if (tipo === 'semana') { const ini = new Date(r); ini.setDate(ini.getDate() - ((ini.getDay() + 6) % 7)); const fin = new Date(ini); fin.setDate(ini.getDate() + 7); return dd >= ini && dd < fin }
    return true
  }
  const exportar = () => {
    const rango = facs.filter(f => enRango(fechaDe(f)))
    const rows = rango.map(f => ({ Area: f.area, Factura: f.numero || f.folio || '', Cliente: f.cliente || '', Fecha: fechaDe(f), Neto: netoDe(f), Total: num(f.monto) || Math.round(netoDe(f) * 1.19), Estado: f.estado || '' }))
    const total = rows.reduce((a, r) => a + (r.Neto || 0), 0)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{ Area: 'Sin ventas en el periodo' }]), 'Ventas')
    const porArea = AR.map(a => ({ Area: a, Neto: rango.filter(f => f.area === a).reduce((s, f) => s + netoDe(f), 0) }))
    porArea.push({ Area: 'TOTAL', Neto: total })
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(porArea), 'Resumen areas')
    const mens = meses.map((mm, m) => ({ Mes: mm + ' ' + anio, Neto: porMes[m] }))
    mens.push({ Mes: 'TOTAL ' + anio, Neto: ventasAnio })
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(mens), 'Ventas por mes')
    XLSX.writeFile(wb, 'Consolidado_General_Ventas_' + tipo + '_' + ref + '.xlsx')
  }
  const ctrl = { padding: '6px 8px', border: '1px solid ' + C.line, borderRadius: 6, fontSize: 12, boxSizing: 'border-box' }
  return (<Card titulo="Ventas anuales · Informe Excel" icon={Receipt} borde={C.teal}>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', marginBottom: 12 }}>
      <div style={{ fontSize: 13 }}>Ventas del año {anio} (neto): <b style={{ color: C.azul, fontSize: 16 }}>{clp(ventasAnio)}</b></div>
      <div style={{ marginLeft: 'auto', display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: C.gray }}>Informe:</span>
        <select value={tipo} onChange={e => setTipo(e.target.value)} style={ctrl}><option value="semana">Semanal</option><option value="mes">Mensual</option><option value="semestre">Semestral</option><option value="anio">Anual</option><option value="todo">Todo</option></select>
        <input type="date" value={ref} onChange={e => setRef(e.target.value)} style={ctrl} />
        <button onClick={exportar} style={{ background: C.verde, color: '#fff', border: 'none', borderRadius: 6, padding: '7px 12px', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>Descargar Excel</button>
      </div>
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))', gap: 6 }}>
      {meses.map((mm, m) => (<div key={m} style={{ background: C.soft, borderRadius: 6, padding: '6px 8px', textAlign: 'center' }}>
        <div style={{ fontSize: 10.5, color: C.gray, textTransform: 'uppercase' }}>{mm}</div>
        <div style={{ fontSize: 12, fontWeight: 600, color: porMes[m] > 0 ? C.carbon : C.gray }}>{porMes[m] > 0 ? clp(porMes[m]) : '—'}</div>
      </div>))}
    </div>
  </Card>)
}

// ============ PANELES ============
function ExecutiveSummaryCards({ cc, d, grupo }) {
  const sevSaldo = v => v >= 0 ? 'ok' : 'crit'
  const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(176px, 1fr))', gap: 12, marginBottom: 18 }
  if (grupo === 'operacion') {
    return (<div style={grid}>
      <SemCard label="OT listas para facturar" valor={d.otPorFacturarN} sub={clp(d.montoPorFacturar)} sev={d.otPorFacturarN > 0 ? 'warn' : 'ok'} ayuda="Trabajos terminados que todavía no se facturan." />
      {/* Valor total de trabajo en curso (cotizada + en ejecucion + terminada), no solo lo que ya esta listo para facturar: ya se calculaba en Dashboard.jsx (cc.otEnCursoTotal). */}
      <SemCard label="OT en curso (valor total)" valor={clp(num(cc.otEnCursoTotal))} sub="cotizada + en ejecución + terminada" sev="ok" ayuda="Todo el trabajo que está en marcha, aún sin cobrar." />
    </div>)
  }
  return (<div style={grid}>
    <SemCard label="Caja actual" valor={clp(d.caja)} sev={sevSaldo(d.caja)} ayuda="Saldo inicial más cobros menos pagos ya registrados." />
    <SemCard label="Cobros 7 días" valor={clp(d.cobros7)} sev="ok" ayuda="Lo que se espera que paguen los clientes esta semana." />
    <SemCard label="Pagos 7 días" valor={clp(d.pagos7)} sev={d.pagos7 > d.cobros7 ? 'warn' : 'ok'} ayuda="Lo que vence de pagar en los próximos 7 días." />
    <SemCard label="Saldo proyectado 7 días" valor={clp(d.saldo7)} sev={sevSaldo(d.saldo7)} ayuda="Caja actual + cobros − pagos de la semana." />
    <SemCard label="Posición financiera" valor={clp(num(cc.posicionFin))} sev={sevSaldo(num(cc.posicionFin))} ayuda="Caja + por cobrar − por pagar + trabajo en curso." />
    <SemCard label="Facturas vencidas" valor={d.facVencidas.length} sub={clp(d.montoVencidas)} sev={d.facVencidas.length > 0 ? 'crit' : 'ok'} ayuda="Facturas con la fecha de pago pasada y sin cobrar." />
  </div>)
}

function AISereinPanel({ cc, d }) {
  const msgs = []
  if (d.facVencidas.length > 0) msgs.push({ t: 'Hay facturas vencidas por ' + clp(d.montoVencidas) + ' (' + d.facVencidas.length + ' documento(s)).', s: 'crit' })
  if (d.montoPorFacturar > 0) msgs.push({ t: 'Existen OT listas para facturar por ' + clp(d.montoPorFacturar) + ' (' + d.otPorFacturarN + ' OT).', s: 'warn' })
  msgs.push({ t: 'La caja proyectada a 7 días es ' + (d.saldo7 >= 0 ? 'positiva' : 'negativa') + ': ' + clp(d.saldo7) + '.', s: d.saldo7 >= 0 ? 'ok' : 'crit' })
  if (d.pagos7 > d.cobros7) msgs.push({ t: 'Los pagos próximos (7 días) superan a los cobros esperados por ' + clp(d.pagos7 - d.cobros7) + '.', s: 'warn' })
  if (num(cc.netoTotalFact) > 0) msgs.push({ t: 'El factoring acumulado representa ' + num(cc.pctFactorizado).toFixed(1) + '% de la venta.', s: num(cc.pctFactorizado) > 40 ? 'warn' : 'ok' })
  if ((d.resumen.cuotasVencidas || []).length > 0) msgs.push({ t: 'Hay ' + d.resumen.cuotasVencidas.length + ' cuota(s) de crédito/leasing vencida(s).', s: 'crit' })
  msgs.push({ t: 'Posición financiera ' + (num(cc.posicionFin) >= 0 ? 'positiva' : 'negativa') + ': ' + clp(num(cc.posicionFin)) + '.', s: num(cc.posicionFin) >= 0 ? 'ok' : 'crit' })
  return (<Card titulo="Resumen gerencial" icon={Sparkles} borde={C.orange}>
    <div style={{ fontSize: 11, color: C.gray, marginBottom: 8 }}>Lectura automática por reglas · preparado para IA (pendiente de conectar modelo)</div>
    <div style={{ display: 'grid', gap: 7 }}>
      {msgs.map((m, i) => (<div key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, color: C.carbon }}>
        <span style={{ width: 8, height: 8, borderRadius: '50%', background: SEV[m.s], marginTop: 5, flexShrink: 0 }} />
        <span>{m.t}</span>
      </div>))}
    </div>
  </Card>)
}

function CriticalAlertsPanel({ cc, d, onIr }) {
  const A = []
  if (d.facVencidas.length > 0) A.push({ s: 'crit', t: 'Facturas vencidas', x: d.facVencidas.length + ' doc · ' + clp(d.montoVencidas), ir: 'PAGOS' })
  if (d.topDeuda[0] && d.topDeuda[0].deuda > 0) A.push({ s: d.topDeuda[0].deuda > 5000000 ? 'crit' : 'warn', t: 'Cliente con mayor deuda: ' + d.topDeuda[0].cliente, x: clp(d.topDeuda[0].deuda), ir: 'CLIENTES' })
  if (d.pagos7 > 0) A.push({ s: 'warn', t: 'Pagos que vencen en 7 días', x: clp(d.pagos7), ir: 'PAGOS' })
  if ((d.resumen.cuotasVencidas || []).length > 0) A.push({ s: 'crit', t: 'Cuotas crédito/leasing vencidas', x: d.resumen.cuotasVencidas.length + ' cuota(s)', ir: 'FINANZAS' })
  if (d.otPorFacturarN > 0) A.push({ s: 'warn', t: 'OT terminadas sin facturar', x: d.otPorFacturarN + ' OT · ' + clp(d.montoPorFacturar), ir: 'GESTION_OT' })
  if (num(cc.pctFactorizado) > 40) A.push({ s: 'warn', t: 'Factoring elevado sobre la venta', x: num(cc.pctFactorizado).toFixed(1) + '% · costo ' + clp(num(cc.kPerd)), ir: 'FINANZAS' })
  const orden = { crit: 0, warn: 1, ok: 2 }
  A.sort((a, b) => orden[a.s] - orden[b.s])
  return (<Card titulo="Alertas críticas" icon={ShieldAlert} borde={C.rojo}>
    {A.length === 0 && <div style={{ fontSize: 13, color: C.verde, display: 'flex', gap: 6, alignItems: 'center' }}><CheckCircle2 size={16} /> Sin alertas críticas.</div>}
    <div style={{ display: 'grid', gap: 8 }}>
      {A.map((a, i) => (<div key={i} onClick={() => a.ir && onIr && onIr(a.ir)} style={{ display: 'flex', alignItems: 'center', gap: 10, borderLeft: '4px solid ' + SEV[a.s], background: C.soft, borderRadius: 4, padding: '8px 10px', cursor: a.ir ? 'pointer' : 'default' }}>
        <AlertTriangle size={15} color={SEV[a.s]} />
        <span style={{ fontSize: 13, fontWeight: 600, color: C.carbon }}>{a.t}</span>
        <span style={{ marginLeft: 'auto', fontSize: 12.5, fontWeight: 700, color: SEV[a.s] }}>{a.x}</span>
      </div>))}
    </div>
  </Card>)
}

function CashFlowPanel({ cc, d }) {
  const pos = d.saldo7 >= 0 && num(cc.saldoProy) >= 0
  return (<Card titulo="Flujo de caja" icon={Wallet} borde={C.azul}>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0 24px' }}>
      <div>
        <Fila label="Caja actual" valor={clp(d.caja)} color={d.caja >= 0 ? C.verde : C.rojo} />
        <Fila label="Total por cobrar" valor={clp(num(cc.cxcTotal))} color={C.azul} />
        <Fila label="Total por pagar" valor={clp(num(cc.cxpTotal))} color={C.rojo} />
      </div>
      <div>
        <Fila label="Cobros próximos 7 días" valor={clp(d.cobros7)} color={C.verde} />
        <Fila label="Pagos próximos 7 días" valor={clp(d.pagos7)} color={C.rojo} />
        <Fila label="Saldo proyectado" valor={clp(num(cc.saldoProy))} color={num(cc.saldoProy) >= 0 ? C.verde : C.rojo} />
      </div>
    </div>
    <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 6, background: pos ? SEREIN.greenSoft : SEREIN.redSoft, border: '1px solid ' + (pos ? C.verde : C.rojo), display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <span style={{ fontSize: 13, fontWeight: 600, color: pos ? C.verde : C.rojo }}>{pos ? 'La empresa se proyecta POSITIVA' : 'Atención: proyección NEGATIVA'}</span>
      <span style={{ fontSize: 14, fontWeight: 700, color: pos ? C.verde : C.rojo }}>Posición total proyectada (caja + saldo): {clp(d.saldoTotal)}</span>
    </div>
  </Card>)
}

// Antes esta tarjeta mostraba cc.utilidad/cc.rentab — un numero congelado
// desde una foto historica de DATA.global (data.js), nunca recalculado.
// Ahora recibe costosArea.tot (el mismo total en vivo que arma
// AreaCostPanel mas abajo: venta real por factura - costos fijos con
// distribucion por area, sueldos incluidos - compras asignadas del Libro
// de Compras) para que ambas tarjetas de la pantalla muestren siempre el
// mismo numero, en vez de dos calculos de "utilidad" que podian divergir.
function ProfitabilityPanel({ cc, d, costosArea }) {
  const venta = num(cc.kVenta)
  const tot = costosArea && costosArea.tot
  const costos = tot ? tot.fj + tot.cp : null
  const util = tot ? tot.ut : null
  const rentab = tot && tot.vt > 0 ? (tot.ut / tot.vt) * 100 : 0
  const costoFin = num(d.resumen.interesMes)
  return (<Card titulo="Rentabilidad" icon={TrendingUp} borde={C.teal}>
    <Fila label="Venta neta" valor={clp(venta)} color={C.azul} />
    <Fila label="Costos operacionales (fijos + sueldos + compras asignadas)" valor={costos !== null ? clp(costos) : 'cargando…'} color={costos !== null ? C.carbon : C.gray} />
    <Fila label="Costos financieros (interés mes)" valor={clp(costoFin)} color={C.rojo} />
    <Fila label="Pérdida factoring" valor={clp(num(cc.kPerd))} color={C.ambar} />
    <Fila label="Utilidad estimada" valor={util !== null ? clp(util) : 'cargando…'} color={util >= 0 ? C.verde : C.rojo} fuerte />
    <Fila label="Margen estimado" valor={tot ? rentab.toFixed(1) + '%' : '—'} color={rentab >= 0 ? C.verde : C.rojo} fuerte />
  </Card>)
}

function ProductionStatusPanel({ d }) {
  const box = (n, l, col) => (<div style={{ flex: '1 1 90px', textAlign: 'center', background: C.soft, borderRadius: 4, padding: '8px 4px' }}>
    <div style={{ fontFamily: SEREIN.fontDisplay, fontSize: 22, fontWeight: 800, color: col }}>{n}</div>
    <div style={{ fontSize: 10.5, color: C.gray, textTransform: 'uppercase' }}>{l}</div>
  </div>)
  return (<Card titulo="OT y producción" icon={TrendingUp} borde={C.orange}>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
      {box(d.otAbiertas, 'Abiertas', C.azul)}
      {box(d.otProceso, 'En proceso', C.teal)}
      {box(d.otTerminadas, 'Terminadas', C.ambar)}
      {box(d.otPorFacturarN, 'Listas facturar', C.orange)}
      {box(d.otFacturadas, 'Facturadas', C.verde)}
    </div>
    <Fila label="Monto por facturar" valor={clp(d.montoPorFacturar)} color={C.orange} fuerte />
    <Fila label="OT atrasadas" valor={'s/d (sin fecha compromiso)'} color={C.gray} />
    <div style={{ marginTop: 10, fontSize: 11.5, color: C.gray, textTransform: 'uppercase', fontWeight: 600 }}>Producción por módulo</div>
    <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
      {box(d.prodSR, 'Santa Rosa', C.orange)}
      {box(d.prodIS, 'Istria', C.carbon)}
      {box(d.prodPR, 'Proyectos', C.azul)}
    </div>
  </Card>)
}

function CommercialFunnelPanel({ d }) {
  const max = Math.max(1, ...d.funnel.map(f => f.n))
  return (<Card titulo="Embudo comercial" icon={TrendingUp} borde={C.azul}>
    <div style={{ fontSize: 11, color: C.gray, marginBottom: 8 }}>Cotizaciones → Aprobadas → OT → Facturas → Cobros</div>
    <div style={{ display: 'grid', gap: 7 }}>
      {d.funnel.map((f, i) => (<div key={i}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 3 }}>
          <span style={{ color: C.carbon, fontWeight: 600 }}>{f.et} · {f.n}</span>
          <span style={{ color: C.gray }}>{clp(f.monto)}</span>
        </div>
        <div style={{ height: 8, background: C.soft, borderRadius: 3 }}>
          <div style={{ width: (f.n / max * 100) + '%', height: '100%', background: C.azul, borderRadius: 3 }} />
        </div>
      </div>))}
    </div>
  </Card>)
}

function FactoringSummaryPanel({ cc, d }) {
  return (<Card titulo="Factoring" icon={Landmark} borde={C.ambar}>
    <Fila label="Monto factorizado" valor={clp(num(cc.netoFactTotal))} color={C.teal} />
    <Fila label="% factorizado" valor={num(cc.pctFactorizado).toFixed(1) + '%'} color={num(cc.pctFactorizado) > 40 ? C.rojo : C.carbon} />
    <Fila label="Costo factoring (pérdida estimada)" valor={clp(num(cc.kPerd))} color={C.ambar} />
    <Fila label="Tasa promedio" valor={d.tasaProm ? d.tasaProm.toFixed(2) + '% mensual' : 'pendiente de integrar'} color={C.carbon} />
    <Fila label="Factoring como % de la venta" valor={num(cc.pctFactorizado).toFixed(1) + '%'} color={C.carbon} fuerte />
  </Card>)
}

function CustomerRiskPanel({ d }) {
  const lista = (arr, campo, col) => arr.length === 0
    ? (<div style={{ fontSize: 12, color: C.gray }}>Sin datos.</div>)
    : arr.map((c, i) => (<div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, padding: '3px 0' }}><span style={{ color: C.carbon }}>{i + 1}. {c.cliente}</span><span style={{ fontWeight: 600, color: col }}>{clp(c[campo])}</span></div>))
  const colBlock = (titulo, arr, campo, col) => (<div style={{ flex: '1 1 200px' }}>
    <div style={{ fontSize: 11, color: C.gray, textTransform: 'uppercase', fontWeight: 600, marginBottom: 4 }}>{titulo}</div>
    {lista(arr, campo, col)}
  </div>)
  return (<Card titulo="Clientes" icon={Receipt} borde={C.navy}>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20 }}>
      {colBlock('Mayor venta', d.topVenta, 'venta', C.azul)}
      {colBlock('Mayor deuda', d.topDeuda, 'deuda', C.rojo)}
      {colBlock('Más atrasados', d.topAtraso, 'atraso', C.ambar)}
    </div>
    <div style={{ marginTop: 8, fontSize: 11, color: C.gray }}>Límite de crédito y rentabilidad por cliente: pendiente de integrar.</div>
  </Card>)
}

function FinancialCalendarPanel({ d }) {
  return (<Card titulo="Calendario financiero" icon={Info} borde={C.carbon}>
    {d.proximos.length === 0 && <div style={{ fontSize: 12.5, color: C.gray }}>Sin vencimientos próximos registrados.</div>}
    <div style={{ display: 'grid', gap: 4 }}>
      {d.proximos.map((e, i) => (<div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12.5, padding: '4px 0', borderBottom: '1px solid ' + C.soft }}>
        <span style={{ width: 74, color: C.carbon, fontWeight: 600 }}>{fechaCL(e.fecha)}</span>
        <span style={{ fontSize: 10, textTransform: 'uppercase', color: '#fff', background: e.entrada ? C.verde : C.gray, borderRadius: 3, padding: '1px 6px' }}>{e.tipo}</span>
        <span style={{ color: C.gray, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.desc}</span>
        <span style={{ fontWeight: 600, color: e.entrada ? C.verde : C.rojo }}>{(e.entrada ? '+' : '-') + clp(e.monto)}</span>
      </div>))}
    </div>
    <div style={{ marginTop: 8, fontSize: 11, color: C.gray }}>Incluye proveedores, créditos/leasing y facturas por cobrar. IVA, PPM y sueldos: pendiente de integrar.</div>
  </Card>)
}

// rows/tot vienen de ConsolidadoModule (ver cargarCostosArea) — se calculan
// una sola vez ahi y se comparten con ProfitabilityPanel, para que las dos
// tarjetas de la pantalla nunca muestren una "utilidad" distinta.
function AreaCostPanel({ rows, tot }) {
  const clp = n => '$' + Math.round(n || 0).toLocaleString('es-CL')
  if (!rows) return null
  const th = { textAlign: 'right', padding: '8px 10px', fontSize: 11, color: SEREIN.textFaint, textTransform: 'uppercase' }
  const td = { padding: '8px 10px', textAlign: 'right', whiteSpace: 'nowrap' }
  return (
    <div style={{ background: SEREIN.paper, border: '1px solid ' + SEREIN.line, borderRadius: SEREIN.radius, boxShadow: SEREIN.shadow, padding: 18, marginTop: 16 }}>
      <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 700, fontSize: 14, letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 4 }}>Costos y ventas por area</div>
      <div style={{ fontSize: 12, color: SEREIN.textFaint, marginBottom: 12 }}>Costos fijos por area + compras asignadas (Libro de compras) y venta acumulada por area. Toma los mismos datos de cada modulo.</div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr style={{ borderBottom: '1px solid #E4E8ED' }}><th style={{ ...th, textAlign: 'left' }}>Area</th><th style={th}>Costos fijos</th><th style={th}>Compras asignadas</th><th style={th}>Venta acumulada</th><th style={th}>Utilidad</th></tr></thead>
          <tbody>
            {rows.map(r => (<tr key={r.a} style={{ borderBottom: '1px solid ' + SEREIN.fog2 }}><td style={{ padding: '8px 10px', fontWeight: 600 }}>{r.a}</td><td style={td}>{clp(r.fj)}</td><td style={td}>{clp(r.cp)}</td><td style={td}>{clp(r.vt)}</td><td style={{ ...td, fontWeight: 600, color: r.ut >= 0 ? SEREIN.green : SEREIN.red }}>{clp(r.ut)}</td></tr>))}
            <tr style={{ borderTop: '1px solid #CBD2D8', fontWeight: 700 }}><td style={{ padding: '8px 10px' }}>Total</td><td style={td}>{clp(tot.fj)}</td><td style={td}>{clp(tot.cp)}</td><td style={td}>{clp(tot.vt)}</td><td style={{ ...td, color: tot.ut >= 0 ? SEREIN.green : SEREIN.red }}>{clp(tot.ut)}</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

// Desglose operativo de OT/proyectos por area — abiertas (cotizada + en
// ejecucion), terminadas sin facturar, y facturado aun por cobrar. Existia
// antes como ResumenModulos/CardModulo en Dashboard.jsx pero vivia dentro
// de un bloque nunca renderizado ("{false && ...}") — se reconstruye acá,
// en vivo, con el mismo criterio de calculo que tenia esa version.
function OTPorAreaPanel({ ots, proyectos }) {
  const clp = n => '$' + Math.round(n || 0).toLocaleString('es-CL')
  const meOT = o => (num(o.montoCotizado) > 0 ? num(o.montoCotizado) : (o.ventas || []).reduce((a, v) => a + num(v.neta), 0))
  const areaData = a => {
    const list = (ots || []).filter(o => o.area === a)
    const abiertas = list.filter(o => ['Cotizada', 'En ejecución'].includes(o.estado))
    const terminadas = list.filter(o => o.estado === 'Terminada')
    const facturadas = list.filter(o => ['Facturada', 'Cerrada'].includes(o.estado))
    return {
      area: a,
      abiertasN: abiertas.length,
      abiertasMonto: abiertas.reduce((s, o) => s + meOT(o), 0),
      porFacturar: terminadas.reduce((s, o) => s + meOT(o), 0),
      facturadoPorCobrar: facturadas.reduce((s, o) => s + (o.ventas || []).filter(v => v.estadoPago === 'Pendiente').reduce((x, v) => x + num(v.neta), 0), 0),
    }
  }
  const facturadoDeP = p => (p.edps || []).reduce((a, e) => a + num(e.venta), 0)
  const proyList = proyectos || []
  const saldoP = p => (num(p.venta_cotizada) > 0) ? Math.max(0, num(p.venta_cotizada) - facturadoDeP(p)) : null
  const proyAbiertas = proyList.filter(p => { const s = saldoP(p); return (s !== null && s > 0) || (s === null && num(p.avance) < 100) })
  const rows = [areaData('Santa Rosa'), areaData('Istria'), {
    area: 'Proyectos',
    abiertasN: proyAbiertas.length,
    abiertasMonto: proyAbiertas.reduce((a, p) => a + (saldoP(p) || 0), 0),
    porFacturar: proyList.reduce((a, p) => a + (saldoP(p) || 0), 0),
    facturadoPorCobrar: proyList.reduce((a, p) => a + (p.edps || []).filter(e => e.estado !== 'Pagado').reduce((x, e) => x + num(e.venta), 0), 0),
  }]
  const tot = rows.reduce((t, r) => ({ abiertasN: t.abiertasN + r.abiertasN, abiertasMonto: t.abiertasMonto + r.abiertasMonto, porFacturar: t.porFacturar + r.porFacturar, facturadoPorCobrar: t.facturadoPorCobrar + r.facturadoPorCobrar }), { abiertasN: 0, abiertasMonto: 0, porFacturar: 0, facturadoPorCobrar: 0 })
  const th = { textAlign: 'right', padding: '8px 10px', fontSize: 11, color: SEREIN.textFaint, textTransform: 'uppercase' }
  const td = { padding: '8px 10px', textAlign: 'right', whiteSpace: 'nowrap' }
  return (
    <div style={{ background: SEREIN.paper, border: '1px solid ' + SEREIN.line, borderRadius: SEREIN.radius, boxShadow: SEREIN.shadow, padding: 18, marginTop: 16 }}>
      <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 700, fontSize: 14, letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 4 }}>OT y proyectos por área</div>
      <div style={{ fontSize: 12, color: SEREIN.textFaint, marginBottom: 12 }}>Abiertas (cotizada + en ejecución), terminadas sin facturar, y facturado aún por cobrar — por área.</div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr style={{ borderBottom: '1px solid #E4E8ED' }}><th style={{ ...th, textAlign: 'left' }}>Área</th><th style={th}>Abiertas</th><th style={th}>Monto abiertas</th><th style={th}>Terminadas por facturar</th><th style={th}>Facturado por cobrar</th></tr></thead>
          <tbody>
            {rows.map(r => (<tr key={r.area} style={{ borderBottom: '1px solid ' + SEREIN.fog2 }}><td style={{ padding: '8px 10px', fontWeight: 600 }}>{r.area}</td><td style={td}>{r.abiertasN}</td><td style={td}>{clp(r.abiertasMonto)}</td><td style={{ ...td, color: r.porFacturar > 0 ? SEREIN.orange : SEREIN.text }}>{clp(r.porFacturar)}</td><td style={{ ...td, color: r.facturadoPorCobrar > 0 ? SEREIN.red : SEREIN.text }}>{clp(r.facturadoPorCobrar)}</td></tr>))}
            <tr style={{ borderTop: '1px solid #CBD2D8', fontWeight: 700 }}><td style={{ padding: '8px 10px' }}>Total</td><td style={td}>{tot.abiertasN}</td><td style={td}>{clp(tot.abiertasMonto)}</td><td style={td}>{clp(tot.porFacturar)}</td><td style={td}>{clp(tot.facturadoPorCobrar)}</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

// costosArea (utilidad real por area: venta - costos fijos - compras
// asignadas) ahora se calcula una sola vez en Dashboard.jsx y llega como
// prop — se comparte con el "Rentabilidad estimada" del panel principal
// para que nunca muestren dos numeros de utilidad distintos. Antes se
// calculaba aca adentro; ver Dashboard.jsx (busca "costosArea") si hace
// falta tocar la formula.
export default function ConsolidadoModule(props) {
  const d = useDatos(props)
  const cc = props.cc || {}
  const costosArea = props.costosArea || null
  const [libroCons, setLibroCons] = useState(null)
  useEffect(() => {
    let vivo = true
    ;(async () => {
      const num = x => Number(x) || 0
      let lv = [], lcx = []
      try { lv = JSON.parse(localStorage.getItem('serein_libroVentasXlsx') || '[]') } catch (e) {}
      try { lcx = JSON.parse(localStorage.getItem('serein_libroComprasXlsx') || '[]') } catch (e) {}
      let db = [], dbV = []
      // document_type faltaba en este select: sin el, toda compra
      // quedaba con sgn()=1 siempre (el signo -1 de una Nota de Credito
      // nunca se aplicaba), asi que una NC de compra se sumaba en vez de
      // restarse.
      try { const res = await supabase.from('libro_compras').select('document_number, provider_rut, neto, iva, document_total, document_type, exenta'); db = (res && res.data) || [] } catch (e) {}
      // Ventas no traia su tabla real (libro_ventas) — solo leia el cache
      // local serein_libroVentasXlsx, asi que en cualquier navegador donde
      // nadie hubiera vuelto a subir el Excel ahi mismo, "Venta neta
      // (Libro de Ventas)" y "Resultado" quedaban en $0 o desactualizados,
      // aunque los datos reales existieran. Ahora se trae de la base igual
      // que Compras ya hacia, con el mismo patron de dedupe.
      try { const resV = await supabase.from('libro_ventas').select('document_number, neto, iva, total, document_type, oculto'); dbV = (resV && resV.data) || [] } catch (e) {}
      if (!vivo) return
      const key = r => (r.document_number || '') + '|' + (r.provider_rut || '')
      const vistos = new Set(db.map(key))
      const compras = [...db, ...lcx.filter(r => !vistos.has(key(r)))]
      const keyV = r => String(r.document_number || '')
      const vistosV = new Set(dbV.map(keyV))
      const ventas = [...dbV, ...lv.filter(r => !vistosV.has(keyV(r)))]
      const sgn = signoLibro
      let vNeta = 0, vBruta = 0, ivaDeb = 0
      for (const r of ventas) { if (r.oculto) continue; const g = sgn(r); vNeta += g * num(r.neto); vBruta += g * (num(r.total) || (num(r.neto) + num(r.iva))); ivaDeb += g * num(r.iva) }
      let cNeto = 0, cTotal = 0, ivaCred = 0
      for (const r of compras) { if (r.oculto) continue; const g = sgn(r); const base = r.exenta ? (num(r.document_total) || num(r.neto)) : num(r.neto); cNeto += g * base; cTotal += g * num(r.document_total); ivaCred += g * num(r.iva) }
      const fin = props.fin || {}
      let gastosOp = 0
      // Excluye Anulado, igual que calcularResumenFin/ListaGastos en
      // FinanzasModule — si no, un gasto anulado seguía restando de
      // "caja que deberías tener" aquí, pero no en el resto de la app.
      for (const gx of (fin.gastos || [])) if (gx.estado !== 'Anulado') gastosOp += num(gx.neto) + num(gx.iva)
      const mesAct = new Date().toISOString().slice(0, 7)
      let cuotasMes = 0
      // Excluye cuotas 'tercero_reembolsa' (las paga la empresa pero un
      // tercero se las reembolsa) — flujoDe() en FinanzasModule ya las
      // trata como 0 de salida real; aquí se sumaban igual, sobrestimando
      // la salida de caja del mes.
      for (const o of (fin.obligaciones || [])) for (const c of (o.cuotas || [])) { if ((c.vencimiento || '').slice(0, 7) === mesAct && c.estado !== 'Pagada' && c.aCargo !== 'tercero_reembolsa') cuotasMes += num(c.total) }
      let sinDoc = 0
      try { const rs = await supabase.from('compras_sin_doc').select('monto'); sinDoc = ((rs && rs.data) || []).reduce((a, x) => a + num(x.monto), 0) } catch (e) {}
      setLibroCons({ vNeta, vBruta, nV: ventas.length, cNeto, cTotal, nC: compras.length, ivaDeb, ivaCred, gastosOp, cuotasMes, sinDoc })
    })()
    return () => { vivo = false }
  }, [])
  const dosCol = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }
  const bloqueLibros = (<div>
    <SeccionTitulo id="cons-libros" icon={Receipt} color={C.azul} titulo="Resultado según los libros" ayuda="Lo vendido menos lo comprado, y la caja que deberíamos tener." />
    {libroCons && (() => {
      const lcCard = { background: '#fff', border: '1px solid ' + C.line, borderRadius: 8, padding: 10 }
      const lbl = { fontSize: 11, color: C.gray, marginBottom: 2 }
      const val = { fontSize: 18, fontWeight: 700 }
      const sub = { fontSize: 10.5, color: C.gray, marginTop: 2 }
      const res = libroCons.vNeta - libroCons.cNeto
      return (
        <div style={{ border: '1px solid #DFE4EA', borderRadius: 14, boxShadow: '0 1px 2px rgba(16,19,21,.04), 0 8px 20px -14px rgba(16,19,21,.18)', padding: 16, marginBottom: 18, background: C.soft }}>
          <div style={{ fontSize: 12.5, color: C.gray, marginBottom: 12 }}>Cifras reales del Libro de Ventas ({libroCons.nV} facturas) y del Libro de Compras ({libroCons.nC} documentos).</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            <div style={lcCard}><div style={lbl}>Venta neta (Libro de Ventas)</div><div style={{ ...val, color: C.azul }}>{clp(libroCons.vNeta)}</div><div style={sub}>Bruto {clp(libroCons.vBruta)}</div></div>
            <div style={lcCard}><div style={lbl}>Compras neto (Libro de Compras)</div><div style={{ ...val, color: C.orange }}>{clp(libroCons.cNeto)}</div><div style={sub}>Bruto {clp(libroCons.cTotal)}</div></div>
            <div style={lcCard}><div style={lbl}>Resultado (venta - compra)</div><div style={{ ...val, color: res < 0 ? C.rojo : C.verde }}>{clp(res)}</div><div style={sub}>neto, sin impuestos</div></div>
            <div style={lcCard}><div style={lbl}>IVA (debito - credito)</div><div style={{ ...val, color: C.navy }}>{clp(libroCons.ivaDeb - libroCons.ivaCred)}</div><div style={sub}>ventas {clp(libroCons.ivaDeb)} / compras {clp(libroCons.ivaCred)}</div></div>
          </div>
          <div style={{ fontSize: 11, color: C.gray, marginTop: 10 }}>El cobrado y el factoring salen de las facturas y proyectos (arriba, en «Cómo vamos»), porque el Libro de Ventas no registra el estado de pago ni el factoring por factura.</div>
          <div style={{ marginTop: 14, borderTop: '1px solid ' + C.line, paddingTop: 12 }}>
            {(() => {
              const cobrado = num(cc.kCobrado)
              const ivaPagar = Math.max(0, libroCons.ivaDeb - libroCons.ivaCred)
              const egr = num(libroCons.cNeto) + num(libroCons.sinDoc) + num(libroCons.gastosOp) + num(libroCons.cuotasMes) + ivaPagar
              const caja = cobrado - egr
              const escala = Math.max(Math.abs(cobrado), egr, 1)
              const fila = (t, v, neg, nota) => (<div style={{ padding: '6px 0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
                  <span style={{ color: C.carbon }}>{t}{nota ? <span style={{ color: C.gray, fontSize: 11.5 }}> · {nota}</span> : null}</span>
                  <span style={{ fontWeight: 700, color: neg ? C.rojo : C.verde, whiteSpace: 'nowrap' }}>{neg ? '− ' : '+ '}{clp(v)}</span>
                </div>
                <div style={{ height: 6, background: '#EEF1F4', borderRadius: 4, marginTop: 4 }}><div style={{ width: Math.min(100, Math.max(0, (Math.abs(v) / escala) * 100)) + '%', height: '100%', borderRadius: 4, background: neg ? '#E5857E' : '#5CBF8E' }} /></div>
              </div>)
              return (<div>
                <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 700, color: C.navy, fontSize: 15 }}>¿Cuánta caja deberíamos tener?</div>
                <div style={{ fontSize: 12, color: C.gray, marginBottom: 8 }}>Partimos de lo efectivamente cobrado y descontamos todo lo que ya salió o corresponde pagar.</div>
                <div style={{ maxWidth: 640 }}>
                  {fila('Cobrado (ingresos reales)', cobrado, false)}
                  {fila('Compras', num(libroCons.cNeto), true, 'Libro de Compras')}
                  {fila('Compras sin documento', num(libroCons.sinDoc), true)}
                  {fila('Sueldos y gastos operativos', num(libroCons.gastosOp), true)}
                  {fila('Cuotas de créditos y leasing', num(libroCons.cuotasMes), true, 'del mes')}
                  {fila('IVA a pagar', ivaPagar, true, 'débito − crédito')}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginTop: 10, padding: '10px 14px', borderRadius: 10, background: caja < 0 ? SEREIN.redSoft : SEREIN.greenSoft, border: '1px solid ' + (caja < 0 ? C.rojo : C.verde) }}>
                    <span style={{ fontWeight: 700, color: C.navy }}>Caja que deberíamos tener</span>
                    <span style={{ fontWeight: 800, fontSize: 20, color: caja < 0 ? C.rojo : C.verde, fontFamily: SEREIN.fontDisplay, whiteSpace: 'nowrap' }}>{clp(caja)}</span>
                  </div>
                </div>
                <div style={{ fontSize: 11.5, color: C.gray, marginTop: 8 }}>Base: lo efectivamente cobrado. Descuenta compras, compras sin documento, sueldos y gastos operativos, cuotas de deuda del mes e IVA a pagar.</div>
              </div>)
            })()}
          </div>
        </div>
      )
    })()}
  </div>)
  return (<div>
    <SeccionTitulo id="cons-resumen" icon={Sparkles} titulo="En pocas palabras" ayuda="Lo más importante de hoy, escrito en simple." />
    <AISereinPanel cc={cc} d={d} />
    <SeccionTitulo id="cons-alertas" icon={ShieldAlert} color={C.rojo} titulo="Qué hay que atender" ayuda="Lo urgente primero. Toca una alerta para ir al módulo donde se resuelve." />
    <CriticalAlertsPanel cc={cc} d={d} onIr={props.onIr} />
    {bloqueLibros}
    <SeccionTitulo id="cons-caja" icon={Wallet} color={C.azul} titulo="Caja y próximos 7 días" ayuda="Cuánta plata hay hoy y cuánto entra y sale esta semana." />
    <ExecutiveSummaryCards cc={cc} d={d} grupo="caja" />
    <CashFlowPanel cc={cc} d={d} />
    <SeccionTitulo id="cons-rentab" icon={Gauge} color={C.teal} titulo="Rentabilidad y factoring" ayuda="Cuánto queda después de los costos, y cuánto cuesta adelantar facturas." />
    <div style={dosCol}>
      <ProfitabilityPanel cc={cc} d={d} costosArea={costosArea} />
      <FactoringSummaryPanel cc={cc} d={d} />
    </div>
    <SeccionTitulo id="cons-operacion" icon={Factory} titulo="Operación y ventas por venir" ayuda="Trabajos en planta, por facturar y cotizaciones en juego." />
    <ExecutiveSummaryCards cc={cc} d={d} grupo="operacion" />
    <div style={dosCol}>
      <ProductionStatusPanel d={d} />
      <CommercialFunnelPanel d={d} />
    </div>
    <OTPorAreaPanel ots={props.ots} proyectos={props.proyectos} />
    <SeccionTitulo id="cons-clientes" icon={Users} titulo="Clientes y calendario" ayuda="Quién nos debe más y qué fechas vienen." />
    <CustomerRiskPanel d={d} />
    <FinancialCalendarPanel d={d} />
    <SeccionTitulo id="cons-areas" icon={Building2} titulo="Costos y ventas por área" ayuda="Cómo le va a cada área: lo que vende y lo que cuesta." />
    <AreaCostPanel rows={costosArea && costosArea.rows} tot={costosArea && costosArea.tot} />
    <SeccionTitulo id="cons-informes" icon={FileText} titulo="Informes para descargar" ayuda="Ventas del año en Excel." />
    <VentasInformePanel facturas={props.facturas} />
  </div>)
}
