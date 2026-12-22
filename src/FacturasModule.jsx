import React, { useState, useRef, useEffect } from 'react'
import { esFichaNC, foliosNCAplicados, netoVentaDe, brutoVentaDe, aplicarNCEnLista } from './notasCredito.js'
import { num } from './numeros.js'
import { Plus, Trash2, Receipt, Upload, Search, FileText } from 'lucide-react'
import * as XLSX from 'xlsx'
import { calcularPerdidaFactoring, perdidaFactoringFactura } from './ParametrosModule.jsx'
import Paginador, { paginar } from './Paginador.jsx'
import { pullState, pushState, registrarFacturasEliminadas } from './sync.js'
import { descargarInformeFacturas } from './informeFacturas.js'
import { estadoOCdeFactura } from './ocAuto.js'
import { ocultarFacturasDeLibro } from './facturasOcultas.js'
import { descargarInformeCobranza as descargarInformeCobranzaPDF } from './informeCobranzaPDF.js'
import { supabase } from './supabase.js'
import { fileToBase64 } from './protocolo-pdf.js'
import { CobrosPorVencer } from './AlarmasPanel.jsx'
import { guardarCorreoCliente } from './correoCliente.js'
import { diasParaVencer, textoDiasParaVencer } from './vencimientos.js'
import { PLAZOS_SUGERIDOS, PLAZO_POR_DEFECTO, PLAZO_MAX, plazoValido, sumarDias, vencimientoPorPlazo, vencimientoAlCambiarEmision, conFechasCoherentes, plazoDe } from './vencimientos.js'
export { FACTURAS_SEED } from './facturas-data.js'
const CONDICIONES_DIAS = [{ label: '30 días', dias: 30 }, { label: '45 días', dias: 45 }, { label: '60 días', dias: 60 }, { label: '90 días', dias: 90 }]
const norm = s => (s || '').toString().toLowerCase()

// ============================================================
// MÓDULO: Facturas por área (Santa Rosa / Istria)
// Lista editable de facturas: ver, editar, comentar, registrar
// fecha de pago y banco de depósito.
// Versión en memoria. Preparado para llenarse automáticamente
// desde Defontana / SII en la fase de sincronización.
// ============================================================

import { SEREIN } from './theme-serein.js'
// Paleta reskineada a la identidad Serein 2026 — mismas claves, solo cambian los valores hex.
const C = { azul: SEREIN.ink, teal: '#0E7A8F', ambar: SEREIN.orange, rojo: SEREIN.red, verde: SEREIN.green, carbon: SEREIN.text, gris: SEREIN.textFaint }
const clp = n => '$' + Math.round(n || 0).toLocaleString('es-CL')
// num(): lectura común de números con signo y decimales (ver numeros.js, auditoría D-6)
const inp = { padding: '6px 8px', border: '1px solid #DFE4EA', fontSize: 12.5, boxSizing: 'border-box' }
// Columna fija (casilla + N° de factura): se queda a la vista cuando la tabla se desplaza hacia la derecha.
// Sombra en vez de borde: en una tabla con bordes colapsados el borde no acompaña a la celda.
const FIJA_TD = { position: 'sticky', left: 0, zIndex: 2, background: '#fff', boxShadow: '4px 0 6px -4px rgba(15, 23, 42, 0.28)' }
const FIJA_TH = { ...FIJA_TD, zIndex: 3 }
const ESTADOS = ['Pendiente', 'Pagado', 'Factoring', 'Vencida', 'Anulada']
const BANCOS = ['', 'Banco de Chile', 'BCI', 'Santander', 'Estado', 'Scotiabank', 'Itaú', 'Security', 'BICE', 'Otro']
const MEDIOS_PAGO = ['', 'Transferencia', 'Cheque', 'Efectivo', 'Tarjeta', 'Otro']

const fondoEstado = e => ({ Pagado: '#E6F7EE', Factoring: '#FDECDD', Vencida: '#FCEBEA', Anulada: '#EEE', Pendiente: '#FDECDD' }[e] || '#EEE')
const colorEstado = e => ({ Pagado: C.verde, Factoring: C.ambar, Vencida: C.rojo, Anulada: C.gris, Pendiente: '#D9600A' }[e] || C.gris)

const VENDEDORES = ['General', 'Mario']
const IVA = 0.19
// Entero con signo: las notas de crédito traen el neto en negativo y antes el guion se perdía (quedaban como si fueran una factura).
const enteroDe = n => { const s = String(n == null ? '' : n); const v = parseInt(s.replace(/\D/g, ''), 10) || 0; return /^\s*-/.test(s) ? -v : v }
const ivaDe = n => Math.round(enteroDe(n) * IVA)
const brutoDe = n => { const v = enteroDe(n); return v + Math.round(v * IVA) }
// Versiones que respetan si la factura está marcada como exenta (sin IVA)
const ivaFacturaDe = x => x.iva === 'exenta' ? 0 : ivaDe(x.neto)
export const montoFacturaDe = x => x.iva === 'exenta' ? enteroDe(x.neto) : brutoDe(x.neto)

// ————— Saldo pendiente real (neto/bruto) —————
// Antes "cobrado"/"por cobrar" solo miraban el campo x.estado (Pagado o
// no) — una factura con un abono parcial no tenía forma de reflejar
// cuánto quedaba realmente pendiente. abonos[] guarda los pagos/abonos
// reales registrados contra la factura (fecha, monto bruto, medio,
// comentario). El saldo neto pendiente se prorratea sobre el saldo
// bruto pendiente usando la misma proporción neto/bruto de la factura
// completa — no se le pide a quien registra el abono que separe IVA a
// mano.
// Se mantiene la convención que ya usa el resto de la app: Pagado y
// Factoring se consideran 100% cobrados de inmediato (el adelanto de
// factoring ya se trata como cobro en el resto del sistema), Anulada
// nunca aporta saldo.
// Total abonado (bruto) contra una factura — mismo criterio que usa
// saldoPendienteDe() para descontar, expuesto aparte para poder
// mostrarlo como columna propia en la tabla y en el informe PDF.
export function abonoTotalDe(x) {
  return (x.abonos || []).reduce((a, ab) => a + (Number(ab.monto) || 0), 0)
}
// Notas de crédito aplicadas a esta factura (las mantiene al día el Libro de Ventas en ncAplicadas): rebajan lo que queda por cobrar.
export function ncTotalDe(x) {
  return (x.ncAplicadas || []).reduce((a, n) => a + (Number(n.bruto) || 0), 0)
}
export function saldoPendienteDe(x) {
  const bruto = montoFacturaDe(x)
  if (x.estado === 'Anulada' || x.estado === 'Pagado' || x.estado === 'Factoring') return { neto: 0, bruto: 0 }
  const pagadoBruto = (x.abonos || []).reduce((a, ab) => a + (Number(ab.monto) || 0), 0) + ncTotalDe(x)
  const saldoBruto = Math.max(0, bruto - pagadoBruto)
  const saldoNeto = bruto > 0 ? Math.max(0, Math.round((x.neto || 0) * (saldoBruto / bruto))) : 0
  return { neto: saldoNeto, bruto: saldoBruto }
}
// Estado de pago derivado — punto único de verdad, no se vuelve a
// comparar x.estado === 'Pagado' suelto en ningún cálculo nuevo.
export function estadoPagoDe(x) {
  if (x.estado === 'Anulada') return 'Anulada'
  const { bruto } = saldoPendienteDe(x)
  if (bruto <= 0) return ncTotalDe(x) > 0 && ncTotalDe(x) >= montoFacturaDe(x) ? 'Anulada por NC' : 'Pagada'
  return (x.abonos || []).length > 0 ? 'Parcial' : (x.estado === 'Vencida' ? 'Vencida' : 'Pendiente')
}

// ————— Cobranza atrasada / Boletín Comercial —————
// Clave de "misma factura" — folio + cliente + tipo de documento (afecta/
// exenta). Ya se usaba solo dentro de agregar() para bloquear el alta
// manual de un duplicado; se saca a nivel de módulo para reusarla también
// en el detector de duplicados (que si barre facturas ya cargadas, incluida
// la sincronización automática desde el Libro de Ventas, que no pasa por
// agregar() y por eso puede dejar duplicados sin que nadie los bloquee).
const claveFacturaDup = x => (x.numero || '').trim().toLowerCase() + '|' + (x.cliente || '').trim().toLowerCase() + '|' + (x.iva || 'afecta')

// Días de mora reales: solo cuentan mientras la factura mantenga saldo
// pendiente y tenga fecha de vencimiento cargada. En cuanto el saldo
// llega a 0 (por abono, pago total o anulación), deja de acumular días
// y desaparece de cobranza atrasada — es consecuencia directa de estar
// calculado, no un caso especial.
export function diasMoraDe(x) {
  if (!x.vencimiento || x.estado === 'Anulada') return null
  const { bruto } = saldoPendienteDe(x)
  if (bruto <= 0) return null
  const venc = new Date(x.vencimiento + 'T00:00:00')
  if (isNaN(venc.getTime())) return null
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0)
  const dias = Math.floor((hoy - venc) / 86400000)
  return dias >= 0 ? dias : null // aún no vence
}
// Estado de cobranza: puramente calculado desde los días de mora, nunca
// se guarda. 1 a 20 días = Cobranza atrasada; 21+ = corresponde publicar.
export function estadoCobranzaDe(x) {
  const dias = diasMoraDe(x)
  if (dias == null) return null
  return dias <= 20 ? 'Cobranza atrasada' : 'Corresponde publicar'
}
// Estado de publicación: separado a propósito del estado de cobranza de
// arriba — llegar a 21 días NUNCA marca sola una factura como publicada,
// solo la deja "pendiente de publicación" hasta que alguien registre la
// publicación real (fecha, usuario, observación).
export function estadoPublicacionDe(x) {
  const b = x.boletin
  if (b && b.estado === 'publicada') return 'Publicada en Boletín Comercial'
  if (b && b.estado === 'retirada') return 'Retirada del Boletín Comercial'
  const dias = diasMoraDe(x)
  return (dias != null && dias >= 21) ? 'Pendiente de publicación' : 'No publicada'
}

// El Libro de Ventas es el dueño del vencimiento de las facturas que vienen de él: cada vez que se edita
// una fila allá se vuelve a copiar a esta ficha. Si el plazo se cambia aquí y no se devuelve al libro, la
// próxima edición del libro lo pisaría con la fecha vieja. Fila de Excel → su copia local; fila de la base → libro_ventas.
async function guardarVencimientoEnLibro(libroId, vencimiento) {
  const id = String(libroId || '').replace(/^LV/, '')
  if (!id) return
  try {
    const filas = JSON.parse(localStorage.getItem('serein_libroVentasXlsx') || '[]')
    if (Array.isArray(filas) && filas.some(r => String(r.id) === id)) {
      localStorage.setItem('serein_libroVentasXlsx', JSON.stringify(filas.map(r => String(r.id) === id ? { ...r, vencimiento: vencimiento || '' } : r)))
      pushState()
      return
    }
  } catch (e) {}
  try {
    const { error } = await supabase.from('libro_ventas').update({ vencimiento: vencimiento || null }).eq('id', id)
    if (error) console.warn('No se pudo copiar el vencimiento al Libro de Ventas:', error.message)
  } catch (e) { console.warn('No se pudo copiar el vencimiento al Libro de Ventas:', e && e.message) }
}

// ————— Flujo por percibir —————
// Cuánto se espera cobrar y cuándo, según el vencimiento de cada factura con saldo pendiente
// (el saldo ya descuenta abonos y notas de crédito; Pagado, Factoring y Anulada no entran).
const MESES_FLUJO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const isoFlujo = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
export function flujoPorPercibir(lista, hoyRef) {
  const hoy = new Date(hoyRef || Date.now()); hoy.setHours(0, 0, 0, 0)
  const finSemana = new Date(hoy); finSemana.setDate(hoy.getDate() + ((7 - hoy.getDay()) % 7))          // domingo de esta semana
  const finSig = new Date(finSemana); finSig.setDate(finSemana.getDate() + 7)                            // domingo de la próxima
  const finMes = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0)
  const finMesSig = new Date(hoy.getFullYear(), hoy.getMonth() + 2, 0)
  const cubetas = [
    { id: 'venc', etq: 'Vencidas', sub: 'ya debían estar pagadas', hasta: null, rojo: true },
    { id: 'sem', etq: 'Esta semana', sub: 'hasta el ' + isoFlujo(finSemana).slice(8) + '/' + isoFlujo(finSemana).slice(5, 7), hasta: finSemana },
    { id: 'sig', etq: 'La próxima semana', sub: 'hasta el ' + isoFlujo(finSig).slice(8) + '/' + isoFlujo(finSig).slice(5, 7), hasta: finSig },
    { id: 'mes', etq: 'Resto de ' + MESES_FLUJO[hoy.getMonth()], sub: 'hasta el ' + isoFlujo(finMes).slice(8) + '/' + isoFlujo(finMes).slice(5, 7), hasta: finMes },
    { id: 'mes2', etq: 'En ' + MESES_FLUJO[(hoy.getMonth() + 1) % 12], sub: 'mes siguiente', hasta: finMesSig },
    { id: 'mas', etq: 'Más adelante', sub: 'después de ' + MESES_FLUJO[(hoy.getMonth() + 1) % 12], hasta: new Date(8640000000000000) },
  ].map(c => ({ ...c, bruto: 0, neto: 0, items: [] }))
  const sinFecha = { id: 'sin', etq: 'Sin fecha de vencimiento', sub: 'no se puede ubicar en el tiempo', bruto: 0, neto: 0, items: [] }
  ;(lista || []).forEach(x => {
    const { bruto, neto } = saldoPendienteDe(x)
    if (bruto <= 0) return
    const v = x.vencimiento ? new Date(x.vencimiento + 'T00:00:00') : null
    let c
    if (!v || isNaN(v.getTime())) c = sinFecha
    else if (v < hoy) c = cubetas[0]
    else c = cubetas.slice(1).find(k => v <= k.hasta)
    c.bruto += bruto; c.neto += neto; c.items.push(x)
  })
  const total = cubetas.reduce((a, c) => a + c.bruto, 0) + sinFecha.bruto
  const totalNeto = cubetas.reduce((a, c) => a + c.neto, 0) + sinFecha.neto
  return { cubetas, sinFecha, total, totalNeto }
}
function FlujoPorPercibir({ lista }) {
  const [abierta, setAbierta] = useState('')
  const f = flujoPorPercibir(lista)
  const todas = [...f.cubetas, f.sinFecha]
  const max = Math.max(1, ...todas.map(c => c.bruto))
  const sel = todas.find(c => c.id === abierta)
  const items = sel ? [...sel.items].sort((a, b) => String(a.vencimiento || '').localeCompare(String(b.vencimiento || ''))) : []
  return (
    <div style={{ background: '#fff', border: '1px solid #DFE4EA', borderTop: '3px solid ' + C.ambar, marginBottom: 14, padding: '12px 16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
        <span style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 14, textTransform: 'uppercase' }}>Flujo por percibir</span>
        <span style={{ fontSize: 12.5, color: C.gris }}>Por cobrar en total: neto <b style={{ color: C.carbon, fontSize: 15 }}>{clp(f.totalNeto)}</b> · bruto <b style={{ color: C.carbon }}>{clp(f.total)}</b></span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
        {todas.filter(c => c.id !== 'sin' || c.items.length > 0).map(c => (
          <button key={c.id} onClick={() => setAbierta(abierta === c.id ? '' : c.id)} style={{ textAlign: 'left', cursor: 'pointer', background: abierta === c.id ? '#FDECDD' : '#fff', border: '1px solid ' + (abierta === c.id ? C.ambar : '#DFE4EA'), padding: '10px 12px', borderRadius: 8 }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: c.rojo ? C.rojo : C.carbon }}>{c.etq}</div>
            <div style={{ fontSize: 10.5, color: C.gris }}>{c.sub}</div>
            <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 800, fontSize: 18, marginTop: 4, color: c.rojo ? C.rojo : C.carbon }}>{clp(c.neto)}<span style={{ fontSize: 10.5, fontWeight: 500, color: C.gris }}> neto</span></div>
            <div style={{ fontSize: 12, color: C.gris }}>{clp(c.bruto)} bruto</div>
            <div style={{ height: 5, background: '#DFE4EA', marginTop: 5 }}><div style={{ height: '100%', width: (100 * c.bruto / max) + '%', background: c.rojo ? C.rojo : C.ambar }} /></div>
            <div style={{ fontSize: 10.5, color: C.gris, marginTop: 4 }}>{c.items.length} factura{c.items.length === 1 ? '' : 's'}</div>
          </button>
        ))}
      </div>
      {sel && (
        <div style={{ marginTop: 10, overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead><tr style={{ borderBottom: '1px solid #E4E8ED' }}>{['N°', 'Cliente', 'Vence', 'Neto', 'Bruto'].map((h, i) => <th key={h} style={{ textAlign: i >= 3 ? 'right' : 'left', padding: '4px 8px', fontSize: 10.5, color: C.gris, textTransform: 'uppercase' }}>{h}</th>)}</tr></thead>
            <tbody>
              {items.slice(0, 60).map(x => (
                <tr key={x.id} style={{ borderBottom: '1px solid #EEF1F4' }}>
                  <td style={{ padding: '4px 8px', fontWeight: 600 }}>{x.numero}</td>
                  <td style={{ padding: '4px 8px' }}>{x.cliente}</td>
                  <td style={{ padding: '4px 8px', color: C.gris, whiteSpace: 'nowrap' }}>{x.vencimiento || 'sin fecha'}</td>
                  <td style={{ padding: '4px 8px', textAlign: 'right' }}>{clp(saldoPendienteDe(x).neto)}</td>
                  <td style={{ padding: '4px 8px', textAlign: 'right', color: C.gris }}>{clp(saldoPendienteDe(x).bruto)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {items.length > 60 && <div style={{ fontSize: 11.5, color: C.gris, marginTop: 4 }}>Se muestran las primeras 60 de {items.length}.</div>}
        </div>
      )}
      <div style={{ fontSize: 11.5, color: C.gris, marginTop: 8 }}>Se calcula con el vencimiento de cada factura y su saldo pendiente: arriba el neto y debajo el bruto (ambos descuentan abonos y notas de crédito). Las facturas pagadas, en factoring o anuladas no entran. Toca una tarjeta para ver las facturas.</div>
    </div>
  )
}
export default function FacturasModule({ area, facturas, setFacturas, params = { factoring: [] }, comisionPct = 0, setComisionPct = () => {}, ppmPct = 2, setPpmPct = () => {}, clientesSugeridos = [], proyectos = [], ots = [], clientes = [], contactos = null, setContactos = null }) {
  const lista = (facturas && facturas[area]) || []
  const esIstria = area === 'Istria'
  const dlId = 'dl-cli-' + norm(area).replace(/\s/g, '')
  const dlOtId = 'dl-ot-' + norm(area).replace(/\s/g, '')
  const dlPlazoId = 'dl-plazo-' + norm(area).replace(/\s/g, '')
  const dlFolioId = 'dl-folio-' + norm(area).replace(/\s/g, '')
  const otNumProy = p => String(p.ot || '').trim()
  const otNumOT = o => String(o.numero || o.ot || o.n || o.id || '').trim()
  const otsActivas = [
    ...(proyectos || []).filter(p => !p.cerrado).map(p => ({ n: otNumProy(p), etq: 'Proyectos · ' + otNumProy(p) + (p.cliente ? ' · ' + p.cliente : '') })),
    ...(ots || []).filter(o => o.estado !== 'Cerrada').map(o => ({ n: otNumOT(o), etq: (o.area || 'OT') + ' · ' + otNumOT(o) + (o.cliente ? ' · ' + o.cliente : '') }))
  ].filter(o => o.n)
  const proyDeOT = n => (proyectos || []).find(p => otNumProy(p) === String(n || '').trim())
  const ccsDeOT = n => { const p = proyDeOT(n); if (!p) return []; const codes = [...new Set([...Object.keys(p.cc || {}), ...(p.compras || []).map(c => c.cc)])].filter(Boolean); return codes.map(c => ({ id: c, nombre: (p.ccNombres && p.ccNombres[c]) || c })) }
  // Punto de la columna OC (2026-12-16): ¿esa OC llegó por correo? Se leen solo los datos mínimos de las OC leídas.
  const [docsOC, setDocsOC] = useState(null)
  useEffect(() => { let vivo = true; supabase.from('correo_documentos').select('id,tipo,estado,numero_oc,rut_cliente,cliente').eq('tipo', 'oc').neq('estado', 'descartado').limit(3000).then(({ data }) => { if (vivo && data) setDocsOC(data) }).catch(() => {}); return () => { vivo = false } }, [])
  const puntoOC = x => {
    if (!docsOC) return null
    const e = estadoOCdeFactura(x, docsOC)
    if (e.estado === 'sin_numero') return null
    const [color, titulo] = e.estado === 'cruzada' ? ['#1B9E5D', 'OC recibida por correo (' + (e.docs[0].cliente || '') + ')'] : e.estado === 'revisar' ? ['#ED6B1F', 'Hay ' + e.docs.length + ' OC con este número en el correo, de clientes distintos: revisar'] : ['#C4C9D0', 'No hay ninguna OC con este número en el correo: falta la OC del cliente o el número está mal']
    return <span title={titulo} aria-label={titulo} style={{ display: 'inline-block', width: 9, height: 9, borderRadius: '50%', background: color, marginRight: 5, flex: 'none' }} />
  }
  const [creando, setCreando] = useState(false)
  // `plazo` es solo del formulario (días de pago): no se guarda en la factura, queda como vencimiento
  const nueva = () => ({ numero: '', cliente: '', ot: '', oc: '', cc: '', proyecto: '', nv: '', fecha_emision: '', plazo: String(PLAZO_POR_DEFECTO), vencimiento: '', neto: '', monto: '', iva: 'afecta', estado: 'Pendiente', fecha_pago: '', banco: '', medioPago: '', numeroCheque: '', comentarios: '', vendedor: 'General', tipoDoc: '33', anulaFolio: '' })
  const comisionDe = x => x.vendedor === 'Mario' ? Math.round((x.neto || x.monto || 0) * (comisionPct / 100)) : 0
  const [f, setF] = useState(nueva())
  // PDF de la factura de venta pendiente de subir a Drive: se guarda al leerla
  // con IA y se sube recién cuando la persona confirma el alta (agregar()),
  // igual que el patrón ya usado para facturas de compra en ProyectosModule.jsx.
  const [facturaPdf, setFacturaPdf] = useState(null)
  const [subiendoPdf, setSubiendoPdf] = useState(false)
  const [errorPdf, setErrorPdf] = useState('')
  const [msgDrive, setMsgDrive] = useState('')
  const fileFacturaRef = useRef(null)
  const [busca, setBusca] = useState('')
  const [fCli, setFCli] = useState('')
  const [fEst, setFEst] = useState('')
  const [fMes, setFMes] = useState('')
  const [fProy, setFProy] = useState('')
  const fileRef = useRef(null)
  const [page, setPage] = useState(1)

  // Antes esta función solo tocaba el estado de React y dependía del
  // guardado general (localStorage + push recién 800ms después del
  // último cambio de CUALQUIER parte del ERP) — si la persona refrescaba
  // o cambiaba de pantalla antes de esos 800ms, la edición (o el borrado)
  // podía quedar sin subir, y al volver a cargar la nube "revivía" la
  // versión vieja, con la factura eliminada de vuelta. Ahora guarda en
  // localStorage y sube a la nube de inmediato en cada cambio, igual que
  // el resto de los módulos que ya se corrigieron.
  const setLista = nuevaLista => {
    const nuevo = { ...(facturas || {}), [area]: nuevaLista }
    try { localStorage.setItem('serein_facturas', JSON.stringify(nuevo)) } catch (e) {}
    setFacturas(nuevo)
    pushState()
  }
  // Para borrar (una, varias o todas) se usa además el mismo patrón ya
  // probado en Órdenes de Trabajo: traer lo más fresco de la nube justo
  // antes de borrar, para no partir de una copia vieja si alguien más
  // cargó/editó facturas de esta área mientras tanto.
  const eliminarFresco = async filtrar => {
    try { await pullState() } catch (e) {}
    let fresco = null
    try { fresco = JSON.parse(localStorage.getItem('serein_facturas') || 'null') } catch (e) {}
    const baseFacturas = fresco && typeof fresco === 'object' ? fresco : (facturas || {})
    const baseLista = baseFacturas[area] || []
    const nuevaLista = filtrar(baseLista)
    // Lo que se borra a propósito queda anotado como "lápida": así la fusión de guardados (sync.js) no lo resucita
    const quitadas = baseLista.filter(x => x && x.id && !nuevaLista.some(y => y && y.id === x.id)).map(x => x.id)
    if (quitadas.length) registrarFacturasEliminadas(quitadas)
    setLista(nuevaLista)
  }
  // actualizar()/setNeto() se llaman por cada tecla al editar cualquier
  // campo de una factura (número, cliente, OT, OC, NV, banco, comentarios,
  // neto...). Antes escribían directo con setLista (sin traer lo más
  // fresco) y subían al toque — si alguien más editaba/agregaba una
  // factura de esta misma área casi al mismo tiempo, esa escritura la
  // pisaba sin aviso (mismo bug que borró la cotización 865 de Carolina,
  // aplicado acá a facturas). La UI se actualiza al instante para que
  // siga sintiéndose igual de rápido al escribir, pero el guardado real
  // hacia la nube se agrupa por factura y se posterga un momento: recién
  // cuando la persona deja de tocar esa fila, se trae lo más fresco y se
  // aplican TODOS los cambios acumulados de esa factura de una vez — así
  // no se dispara un pullState() por cada tecla (eso fue justo lo que
  // saturó Supabase la vez que se tuvo que revertir escribirConReintento).
  const pendientesFactura = useRef({})
  const timersFactura = useRef({})
  const guardarCambiosFactura = (id, cambios) => {
    setLista(lista.map(x => x.id === id ? { ...x, ...cambios } : x))
    pendientesFactura.current[id] = { ...(pendientesFactura.current[id] || {}), ...cambios }
    clearTimeout(timersFactura.current[id])
    timersFactura.current[id] = setTimeout(async () => {
      const acumulados = pendientesFactura.current[id]
      delete pendientesFactura.current[id]
      if (!acumulados) return
      try { await pullState() } catch (e) {}
      let fresco = null
      try { fresco = JSON.parse(localStorage.getItem('serein_facturas') || 'null') } catch (e) {}
      const baseFacturas = fresco && typeof fresco === 'object' ? fresco : (facturas || {})
      const baseLista = baseFacturas[area] || []
      const nuevo = { ...baseFacturas, [area]: baseLista.map(x => x.id === id ? { ...x, ...acumulados } : x) }
      try { localStorage.setItem('serein_facturas', JSON.stringify(nuevo)) } catch (e) {}
      setFacturas(nuevo)
      pushState()
      // Si cambió el vencimiento de una factura que viene del Libro de Ventas, se devuelve allá también
      if ('vencimiento' in acumulados) {
        const orig = baseLista.find(x => x.id === id)
        if (orig && orig.libroId) guardarVencimientoEnLibro(orig.libroId, acumulados.vencimiento)
      }
    }, 700)
  }
  const actualizar = (id, campo, valor) => guardarCambiosFactura(id, { [campo]: valor })
  // Se escribe el plazo → el sistema calcula el vencimiento desde la emisión (días corridos). El plazo no
  // se guarda: se deduce de emisión y vencimiento (ver vencimientos.js), así Libro de Ventas y esta tabla cuentan lo mismo.
  const cambiarPlazo = (x, texto) => {
    const n = plazoValido(texto)
    if (n === null) { if (String(texto).trim() === '') guardarCambiosFactura(x.id, { vencimiento: '' }); return }
    const fecha = sumarDias(x.fecha_emision, n)
    if (fecha) guardarCambiosFactura(x.id, { vencimiento: fecha })   // sin fecha de emisión no hay desde dónde contar: se deja como está
  }
  // Al corregir la emisión, el vencimiento acompaña con el mismo plazo que ya tenía
  const cambiarEmision = (x, fecha) => {
    const venc = vencimientoAlCambiarEmision(x.fecha_emision, x.vencimiento, fecha)
    guardarCambiosFactura(x.id, venc === (x.vencimiento || '') ? { fecha_emision: fecha } : { fecha_emision: fecha, vencimiento: venc })
  }
  // Formulario de alta: emisión, plazo y vencimiento se acompañan entre sí
  const setFFecha = (campo, valor) => setF(prev => conFechasCoherentes(prev, campo, valor, { emision: 'fecha_emision', plazo: 'plazo', vencimiento: 'vencimiento' }))
  // Lee una factura de venta en PDF/foto con IA (folio, fecha, neto, IVA,
  // OC) y precarga el formulario de "Nueva factura" — cliente y OT los
  // sigue eligiendo la persona, la IA no los propone. El archivo se guarda
  // en facturaPdf y se sube a Drive recién al confirmar en agregar().
  const subirYLeerFactura = async e => {
    const fl = e.target.files && e.target.files[0]
    e.target.value = ''
    if (!fl) return
    setSubiendoPdf(true); setErrorPdf(''); setMsgDrive('')
    try {
      const base64 = await fileToBase64(fl)
      const { data, error: err } = await supabase.functions.invoke('extraer-factura', { body: { archivos: [{ base64, mimeType: fl.type || 'application/pdf', filename: fl.name }], filename: fl.name } })
      if (err) throw err
      if (!data || !data.ok) throw new Error((data && data.error) || 'No se pudo leer la factura.')
      const d = data.datos || {}
      const leida = {
        ...nueva(),
        numero: d.folio != null ? String(d.folio) : '',
        fecha_emision: /^\d{4}-\d{2}-\d{2}$/.test(String(d.fecha || '')) ? d.fecha : '',
        neto: d.neto != null ? String(Math.abs(Math.round(d.neto))) : '',
        iva: (d.iva === 0 || d.iva == null) && d.total != null && d.neto != null && Math.round(d.total) === Math.round(d.neto) ? 'exenta' : 'afecta',
        oc: d.ordenCompra || '',
        // Si el PDF es una nota de crédito, se carga como tal (antes entraba como factura positiva)
        tipoDoc: /nota.*cr[eé]dito/i.test(String(d.tipoDocumento || '')) ? '61' : '33',
        anulaFolio: /nota.*cr[eé]dito/i.test(String(d.tipoDocumento || '')) && d.folioReferencia != null ? String(d.folioReferencia) : '',
      }
      // La factura trae la fecha de emisión: el vencimiento sale de ahí con el plazo por defecto (se puede cambiar en el formulario)
      setF({ ...leida, vencimiento: vencimientoPorPlazo(leida.fecha_emision, leida.plazo) })
      setFacturaPdf({ base64, filename: fl.name })
      setCreando(true)
    } catch (err) { setErrorPdf('No se pudo leer la factura: ' + ((err && err.message) || String(err))) }
    setSubiendoPdf(false)
  }
  // Sube el PDF ya leído a Drive, en VENTAS/<OT>, con el N° y cliente ya
  // confirmados por la persona. Nunca bloquea el alta de la factura: si
  // Drive falla, la factura queda igual agregada, solo se avisa.
  const subirFacturaADrive = async (factura, pdf) => {
    try {
      const filename = (factura.numero ? factura.numero + ' - ' : '') + (factura.cliente || 'Cliente') + '.pdf'
      const { data, error: err } = await supabase.functions.invoke('subir-factura-venta-drive', { body: { pdfBase64: pdf.base64, filename, ot: factura.ot || 'Sin OT' } })
      if (err) throw err
      if (!data || !data.ok) throw new Error((data && data.error) || 'No se pudo subir a Drive.')
      setMsgDrive('Factura subida a Drive (VENTAS · ' + (factura.ot || 'Sin OT') + ').')
    } catch (err) {
      window.alert('La factura quedó agregada, pero no se pudo subir el PDF a Drive: ' + ((err && err.message) || String(err)))
    }
  }
  // Factura o nota de crédito (2026-12-22). Antes el alta rechazaba montos negativos, así que una NC
  // solo se podía cargar como una factura positiva y el sistema la sumaba como ingreso.
  function agregar() {
    const esNCForm = f.tipoDoc === '61'
    const nt = Math.abs(num(f.neto))
    if (!f.numero || nt <= 0) return
    if (lista.some(x => claveFacturaDup(x) === claveFacturaDup(f) && esFichaNC(x) === esNCForm)) { window.alert('Ya existe ' + (esNCForm ? 'una nota de crédito' : 'una factura') + ' con ese N°, cliente y tipo en ' + area + '. No se agrego (duplicado).'); return }
    const { plazo: _plazoDelFormulario, ...datos } = f
    const neto = esNCForm ? -nt : nt
    const ficha = { id: 'f' + Date.now(), ...datos, neto, monto: f.iva === 'exenta' ? neto : brutoDe(neto), tipoDoc: esNCForm ? '61' : '33', notaCredito: esNCForm, anulaFolio: esNCForm ? String(f.anulaFolio || '').trim() : '', estado: esNCForm ? 'Pagado' : datos.estado }
    // La NC queda anotada en la factura que rebaja (ncAplicadas): el saldo de esa factura baja solo
    setLista([ficha, ...(esNCForm ? aplicarNCEnLista(lista, ficha) : lista)])
    if (facturaPdf) subirFacturaADrive(f, facturaPdf)
    setF(nueva()); setCreando(false); setFacturaPdf(null)
  }
  // Al cambiar el neto, recalcula el bruto automáticamente (IVA 19%) —
  // monto depende también de si la factura es exenta (x.iva), por eso se
  // busca la fila actual en vez de armar un objeto con solo el neto.
  const setNeto = (id, valor) => {
    const x = lista.find(r => r.id === id)
    const nt = x && esFichaNC(x) ? -Math.abs(num(valor)) : num(valor)
    guardarCambiosFactura(id, { neto: nt, monto: montoFacturaDe({ ...(x || {}), neto: nt }) })
  }
  // Registrar/borrar un abono: trae lo más fresco de la nube antes de
  // escribir (mismo patrón agregarAArray de OTModule.jsx) porque un abono
  // es dinero real — no queremos partir de una copia vieja de la factura
  // si alguien más la editó mientras tanto.
  const [expandido, setExpandido] = useState(null)
  // Cambiar la factura a la que rebaja una nota de crédito ya cargada: se saca de la anterior y se anota en la nueva
  const vincularNC = (x, folio) => { const nc = { ...x, anulaFolio: String(folio || '').trim() }; setLista(aplicarNCEnLista(lista, nc).map(y => y.id === x.id ? nc : y)) }
  const agregarAbono = async (id, abono) => {
    try { await pullState() } catch (e) {}
    let fresco = null
    try { fresco = JSON.parse(localStorage.getItem('serein_facturas') || 'null') } catch (e) {}
    const baseFacturas = fresco && typeof fresco === 'object' ? fresco : (facturas || {})
    const baseLista = baseFacturas[area] || []
    setLista(baseLista.map(x => x.id === id ? { ...x, abonos: [...(x.abonos || []), abono] } : x))
  }
  const eliminarAbono = async (id, abonoId) => {
    if (!window.confirm('¿Eliminar este abono?')) return
    try { await pullState() } catch (e) {}
    let fresco = null
    try { fresco = JSON.parse(localStorage.getItem('serein_facturas') || 'null') } catch (e) {}
    const baseFacturas = fresco && typeof fresco === 'object' ? fresco : (facturas || {})
    const baseLista = baseFacturas[area] || []
    setLista(baseLista.map(x => x.id === id ? { ...x, abonos: (x.abonos || []).filter(a => a.id !== abonoId) } : x))
  }
  // Nombres para autocompletar el cliente: contactos + los ya usados en el área
  const sugerencias = [...new Set([...(clientesSugeridos || []), ...lista.map(x => x.cliente).filter(Boolean)])].sort((a, b) => a.localeCompare(b))

  // Importar facturas desde Excel (.xlsx / .xlsm). Lee la hoja del área o la primera.
  function importarExcel(file) {
    const toInt = v => { const n = Math.round(Number(v)); return isNaN(n) ? num(v) : n }
    const excelDate = v => {
      if (v == null || v === '') return ''
      if (typeof v === 'number') { const d = new Date(Math.round((v - 25569) * 86400 * 1000)); return isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10) }
      const m = String(v).match(/(\d{4})-(\d{2})-(\d{2})/); return m ? m[0] : ''
    }
    const estadoN = v => { const t = norm(v); if (t.includes('pag')) return 'Pagado'; if (t.includes('factor')) return 'Factoring'; if (t.includes('venc')) return 'Vencida'; if (t.includes('anul')) return 'Anulada'; return 'Pendiente' }
    const reader = new FileReader()
    reader.onload = ev => {
      try {
        const wb = XLSX.read(ev.target.result, { type: 'array' })
        const sheet = wb.SheetNames.find(n => norm(n).trim() === norm(area).trim()) || wb.SheetNames[0]
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, raw: true, blankrows: false })
        if (!rows.length) return
        const hdr = (rows[0] || []).map(h => norm(h).trim())
        const col = (...nn) => { for (const nm of nn) { const i = hdr.findIndex(h => h.includes(nm)); if (i >= 0) return i } return -1 }
        const ci = { fecha: col('fecha'), doc: col('documento'), cli: col('cliente'), neto: col('venta neta', 'neto'), total: col('total'), oc: col('oc'), ent: col('entidad'), venc: col('vencimiento'), est: col('estado'), obs: col('observaci') }
        const nuevas = []
        for (let r = 1; r < rows.length; r++) {
          const row = rows[r]; if (!row) continue
          const numero = String(row[ci.doc] ?? '').replace(/\.0$/, '').trim()
          const cliente = String(row[ci.cli] ?? '').trim()
          if (!numero && !cliente) continue
          nuevas.push({ id: 'imp' + r, numero, cliente, ot: String(row[ci.oc] ?? '').trim(), fecha_emision: excelDate(row[ci.fecha]), neto: toInt(row[ci.neto]) || toInt(row[ci.total]), monto: toInt(row[ci.total]) || toInt(row[ci.neto]), estado: estadoN(row[ci.est]), fecha_pago: '', banco: String(row[ci.ent] ?? '').trim(), vencimiento: excelDate(row[ci.venc]), comentarios: String(row[ci.obs] ?? '').trim() })
        }
        if (!nuevas.length) { window.alert('No se encontraron facturas en la hoja "' + sheet + '".'); return }
        if (window.confirm('Se importarán ' + nuevas.length + ' facturas de la hoja "' + sheet + '" y reemplazarán las de ' + area + '. ¿Continuar?')) { const vistos = new Set(); const sinDup = nuevas.filter(x => { const k = claveFacturaDup(x); if (vistos.has(k)) return false; vistos.add(k); return true }); if (sinDup.length < nuevas.length) window.alert('Se omitieron ' + (nuevas.length - sinDup.length) + ' factura(s) duplicada(s) en el archivo.'); setLista(sinDup) }
      } catch (err) { window.alert('No se pudo leer el Excel: ' + err) }
    }
    reader.readAsArrayBuffer(file)
  }

  const clientesUnicos = [...new Set(lista.map(x => x.cliente).filter(Boolean))].sort((a, b) => a.localeCompare(b))
  const proyectosUnicos = [...new Set(lista.map(x => (x.proyecto || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b))
  // De más reciente a más antigua: primero por fecha de emisión, y a
  // igual fecha, por N° de factura (el que tenga el folio más alto es el
  // que se ingresó al final) — así las últimas facturas cargadas quedan
  // siempre arriba, sin importar si llegaron manuales o desde el Libro de
  // Ventas.
  const mostradas = lista.filter(x =>
    (!busca || (norm(x.numero) + ' ' + norm(x.cliente) + ' ' + norm(x.ot) + ' ' + norm(x.oc) + ' ' + norm(x.nv) + ' ' + norm(x.cc)).includes(norm(busca))) &&
    (!fCli || x.cliente === fCli) &&
    (!fEst || x.estado === fEst) &&
    (!fMes || (x.fecha_emision || '').slice(0, 7) === fMes) &&
    (!fProy || (x.proyecto || '').trim() === fProy)
  ).sort((a, b) => String(b.fecha_emision || '').localeCompare(String(a.fecha_emision || '')) || String(b.numero || '').localeCompare(String(a.numero || ''), undefined, { numeric: true }))
  const hayFiltro = busca || fCli || fEst || fMes || fProy
  const pg = paginar(mostradas, page)
  const [sel, setSel] = useState(() => new Set())
  const toggleSel = id => setSel(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const toggleTodas = () => setSel(s => s.size === mostradas.length ? new Set() : new Set(mostradas.map(x => x.id)))
  // Las facturas con origen "libroVentas" se vuelven a crear solas cada vez
  // que alguien abre el Libro de Ventas (esa pantalla sincroniza hacia acá
  // toda venta con área asignada). Antes, borrarlas aquí no servía de nada:
  // quedaban borradas un rato y volvían a aparecer en la próxima sincronización,
  // porque el registro de origen en el Libro de Ventas seguía existiendo.
  // Ahora, además de borrarlas de esta lista, se guarda su libroId en una
  // lista de "no volver a traer" que LibroVentasModule.jsx respeta — el
  // borrado queda definitivo sin tocar el Libro de Ventas en sí.
  const eliminarSel = () => {
    if (!sel.size) return
    if (!window.confirm('Se eliminaran ' + sel.size + ' factura(s) del area ' + area + '. Esta accion no se puede deshacer. Continuar?')) return
    const idsLibro = mostradas.filter(x => sel.has(x.id) && x.origen === 'libroVentas' && x.libroId).map(x => x.libroId)
    eliminarFresco(baseLista => baseLista.filter(x => !sel.has(x.id)))
    ocultarFacturasDeLibro(idsLibro, pushState)
    setSel(new Set())
  }
  // Marcar varias facturas como pagadas de una sola vez — mismo patron
  // "pull-fresh antes de escribir" que eliminarFresco(), para no pisar
  // cambios de otra persona si alguien mas edito facturas de esta misma
  // area mientras tanto. Si una factura no tenia fecha de pago cargada, se
  // le pone la de hoy (nunca pisa una fecha de pago que ya estaba puesta).
  const marcarPagadasSel = () => {
    if (!sel.size) return
    if (!window.confirm('Se marcaran ' + sel.size + ' factura(s) como Pagada en ' + area + '. Continuar?')) return
    const hoyISO = (() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') })()
    eliminarFresco(baseLista => baseLista.map(x => sel.has(x.id) ? { ...x, estado: 'Pagado', fecha_pago: x.fecha_pago || hoyISO } : x))
    setSel(new Set())
  }
  // Detecta posibles duplicados dentro de esta área — mismo criterio
  // (folio+cliente+tipo de documento) que ya bloquea el alta manual en
  // agregar(), pero acá barre TODA la lista ya cargada, incluida la que
  // se sincroniza sola desde el Libro de Ventas (esa vía no pasa por ese
  // bloqueo, así que ahí sí pueden colarse duplicados reales). Nunca
  // borra directo: arma grupos con una preselección razonable (conserva
  // la que tenga más abonos o esté marcada Pagada — nunca la que tiene
  // plata registrada encima) para que la persona revise y confirme.
  const [duplicados, setDuplicados] = useState(null)
  const detectarDuplicados = () => {
    const grupos = {}
    lista.forEach(x => { const k = claveFacturaDup(x); (grupos[k] = grupos[k] || []).push(x) })
    const conDuplicados = Object.values(grupos).filter(g => g.length > 1).map(g => {
      const puntuar = x => (x.abonos || []).length * 10 + (x.estado === 'Pagado' ? 5 : 0) + (x.fecha_pago ? 1 : 0)
      const ordenadas = [...g].sort((a, b) => puntuar(b) - puntuar(a))
      return ordenadas.map((x, i) => ({ ...x, _eliminar: i > 0 }))
    })
    if (!conDuplicados.length) { window.alert('No se encontraron facturas duplicadas en ' + area + ' (mismo N°, cliente y tipo de documento).'); return }
    setDuplicados(conDuplicados)
  }
  const toggleEliminarDup = (gi, fi) => setDuplicados(gs => gs.map((g, i) => i !== gi ? g : g.map((x, j) => j === fi ? { ...x, _eliminar: !x._eliminar } : x)))
  const confirmarEliminarDuplicados = () => {
    const aEliminar = new Set(duplicados.flat().filter(x => x._eliminar).map(x => x.id))
    if (!aEliminar.size) { setDuplicados(null); return }
    if (!window.confirm('Se eliminaran ' + aEliminar.size + ' factura(s) duplicada(s) en ' + area + '. Esta accion no se puede deshacer. Continuar?')) return
    const idsLibro = lista.filter(x => aEliminar.has(x.id) && x.origen === 'libroVentas' && x.libroId).map(x => x.libroId)
    eliminarFresco(baseLista => baseLista.filter(x => !aEliminar.has(x.id)))
    ocultarFacturasDeLibro(idsLibro, pushState)
    setDuplicados(null)
  }
  const vaciarArea = () => {
    if (!lista.length) return
    if (!window.confirm('Se eliminaran TODAS las facturas del area ' + area + ' (' + lista.length + '). Esta accion no se puede deshacer. Continuar?')) return
    if (!window.confirm('Confirmacion final: vaciar por completo las facturas de ' + area + '?')) return
    const idsLibro = lista.filter(x => x.origen === 'libroVentas' && x.libroId).map(x => x.libroId)
    eliminarFresco(() => [])
    ocultarFacturasDeLibro(idsLibro, pushState)
    setSel(new Set())
  }
  const descargarInforme = () => {
    const elegidas = mostradas.filter(x => sel.has(x.id))
    if (!elegidas.length) return
    descargarInformeFacturas(elegidas.map(x => ({
      folio: x.numero,
      cliente: x.cliente,
      fechaEmision: x.fecha_emision,
      ot: x.ot,
      oc: x.oc,
      nv: x.nv,
      ventaNeta: enteroDe(x.neto),
      iva: ivaFacturaDe(x),
      total: montoFacturaDe(x),
      fechaVencimiento: x.vencimiento,
      estado: x.estado,
      abonos: abonoTotalDe(x),
      saldoPendiente: saldoPendienteDe(x).bruto,
      banco: x.banco,
      factoringEntidad: x.estado === 'Factoring' ? ((params.factoring || []).find(ff => ff.id === x.factoringId) || {}).nombre : '',
      factoringPlazo: x.estado === 'Factoring' ? x.dias : null,
    })))
  }
  // El N° de factura va aparte, como primera columna fija junto a la casilla (ver FIJA_TD): por eso no está en esta lista.
  const headers = ['Cliente', 'OT', 'OC', 'Centro de costo', ...(esIstria ? ['Proyecto'] : []), 'NV', 'Emisión', 'Plazo (días)', 'Vencimiento', 'Neto', 'IVA', 'Total', `PPM ${ppmPct}%`, 'Estado', 'Medio de pago', 'Abonos', 'Saldo pendiente', 'Fecha pago', 'Banco depósito', 'Comentarios', 'Vendedor', 'Comisión', '']
  // Notas de crédito: rebajan a su factura una sola vez (ver notasCredito.js)
  const apNC = foliosNCAplicados(lista)
  const nNC = mostradas.filter(esFichaNC).length
  const totalMonto = mostradas.reduce((a, x) => a + brutoVentaDe(x, apNC, montoFacturaDe), 0)
  const saldoPendienteTotal = mostradas.reduce((a, x) => a + saldoPendienteDe(x).bruto, 0)
  const cobrado = totalMonto - saldoPendienteTotal
  const totalComision = mostradas.reduce((a, x) => a + comisionDe(x), 0)
  const totalNeto = mostradas.reduce((a, x) => a + netoVentaDe(x, apNC), 0)
  const totalPPM = Math.round(totalNeto * (ppmPct / 100))
  const totalPerdFact = mostradas.reduce((a, x) => a + perdidaFactoringFactura(x, params), 0)
  const ventasMario = mostradas.filter(x => x.vendedor === 'Mario').reduce((a, x) => a + netoVentaDe(x, apNC), 0)
  // Istria: total vendido (neto) por proyecto/NV etiquetado (ej. Equipex)
  const ventasPorProyecto = esIstria ? Object.entries(mostradas.reduce((acc, x) => { const p = (x.proyecto || '').trim(); if (p) acc[p] = (acc[p] || 0) + (x.neto || 0); return acc }, {})).sort((a, b) => b[1] - a[1]) : []

  return (
    <div style={{ marginTop: 16 }}>
      <FlujoPorPercibir lista={lista} />
      <CobrosPorVencer lista={lista} area={area} clientes={clientes} onAviso={(x, aviso) => guardarCambiosFactura(x.id, { avisosCobro: [...(x.avisosCobro || []), aviso].slice(-20) })} onGuardarCorreo={setContactos ? (nombre, correo) => guardarCorreoCliente(contactos, setContactos, nombre, correo) : null} />
      <div style={{ background: '#fff', border: '1px solid #DFE4EA', borderTop: `3px solid ${C.teal}` }}>
        <div style={{ padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, borderBottom: '1px solid #DFE4EA' }}>
          <span style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 14, textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 6 }}><Receipt size={15} /> Facturas · {area}</span>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 12, color: C.gris, flexWrap: 'wrap' }}>
            <span>{hayFiltro ? `${mostradas.length} de ${lista.length}` : lista.length - nNC} facturas{nNC > 0 && <span style={{ color: C.rojo }}> · {nNC} nota{nNC === 1 ? '' : 's'} de crédito</span>}</span>
            <span>Total: <b style={{ color: C.carbon }}>{clp(totalMonto)}</b></span>
            <span>Cobrado: <b style={{ color: C.verde }}>{clp(cobrado)}</b></span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>Comisión Mario
              <input value={comisionPct} onChange={e => setComisionPct(parseFloat(String(e.target.value).replace(',', '.')) || 0)} style={{ ...inp, width: 46, textAlign: 'right' }} />%
              {totalComision > 0 && <b style={{ color: C.rojo }}>= {clp(totalComision)}</b>}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>PPM
              <input value={ppmPct} onChange={e => setPpmPct(parseFloat(String(e.target.value).replace(',', '.')) || 0)} style={{ ...inp, width: 46, textAlign: 'right' }} />%
              <b style={{ color: C.teal }}>= {clp(totalPPM)}</b>
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, border: '1px solid #DFE4EA', padding: '2px 6px' }}>
              <Search size={13} color={C.gris} />
              <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar N°/cliente/OT/OC/NV…" style={{ border: 'none', outline: 'none', fontSize: 12.5, width: 130 }} />
            </div>
            <select value={fCli} onChange={e => setFCli(e.target.value)} style={inp}><option value="">Todos los clientes</option>{clientesUnicos.map(c => <option key={c} value={c}>{c}</option>)}</select>
            <select value={fEst} onChange={e => setFEst(e.target.value)} style={inp}><option value="">Todos los estados</option>{ESTADOS.map(s => <option key={s} value={s}>{s}</option>)}</select>
            <input type="month" value={fMes} onChange={e => setFMes(e.target.value)} style={inp} title="Filtrar por mes de emisión" />
            {esIstria && <select value={fProy} onChange={e => setFProy(e.target.value)} style={inp} title="Filtrar por proyecto"><option value="">Todos los proyectos</option>{proyectosUnicos.map(p => <option key={p} value={p}>{p}</option>)}</select>}
            {hayFiltro && <button onClick={() => { setBusca(''); setFCli(''); setFEst(''); setFMes(''); setFProy('') }} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '5px 8px', cursor: 'pointer', fontSize: 12 }}>Limpiar</button>}
            <input ref={fileRef} type="file" accept=".xlsx,.xlsm,.xls" style={{ display: 'none' }} onChange={e => { const file = e.target.files[0]; if (file) importarExcel(file); e.target.value = '' }} />
            <button onClick={() => fileRef.current && fileRef.current.click()} style={{ background: C.carbon, color: '#fff', border: 'none', padding: '6px 12px', cursor: 'pointer', fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Upload size={13} /> Importar Excel</button>
            <input ref={fileFacturaRef} type="file" accept="application/pdf,image/*" style={{ display: 'none' }} onChange={subirYLeerFactura} disabled={subiendoPdf} />
            <button onClick={() => fileFacturaRef.current && fileFacturaRef.current.click()} disabled={subiendoPdf} style={{ background: subiendoPdf ? '#9AA3AD' : C.teal, color: '#fff', border: 'none', padding: '6px 12px', cursor: subiendoPdf ? 'default' : 'pointer', fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><FileText size={13} /> {subiendoPdf ? 'Leyendo…' : 'Subir factura (PDF)'}</button>
            {!creando && <button onClick={() => setCreando(true)} style={{ background: C.teal, color: '#fff', border: 'none', padding: '6px 12px', cursor: 'pointer', fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Plus size={13} /> Nueva factura</button>}
          </div>
        </div>
        {(errorPdf || msgDrive) && (
          <div style={{ padding: '6px 16px', fontSize: 12, color: errorPdf ? C.rojo : C.verde, borderBottom: '1px solid #DFE4EA' }}>{errorPdf || msgDrive}</div>
        )}

        <div style={{ padding: '10px 16px', display: 'flex', gap: 26, flexWrap: 'wrap', borderBottom: '1px solid #DFE4EA', background: '#F2F4F7' }}>
          <div>
            <div style={{ fontSize: 11, color: C.gris, textTransform: 'uppercase' }}>Ventas Mario (neto)</div>
            <div style={{ fontFamily: SEREIN.fontDisplay, fontSize: 20, fontWeight: 600, color: C.carbon }}>{clp(ventasMario)}</div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: C.gris, textTransform: 'uppercase' }}>Comisión Mario ({comisionPct}%)</div>
            <div style={{ fontFamily: SEREIN.fontDisplay, fontSize: 20, fontWeight: 600, color: totalComision > 0 ? C.rojo : C.gris }}>{clp(totalComision)}</div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: C.gris, textTransform: 'uppercase' }}>Pérdida factoring</div>
            <div style={{ fontFamily: SEREIN.fontDisplay, fontSize: 20, fontWeight: 600, color: totalPerdFact > 0 ? C.rojo : C.gris }}>{clp(totalPerdFact)}</div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: C.gris, textTransform: 'uppercase' }}>PPM ({ppmPct}%)</div>
            <div style={{ fontFamily: SEREIN.fontDisplay, fontSize: 20, fontWeight: 600, color: C.teal }}>{clp(totalPPM)}</div>
          </div>
        </div>

        {esIstria && ventasPorProyecto.length > 0 && (
          <div style={{ padding: '10px 16px', borderBottom: '1px solid #DFE4EA', background: '#F2F4F7' }}>
            <div style={{ fontSize: 11, color: C.gris, textTransform: 'uppercase', fontWeight: 600, marginBottom: 6 }}>Ventas por Proyecto / NV (neto) — trabajos facturados en Santa Rosa</div>
            <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
              {ventasPorProyecto.map(([p, v]) => (
                <div key={p} style={{ borderLeft: `3px solid ${C.teal}`, paddingLeft: 8 }}>
                  <div style={{ fontSize: 12, color: C.carbon, fontWeight: 600 }}>{p}</div>
                  <div style={{ fontFamily: SEREIN.fontDisplay, fontSize: 18, fontWeight: 600, color: C.teal }}>{clp(v)}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {duplicados && (
          <div style={{ background: '#FFF7E6', padding: 12, borderBottom: '1px solid #DFE4EA' }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>{duplicados.length} grupo(s) de posibles duplicadas en {area}</div>
            <div style={{ fontSize: 11.5, color: C.gris, marginBottom: 10 }}>Mismo N° de factura, cliente y tipo de documento. Se preseleccionó para eliminar la que tiene menos abonos/estado de pago registrado — revisa antes de confirmar, puedes destildar cualquiera.</div>
            {duplicados.map((grupo, gi) => (
              <div key={gi} style={{ background: '#fff', border: '1px solid #DFE4EA', borderRadius: 6, padding: 10, marginBottom: 8 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead><tr style={{ borderBottom: '1px solid #DFE4EA' }}>{['', 'Folio', 'Cliente', 'OT', 'Fecha', 'Neto', 'Estado', 'Abonos', 'Origen'].map((h, i) => <th key={i} style={{ textAlign: 'left', padding: '3px 6px', fontSize: 10, color: C.gris, textTransform: 'uppercase' }}>{h}</th>)}</tr></thead>
                  <tbody>
                    {grupo.map((x, fi) => (
                      <tr key={x.id} style={{ borderBottom: fi < grupo.length - 1 ? '1px solid #EEE9DF' : 'none' }}>
                        <td style={{ padding: '3px 6px' }}><input type="checkbox" checked={x._eliminar} onChange={() => toggleEliminarDup(gi, fi)} /></td>
                        <td style={{ padding: '3px 6px', fontWeight: 600 }}>{x.numero}</td>
                        <td style={{ padding: '3px 6px' }}>{x.cliente}</td>
                        <td style={{ padding: '3px 6px' }}>{x.ot || '—'}</td>
                        <td style={{ padding: '3px 6px' }}>{x.fecha_emision || '—'}</td>
                        <td style={{ padding: '3px 6px' }}>{clp(x.neto)}</td>
                        <td style={{ padding: '3px 6px' }}>{x.estado}</td>
                        <td style={{ padding: '3px 6px' }}>{(x.abonos || []).length}</td>
                        <td style={{ padding: '3px 6px', color: C.gris }}>{x.origen === 'libroVentas' ? 'Libro de Ventas' : 'Manual'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
            <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
              <button onClick={confirmarEliminarDuplicados} style={{ background: C.rojo, color: '#fff', border: 'none', padding: '7px 14px', borderRadius: 6, fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>Eliminar tildadas</button>
              <button onClick={() => setDuplicados(null)} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '7px 12px', borderRadius: 6, fontSize: 12.5, cursor: 'pointer' }}>Cancelar</button>
            </div>
          </div>
        )}

        {creando && (
          <div style={{ background: '#F2F4F7', padding: 12, borderBottom: '1px solid #DFE4EA' }}>
            {facturaPdf && (
              <div style={{ fontSize: 11.5, color: C.teal, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 5 }}>
                <FileText size={13} /> {facturaPdf.filename} — se subirá a Drive en VENTAS/{f.ot || 'Sin OT'} al confirmar. Completa cliente y OT antes de agregar.
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px,1fr))', gap: 8 }}>
              <select style={{ ...inp, background: f.tipoDoc === '61' ? '#FCEBEA' : '#fff', color: f.tipoDoc === '61' ? C.rojo : C.carbon, fontWeight: 600 }} value={f.tipoDoc || '33'} onChange={e => setF({ ...f, tipoDoc: e.target.value })} title="Tipo de documento"><option value="33">Factura</option><option value="61">Nota de crédito (rebaja una factura)</option></select>
              <input style={inp} placeholder={f.tipoDoc === '61' ? 'N° nota de crédito *' : 'N° factura *'} value={f.numero} onChange={e => setF({ ...f, numero: e.target.value })} />
              {f.tipoDoc === '61' && <input style={{ ...inp, borderColor: C.rojo }} placeholder="N° de la factura que anula o rebaja" list={dlFolioId} value={f.anulaFolio || ''} onChange={e => setF({ ...f, anulaFolio: e.target.value })} title="La nota de crédito se descuenta del saldo de esa factura" />}
              <input style={inp} placeholder="Cliente" list={dlId} value={f.cliente} onChange={e => setF({ ...f, cliente: e.target.value })} />
              <input style={inp} placeholder="OT" list={dlOtId} value={f.ot} onChange={e => setF({ ...f, ot: e.target.value, cc: '' })} />
              <input style={inp} placeholder="Orden de compra" value={f.oc} onChange={e => setF({ ...f, oc: e.target.value })} />
              <select style={inp} value={f.cc || ''} onChange={e => setF({ ...f, cc: e.target.value })} disabled={ccsDeOT(f.ot).length === 0}><option value="">{ccsDeOT(f.ot).length ? 'Centro de costo…' : 'Sin CC (elige OT)'}</option>{ccsDeOT(f.ot).map(c => <option key={c.id} value={c.id}>{c.id} · {c.nombre}</option>)}</select>
              {esIstria && <input style={inp} placeholder="Proyecto (nombre)" value={f.proyecto} onChange={e => setF({ ...f, proyecto: e.target.value })} />}
              <input style={inp} placeholder="NV (codigo)" value={f.nv} onChange={e => setF({ ...f, nv: e.target.value })} />
              <select style={inp} value={f.medioPago || ''} onChange={e => setF({ ...f, medioPago: e.target.value })}>{MEDIOS_PAGO.map(m => <option key={m} value={m}>{m || 'Medio de pago…'}</option>)}</select>
              {f.medioPago === 'Cheque' && <input style={inp} placeholder="N° cheque" value={f.numeroCheque} onChange={e => setF({ ...f, numeroCheque: e.target.value })} />}
              <label style={{ fontSize: 11, color: C.gris }}>Emisión<input type="date" style={{ ...inp, width: '100%' }} value={f.fecha_emision} onChange={e => setFFecha('fecha_emision', e.target.value)} /></label>
              <label style={{ fontSize: 11, color: C.gris }}>Plazo de pago (días)<input type="number" min="0" max={PLAZO_MAX} list={dlPlazoId} style={{ ...inp, width: '100%' }} value={f.plazo} onChange={e => setFFecha('plazo', e.target.value)} placeholder="30" title="El vencimiento se calcula solo desde la emisión" /></label>
              <label style={{ fontSize: 11, color: C.gris }}>Vencimiento<input type="date" style={{ ...inp, width: '100%' }} value={f.vencimiento} onChange={e => setFFecha('vencimiento', e.target.value)} /></label>
              <input style={inp} placeholder="Neto CLP *" value={f.neto} onChange={e => setF({ ...f, neto: e.target.value })} /><select style={inp} value={f.iva} onChange={e => setF({ ...f, iva: e.target.value })}><option value="afecta">Afecta (con IVA)</option><option value="exenta">Exenta (sin IVA)</option></select>
              <div style={{ ...inp, background: '#E2E7EC', color: C.gris, display: 'flex', alignItems: 'center', whiteSpace: 'nowrap' }}>IVA {clp(f.iva === 'exenta' ? 0 : ivaDe(f.neto))} · Total <b style={{ color: C.carbon, marginLeft: 4 }}>{clp(f.iva === 'exenta' ? num(f.neto) : brutoDe(f.neto))}</b></div>
              <select style={inp} value={f.vendedor} onChange={e => setF({ ...f, vendedor: e.target.value })}>{VENDEDORES.map(v => <option key={v} value={v}>Vendedor: {v}</option>)}</select>
            </div>
            <input style={{ ...inp, width: '100%', marginTop: 8 }} placeholder="Observación / comentario (opcional)" value={f.comentarios} onChange={e => setF({ ...f, comentarios: e.target.value })} />
            <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
              <button onClick={agregar} style={{ background: C.verde, color: '#fff', border: 'none', padding: '7px 14px', cursor: 'pointer', fontSize: 13 }}>Agregar</button>
              <button onClick={() => { setF(nueva()); setCreando(false); setFacturaPdf(null) }} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '7px 12px', cursor: 'pointer', fontSize: 13 }}>Cancelar</button>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '0 12px 10px' }}>
          <span style={{ fontSize: 12.5, color: C.gris }}>{sel.size} seleccionada(s)</span>
          <button onClick={descargarInforme} disabled={!sel.size} style={{ border: 'none', padding: '7px 12px', borderRadius: 6, fontWeight: 700, fontSize: 12.5, background: sel.size ? C.azul : '#DFE4EA', color: sel.size ? '#fff' : C.gris, cursor: sel.size ? 'pointer' : 'default' }}>Descargar informe PDF</button>
          <button onClick={marcarPagadasSel} disabled={!sel.size} style={{ border: 'none', padding: '7px 12px', borderRadius: 6, fontWeight: 700, fontSize: 12.5, background: sel.size ? C.verde : '#DFE4EA', color: sel.size ? '#fff' : C.gris, cursor: sel.size ? 'pointer' : 'default' }}>Marcar pagadas</button>
          <button onClick={eliminarSel} disabled={!sel.size} style={{ border: 'none', padding: '7px 12px', borderRadius: 6, fontWeight: 700, fontSize: 12.5, background: sel.size ? C.rojo : '#DFE4EA', color: sel.size ? '#fff' : C.gris, cursor: sel.size ? 'pointer' : 'default' }}>Eliminar seleccionadas</button>
          <button onClick={vaciarArea} disabled={!lista.length} style={{ background: 'transparent', border: '1px solid ' + C.rojo, color: C.rojo, padding: '7px 12px', borderRadius: 6, fontSize: 12.5, fontWeight: 700, cursor: lista.length ? 'pointer' : 'default' }}>Vaciar area {area}</button>
          <button onClick={detectarDuplicados} disabled={!lista.length} style={{ background: 'transparent', border: '1px solid ' + C.azul, color: C.azul, padding: '7px 12px', borderRadius: 6, fontSize: 12.5, fontWeight: 700, cursor: lista.length ? 'pointer' : 'default' }}>Detectar duplicadas</button>
        </div>
        <div style={{ overflowX: 'auto', padding: '12px 12px 12px 0' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead><tr style={{ borderBottom: '1px solid #E4E8ED' }}>
              <th style={{ ...FIJA_TH, textAlign: 'left', padding: '5px 6px 5px 18px', fontSize: 10.5, color: C.gris, textTransform: 'uppercase', whiteSpace: 'nowrap' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><input type="checkbox" checked={mostradas.length > 0 && sel.size === mostradas.length} onChange={toggleTodas} aria-label="Seleccionar todas" />N° factura</span>
              </th>
              {headers.map((h, i) => (
                <th key={i} style={{ textAlign: ['Neto', 'IVA', 'Total', 'Comisión', 'Abonos', 'Saldo pendiente'].includes(h) || h.startsWith('PPM') ? 'right' : 'left', padding: '5px 6px', fontSize: 10.5, color: C.gris, textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
              ))}
            </tr></thead>
            <tbody>
              {pg.items.map(x => {
                const facs = params.factoring || []
                const fSel = facs.find(ff => ff.id === x.factoringId) || facs[0]
                const perd = x.estado === 'Factoring' ? calcularPerdidaFactoring(montoFacturaDe(x), x.dias || 30, x.diasMora || 0, fSel) : null
                return (
                <React.Fragment key={x.id}>
                <tr style={{ borderBottom: '1px solid #DFE4EA', opacity: x.estado === 'Anulada' ? 0.5 : 1, background: esFichaNC(x) ? '#FFF6F5' : undefined }}>
                  <td style={{ ...FIJA_TD, padding: '4px 6px 4px 18px' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <input type="checkbox" checked={sel.has(x.id)} onChange={() => toggleSel(x.id)} aria-label={'Seleccionar factura ' + (x.numero || '')} />
                      <input value={x.numero} onChange={e => actualizar(x.id, 'numero', e.target.value)} style={{ ...inp, width: 80, fontWeight: 600 }} aria-label="N° factura" />
                      {esFichaNC(x) && <span title={'Nota de crédito' + (x.anulaFolio ? ' · rebaja la factura ' + x.anulaFolio : ' · sin factura asociada: resta de la venta')} style={{ fontSize: 10, background: '#FCEBEA', color: C.rojo, padding: '1px 5px', fontWeight: 700 }}>NC</span>}
                    </span>
                  </td>
                  <td style={{ padding: '4px 6px' }}><input value={x.cliente} list={dlId} onChange={e => actualizar(x.id, 'cliente', e.target.value)} style={{ ...inp, width: 150 }} /></td>
                  <td style={{ padding: '4px 6px' }}><input value={x.ot} list={dlOtId} onChange={e => actualizar(x.id, 'ot', e.target.value)} placeholder="OT" style={{ ...inp, width: 90 }} /></td>
                  <td style={{ padding: '4px 6px' }}><span style={{ display: 'inline-flex', alignItems: 'center' }}>{puntoOC(x)}<input value={x.oc || ''} onChange={e => actualizar(x.id, 'oc', e.target.value)} placeholder="Orden de compra" style={{ ...inp, width: 110 }} /></span></td>
                  <td style={{ padding: '4px 6px' }}><select value={x.cc || ''} onChange={e => actualizar(x.id, 'cc', e.target.value)} disabled={ccsDeOT(x.ot).length === 0} style={{ ...inp, width: 150 }}><option value="">{ccsDeOT(x.ot).length ? 'Sin imputar' : '—'}</option>{ccsDeOT(x.ot).map(c => <option key={c.id} value={c.id}>{c.id} · {c.nombre}</option>)}</select></td>
                  {esIstria && <td style={{ padding: '4px 6px' }}><input value={x.proyecto || ''} onChange={e => actualizar(x.id, 'proyecto', e.target.value)} placeholder="Proyecto" style={{ ...inp, width: 130 }} /></td>}
                  <td style={{ padding: '4px 6px' }}><input value={x.nv || ''} onChange={e => actualizar(x.id, 'nv', e.target.value)} placeholder="NV" style={{ ...inp, width: 90 }} /></td>
                  <td style={{ padding: '4px 6px' }}><input type="date" value={x.fecha_emision} onChange={e => cambiarEmision(x, e.target.value)} style={{ ...inp, width: 130 }} /></td>
                  <td style={{ padding: '4px 6px' }}><input type="number" min="0" max={PLAZO_MAX} list={dlPlazoId} value={plazoDe(x.fecha_emision, x.vencimiento) ?? ''} onChange={e => cambiarPlazo(x, e.target.value)} placeholder="días" title="Días de plazo desde la emisión: el vencimiento se calcula solo" aria-label={'Plazo de pago en días de la factura ' + (x.numero || '')} style={{ ...inp, width: 76 }} /></td>
                  <td style={{ padding: '4px 6px' }}><input type="date" value={x.vencimiento || ''} onChange={e => actualizar(x.id, 'vencimiento', e.target.value)} title={diasMoraDe(x) != null ? 'Atrasada ' + diasMoraDe(x) + (diasMoraDe(x) === 1 ? ' día' : ' días') : 'Se calcula con el plazo; también puedes elegir la fecha directamente'} style={{ ...inp, width: 130, ...(diasMoraDe(x) != null ? { color: C.rojo, fontWeight: 600, borderColor: C.rojo } : {}) }} /></td>
                  <td style={{ padding: '4px 6px', textAlign: 'right' }}><input value={x.neto} onChange={e => setNeto(x.id, e.target.value)} style={{ ...inp, width: 100, textAlign: 'right' }} /></td>
                  <td style={{ padding: '4px 6px', textAlign: 'right', color: C.gris, whiteSpace: 'nowrap' }}>{clp(ivaFacturaDe(x))}</td>
                  <td style={{ padding: '4px 6px', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>{clp(montoFacturaDe(x))}</td>
                  <td style={{ padding: '4px 6px', textAlign: 'right', color: C.teal, whiteSpace: 'nowrap' }}>{clp(Math.round((x.neto || 0) * (ppmPct / 100)))}</td>
                  <td style={{ padding: '5px 6px' }}>
                    {esFichaNC(x) ? (
                      <div style={{ fontSize: 11.5, color: C.rojo, whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 4 }}>Nota de crédito · rebaja factura
                        <input value={x.anulaFolio || ''} list={dlFolioId} onChange={e => vincularNC(x, e.target.value)} placeholder="N°" title="N° de la factura que esta nota de crédito anula o rebaja (en esta área)" style={{ ...inp, width: 70 }} />
                      </div>
                    ) : (
                    <>
                    <select value={x.estado} onChange={e => actualizar(x.id, 'estado', e.target.value)} style={{ border: 'none', background: fondoEstado(x.estado), color: colorEstado(x.estado), padding: '3px 6px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                      {ESTADOS.map(s => <option key={s}>{s}</option>)}
                    </select>
                    {ncTotalDe(x) > 0 && <div style={{ fontSize: 10.5, color: C.rojo, fontWeight: 600, marginTop: 2 }}>{estadoPagoDe(x) === 'Anulada por NC' ? 'Anulada' : 'Rebajada'} por NC {(x.ncAplicadas || []).map(n => n.folio).join(', ')}</div>}
                    </>
                    )}
                  </td>
                  <td style={{ padding: '5px 6px' }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <select value={x.medioPago || ''} onChange={e => actualizar(x.id, 'medioPago', e.target.value)} style={{ ...inp, width: 110 }}>
                        {MEDIOS_PAGO.map(m => <option key={m} value={m}>{m || 'Medio de pago…'}</option>)}
                      </select>
                      {x.medioPago === 'Cheque' && <input value={x.numeroCheque || ''} onChange={e => actualizar(x.id, 'numeroCheque', e.target.value)} placeholder="N° cheque" style={{ ...inp, width: 100 }} />}
                    </div>
                  </td>
                  <td style={{ padding: '4px 6px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <button onClick={() => setExpandido(expandido === x.id ? null : x.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, color: abonoTotalDe(x) > 0 ? C.verde : C.gris, fontWeight: 600, textDecoration: 'underline', fontSize: 12.5 }}>
                      {clp(abonoTotalDe(x))}
                    </button>
                  </td>
                  <td style={{ padding: '4px 6px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <button onClick={() => setExpandido(expandido === x.id ? null : x.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, color: saldoPendienteDe(x).bruto > 0 ? C.rojo : C.verde, fontWeight: 600, textDecoration: 'underline', fontSize: 12.5 }}>
                      {clp(saldoPendienteDe(x).bruto)}
                    </button>
                    {ncTotalDe(x) > 0 && <div style={{ fontSize: 10.5, color: C.rojo, fontWeight: 500 }}>NC −{clp(ncTotalDe(x))}</div>}
                  </td>
                  <td style={{ padding: '5px 6px' }}><input type="date" value={x.fecha_pago} onChange={e => actualizar(x.id, 'fecha_pago', e.target.value)} style={{ ...inp, width: 130 }} /></td>
                  <td style={{ padding: '5px 6px' }}>
                    <input value={x.banco} onChange={e => actualizar(x.id, 'banco', e.target.value)} placeholder="Banco…" style={{ ...inp, width: 130 }} />
                  </td>
                  <td style={{ padding: '5px 6px' }}><input value={x.comentarios} onChange={e => actualizar(x.id, 'comentarios', e.target.value)} placeholder="Comentario…" style={{ ...inp, width: 150 }} /></td>
                  <td style={{ padding: '5px 6px' }}>
                    <select value={x.vendedor || 'General'} onChange={e => actualizar(x.id, 'vendedor', e.target.value)} style={{ ...inp, width: 92 }}>
                      {VENDEDORES.map(v => <option key={v}>{v}</option>)}
                    </select>
                  </td>
                  <td style={{ padding: '5px 6px', textAlign: 'right', color: comisionDe(x) > 0 ? C.rojo : C.gris, whiteSpace: 'nowrap' }}>{comisionDe(x) > 0 ? clp(comisionDe(x)) : '—'}</td>
                  <td style={{ padding: '5px 4px', textAlign: 'right' }}><button onClick={() => { if (!window.confirm(`¿Eliminar factura ${x.numero}?`)) return; if (x.origen === 'libroVentas' && x.libroId) ocultarFacturasDeLibro([x.libroId], pushState); eliminarFresco(baseLista => baseLista.filter(y => y.id !== x.id)) }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.rojo }}><Trash2 size={13} /></button></td>
                </tr>
                {x.estado === 'Factoring' && (
                  <tr style={{ background: '#FDECDD' }}>
                    <td colSpan={headers.length + 1} style={{ padding: '8px 10px' }}>
                      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 12 }}>
                        <span style={{ color: C.gris, fontWeight: 600 }}>Factoring:</span>
                        <select value={x.factoringId || (fSel ? fSel.id : '')} onChange={e => actualizar(x.id, 'factoringId', e.target.value)} style={inp}>
                          {facs.length === 0 && <option value="">(define en Parámetros)</option>}
                          {facs.map(ff => <option key={ff.id} value={ff.id}>{ff.nombre}</option>)}
                        </select>
                        <select value={x.dias || 30} onChange={e => actualizar(x.id, 'dias', parseInt(e.target.value))} style={inp}>
                          {CONDICIONES_DIAS.map(cd => <option key={cd.dias} value={cd.dias}>{cd.label}</option>)}
                        </select>
                        <input placeholder="Días mora" value={x.diasMora || ''} onChange={e => actualizar(x.id, 'diasMora', num(e.target.value))} style={{ ...inp, width: 90 }} />
                        <label style={{ display: 'flex', alignItems: 'center', gap: 4, color: C.gris }}>Cesión <input type="date" value={x.fechaCesion || ''} onChange={e => actualizar(x.id, 'fechaCesion', e.target.value)} style={inp} title="Fecha en que se cedió la factura al factoring" /></label>
                        {fSel && <span style={{ color: C.gris }} title="Tasas de la entidad (Parámetros › Factoring)">Tasa <b>{fSel.tasa}%</b>/mes · mora <b>{fSel.tasaMora}%</b>/mes · costo op {clp(fSel.costoOp || 0)}</span>}
                        {x.vencimiento && (() => { const d = diasParaVencer(x.vencimiento); return <span style={{ color: d !== null && d < 0 ? C.rojo : d !== null && d <= 15 ? '#C2570B' : C.gris, fontWeight: 600 }}>Vence {x.vencimiento.slice(8, 10)}/{x.vencimiento.slice(5, 7)} · {textoDiasParaVencer(d)}{d !== null && d < 0 ? ' (mora al factoring)' : ''}</span> })()}
                        <span style={{ color: C.rojo, fontWeight: 600 }}>Descuento factoring: {clp(perd ? perd.total : 0)}</span>
                        <span style={{ color: C.gris }}>(interés {clp(perd ? perd.interes : 0)} + costo op {clp(perd ? perd.costoOp : 0)}{perd && perd.mora ? ` + mora ${clp(perd.mora)}` : ''}) → Neto a recibir: <b style={{ color: C.carbon }}>{clp(montoFacturaDe(x) - (perd ? perd.total : 0))}</b></span>
                      </div>
                    </td>
                  </tr>
                )}
                {expandido === x.id && (
                  <tr style={{ background: '#F2F4F7' }}>
                    <td colSpan={headers.length + 1} style={{ padding: '8px 10px' }}>
                      <FilaAbonos x={x} onAgregar={abono => agregarAbono(x.id, abono)} onEliminar={abonoId => eliminarAbono(x.id, abonoId)} />
                    </td>
                  </tr>
                )}
                </React.Fragment>
              ) })}
              {mostradas.length === 0 && <tr><td colSpan={headers.length + 1} style={{ padding: 14, textAlign: 'center', color: '#9AA3AD' }}>{busca ? 'Sin resultados para la búsqueda.' : 'Sin facturas en esta área.'}</td></tr>}
            </tbody>
          </table>
          <div style={{ paddingLeft: 12 }}><Paginador page={pg.page} paginas={pg.paginas} total={pg.total} setPage={setPage} /></div>
        </div>
        <datalist id={dlId}>{sugerencias.map(s => <option key={s} value={s} />)}</datalist>
        <datalist id={dlOtId}>{otsActivas.map(o => <option key={o.etq} value={o.n}>{o.etq}</option>)}</datalist>
        <datalist id={dlFolioId}>{lista.filter(x => !esFichaNC(x)).map(x => <option key={x.id} value={x.numero}>{x.cliente}</option>)}</datalist>
        <datalist id={dlPlazoId}>{PLAZOS_SUGERIDOS.map(d => <option key={d} value={d}>{d === 0 ? 'Contado' : d + ' días'}</option>)}</datalist>
      </div>
      <div style={{ fontSize: 11, color: '#9AA3AD', marginTop: 6 }}>
        Estas facturas se llenarán automáticamente desde Defontana/SII cuando activemos la sincronización. Por ahora puedes cargarlas y editarlas a mano.
      </div>
    </div>
  )
}

// ————— Cobranza atrasada en vivo, con Boletín Comercial —————
const ESTADOS_PUBLICACION_FILTRO = ['No publicada', 'Pendiente de publicación', 'Publicada en Boletín Comercial', 'Retirada del Boletín Comercial']

export function CobranzaAtrasadaModule({ area, facturas, setFacturas, usuarioEmail = '' }) {
  const lista = (facturas && facturas[area]) || []
  const [fCliente, setFCliente] = useState('')
  const [fFolio, setFFolio] = useState('')
  const [fEmisionDesde, setFEmisionDesde] = useState('')
  const [fEmisionHasta, setFEmisionHasta] = useState('')
  const [fVencDesde, setFVencDesde] = useState('')
  const [fVencHasta, setFVencHasta] = useState('')
  const [fDiasMin, setFDiasMin] = useState('')
  const [fDiasMax, setFDiasMax] = useState('')
  const [fEstadoPago, setFEstadoPago] = useState('')
  const [fEstadoPub, setFEstadoPub] = useState('')
  const [publicando, setPublicando] = useState(null)

  // Único criterio de inclusión (spec): vencida, con saldo real pendiente,
  // no anulada — diasMoraDe() ya encapsula exactamente eso, devolviendo
  // null para cualquier factura que no deba aparecer aquí.
  const atrasadas = lista.filter(x => diasMoraDe(x) != null)
  const filtradas = atrasadas.filter(x => {
    const dias = diasMoraDe(x)
    if (fCliente && x.cliente !== fCliente) return false
    if (fFolio && !norm(x.numero).includes(norm(fFolio))) return false
    if (fEmisionDesde && (x.fecha_emision || '') < fEmisionDesde) return false
    if (fEmisionHasta && (x.fecha_emision || '') > fEmisionHasta) return false
    if (fVencDesde && (x.vencimiento || '') < fVencDesde) return false
    if (fVencHasta && (x.vencimiento || '') > fVencHasta) return false
    if (fDiasMin !== '' && dias < Number(fDiasMin)) return false
    if (fDiasMax !== '' && dias > Number(fDiasMax)) return false
    if (fEstadoPago && estadoPagoDe(x) !== fEstadoPago) return false
    if (fEstadoPub && estadoPublicacionDe(x) !== fEstadoPub) return false
    return true
  }).sort((a, b) => diasMoraDe(b) - diasMoraDe(a))

  const clientesUnicos = [...new Set(atrasadas.map(x => x.cliente).filter(Boolean))].sort((a, b) => a.localeCompare(b))
  const hayFiltro = fCliente || fFolio || fEmisionDesde || fEmisionHasta || fVencDesde || fVencHasta || fDiasMin !== '' || fDiasMax !== '' || fEstadoPago || fEstadoPub
  const limpiarFiltros = () => { setFCliente(''); setFFolio(''); setFEmisionDesde(''); setFEmisionHasta(''); setFVencDesde(''); setFVencHasta(''); setFDiasMin(''); setFDiasMax(''); setFEstadoPago(''); setFEstadoPub('') }

  // Trae lo más fresco antes de guardar la publicación — es un registro
  // legal/administrativo, no queremos pisar una edición concurrente.
  const escribirBoletin = async (id, boletin) => {
    try { await pullState() } catch (e) {}
    let fresco = null
    try { fresco = JSON.parse(localStorage.getItem('serein_facturas') || 'null') } catch (e) {}
    const baseFacturas = fresco && typeof fresco === 'object' ? fresco : (facturas || {})
    const baseLista = baseFacturas[area] || []
    const nuevo = { ...(facturas || {}), [area]: baseLista.map(x => x.id === id ? { ...x, boletin } : x) }
    try { localStorage.setItem('serein_facturas', JSON.stringify(nuevo)) } catch (e) {}
    setFacturas(nuevo)
    pushState()
  }

  const nEnCobranza = filtradas.filter(x => estadoCobranzaDe(x) === 'Cobranza atrasada').length
  const nCorrespondePublicar = filtradas.filter(x => estadoCobranzaDe(x) === 'Corresponde publicar').length

  // El informe PDF reporta exactamente lo que está filtrado en pantalla —
  // así "todas las vencidas", "solo 1-20 días", "por cliente", "por rango
  // de fechas", "pendientes/publicadas en Boletín" son la misma acción,
  // solo cambia qué filtros tenga aplicados la persona antes de descargar.
  const descargarInformeCobranza = () => {
    const partes = []
    if (fCliente) partes.push('Cliente: ' + fCliente)
    if (fFolio) partes.push('N° factura contiene "' + fFolio + '"')
    if (fVencDesde || fVencHasta) partes.push('Vencimiento ' + (fVencDesde || '…') + ' a ' + (fVencHasta || '…'))
    if (fDiasMin !== '' || fDiasMax !== '') partes.push('Días de mora ' + (fDiasMin || '0') + ' a ' + (fDiasMax || '∞'))
    if (fEstadoPago) partes.push('Estado de pago: ' + fEstadoPago)
    if (fEstadoPub) partes.push('Publicación: ' + fEstadoPub)
    const filtroDescripcion = partes.length ? partes.join(' · ') : 'Todas las facturas vencidas'
    const periodoDescripcion = (fEmisionDesde || fEmisionHasta) ? ('Emisión ' + (fEmisionDesde || '…') + ' a ' + (fEmisionHasta || '…')) : 'Todas las fechas'
    descargarInformeCobranzaPDF({
      area,
      filtroDescripcion,
      periodoDescripcion,
      usuarioEmail,
      items: filtradas.map(x => {
        const saldo = saldoPendienteDe(x)
        const bruto = montoFacturaDe(x)
        return {
          folio: x.numero, cliente: x.cliente, fechaEmision: x.fecha_emision, fechaVencimiento: x.vencimiento,
          ot: x.ot, oc: x.oc, nv: x.nv,
          neto: x.neto, bruto, pagado: bruto - saldo.bruto, saldoNeto: saldo.neto, saldoBruto: saldo.bruto,
          diasMora: diasMoraDe(x), estadoCobranza: estadoCobranzaDe(x), estadoPublicacion: estadoPublicacionDe(x),
          fechaPublicacion: x.boletin && x.boletin.estado === 'publicada' ? x.boletin.fecha : '',
        }
      }),
    })
  }

  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ background: '#fff', border: '1px solid #DFE4EA', borderTop: `2px solid ${C.rojo}`, borderRadius: 14, overflow: 'hidden', boxShadow: '0 1px 2px rgba(16,19,21,.04)' }}>
        <div style={{ padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, borderBottom: '1px solid #DFE4EA' }}>
          <span style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 14, textTransform: 'uppercase' }}>Cobranza atrasada · {area}<span style={{ display: 'block', fontFamily: SEREIN.fontBody, fontWeight: 400, textTransform: 'none', fontSize: 12, color: '#9AA3AD', marginTop: 2, letterSpacing: 0 }}>Facturas vencidas que todavía tienen saldo por cobrar.</span></span>
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', fontSize: 12, color: C.gris, flexWrap: 'wrap' }}>
            <span>{filtradas.length} de {atrasadas.length} facturas</span>
            <span>1-20 días: <b style={{ color: C.ambar }}>{nEnCobranza}</b></span>
            <span>21+ días: <b style={{ color: C.rojo }}>{nCorrespondePublicar}</b></span>
            <button onClick={descargarInformeCobranza} disabled={!filtradas.length} style={{ border: 'none', padding: '7px 12px', borderRadius: 6, fontWeight: 700, fontSize: 12, background: filtradas.length ? C.azul : '#DFE4EA', color: filtradas.length ? '#fff' : C.gris, cursor: filtradas.length ? 'pointer' : 'default' }}>Descargar informe PDF</button>
          </div>
        </div>
        <div style={{ padding: '10px 16px', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', borderBottom: '1px solid #DFE4EA', background: '#F2F4F7' }}>
          <select value={fCliente} onChange={e => setFCliente(e.target.value)} style={inp}><option value="">Todos los clientes</option>{clientesUnicos.map(c => <option key={c} value={c}>{c}</option>)}</select>
          <input placeholder="N° factura" value={fFolio} onChange={e => setFFolio(e.target.value)} style={{ ...inp, width: 100 }} />
          <label style={{ fontSize: 11, color: C.gris }}>Emisión desde <input type="date" value={fEmisionDesde} onChange={e => setFEmisionDesde(e.target.value)} style={inp} /></label>
          <label style={{ fontSize: 11, color: C.gris }}>hasta <input type="date" value={fEmisionHasta} onChange={e => setFEmisionHasta(e.target.value)} style={inp} /></label>
          <label style={{ fontSize: 11, color: C.gris }}>Vence desde <input type="date" value={fVencDesde} onChange={e => setFVencDesde(e.target.value)} style={inp} /></label>
          <label style={{ fontSize: 11, color: C.gris }}>hasta <input type="date" value={fVencHasta} onChange={e => setFVencHasta(e.target.value)} style={inp} /></label>
          <input placeholder="Días mora desde" value={fDiasMin} onChange={e => setFDiasMin(e.target.value.replace(/\D/g, ''))} style={{ ...inp, width: 100 }} />
          <input placeholder="Días mora hasta" value={fDiasMax} onChange={e => setFDiasMax(e.target.value.replace(/\D/g, ''))} style={{ ...inp, width: 100 }} />
          <select value={fEstadoPago} onChange={e => setFEstadoPago(e.target.value)} style={inp}><option value="">Todos los estados de pago</option>{['Pendiente', 'Parcial', 'Vencida'].map(s => <option key={s} value={s}>{s}</option>)}</select>
          <select value={fEstadoPub} onChange={e => setFEstadoPub(e.target.value)} style={inp}><option value="">Toda publicación</option>{ESTADOS_PUBLICACION_FILTRO.map(s => <option key={s} value={s}>{s}</option>)}</select>
          {hayFiltro && <button onClick={limpiarFiltros} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '5px 8px', cursor: 'pointer', fontSize: 12 }}>Limpiar</button>}
        </div>
        <div style={{ overflowX: 'auto', padding: '12px 12px 12px 0' }}>
          {filtradas.length === 0 ? (
            <div style={{ color: C.verde, fontSize: 14, padding: '14px 4px 14px 16px' }}>✓ Sin facturas atrasadas{hayFiltro ? ' para este filtro' : ''} en {area}.</div>
          ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead><tr style={{ borderBottom: '1px solid #E4E8ED' }}>
              {['N° factura', 'Cliente', 'Emisión', 'Vencimiento', 'Neto original', 'Bruto original', 'Pagado', 'Saldo neto', 'Saldo bruto', 'Días mora', 'Estado cobranza', 'Publicación', ''].map(h => (
                <th key={h} style={{ textAlign: ['Neto original', 'Bruto original', 'Pagado', 'Saldo neto', 'Saldo bruto', 'Días mora'].includes(h) ? 'right' : 'left', padding: '5px 6px', fontSize: 10.5, color: C.gris, textTransform: 'uppercase', whiteSpace: 'nowrap', ...(h === 'N° factura' ? { ...FIJA_TH, paddingLeft: 18 } : {}) }}>{h}</th>
              ))}
            </tr></thead>
            <tbody>
              {filtradas.map(x => {
                const dias = diasMoraDe(x)
                const saldo = saldoPendienteDe(x)
                const bruto = montoFacturaDe(x)
                const pagado = bruto - saldo.bruto
                const estCobranza = estadoCobranzaDe(x)
                const estPub = estadoPublicacionDe(x)
                const colCobranza = estCobranza === 'Corresponde publicar' ? C.rojo : C.ambar
                const colPub = estPub === 'Publicada en Boletín Comercial' ? C.verde : estPub === 'Pendiente de publicación' ? C.teal : C.gris
                const puedePublicar = estCobranza === 'Corresponde publicar' && estPub !== 'Publicada en Boletín Comercial'
                return (
                  <React.Fragment key={x.id}>
                  <tr style={{ borderBottom: '1px solid #DFE4EA' }}>
                    <td style={{ ...FIJA_TD, padding: '5px 6px 5px 18px', fontWeight: 600 }}>{x.numero}</td>
                    <td style={{ padding: '5px 6px' }}>{x.cliente}</td>
                    <td style={{ padding: '5px 6px', whiteSpace: 'nowrap' }}>{x.fecha_emision}</td>
                    <td style={{ padding: '5px 6px', whiteSpace: 'nowrap' }}>{x.vencimiento}</td>
                    <td style={{ padding: '5px 6px', textAlign: 'right' }}>{clp(x.neto)}</td>
                    <td style={{ padding: '5px 6px', textAlign: 'right' }}>{clp(bruto)}</td>
                    <td style={{ padding: '5px 6px', textAlign: 'right', color: C.verde }}>{clp(pagado)}</td>
                    <td style={{ padding: '5px 6px', textAlign: 'right', fontWeight: 600 }}>{clp(saldo.neto)}</td>
                    <td style={{ padding: '5px 6px', textAlign: 'right', fontWeight: 600 }}>{clp(saldo.bruto)}</td>
                    <td style={{ padding: '5px 6px', textAlign: 'right' }}><span style={{ background: dias > 20 ? '#FCEBEA' : '#FDECDD', color: colCobranza, padding: '2px 8px', fontWeight: 700 }}>{dias}d</span></td>
                    <td style={{ padding: '5px 6px', color: colCobranza, fontWeight: 600 }}>{estCobranza}</td>
                    <td style={{ padding: '5px 6px', color: colPub, fontWeight: 600 }}>{estPub}</td>
                    <td style={{ padding: '5px 6px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {estPub === 'Publicada en Boletín Comercial' ? (
                        <button onClick={() => escribirBoletin(x.id, { ...x.boletin, estado: 'retirada' })} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '4px 8px', fontSize: 11.5, cursor: 'pointer' }}>Retirar</button>
                      ) : (
                        <button onClick={() => setPublicando(publicando === x.id ? null : x.id)} disabled={!puedePublicar} style={{ background: puedePublicar ? C.teal : '#DFE4EA', color: puedePublicar ? '#fff' : C.gris, border: 'none', padding: '4px 8px', fontSize: 11.5, cursor: puedePublicar ? 'pointer' : 'default' }}>Registrar publicación</button>
                      )}
                    </td>
                  </tr>
                  {publicando === x.id && (
                    <tr style={{ background: '#F2F4F7' }}>
                      <td colSpan={13} style={{ padding: '8px 10px' }}>
                        <FormPublicacion x={x} usuarioEmail={usuarioEmail} onGuardar={datos => { escribirBoletin(x.id, { estado: 'publicada', ...datos }); setPublicando(null) }} />
                      </td>
                    </tr>
                  )}
                  </React.Fragment>
                )
              })}
            </tbody>
          </table>
          )}
        </div>
      </div>
      <div style={{ fontSize: 11, color: '#9AA3AD', marginTop: 6 }}>
        1 a 20 días de mora: cobranza atrasada. Desde 21 días: corresponde iniciar o revisar el proceso de publicación en Boletín Comercial. "Publicada en Boletín Comercial" solo se muestra cuando la publicación fue registrada y confirmada aquí — nunca solo por haber cumplido los 21 días.
      </div>
    </div>
  )
}

function FormPublicacion({ x, usuarioEmail, onGuardar }) {
  const [fecha, setFecha] = useState(() => new Date().toISOString().slice(0, 10))
  const [observacion, setObservacion] = useState('')
  return (
    <div style={{ fontSize: 12 }}>
      <div style={{ marginBottom: 6 }}><b>Registrar publicación en Boletín Comercial — factura {x.numero}</b></div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <label style={{ color: C.gris }}>Fecha<input type="date" value={fecha} onChange={e => setFecha(e.target.value)} style={{ ...inp, marginLeft: 6 }} /></label>
        <span style={{ color: C.gris }}>Usuario: <b>{usuarioEmail || '—'}</b></span>
        <input placeholder="Observación (opcional)" value={observacion} onChange={e => setObservacion(e.target.value)} style={{ ...inp, width: 220 }} />
        <button onClick={() => onGuardar({ fecha, usuario: usuarioEmail, observacion })} style={{ background: C.verde, color: '#fff', border: 'none', padding: '6px 12px', cursor: 'pointer', fontSize: 12.5 }}>Confirmar publicación</button>
      </div>
    </div>
  )
}

const MEDIOS_ABONO = ['Transferencia', 'Cheque', 'Efectivo', 'Otro']

// Sub-fila desplegable con el historial de abonos de una factura y el
// formulario para registrar uno nuevo — mismo patrón visual que la
// sub-fila de Factoring de arriba.
function FilaAbonos({ x, onAgregar, onEliminar }) {
  const abonos = x.abonos || []
  const [monto, setMonto] = useState('')
  const [fecha, setFecha] = useState(() => new Date().toISOString().slice(0, 10))
  const [medio, setMedio] = useState('Transferencia')
  const [comentario, setComentario] = useState('')
  const guardar = () => {
    const m = num(monto)
    if (m <= 0) return
    onAgregar({ id: 'ab' + Date.now(), monto: m, fecha, medio, comentario })
    setMonto(''); setComentario('')
  }
  const { neto, bruto } = saldoPendienteDe(x)
  return (
    <div style={{ fontSize: 12 }}>
      <div style={{ marginBottom: 6, color: C.carbon }}>
        <b>Abonos de la factura {x.numero}</b> — saldo pendiente: <b style={{ color: bruto > 0 ? C.rojo : C.verde }}>{clp(bruto)}</b> bruto / {clp(neto)} neto
      </div>
      {abonos.length > 0 && (
        <table style={{ width: '100%', marginBottom: 8, borderCollapse: 'collapse' }}>
          <thead><tr style={{ color: C.gris, fontSize: 10.5, textTransform: 'uppercase' }}>
            <th style={{ textAlign: 'left', padding: '2px 6px' }}>Fecha</th><th style={{ textAlign: 'right', padding: '2px 6px' }}>Monto</th><th style={{ textAlign: 'left', padding: '2px 6px' }}>Medio</th><th style={{ textAlign: 'left', padding: '2px 6px' }}>Comentario</th><th></th>
          </tr></thead>
          <tbody>
            {abonos.map(a => (
              <tr key={a.id} style={{ borderTop: '1px solid #DFE4EA' }}>
                <td style={{ padding: '3px 6px' }}>{a.fecha}</td>
                <td style={{ padding: '3px 6px', textAlign: 'right' }}>{clp(a.monto)}</td>
                <td style={{ padding: '3px 6px' }}>{a.medio}</td>
                <td style={{ padding: '3px 6px', color: C.gris }}>{a.comentario}</td>
                <td style={{ padding: '3px 6px', textAlign: 'right' }}><button onClick={() => onEliminar(a.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.rojo }}><Trash2 size={12} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <input type="date" value={fecha} onChange={e => setFecha(e.target.value)} style={{ ...inp, width: 130 }} />
        <input placeholder="Monto abonado" value={monto} onChange={e => setMonto(e.target.value)} style={{ ...inp, width: 120, textAlign: 'right' }} />
        <select value={medio} onChange={e => setMedio(e.target.value)} style={inp}>{MEDIOS_ABONO.map(m => <option key={m}>{m}</option>)}</select>
        <input placeholder="Comentario (opcional)" value={comentario} onChange={e => setComentario(e.target.value)} style={{ ...inp, width: 180 }} />
        <button onClick={guardar} style={{ background: C.verde, color: '#fff', border: 'none', padding: '6px 12px', cursor: 'pointer', fontSize: 12.5 }}>Registrar abono</button>
      </div>
    </div>
  )
}
