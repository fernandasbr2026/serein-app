import React, { useState, useMemo, useEffect } from 'react'
import { num } from './numeros.js'
import { ChevronDown, ChevronUp, Target, Receipt, Hammer, ShoppingCart, Pencil, Plus, Trash2, X, AlertTriangle, LayoutGrid, Table2, Flame, Upload, UserCheck } from 'lucide-react'
import { PROYECTOS, CC_DEFS } from './proyectos-data.js'
import { calcularPerdidaFactoring, perdidaFactoringFactura, dec } from './ParametrosModule.jsx'
import FacturasModule from './FacturasModule.jsx'
import ProyParametros from './ProyParametros.jsx'
import ProyCotizador from './ProyCotizador.jsx'
import ProyComprasLibro from './ProyComprasLibro.jsx'
import CotizadorIntumescenteModule from './CotizadorIntumescenteModule.jsx'
import ControlTallerModule from './ControlTallerModule.jsx'
import SubcontratistasModule from './SubcontratistasModule.jsx'
import { supabase } from './supabase.js'
import { pullState, pushState } from './sync.js'
import { fileToBase64 } from './protocolo-pdf.js'
import * as XLSX from 'xlsx'
// Cotizador de Proyectos visible solo para estos correos (el resto ve la gestion normal de OT)
const COTIZADOR_PROY_EMAILS = ['administracion@sereinspa.com', 'mario@sereinspa.com']
// Engancha una factura de Proyectos a su OT comparando los números (≥3 dígitos) de OT/OC
// Identificadores de OT/OC: el número completo con su sufijo si lo tiene («878», «878-2», «603»).
// Antes se comparaban solo los dígitos, y «878-2» heredaba las facturas de la «878» (2026-11-30).
const _toks = x => (String(x || '').toUpperCase().match(/\d{3,}(?:-\d+)?/g) || [])
const otMatch = (p, f) => { const pt = new Set([..._toks(p.ot), ..._toks(p.oc)]); return [..._toks(f.ot), ..._toks(f.oc)].some(t => pt.has(t)) }
// Las facturas reales llegan solas desde el Libro de Ventas (calzando por
// N° de OT/OC). Además de esas, cada proyecto puede tener facturas
// agregadas a mano (p.facturasManuales) — para una factura que todavía no
// está en el Libro de Ventas, o que nunca va a estar ahí. Se mezclan acá,
// en el mismo punto que usan todos los cálculos de esta pantalla
// (venta/facturado/cobrado/pérdida factoring), así que no hace falta
// tocar nada más para que cuenten igual que una factura real.
const facturasDeOT = (facturasProy, p) => [
  ...(facturasProy || []).filter(f => otMatch(p, f)),
  ...(p.facturasManuales || []).map(m => ({ ...m, _manual: true })),
]

import { SEREIN } from './theme-serein.js'
import { cuentaDe, guardarCuentaProveedor, TIPOS_CUENTA } from './cuentasProveedor.js'
import { hoyISO } from './vencimientos.js'
import { TablaReparto } from './ProrrateoEditor.jsx'
import { validarReparto, partesACompras, etiquetaProrrateo, detalleReparto, conMontos, repartirIguales } from './prorrateo.js'
import { pendienteDe, repartirPorPendiente, validarPago, abonosDePago, etiquetaPago, detallePago } from './pagoGeneral.js'
import { repartirIguales as iguales, redondear as redondearPago } from './prorrateo.js'
// Paleta reskineada a la identidad Serein 2026 — mismas claves, solo cambian los valores hex.
const C = { azul: SEREIN.ink, teal: '#0E7A8F', ambar: SEREIN.orange, rojo: SEREIN.red, verde: SEREIN.green, carbon: SEREIN.text, gris: SEREIN.textFaint }
const clp = n => '$' + Math.round(n || 0).toLocaleString('es-CL')
const clpSigned = n => (n || 0) < 0 ? '-' + clp(-n) : clp(n)
// num(): lectura común de números con signo y decimales (ver numeros.js, auditoría D-6)
const inp = { padding: '7px 9px', border: '1px solid #DFE4EA', fontSize: 13, boxSizing: 'border-box' }
const btnMini = { background: 'none', border: 'none', cursor: 'pointer', color: C.rojo, padding: 4 }
const hoy = hoyISO   // hora local de Chile, no UTC (auditoría C-2)

// Empresas de factoring sugeridas en compras y OC a proveedor: las de
// Parámetros + cualquier nombre ya escrito antes en una compra, etapa de
// OC o pago de cualquier proyecto. Así, escribir un factoring nuevo una
// vez lo deja disponible para las próximas veces, sin pasos extra y sin
// tocar la lista de Parámetros (que además lleva tasas para el cálculo de
// pérdida en ventas — acá, en compras, solo importa quién y a cuántos días).
const FactoringCtx = React.createContext([])
const nombresFactoringUsados = (proyectos, params) => {
  const vistos = new Map()
  const agregar = n => { const t = String(n || '').trim(); if (t && !vistos.has(t.toLowerCase())) vistos.set(t.toLowerCase(), t) }
  ;((params && params.factoring) || []).forEach(f => agregar(f.nombre))
  ;(proyectos || []).forEach(pr => {
    ;(pr.compras || []).forEach(c => agregar(c.factoringNombre))
    ;(pr.ordenesCompra || []).forEach(o => (o.etapas || []).forEach(e => agregar(e.factoringEmpresa)))
    ;(pr.abonos || []).forEach(a => agregar(a.factoringNombre))
  })
  return [...vistos.values()]
}
function FactoringInput({ value, onChange, style }) {
  const nombres = React.useContext(FactoringCtx)
  const t = String(value || '').trim()
  const esNuevo = t !== '' && !nombres.some(n => n.toLowerCase() === t.toLowerCase())
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <input list="serein-factoring-sugeridos" value={value || ''} onChange={e => onChange(e.target.value)} placeholder="Elige o escribe otra empresa" title="Elige una de la lista o escribe otra — queda guardada para las próximas veces" style={style} />
      {esNuevo && <span style={{ fontSize: 10.5, color: C.verde, fontWeight: 600 }}>+ Factoring nuevo — se agrega a la lista</span>}
    </div>
  )
}
const nombreDefault = id => (CC_DEFS.find(c => c.id === id)?.nombre) || id
const nombreCC = (p, id) => (p.ccNombres && p.ccNombres[id]) || nombreDefault(id)

// ---- Cálculos por proyecto ----
const facEdpDe = (p, numero) => (p.facEdp && p.facEdp[numero]) || {}
const facEstado = (p, f) => (facEdpDe(p, f.numero).estado) || f.estado || ''
const facturadoDe = (p, fp) => { const fs = facturasDeOT(fp, p); return fs.length ? fs.reduce((a, f) => a + (f.neto || 0), 0) : (p.edps || []).reduce((a, e) => a + (e.venta || 0), 0) }
const cobradoDe = (p, fp) => { const fs = facturasDeOT(fp, p); return fs.length ? fs.filter(f => { const e = String(facEstado(p, f)).toLowerCase(); return e.startsWith('pag') || e.includes('factor') }).reduce((a, f) => a + (f.neto || 0), 0) : (p.edps || []).filter(e => e.estado === 'Pagado' || e.estado === 'Factoring').reduce((a, e) => a + (e.venta || 0), 0) }
const comprasDe = p => (p.compras || []).reduce((a, c) => a + (c.monto || 0), 0)
const ventaDe = (p, fp) => (p.venta_cotizada != null && p.venta_cotizada > 0) ? p.venta_cotizada : facturadoDe(p, fp)
const porFacturarDe = (p, fp) => Math.max(0, ventaDe(p, fp) - facturadoDe(p, fp))
const perdidaFacturaOT = (p, f, params) => {
  const ov = facEdpDe(p, f.numero)
  const est = ov.estado || f.estado || ''
  if (!/factor/i.test(est)) return 0
  const facs = (params && params.factoring) || []
  const fc = facs.find(x => x.id === ov.factoringId) || facs.find(x => (f.banco || '').toLowerCase().includes((x.nombre || '').toLowerCase().split(' ')[0])) || facs[0]
  if (!fc) return 0
  const base = f.monto || Math.round((f.neto || 0) * 1.19)
  return calcularPerdidaFactoring(base, ov.plazo || f.plazo || f.dias || 30, ov.diasMora || f.diasMora || 0, fc).total
}
const perdidaFactDe = (p, fp, params) => facturasDeOT(fp, p).reduce((a, f) => a + perdidaFacturaOT(p, f, params), 0)
const CONDICIONES = [{ label: 'Contado', dias: 0 }, { label: '30 días', dias: 30 }, { label: '45 días', dias: 45 }, { label: '60 días', dias: 60 }, { label: '90 días', dias: 90 }]
const consumoCC = (p, ccId) => (p.compras || []).filter(c => c.cc === ccId).reduce((a, c) => a + (c.monto || 0), 0)
const topeCC = (p, ccId) => (p.cc && p.cc[ccId]) || 0
const costoEstDe = p => Object.values(p.cc || {}).reduce((a, v) => a + (+v || 0), 0)   // costo estimado = suma de topes (todos los CC)
const ccCodigos = p => [...new Set([...CC_DEFS.map(c => c.id), ...Object.keys(p.cc || {}), ...(p.compras || []).map(c => c.cc)])].filter(Boolean)
const ccActivos = p => ccCodigos(p).filter(id => topeCC(p, id) > 0 || consumoCC(p, id) > 0).map(id => ({ id, nombre: nombreCC(p, id) }))
const pct = (parte, total) => total > 0 ? (parte / total) * 100 : 0
const colorUT = p => p >= 30 ? C.verde : p >= 15 ? C.ambar : C.rojo
// Pago de una compra a un proveedor (aditivo — nunca existió este dato
// antes, así que compras viejas sin `abonado` quedan como Pendiente sin
// romper nada). El estado se DERIVA del monto abonado vs. el bruto de la
// factura, nunca es un campo aparte que alguien pueda dejar
// desactualizado — mismo criterio que el resto de la app (ej. estado de
// una pieza en OTModule.jsx).
export const montoBrutoCompra = c => c.exento ? (c.monto || 0) : Math.round((c.monto || 0) * 1.19)
export const estadoPagoCompra = c => { const bruto = montoBrutoCompra(c); const ab = c.abonado || 0; if (ab <= 0) return 'Pendiente'; if (ab >= bruto) return 'Pagado'; return 'Parcial' }
const COLOR_PAGO_COMPRA = { Pendiente: C.rojo, Parcial: C.ambar, Pagado: C.verde }

function Barra({ pct, color, alto = 8 }) {
  return (
    <div style={{ height: alto, background: '#DFE4EA', width: '100%' }}>
      <div style={{ width: `${Math.min(100, Math.max(0, pct))}%`, height: '100%', background: color, transition: 'width .3s' }} />
    </div>
  )
}

// ---------- Form venta (EDP) con método de pago y factoring ----------
function FormEdp({ params, onAdd, onCancel }) {
  const facs = params.factoring || []
  const [f, setF] = useState({ nombre: '', fecha: '', venta: '', metodo: 'Contado', condicion: 'Contado', factoringId: facs[0]?.id || '', diasMora: '', obs: '' })
  const dias = (CONDICIONES.find(c => c.label === f.condicion)?.dias) ?? 0
  const facSel = facs.find(x => x.id === f.factoringId)
  const baseTotal = Math.round(num(f.venta) * 1.19)
  const perd = f.metodo === 'Factoring' ? calcularPerdidaFactoring(baseTotal, dias, num(f.diasMora), facSel) : { interes: 0, mora: 0, costoOp: 0, total: 0 }
  const estado = f.metodo === 'Factoring' ? 'Factoring' : 'Pendiente'

  function guardar() {
    if (!f.nombre || num(f.venta) <= 0) return
    onAdd({ edp: f.nombre, fecha: f.fecha || '—', venta: num(f.venta), estado, metodo: f.metodo, condicion: f.condicion, dias, factoringId: f.metodo === 'Factoring' ? f.factoringId : '', diasMora: num(f.diasMora), perdidaFact: perd.total, obs: f.obs })
  }

  return (
    <div style={{ background: '#F2F4F7', padding: 12, marginTop: 8 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <input style={{ ...inp, width: 110 }} placeholder="EDP / N° factura" value={f.nombre} onChange={e => setF({ ...f, nombre: e.target.value })} />
        <input style={{ ...inp, width: 130 }} type="date" value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} />
        <input style={{ ...inp, width: 130 }} placeholder="Venta neta CLP" value={f.venta} onChange={e => setF({ ...f, venta: e.target.value })} />
        <label style={{ fontSize: 12, color: C.gris }}>Método de pago
          <select style={{ ...inp, width: '100%' }} value={f.metodo} onChange={e => setF({ ...f, metodo: e.target.value })}>
            <option>Contado</option><option>Crédito</option><option>Factoring</option>
          </select>
        </label>
        {(f.metodo === 'Crédito' || f.metodo === 'Factoring') && (
          <label style={{ fontSize: 12, color: C.gris }}>Condición
            <select style={{ ...inp, width: '100%' }} value={f.condicion} onChange={e => setF({ ...f, condicion: e.target.value })}>
              {CONDICIONES.map(c => <option key={c.label}>{c.label}</option>)}
            </select>
          </label>
        )}
        {f.metodo === 'Factoring' && (
          <>
            <label style={{ fontSize: 12, color: C.gris }}>Factoring
              <select style={{ ...inp, width: '100%' }} value={f.factoringId} onChange={e => setF({ ...f, factoringId: e.target.value })}>
                {facs.length === 0 && <option value="">(define en Parámetros)</option>}
                {facs.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}
              </select>
            </label>
            <input style={{ ...inp, width: 110 }} placeholder="Días de mora" value={f.diasMora} onChange={e => setF({ ...f, diasMora: e.target.value })} />
          </>
        )}
      </div>
      <input style={{ ...inp, width: '100%', marginTop: 8 }} placeholder="Observación / comentario (opcional)" value={f.obs} onChange={e => setF({ ...f, obs: e.target.value })} />
      {f.metodo === 'Factoring' && num(f.venta) > 0 && (
        <div style={{ fontSize: 12, color: '#D9600A', background: '#FDECDD', padding: '8px 10px', marginTop: 8 }}>
          Pérdida por factoring estimada: <b>{clp(perd.total)}</b> — interés {clp(perd.interes)} ({dias} días) + costo op. {clp(perd.costoOp)}{perd.mora > 0 ? ` + mora ${clp(perd.mora)}` : ''}. (Base total con IVA: {clp(baseTotal)})
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <button onClick={guardar} style={{ background: C.verde, color: '#fff', border: 'none', padding: '7px 14px', cursor: 'pointer', fontSize: 13 }}>Agregar factura</button>
        <button onClick={onCancel} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '7px 12px', cursor: 'pointer', fontSize: 13 }}>Cancelar</button>
      </div>
    </div>
  )
}

// ---------- Form compra (con CC, folio, rut) ----------
// Cuenta bancaria del proveedor dentro de una compra: se rellena sola si el
// proveedor (por RUT o nombre) ya tiene cuenta guardada en su ficha, y al
// agregar la compra se guarda de vuelta — asi se escribe una sola vez.
const CUENTA_VACIA = { banco: '', tipoCuenta: 'Cuenta corriente', numeroCuenta: '', titularCuenta: '', emailPago: '', cuentaAuto: false }
function CampoCuentaProveedor({ valor, setValor, proveedor, rut, contactos }) {
  const hallada = cuentaDe(contactos, { nombre: proveedor, rut })
  useEffect(() => {
    if (hallada && (valor.cuentaAuto || (!valor.banco && !valor.numeroCuenta))) {
      setValor({ banco: hallada.banco, tipoCuenta: hallada.tipoCuenta || 'Cuenta corriente', numeroCuenta: hallada.numeroCuenta, titularCuenta: hallada.titularCuenta, emailPago: hallada.emailPago, cuentaAuto: true })
    } else if (!hallada && valor.cuentaAuto) {
      setValor({ ...CUENTA_VACIA })
    }
  }, [proveedor, rut, hallada && hallada.numeroCuenta, hallada && hallada.banco])
  const cambiar = cambios => setValor({ ...valor, ...cambios, cuentaAuto: false })
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 8, paddingTop: 8, borderTop: '1px dashed #DFE4EA' }}>
      <span style={{ fontSize: 11, color: C.gris, textTransform: 'uppercase', fontWeight: 600 }}>Cuenta del proveedor</span>
      <input list="bancos-compra" style={{ ...inp, width: 130 }} placeholder="Banco" value={valor.banco} onChange={e => cambiar({ banco: e.target.value })} />
      <datalist id="bancos-compra">{['Banco de Chile', 'BancoEstado', 'Banco Santander', 'Banco BCI', 'Scotiabank', 'Banco Itaú', 'Banco Security', 'Banco Falabella', 'Banco Ripley', 'Banco Consorcio', 'Banco Internacional', 'Banco BICE', 'Tenpo', 'Mercado Pago', 'Mach'].map(b => <option key={b} value={b} />)}</datalist>
      <select style={inp} value={valor.tipoCuenta} onChange={e => cambiar({ tipoCuenta: e.target.value })}>{TIPOS_CUENTA.map(t => <option key={t}>{t}</option>)}</select>
      <input style={{ ...inp, width: 140 }} placeholder="N° de cuenta" value={valor.numeroCuenta} onChange={e => cambiar({ numeroCuenta: e.target.value })} />
      {valor.cuentaAuto
        ? <span style={{ fontSize: 11.5, color: C.verde, fontWeight: 600 }}>✓ Cuenta ya guardada de este proveedor</span>
        : (valor.banco && valor.numeroCuenta ? <span style={{ fontSize: 11.5, color: C.gris }}>Se guardará en la ficha del proveedor</span> : null)}
    </div>
  )
}
const guardarCuentaDeCompra = (contactos, setContactos, d) => {
  if (!setContactos || !d.banco || !d.numeroCuenta) return
  const previa = cuentaDe(contactos, { nombre: d.proveedor, rut: d.rut })
  if (previa && previa.banco === d.banco && previa.numeroCuenta === d.numeroCuenta && previa.tipoCuenta === d.tipoCuenta) return
  guardarCuentaProveedor(contactos, setContactos, { nombre: d.proveedor, rut: d.rut }, d)
}
function FormCompra({ p, onAdd, onCancel, params, contactos, setContactos, proyectosTodos = [], onAddProrrateo = null }) {
  // Antes, si faltaba el proveedor o el monto, el botón no hacía nada y parecía que «no se guardaba».
  const [aviso, setAviso] = useState('')
  // Prorrateo (2026-12-11): la misma factura repartida en varias OT / CC. La
  // primera fila es siempre este proyecto; cada parte se guarda como una compra
  // propia en su proyecto (ver partesACompras).
  const [modo, setModo] = useState('una')
  const [filas, setFilas] = useState([{ ot: String(p.ot || '').trim(), cc: CC_DEFS[0].id, pct: 100, monto: 0 }])
  const otsReparto = (proyectosTodos || []).filter(x => !x.cerrado && String(x.ot || '').trim()).map(x => ({ n: String(x.ot).trim(), etq: 'OT ' + String(x.ot).trim() + (x.cliente ? ' · ' + x.cliente : '') + (x.nombre && !String(x.nombre).includes(String(x.cliente || '\u0000')) && !/^OT\s/i.test(x.nombre) ? ' · ' + x.nombre : '') }))
  const proyDeOT = n => (proyectosTodos || []).find(x => String(x.ot || '').trim() === String(n || '').trim()) || (String(n || '').trim() === String(p.ot || '').trim() ? p : null)
  const ccsDeOT = n => { const x = proyDeOT(n); return (x ? ccCodigos(x) : CC_DEFS.map(c => c.id)).map(id => ({ id, nombre: x ? nombreCC(x, id) : nombreDefault(id) })) }
  const m2DeOT = n => { const x = proyDeOT(n); return x ? (Number(x.m2) || 0) : 0 }
  const activarProrrateo = () => { setModo('varias'); if (filas.length < 2) { const otra = otsReparto.find(o => o.n !== String(p.ot || '').trim()); const nf = [{ ot: String(p.ot || '').trim(), cc: f.cc }, ...(otra ? [{ ot: otra.n, cc: (ccsDeOT(otra.n)[0] || {}).id || CC_DEFS[0].id }] : [])]; setFilas(conMontos(nf, repartirIguales(num(f.monto), nf.length), num(f.monto))) } }
  const [f, setF] = useState({ proveedor: '', detalle: '', fecha: '', monto: '', cc: CC_DEFS[0].id, folio: '', rut: '', exento: false, abonado: '', pagadaCompleta: false, formaPago: 'Contado', vencimiento: '', factorizada: false, factoringNombre: '', ...CUENTA_VACIA })
  const bruto = montoBrutoCompra({ monto: num(f.monto), exento: f.exento })
  return (
    <div style={{ background: '#F2F4F7', padding: 12, marginTop: 8 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <input style={{ ...inp, width: 130 }} placeholder="Proveedor" value={f.proveedor} onChange={e => setF({ ...f, proveedor: e.target.value })} />
        <input style={{ ...inp, width: 100 }} placeholder="N° doc / folio" value={f.folio} onChange={e => setF({ ...f, folio: e.target.value })} />
        <input style={{ ...inp, width: 110 }} placeholder="RUT proveedor" value={f.rut} onChange={e => setF({ ...f, rut: e.target.value })} />
        {modo === 'una' && <select style={{ ...inp }} value={f.cc} onChange={e => setF({ ...f, cc: e.target.value })}>
          {ccCodigos(p).map(id => <option key={id} value={id}>{id} · {nombreCC(p, id)}</option>)}
        </select>}
        <input style={{ ...inp, width: 130 }} placeholder="Detalle (opcional)" value={f.detalle} onChange={e => setF({ ...f, detalle: e.target.value })} />
        <label style={{ fontSize: 11, color: C.gris }}>Fecha emisión<input style={{ ...inp, width: 120, display: 'block' }} type="date" value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} /></label>
        <input style={{ ...inp, width: 120 }} placeholder="Monto neto CLP" value={f.monto} onChange={e => setF({ ...f, monto: e.target.value })} /><label style={{ fontSize: 12, color: C.gris, display: 'flex', alignItems: 'center', gap: 4 }}><input type="checkbox" checked={!!f.exento} onChange={e => setF({ ...f, exento: e.target.checked })} /> Exenta (sin IVA)</label>
      </div>
      {onAddProrrateo && (
        <div style={{ marginTop: 8 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: C.gris, textTransform: 'uppercase' }}>Imputación</span>
            <div style={{ display: 'inline-flex', border: '1px solid #CFD6DE', borderRadius: 18, overflow: 'hidden' }}>
              <button type="button" onClick={() => setModo('una')} style={{ border: 'none', padding: '5px 12px', fontSize: 12, cursor: 'pointer', background: modo === 'una' ? SEREIN.ink : '#fff', color: modo === 'una' ? '#fff' : C.carbon, fontWeight: 600 }}>Una sola OT</button>
              <button type="button" onClick={activarProrrateo} style={{ border: 'none', padding: '5px 12px', fontSize: 12, cursor: 'pointer', background: modo === 'varias' ? SEREIN.ink : '#fff', color: modo === 'varias' ? '#fff' : C.carbon, fontWeight: 600 }}>Prorratear en varias OT / CC</button>
            </div>
          </div>
          {modo === 'varias' && <TablaReparto total={num(f.monto)} filas={filas} setFilas={setFilas} ots={otsReparto} ccsDe={ccsDeOT} m2De={m2DeOT} fijarPrimera />}
        </div>
      )}
      <CampoCuentaProveedor valor={f} setValor={c => setF(s => ({ ...s, ...c }))} proveedor={f.proveedor} rut={f.rut} contactos={contactos} />
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 8, paddingTop: 8, borderTop: '1px dashed #DFE4EA' }}>
        <select style={inp} value={f.formaPago} onChange={e => setF({ ...f, formaPago: e.target.value })}>
          <option value="Contado">Pago al contado</option>
          <option value="Programado">Pago programado</option>
        </select>
        {f.formaPago === 'Programado' && (
          <label style={{ fontSize: 11, color: C.gris }}>Vencimiento del pago<input style={{ ...inp, width: 140, display: 'block' }} type="date" value={f.vencimiento} onChange={e => setF({ ...f, vencimiento: e.target.value })} /></label>
        )}
        <label style={{ fontSize: 12, color: C.gris, display: 'flex', alignItems: 'center', gap: 4 }}><input type="checkbox" checked={f.factorizada} onChange={e => setF({ ...f, factorizada: e.target.checked })} /> Factorizada</label>
        {f.factorizada && (
          <FactoringInput style={{ ...inp, width: 190 }} value={f.factoringNombre} onChange={v => setF({ ...f, factoringNombre: v })} />
        )}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
        <input style={{ ...inp, width: 120 }} placeholder="Abonado CLP" value={f.pagadaCompleta ? bruto : f.abonado} disabled={f.pagadaCompleta} onChange={e => setF({ ...f, abonado: e.target.value })} />
        <label style={{ fontSize: 12, color: C.gris, display: 'flex', alignItems: 'center', gap: 4 }}><input type="checkbox" checked={f.pagadaCompleta} onChange={e => setF({ ...f, pagadaCompleta: e.target.checked })} /> Pagada por completo</label>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button onClick={() => { if (!String(f.proveedor || '').trim()) { setAviso('Falta el proveedor.'); return } if (!(num(f.monto) > 0)) { setAviso('Falta el monto neto CLP de la compra (el campo «Abonado» es solo lo ya pagado).'); return } setAviso(''); if (modo === 'varias') { const err = validarReparto(filas, num(f.monto)); if (err) { setAviso(err); return } const base = { proveedor: f.proveedor, detalle: f.detalle, fecha: f.fecha || '—', folio: f.folio, rut: f.rut, exento: !!f.exento, abonado: f.pagadaCompleta ? bruto : num(f.abonado), formaPago: f.formaPago, vencimiento: f.formaPago === 'Programado' ? f.vencimiento : '', factorizada: !!f.factorizada, factoringNombre: f.factorizada ? f.factoringNombre.trim() : '', banco: f.banco, tipoCuenta: f.tipoCuenta, numeroCuenta: f.numeroCuenta }; const ok = onAddProrrateo(partesACompras(filas, base, num(f.monto))); if (ok !== false) guardarCuentaDeCompra(contactos, setContactos, f); return } { const ok = onAdd({ proveedor: f.proveedor, detalle: f.detalle, fecha: f.fecha || '—', monto: num(f.monto), cc: f.cc, folio: f.folio, rut: f.rut, exento: !!f.exento, abonado: f.pagadaCompleta ? bruto : num(f.abonado), formaPago: f.formaPago, vencimiento: f.formaPago === 'Programado' ? f.vencimiento : '', factorizada: !!f.factorizada, factoringNombre: f.factorizada ? f.factoringNombre.trim() : '', banco: f.banco, tipoCuenta: f.tipoCuenta, numeroCuenta: f.numeroCuenta }); if (ok !== false) guardarCuentaDeCompra(contactos, setContactos, f) } }}
          style={{ background: C.verde, color: '#fff', border: 'none', padding: '7px 14px', cursor: 'pointer', fontSize: 13 }}>{modo === 'varias' ? 'Agregar compra en las ' + filas.length + ' OT' : 'Agregar compra'}</button>
        <button onClick={onCancel} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '7px 12px', cursor: 'pointer', fontSize: 13 }}>Cancelar</button>
        {aviso && <span style={{ color: C.rojo, fontSize: 13, alignSelf: 'center', fontWeight: 600 }}>{aviso}</span>}
      </div>
    </div>
  )
}

// Subir una factura de compra (PDF) y que la IA proponga proveedor/RUT/
// folio/fecha/monto — clon del patron subirOC/revisionOC/aplicarRevisionOC
// de OTModule.jsx: nunca escribe directo, siempre pasa por una vista
// previa editable. El centro de costo NUNCA lo propone la IA — es la
// unica decision que queda siempre a mano de la persona. Al confirmar,
// se agrega la compra (mismo onAdd que ya usa FormCompra, con su
// anti-duplicado por folio+RUT) y ademas se sube el PDF a Drive,
// organizado OT / Centro de Costo.
function ImportadorFacturaCompra({ p, onAdd, params, contactos, setContactos }) {
  const [abierto, setAbierto] = useState(false)
  const [subiendo, setSubiendo] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const [msg, setMsg] = useState('')

  const subir = async e => {
    const fl = e.target.files && e.target.files[0]
    e.target.value = ''
    if (!fl) return
    setSubiendo(true); setError(''); setRevision(null); setMsg('')
    try {
      const base64 = await fileToBase64(fl)
      const { data, error: err } = await supabase.functions.invoke('extraer-factura-compra', { body: { archivos: [{ base64, mimeType: fl.type || 'application/pdf', filename: fl.name }], filename: fl.name } })
      if (err) throw err
      if (!data || !data.ok) throw new Error((data && data.error) || 'No se pudo leer el documento.')
      const d = data.datos || {}
      setRevision({
        pdfBase64: base64,
        proveedor: d.proveedor || '', rut: d.rut || '', folio: d.folio || '',
        fecha: d.fecha || '', monto: d.neto != null ? String(d.neto) : '', exento: !!d.exento,
        detalle: d.detalle || '', cc: ccCodigos(p)[0] || CC_DEFS[0].id, abonado: '', pagadaCompleta: false,
        formaPago: 'Contado', vencimiento: '', factorizada: false, factoringNombre: '', ...CUENTA_VACIA,
      })
    } catch (err) { setError('No se pudo leer la factura: ' + ((err && err.message) || String(err))) }
    setSubiendo(false)
  }

  const brutoRevision = revision ? montoBrutoCompra({ monto: num(revision.monto), exento: revision.exento }) : 0
  const confirmar = async () => {
    if (!revision) return
    if (!revision.proveedor.trim() || !(num(revision.monto) > 0)) { window.alert('Falta el proveedor o el monto no es válido — revisa antes de confirmar.'); return }
    const agregada = onAdd({ proveedor: revision.proveedor, detalle: revision.detalle, fecha: revision.fecha || '—', monto: num(revision.monto), cc: revision.cc, folio: revision.folio, rut: revision.rut, exento: !!revision.exento, abonado: revision.pagadaCompleta ? brutoRevision : num(revision.abonado), formaPago: revision.formaPago, vencimiento: revision.formaPago === 'Programado' ? revision.vencimiento : '', factorizada: !!revision.factorizada, factoringNombre: revision.factorizada ? revision.factoringNombre.trim() : '', banco: revision.banco, tipoCuenta: revision.tipoCuenta, numeroCuenta: revision.numeroCuenta })
    if (!agregada) return
    guardarCuentaDeCompra(contactos, setContactos, revision) // anti-duplicado ya avisó (folio+RUT repetido) — la persona decide, no se sube a Drive de vuelta
    setGuardando(true)
    try {
      const filename = (revision.folio ? revision.folio + ' - ' : '') + (revision.proveedor || 'Proveedor') + '.pdf'
      const { data, error: err } = await supabase.functions.invoke('subir-factura-compra-drive', { body: { pdfBase64: revision.pdfBase64, filename, ot: p.ot || p.nombre || 'Sin OT', centroCosto: nombreCC(p, revision.cc) } })
      if (err) throw err
      if (!data || !data.ok) throw new Error((data && data.error) || 'No se pudo subir a Drive.')
      setMsg('Compra agregada y factura subida a Drive.')
    } catch (err) { setMsg('La compra quedó agregada, pero no se pudo subir el PDF a Drive: ' + ((err && err.message) || String(err))) }
    setGuardando(false)
    setRevision(null)
    setAbierto(false)
  }

  return (
    <div style={{ display: 'inline-block' }}>
      <button onClick={() => setAbierto(v => !v)} style={{ background: abierto ? '#EEE9DF' : C.teal, color: abierto ? C.carbon : '#fff', border: 'none', padding: '6px 12px', cursor: 'pointer', fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Upload size={13} /> Subir factura</button>
      {msg && <div style={{ fontSize: 12, color: C.verde, marginTop: 6 }}>{msg}</div>}
      {abierto && (
        <div style={{ background: '#F2F4F7', padding: 12, marginTop: 8, minWidth: 320 }}>
          <label style={{ cursor: subiendo ? 'wait' : 'pointer', background: C.carbon, color: '#fff', border: 'none', padding: '7px 14px', fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6, opacity: subiendo ? 0.7 : 1 }}>
            {subiendo ? 'Leyendo…' : 'Elegir PDF de la factura'}
            <input type="file" accept="application/pdf,image/*" onChange={subir} disabled={subiendo} style={{ display: 'none' }} />
          </label>
          {error && <div style={{ fontSize: 12, color: C.rojo, marginTop: 8 }}>{error}</div>}
          {revision && (
            <div style={{ marginTop: 10 }}>
              <div style={{ fontSize: 11, color: C.gris, marginBottom: 6 }}>Revisa antes de confirmar — el centro de costo lo eliges tú, la IA no lo propone.</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <input style={{ ...inp, width: 130 }} placeholder="Proveedor" value={revision.proveedor} onChange={e => setRevision(r => ({ ...r, proveedor: e.target.value }))} />
                <input style={{ ...inp, width: 100 }} placeholder="N° doc / folio" value={revision.folio} onChange={e => setRevision(r => ({ ...r, folio: e.target.value }))} />
                <input style={{ ...inp, width: 110 }} placeholder="RUT proveedor" value={revision.rut} onChange={e => setRevision(r => ({ ...r, rut: e.target.value }))} />
                <select style={{ ...inp, background: '#FFF7E6', fontWeight: 700 }} value={revision.cc} onChange={e => setRevision(r => ({ ...r, cc: e.target.value }))}>
                  {ccCodigos(p).map(id => <option key={id} value={id}>{id} · {nombreCC(p, id)}</option>)}
                </select>
                <input style={{ ...inp, width: 160 }} placeholder="Detalle" value={revision.detalle} onChange={e => setRevision(r => ({ ...r, detalle: e.target.value }))} />
                <input style={{ ...inp, width: 120 }} type="date" value={revision.fecha} onChange={e => setRevision(r => ({ ...r, fecha: e.target.value }))} />
                <input style={{ ...inp, width: 120 }} placeholder="Monto neto CLP" value={revision.monto} onChange={e => setRevision(r => ({ ...r, monto: e.target.value }))} />
                <label style={{ fontSize: 12, color: C.gris, display: 'flex', alignItems: 'center', gap: 4 }}><input type="checkbox" checked={!!revision.exento} onChange={e => setRevision(r => ({ ...r, exento: e.target.checked }))} /> Exenta (sin IVA)</label>
              </div>
              <CampoCuentaProveedor valor={revision} setValor={c => setRevision(r => ({ ...r, ...c }))} proveedor={revision.proveedor} rut={revision.rut} contactos={contactos} />
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 8, paddingTop: 8, borderTop: '1px dashed #DFE4EA' }}>
                <select style={inp} value={revision.formaPago} onChange={e => setRevision(r => ({ ...r, formaPago: e.target.value }))}>
                  <option value="Contado">Pago al contado</option>
                  <option value="Programado">Pago programado</option>
                </select>
                {revision.formaPago === 'Programado' && (
                  <label style={{ fontSize: 11, color: C.gris }}>Vencimiento del pago<input style={{ ...inp, width: 140, display: 'block' }} type="date" value={revision.vencimiento} onChange={e => setRevision(r => ({ ...r, vencimiento: e.target.value }))} /></label>
                )}
                <label style={{ fontSize: 12, color: C.gris, display: 'flex', alignItems: 'center', gap: 4 }}><input type="checkbox" checked={revision.factorizada} onChange={e => setRevision(r => ({ ...r, factorizada: e.target.checked }))} /> Factorizada</label>
                {revision.factorizada && (
                  <FactoringInput style={{ ...inp, width: 190 }} value={revision.factoringNombre} onChange={v => setRevision(r => ({ ...r, factoringNombre: v }))} />
                )}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
                <input style={{ ...inp, width: 120 }} placeholder="Abonado CLP" value={revision.pagadaCompleta ? brutoRevision : revision.abonado} disabled={revision.pagadaCompleta} onChange={e => setRevision(r => ({ ...r, abonado: e.target.value }))} />
                <label style={{ fontSize: 12, color: C.gris, display: 'flex', alignItems: 'center', gap: 4 }}><input type="checkbox" checked={revision.pagadaCompleta} onChange={e => setRevision(r => ({ ...r, pagadaCompleta: e.target.checked }))} /> Pagada por completo</label>
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button onClick={confirmar} disabled={guardando} style={{ background: guardando ? '#9AA3AD' : C.verde, color: '#fff', border: 'none', padding: '7px 14px', cursor: guardando ? 'default' : 'pointer', fontSize: 13 }}>{guardando ? 'Guardando…' : 'Confirmar y subir a Drive'}</button>
                <button onClick={() => setRevision(null)} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '7px 12px', cursor: 'pointer', fontSize: 13 }}>Cancelar</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// Sube el PDF/foto de una factura de VENTA directo desde la ficha del
// proyecto: la IA (extraer-factura, misma que ya usa Facturas por área)
// lee folio/fecha/neto, la persona revisa, y al confirmar se agrega a
// p.facturasManuales (mismo destino que "Agregar factura manual", así
// cuenta igual en venta/facturado/cobrado) y se sube a Drive en
// VENTAS/<OT> — el OT y el cliente ya se conocen porque estamos dentro
// de esta ficha, no hace falta tipearlos de nuevo.
// estadoAvanceId/onConfirmado (opcionales): cuando se sube la factura
// desde el boton "Facturar" de un estado de avance (SeccionOCAvance), la
// misma escritura que agrega la factura tambien marca ese estado como
// Facturado — una sola escritura atomica, no dos llamadas separadas que
// podrían pisarse entre sí.
function ImportadorFacturaVenta({ p, onUpdate, estadoAvanceId, onConfirmado }) {
  const [abierto, setAbierto] = useState(false)
  const [subiendo, setSubiendo] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const [msg, setMsg] = useState('')

  const subir = async e => {
    const fl = e.target.files && e.target.files[0]
    e.target.value = ''
    if (!fl) return
    setSubiendo(true); setError(''); setRevision(null); setMsg('')
    try {
      const base64 = await fileToBase64(fl)
      const { data, error: err } = await supabase.functions.invoke('extraer-factura', { body: { archivos: [{ base64, mimeType: fl.type || 'application/pdf', filename: fl.name }], filename: fl.name } })
      if (err) throw err
      if (!data || !data.ok) throw new Error((data && data.error) || 'No se pudo leer el documento.')
      const d = data.datos || {}
      setRevision({
        pdfBase64: base64,
        folio: d.folio != null ? String(d.folio) : '',
        fecha: /^\d{4}-\d{2}-\d{2}$/.test(String(d.fecha || '')) ? d.fecha : '',
        neto: d.neto != null ? String(Math.round(d.neto)) : '',
      })
    } catch (err) { setError('No se pudo leer la factura: ' + ((err && err.message) || String(err))) }
    setSubiendo(false)
  }

  const confirmar = async () => {
    if (!revision) return
    const folio = (revision.folio || '').trim()
    const neta = num(revision.neto)
    if (!folio || !(neta > 0)) { window.alert('Falta el N° de factura o el monto neto no es válido — revisa antes de confirmar.'); return }
    const facturaId = 'fm' + Date.now() + Math.random().toString(36).slice(2, 7)
    const cambios = { facturasManuales: [...(p.facturasManuales || []), { id: facturaId, numero: folio, fecha_emision: revision.fecha || '', neto: neta, notaCredito: false, refNumero: '' }] }
    if (estadoAvanceId) cambios.estadosAvance = (p.estadosAvance || []).map(e => e.id === estadoAvanceId ? { ...e, estado: 'Facturado', facturaNumero: folio, fechaFacturado: revision.fecha || '' } : e)
    onUpdate(p.id, cambios)
    setGuardando(true)
    try {
      const filename = (folio ? folio + ' - ' : '') + (p.cliente || 'Cliente') + '.pdf'
      const { data, error: err } = await supabase.functions.invoke('subir-factura-venta-drive', { body: { pdfBase64: revision.pdfBase64, filename, ot: p.ot || p.nombre || 'Sin OT' } })
      if (err) throw err
      if (!data || !data.ok) throw new Error((data && data.error) || 'No se pudo subir a Drive.')
      setMsg('Factura agregada y subida a Drive (VENTAS · ' + (p.ot || p.nombre || 'Sin OT') + ').')
    } catch (err) { setMsg('La factura quedó agregada, pero no se pudo subir el PDF a Drive: ' + ((err && err.message) || String(err))) }
    setGuardando(false)
    setRevision(null)
    setAbierto(false)
    if (onConfirmado) onConfirmado()
  }

  return (
    <div style={{ display: 'inline-block' }}>
      <button onClick={() => setAbierto(v => !v)} style={{ background: abierto ? '#EEE9DF' : C.teal, color: abierto ? C.carbon : '#fff', border: 'none', padding: '5px 10px', cursor: 'pointer', fontSize: 11.5, display: 'flex', alignItems: 'center', gap: 5 }}><Upload size={12} /> Subir factura de venta (PDF)</button>
      {msg && <div style={{ fontSize: 11.5, color: C.verde, marginTop: 6 }}>{msg}</div>}
      {abierto && (
        <div style={{ background: '#F2F4F7', padding: 10, marginTop: 8, minWidth: 300 }}>
          <label style={{ cursor: subiendo ? 'wait' : 'pointer', background: C.carbon, color: '#fff', border: 'none', padding: '6px 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6, opacity: subiendo ? 0.7 : 1 }}>
            {subiendo ? 'Leyendo…' : 'Elegir PDF de la factura'}
            <input type="file" accept="application/pdf,image/*" onChange={subir} disabled={subiendo} style={{ display: 'none' }} />
          </label>
          {error && <div style={{ fontSize: 12, color: C.rojo, marginTop: 8 }}>{error}</div>}
          {revision && (
            <div style={{ marginTop: 10 }}>
              <div style={{ fontSize: 11, color: C.gris, marginBottom: 6 }}>Revisa antes de confirmar — se sube a Drive en VENTAS/{p.ot || p.nombre || 'Sin OT'}.</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <input style={{ ...inp, width: 110 }} placeholder="N° factura" value={revision.folio} onChange={e => setRevision(r => ({ ...r, folio: e.target.value }))} />
                <input style={{ ...inp, width: 120 }} type="date" value={revision.fecha} onChange={e => setRevision(r => ({ ...r, fecha: e.target.value }))} />
                <input style={{ ...inp, width: 130 }} placeholder="Monto neto CLP" value={revision.neto} onChange={e => setRevision(r => ({ ...r, neto: e.target.value }))} />
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button onClick={confirmar} disabled={guardando} style={{ background: guardando ? '#9AA3AD' : C.verde, color: '#fff', border: 'none', padding: '7px 14px', cursor: guardando ? 'default' : 'pointer', fontSize: 13 }}>{guardando ? 'Guardando…' : 'Confirmar y subir a Drive'}</button>
                <button onClick={() => setRevision(null)} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '7px 12px', cursor: 'pointer', fontSize: 13 }}>Cancelar</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ---------- Bloque de centros de costo (nombre + tope editables) ----------
function BloqueCC({ p, onUpdate }) {
  const [editando, setEditando] = useState(false)
  const [filas, setFilas] = useState([])
  const activos = ccActivos(p)

  function abrirEdicion(e) {
    e.stopPropagation()
    const ids = ccCodigos(p)
    setFilas(ids.map(id => ({ codigo: id, nombre: nombreCC(p, id), tope: (p.cc && p.cc[id]) || '', iva: (p.ccIva && p.ccIva[id]) || 'con', fijo: true })))
    setEditando(true)
  }
  const setFila = (i, k, v) => setFilas(prev => prev.map((f, j) => j === i ? { ...f, [k]: v } : f))
  const addFila = () => setFilas(prev => [...prev, { codigo: '', nombre: '', tope: '', iva: 'con', fijo: false }])
  const delFila = i => setFilas(prev => prev.filter((_, j) => j !== i))
  function guardar() {
    const cc = {}, ccNombres = {}, ccIva = {}
    filas.forEach(f => {
      const cod = (f.codigo || '').trim().toUpperCase(); if (!cod) return
      const v = num(f.tope); if (v > 0) cc[cod] = v
      const nm = (f.nombre || '').trim(); if (nm) ccNombres[cod] = nm
      if ((f.iva || 'con') === 'exento') ccIva[cod] = 'exento'
    })
    onUpdate(p.id, { cc, ccNombres, ccIva }); setEditando(false)
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, marginBottom: 6 }}>
        <span style={{ color: C.gris, display: 'flex', alignItems: 'center', gap: 5 }}><Target size={13} /> Centros de costo (presupuesto vs consumo)</span>
        {!editando && <button onClick={abrirEdicion} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.teal, display: 'flex', alignItems: 'center', gap: 3, fontSize: 12 }}><Pencil size={12} /> Editar CC</button>}
      </div>
      {editando ? (
        <div onClick={e => e.stopPropagation()} style={{ background: '#F2F4F7', padding: 10 }}>
          <div style={{ fontSize: 11, color: C.gris, marginBottom: 6 }}>Cambia el nombre, el neto y el IVA de cada centro de costo. Puedes agregar los que necesites (los nuevos llevan codigo editable).</div>
          {filas.map((f, i) => (
            <div key={i} style={{ display: 'flex', gap: 6, marginBottom: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              {f.fijo
                ? <span style={{ fontSize: 12, fontWeight: 600, width: 34 }}>{f.codigo}</span>
                : <input value={f.codigo} onChange={e => setFila(i, 'codigo', e.target.value)} placeholder="Cod." style={{ ...inp, width: 56 }} />}
              <input value={f.nombre} onChange={e => setFila(i, 'nombre', e.target.value)} placeholder="Nombre del centro de costo" style={{ ...inp, flex: '1 1 150px', minWidth: 120 }} />
              <input value={f.tope} onChange={e => setFila(i, 'tope', e.target.value)} placeholder="Neto CLP" style={{ ...inp, width: 110, textAlign: 'right' }} />
              <select value={f.iva} onChange={e => setFila(i, 'iva', e.target.value)} style={{ ...inp, width: 92 }}><option value="con">Con IVA</option><option value="exento">Exento</option></select>
              <span style={{ fontSize: 11, color: C.gris, width: 110, textAlign: 'right' }}>{num(f.tope) > 0 ? 'Total ' + clp(Math.round(num(f.tope) * ((f.iva || 'con') === 'exento' ? 1 : 1.19))) : ''}</span>
              {!f.fijo && <button onClick={() => delFila(i)} title="Quitar" style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.rojo }}><Trash2 size={14} /></button>}
            </div>
          ))}
          <button onClick={addFila} style={{ background: 'none', border: '1px dashed #DFE4EA', padding: '6px 12px', cursor: 'pointer', fontSize: 12, color: C.gris, marginTop: 2, display: 'inline-flex', alignItems: 'center', gap: 5 }}><Plus size={13} /> Agregar centro de costo</button>
          <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
            <button onClick={guardar} style={{ background: C.azul, color: '#fff', border: 'none', padding: '6px 14px', cursor: 'pointer', fontSize: 12 }}>Guardar CC</button>
            <button onClick={() => setEditando(false)} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '6px 12px', cursor: 'pointer', fontSize: 12 }}>Cancelar</button>
          </div>
        </div>
      ) : activos.length === 0 ? (
        <div style={{ fontSize: 12, color: C.ambar, background: '#FDECDD', padding: '6px 10px' }}>Sin presupuesto por CC — usa "Editar CC".</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 10 }}>
          {activos.map(cc => {
            const t = topeCC(p, cc.id), cons = consumoCC(p, cc.id)
            const pc = t > 0 ? (cons / t) * 100 : (cons > 0 ? 100 : 0)
            const col = pc >= 100 ? C.rojo : pc >= 80 ? C.ambar : C.verde
            return (
              <div key={cc.id}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 2 }}>
                  <span><b>{cc.id}</b> {nombreCC(p, cc.id)}</span>
                  <span style={{ color: C.gris }}>{clp(cons)} / {clp(t)} · saldo <b style={{ color: col }}>{clp(t - cons)}</b></span>
                </div>
                <Barra pct={pc} color={col} />
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ---------- Órdenes de Compra A PROVEEDORES (compromiso previo: anticipo +
// estados de avance) ----------
// Distinto de "Compras imputadas" (mas abajo): la OC es el COMPROMISO que
// Serein le entrega al proveedor para confirmar una compra — a nombre de
// quien, monto total, a que Centro de Costo, y como se va a pagar (anticipo
// + estados de avance, cada uno al contado o factorizado por el proveedor,
// con su plazo). Cuando despues llega la factura REAL de esa compra, se
// sigue cargando igual que siempre (ImportadorFacturaCompra/FormCompra, mas
// abajo) — esa es la que de verdad descuenta el Centro de Costo. La OC en
// si NO lo descuenta, para no contar el gasto dos veces.
const ocProvNeto = oc => (oc.etapas && oc.etapas.length) ? oc.etapas.reduce((a, e) => a + num(e.monto), 0) : num(oc.montoTotal)
const ocProvPagado = (oc, p) => (oc.etapas || []).reduce((a, e) => {
  const c = (p && e.compraId) ? (p.compras || []).find(x => x.id === e.compraId) : null
  if (c) { const b = montoBrutoCompra(c); return a + (b > 0 ? Math.round(num(e.monto) * Math.min(1, (+c.abonado || 0) / b)) : 0) }
  return a + (e.estadoPago === 'Pagado' ? num(e.monto) : 0)
}, 0)
const ETAPA_FORMAS_PAGO = ['Contado', 'Factoring']

// Factura REAL de una etapa de la OC (anticipo / estado de avance): se carga
// aca mismo con los datos de la OC ya puestos (proveedor, RUT, CC, monto de la
// etapa, forma de pago, factoring y plazo) y entra a "Compras imputadas" —
// esa fila es la que descuenta el Centro de Costo. La etapa queda enlazada a
// la compra (compraId): su estado de pago se lee de la compra, asi marcar
// pagada en Pagos o en Compras se refleja aca sin tocar nada a mano.
const sumarDias = (iso, dias) => {
  if (!iso || !(Number(dias) > 0)) return ''
  const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + Number(dias))
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}
const compraDeEtapa = (p, e) => (e && e.compraId) ? ((p.compras || []).find(c => c.id === e.compraId) || null) : null

function FacturaDeEtapa({ p, oc, etapa, onConfirmar, onCancelar, contactos, setContactos }) {
  const esFactoring = etapa.formaPago === 'Factoring'
  const [f, setF] = useState(() => ({
    proveedor: oc.proveedor || '', rut: oc.rut || '', folio: '', fecha: hoy(), monto: String(num(etapa.monto) || ''), exento: false,
    detalle: ['OC ' + (oc.numero || 's/n'), etapa.etiqueta, oc.detalle].filter(Boolean).join(' · '),
    cc: oc.cc || ccCodigos(p)[0] || CC_DEFS[0].id,
    programado: !!etapa.fecha || esFactoring, vencimiento: etapa.fecha || '', vencTocado: false,
    factorizada: esFactoring, factoringNombre: etapa.factoringEmpresa || '', factoringPlazo: etapa.plazo ? String(etapa.plazo) : '',
    pdfBase64: '', ...CUENTA_VACIA,
  }))
  const [leyendo, setLeyendo] = useState(false)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const set = c => setF(s => ({ ...s, ...c }))
  const vencEf = f.vencTocado ? f.vencimiento : ((f.factorizada && num(f.factoringPlazo) > 0 && f.fecha) ? sumarDias(f.fecha, num(f.factoringPlazo)) : (etapa.fecha || f.vencimiento))
  const bruto = montoBrutoCompra({ monto: num(f.monto), exento: f.exento })

  const leerPDF = async e => {
    const fl = e.target.files && e.target.files[0]
    e.target.value = ''
    if (!fl) return
    setLeyendo(true); setError('')
    try {
      const base64 = await fileToBase64(fl)
      const { data, error: err } = await supabase.functions.invoke('extraer-factura-compra', { body: { archivos: [{ base64, mimeType: fl.type || 'application/pdf', filename: fl.name }], filename: fl.name } })
      if (err) throw err
      if (!data || !data.ok) throw new Error((data && data.error) || 'No se pudo leer el documento.')
      const d = data.datos || {}
      setF(s => ({ ...s, pdfBase64: base64, folio: d.folio || s.folio, fecha: d.fecha || s.fecha, monto: d.neto != null ? String(d.neto) : s.monto, exento: d.exento != null ? !!d.exento : s.exento, proveedor: s.proveedor || d.proveedor || '', rut: s.rut || d.rut || '' }))
    } catch (err) { setError('No se pudo leer la factura: ' + ((err && err.message) || String(err))) }
    setLeyendo(false)
  }

  const confirmar = async () => {
    if (!f.proveedor.trim() || !(num(f.monto) > 0)) { window.alert('Falta el proveedor o el monto no es válido.'); return }
    const compra = {
      id: 'cmp' + Date.now(), proveedor: f.proveedor, detalle: f.detalle, fecha: f.fecha || '—', monto: num(f.monto), cc: f.cc,
      folio: f.folio, rut: f.rut, exento: !!f.exento, abonado: 0,
      formaPago: f.programado ? 'Programado' : 'Contado', vencimiento: f.programado ? vencEf : '',
      factorizada: !!f.factorizada, factoringNombre: f.factorizada ? f.factoringNombre.trim() : '', factoringPlazo: f.factorizada ? num(f.factoringPlazo) : '',
      banco: f.banco, tipoCuenta: f.tipoCuenta, numeroCuenta: f.numeroCuenta,
      ocId: oc.id, ocNumero: oc.numero || '', etapaId: etapa.id, etapaEtiqueta: etapa.etiqueta,
    }
    const ok = onConfirmar(compra)
    if (ok === false) return
    guardarCuentaDeCompra(contactos, setContactos, f)
    if (f.pdfBase64) {
      setGuardando(true)
      try {
        const filename = (f.folio ? f.folio + ' - ' : '') + (f.proveedor || 'Proveedor') + '.pdf'
        const { data, error: err } = await supabase.functions.invoke('subir-factura-compra-drive', { body: { pdfBase64: f.pdfBase64, filename, ot: p.ot || p.nombre || 'Sin OT', centroCosto: nombreCC(p, f.cc) } })
        if (err) throw err
        if (!data || !data.ok) throw new Error((data && data.error) || 'No se pudo subir a Drive.')
      } catch (err) { window.alert('La factura quedó cargada en Compras, pero no se pudo subir el PDF a Drive: ' + ((err && err.message) || String(err))) }
      setGuardando(false)
    }
    onCancelar()
  }

  return (
    <div style={{ background: '#fff', border: '2px solid ' + SEREIN.blue, padding: 10, marginBottom: 8 }}>
      <div style={{ fontSize: 11.5, fontWeight: 600, color: SEREIN.blue, textTransform: 'uppercase', marginBottom: 6 }}>Cargar factura · {etapa.etiqueta}</div>
      <div style={{ fontSize: 11, color: C.gris, marginBottom: 8 }}>Entra a "Compras imputadas" con la forma de pago de esta etapa y descuenta el Centro de Costo {f.cc}. Puedes subir el PDF (se lee con IA y se guarda en Drive) o escribir los datos a mano.</div>
      <label style={{ cursor: leyendo ? 'wait' : 'pointer', background: C.carbon, color: '#fff', padding: '6px 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6, opacity: leyendo ? 0.7 : 1, marginBottom: 8 }}>
        <Upload size={13} /> {leyendo ? 'Leyendo…' : (f.pdfBase64 ? 'PDF leído — cambiar' : 'Subir PDF de la factura')}
        <input type="file" accept="application/pdf,image/*" onChange={leerPDF} disabled={leyendo} style={{ display: 'none' }} />
      </label>
      {error && <div style={{ fontSize: 12, color: C.rojo, marginBottom: 6 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <input style={{ ...inp, width: 140 }} placeholder="Proveedor" value={f.proveedor} onChange={e => set({ proveedor: e.target.value })} />
        <input style={{ ...inp, width: 110 }} placeholder="RUT proveedor" value={f.rut} onChange={e => set({ rut: e.target.value })} />
        <input style={{ ...inp, width: 100 }} placeholder="N° factura" value={f.folio} onChange={e => set({ folio: e.target.value })} />
        <label style={{ fontSize: 11, color: C.gris }}>Fecha emisión<input style={{ ...inp, width: 130, display: 'block' }} type="date" value={f.fecha} onChange={e => set({ fecha: e.target.value })} /></label>
        <select style={inp} value={f.cc} onChange={e => set({ cc: e.target.value })}>{ccCodigos(p).map(id => <option key={id} value={id}>{id} · {nombreCC(p, id)}</option>)}</select>
        <input style={{ ...inp, width: 120, textAlign: 'right' }} placeholder="Monto neto CLP" value={f.monto} onChange={e => set({ monto: e.target.value })} />
        <label style={{ fontSize: 12, color: C.gris, display: 'flex', alignItems: 'center', gap: 4 }}><input type="checkbox" checked={f.exento} onChange={e => set({ exento: e.target.checked })} /> Exenta</label>
        <span style={{ fontSize: 11.5, color: C.gris }}>Total c/IVA: <b>{clp(bruto)}</b></span>
      </div>
      <input style={{ ...inp, width: '100%', marginTop: 6 }} placeholder="Detalle" value={f.detalle} onChange={e => set({ detalle: e.target.value })} />
      <CampoCuentaProveedor valor={f} setValor={c => set(c)} proveedor={f.proveedor} rut={f.rut} contactos={contactos} />
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 8, paddingTop: 8, borderTop: '1px dashed #DFE4EA' }}>
        <select style={inp} value={f.programado ? 'Programado' : 'Contado'} onChange={e => set({ programado: e.target.value === 'Programado' })}>
          <option value="Contado">Pago al contado</option>
          <option value="Programado">Pago programado</option>
        </select>
        <label style={{ fontSize: 12, color: C.gris, display: 'flex', alignItems: 'center', gap: 4 }}><input type="checkbox" checked={f.factorizada} onChange={e => set({ factorizada: e.target.checked })} /> Factoring</label>
        {f.factorizada && (<>
          <FactoringInput style={{ ...inp, width: 190 }} value={f.factoringNombre} onChange={v => set({ factoringNombre: v })} />
          <input style={{ ...inp, width: 56, textAlign: 'right' }} placeholder="Plazo" value={f.factoringPlazo} onChange={e => set({ factoringPlazo: e.target.value })} />
          <span style={{ fontSize: 11, color: C.gris }}>días</span>
        </>)}
        {f.programado && (
          <label style={{ fontSize: 11, color: C.gris }}>Vencimiento del pago<input style={{ ...inp, width: 140, display: 'block' }} type="date" value={vencEf || ''} onChange={e => set({ vencimiento: e.target.value, vencTocado: true })} /></label>
        )}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <button onClick={confirmar} disabled={guardando} style={{ background: C.verde, color: '#fff', border: 'none', padding: '7px 14px', cursor: 'pointer', fontSize: 13 }}>{guardando ? 'Subiendo a Drive…' : 'Cargar factura en Compras'}</button>
        <button onClick={onCancelar} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '7px 12px', cursor: 'pointer', fontSize: 13 }}>Cancelar</button>
      </div>
    </div>
  )
}

function FilaOCProveedor({ oc, p, upd, onDelete, onAddCompraEtapa, contactos, setContactos }) {
  const [abierta, setAbierta] = useState(false)
  const [facturando, setFacturando] = useState(null)
  const etapas = oc.etapas || []
  const neto = ocProvNeto(oc)
  const pagado = ocProvPagado(oc, p)
  const sumaEtapas = etapas.reduce((a, e) => a + num(e.monto), 0)
  const descuadrada = etapas.length > 0 && num(oc.montoTotal) > 0 && sumaEtapas !== num(oc.montoTotal)
  const addEtapa = () => upd(oc.id, { etapas: [...etapas, { id: 'et' + Date.now(), etiqueta: etapas.length === 0 ? 'Anticipo' : 'Avance ' + etapas.length, monto: '', fecha: '', formaPago: 'Contado', factoringEmpresa: '', plazo: '', estadoPago: 'Pendiente', fechaPago: '' }] })
  const updEtapa = (i, cambios) => upd(oc.id, { etapas: etapas.map((x, j) => j === i ? { ...x, ...cambios } : x) })
  const delEtapa = i => upd(oc.id, { etapas: etapas.filter((_, j) => j !== i) })
  return (
    <>
      <tr style={{ borderBottom: abierta ? 'none' : '1px solid #DFE4EA' }}>
        <td style={{ padding: '5px 8px' }}><input value={oc.numero} onChange={ev => upd(oc.id, { numero: ev.target.value })} placeholder="N° OC" style={{ ...inp, width: 80, padding: '5px 7px' }} /></td>
        <td style={{ padding: '5px 8px' }}><input value={oc.proveedor} onChange={ev => upd(oc.id, { proveedor: ev.target.value })} style={{ ...inp, width: 150, padding: '5px 7px' }} /></td>
        <td style={{ padding: '5px 8px' }}><select value={oc.cc || CC_DEFS[0].id} onChange={ev => upd(oc.id, { cc: ev.target.value })} style={{ ...inp, padding: '5px 7px' }}>{ccCodigos(p).map(id => <option key={id} value={id}>{id} · {nombreCC(p, id)}</option>)}</select></td>
        <td style={{ padding: '5px 8px' }}><input type="date" value={oc.fecha || ''} onChange={ev => upd(oc.id, { fecha: ev.target.value })} style={{ ...inp, width: 132, padding: '5px 7px' }} /></td>
        <td style={{ padding: '5px 8px', textAlign: 'right' }}><input value={oc.montoTotal} readOnly={etapas.length > 0} title={etapas.length > 0 ? 'Se calcula desde las etapas de pago' : ''} onChange={ev => upd(oc.id, { montoTotal: num(ev.target.value) })} style={{ ...inp, width: 110, padding: '5px 7px', textAlign: 'right', fontWeight: 600, background: etapas.length > 0 ? '#E2E7EC' : '#fff' }} /></td>
        <td style={{ padding: '5px 8px', textAlign: 'right', color: C.verde }}>{clp(pagado)}</td>
        <td style={{ padding: '5px 8px', textAlign: 'right', fontWeight: 600, color: (neto - pagado) > 0 ? C.rojo : C.verde }}>{clp(neto - pagado)}</td>
        <td style={{ padding: '5px 8px', whiteSpace: 'nowrap', textAlign: 'right', position: 'sticky', right: 0, background: '#fff', zIndex: 1, boxShadow: '-6px 0 6px -4px rgba(0,0,0,.12)' }}>
          <button onClick={() => setAbierta(!abierta)} title="Anticipo y estados de avance" style={{ background: 'none', border: '1px solid #DFE4EA', cursor: 'pointer', padding: '3px 6px', marginRight: 4 }}>{abierta ? <ChevronUp size={13} /> : <ChevronDown size={13} />}</button>
          <button onClick={() => onDelete(oc.id)} title="Eliminar OC" style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.rojo }}><Trash2 size={14} /></button>
        </td>
      </tr>
      {abierta && (
        <tr style={{ borderBottom: '1px solid #DFE4EA', background: '#F2F4F7' }}>
          <td colSpan={8} style={{ padding: '10px 14px' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
              <input value={oc.rut || ''} onChange={ev => upd(oc.id, { rut: ev.target.value })} placeholder="RUT proveedor" style={{ ...inp, width: 120 }} />
              <input value={oc.detalle || ''} onChange={ev => upd(oc.id, { detalle: ev.target.value })} placeholder="Detalle de la compra" style={{ ...inp, width: 240 }} />
            </div>
            <div style={{ fontSize: 11.5, fontWeight: 600, color: C.gris, textTransform: 'uppercase', marginBottom: 6 }}>Anticipo y estados de avance</div>
            {etapas.map((e, i) => (
              <div key={e.id} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 6, background: '#fff', padding: '6px 8px', border: '1px solid #DFE4EA' }}>
                <input value={e.etiqueta} onChange={ev => updEtapa(i, { etiqueta: ev.target.value })} style={{ ...inp, width: 110 }} />
                <input value={e.monto} onChange={ev => updEtapa(i, { monto: num(ev.target.value) })} placeholder="Monto" style={{ ...inp, width: 100, textAlign: 'right' }} />
                <input type="date" value={e.fecha || ''} onChange={ev => updEtapa(i, { fecha: ev.target.value })} style={{ ...inp, width: 132 }} />
                <select value={e.formaPago || 'Contado'} onChange={ev => updEtapa(i, { formaPago: ev.target.value })} style={{ ...inp, width: 100 }}>{ETAPA_FORMAS_PAGO.map(x => <option key={x}>{x}</option>)}</select>
                {e.formaPago === 'Factoring' && (<>
                  <FactoringInput value={e.factoringEmpresa} onChange={v => updEtapa(i, { factoringEmpresa: v })} style={{ ...inp, width: 190 }} />
                  <input value={e.plazo || ''} onChange={ev => updEtapa(i, { plazo: num(ev.target.value) })} placeholder="Plazo" style={{ ...inp, width: 56, textAlign: 'right' }} />
                  <span style={{ fontSize: 11, color: C.gris }}>días</span>
                </>)}
                {compraDeEtapa(p, e) ? (() => { const cE = compraDeEtapa(p, e); const est = estadoPagoCompra(cE); return (
                  <span title="Factura cargada en Compras imputadas — el pago se marca allá o en Pagos" style={{ fontSize: 12, fontWeight: 600, color: COLOR_PAGO_COMPRA[est], background: '#fff', border: '1px solid ' + COLOR_PAGO_COMPRA[est], padding: '3px 8px' }}>
                    Factura {cE.folio ? 'N° ' + cE.folio : 's/n'} · {est}
                  </span>) })() : (<>
                  <select value={e.estadoPago || 'Pendiente'} onChange={ev => updEtapa(i, { estadoPago: ev.target.value })} style={{ border: 'none', background: e.estadoPago === 'Pagado' ? '#E6F7EE' : '#FDECDD', color: e.estadoPago === 'Pagado' ? C.verde : '#D9600A', padding: '4px 6px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}><option>Pendiente</option><option>Pagado</option></select>
                  {e.estadoPago === 'Pagado' && <input type="date" value={e.fechaPago || ''} onChange={ev => updEtapa(i, { fechaPago: ev.target.value })} style={{ ...inp, width: 132 }} />}
                  <button onClick={() => setFacturando(facturando === e.id ? null : e.id)} style={{ background: SEREIN.blue, color: '#fff', border: 'none', padding: '4px 10px', cursor: 'pointer', fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}><Upload size={12} /> Cargar factura</button>
                </>)}
                <button onClick={() => delEtapa(i)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.rojo }}><Trash2 size={13} /></button>
              </div>
            ))}
            {facturando && (() => { const eF = etapas.find(x => x.id === facturando); return eF ? (
              <FacturaDeEtapa p={p} oc={oc} etapa={eF} contactos={contactos} setContactos={setContactos}
                onConfirmar={c => onAddCompraEtapa(p.id, oc.id, eF.id, c)} onCancelar={() => setFacturando(null)} />
            ) : null })()}
            <button onClick={addEtapa} style={{ background: 'none', border: '1px dashed #DFE4EA', padding: '5px 10px', cursor: 'pointer', fontSize: 12, color: C.gris }}>+ Agregar etapa de pago</button>
            {descuadrada && <div style={{ fontSize: 11.5, color: C.rojo, marginTop: 6 }}>Las etapas suman {clp(sumaEtapas)}, distinto del monto total ingresado ({clp(num(oc.montoTotal))}).</div>}
          </td>
        </tr>
      )}
    </>
  )
}

// Etapas detectadas por la IA (ocProveedorEtapasDeRevision) llegan solo con
// nombre/pct/monto — forma de pago nunca la propone la IA (no suele venir
// en el documento), siempre arranca en Contado y la persona la ajusta a
// mano si corresponde, igual que el CC en ImportadorFacturaCompra.
const ocProveedorEtapasDeRevision = (etapas, montoTotal) => (etapas || []).map((h, i) => ({
  id: 'et' + Date.now() + i,
  etiqueta: h.nombre || ('Etapa ' + (i + 1)),
  monto: h.monto != null ? String(h.monto) : (h.pct != null && montoTotal ? String(Math.round(montoTotal * h.pct / 100)) : ''),
  fecha: '', formaPago: 'Contado', factoringEmpresa: '', plazo: '', estadoPago: 'Pendiente', fechaPago: '',
}))

function BloqueOCProveedor({ p, onUpdate, params, onAddCompraEtapa, contactos, setContactos }) {
  const ocs = p.ordenesCompra || []
  const [creando, setCreando] = useState(false)
  const [f, setF] = useState(null)
  const [subiendo, setSubiendo] = useState(false)
  const [errorIA, setErrorIA] = useState('')
  const [revision, setRevision] = useState(null)
  const abrirNueva = () => { setF({ proveedor: '', rut: '', cc: ccCodigos(p)[0] || CC_DEFS[0].id, detalle: '', fecha: hoy(), numero: '', montoTotal: '' }); setCreando(true) }
  const agregar = () => {
    if (!f.proveedor.trim()) return
    onUpdate(p.id, { ordenesCompra: [{ id: 'ocp' + Date.now(), ...f, montoTotal: num(f.montoTotal), etapas: [] }, ...ocs] })
    setCreando(false)
  }
  const actualizar = (id, cambios) => onUpdate(p.id, { ordenesCompra: ocs.map(o => o.id === id ? { ...o, ...cambios } : o) })
  const eliminar = id => window.confirm('¿Eliminar esta orden de compra?') && onUpdate(p.id, { ordenesCompra: ocs.filter(o => o.id !== id) })
  const totalComprometido = ocs.reduce((a, o) => a + ocProvNeto(o), 0)
  const totalPagado = ocs.reduce((a, o) => a + ocProvPagado(o, p), 0)

  const subirPDF = async e => {
    const fl = e.target.files && e.target.files[0]
    e.target.value = ''
    if (!fl) return
    setSubiendo(true); setErrorIA(''); setRevision(null)
    try {
      const base64 = await fileToBase64(fl)
      const { data, error: err } = await supabase.functions.invoke('extraer-oc-proveedor', { body: { archivos: [{ base64, mimeType: fl.type || 'application/pdf', filename: fl.name }], filename: fl.name } })
      if (err) throw err
      if (!data || !data.ok) throw new Error((data && data.error) || 'No se pudo leer el documento.')
      const d = data.datos || {}
      const montoTotal = d.montoTotal != null ? String(d.montoTotal) : ''
      setRevision({
        numero: d.ocNumero || '', proveedor: d.proveedor || '', rut: d.rut || '', fecha: d.fecha || '',
        montoTotal, exento: !!d.exento, cc: ccCodigos(p)[0] || CC_DEFS[0].id, detalle: '',
        etapas: ocProveedorEtapasDeRevision(d.etapasAvance || d.etapas, num(montoTotal)),
      })
    } catch (err) { setErrorIA('No se pudo leer la OC: ' + ((err && err.message) || String(err))) }
    setSubiendo(false)
  }
  const setRevEtapa = (i, cambios) => setRevision(r => ({ ...r, etapas: r.etapas.map((x, j) => j === i ? { ...x, ...cambios } : x) }))
  const addRevEtapa = () => setRevision(r => ({ ...r, etapas: [...r.etapas, { id: 'et' + Date.now(), etiqueta: r.etapas.length === 0 ? 'Anticipo' : 'Avance ' + r.etapas.length, monto: '', fecha: '', formaPago: 'Contado', factoringEmpresa: '', plazo: '', estadoPago: 'Pendiente', fechaPago: '' }] }))
  const delRevEtapa = i => setRevision(r => ({ ...r, etapas: r.etapas.filter((_, j) => j !== i) }))
  const confirmarRevision = () => {
    if (!revision.proveedor.trim()) { window.alert('Falta el proveedor — revísalo antes de confirmar.'); return }
    onUpdate(p.id, { ordenesCompra: [{
      id: 'ocp' + Date.now(), numero: revision.numero, proveedor: revision.proveedor, rut: revision.rut,
      cc: revision.cc, fecha: revision.fecha, detalle: revision.detalle, montoTotal: num(revision.montoTotal),
      etapas: revision.etapas.map(({ id, etiqueta, monto, fecha, formaPago, factoringEmpresa, plazo, estadoPago, fechaPago }) => ({ id, etiqueta, monto: num(monto), fecha, formaPago, factoringEmpresa, plazo, estadoPago, fechaPago })),
    }, ...ocs] })
    setRevision(null)
  }

  return (
    <div style={{ marginBottom: 10, border: '1px solid ' + SEREIN.blue, borderRadius: 8, padding: 12, background: SEREIN.blueSoft }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4, flexWrap: 'wrap', gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 600, textTransform: 'uppercase', color: SEREIN.blue, display: 'flex', alignItems: 'center', gap: 5 }}><ShoppingCart size={13} /> Órdenes de compra a proveedores</span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <label style={{ cursor: subiendo ? 'wait' : 'pointer', background: SEREIN.blue, color: '#fff', border: 'none', padding: '6px 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6, opacity: subiendo ? 0.7 : 1 }}>
            <Upload size={13} /> {subiendo ? 'Leyendo…' : 'Subir OC (leer con IA)'}
            <input type="file" accept="application/pdf,image/*" onChange={subirPDF} disabled={subiendo} style={{ display: 'none' }} />
          </label>
          {!creando && <button onClick={abrirNueva} style={{ background: '#fff', color: SEREIN.blue, border: '1px solid ' + SEREIN.blue, padding: '6px 12px', cursor: 'pointer', fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Plus size={13} /> Nueva OC a mano</button>}
        </div>
      </div>
      <div style={{ fontSize: 11.5, color: C.gris, marginBottom: 8 }}>Compromiso de compra con el proveedor — a nombre de quién, cuánto, a qué Centro de Costo, y cómo se paga (anticipo, estados de avance, al contado o factorizado). Cuando llegue la factura real, se carga igual que siempre en "Compras imputadas" más abajo — esa es la que descuenta el Centro de Costo, para no contar el gasto dos veces.</div>
      {errorIA && <div style={{ fontSize: 12, color: C.rojo, marginBottom: 8 }}>{errorIA}</div>}

      {revision && (
        <div style={{ background: '#fff', border: '2px solid ' + SEREIN.blue, padding: 12, marginBottom: 8 }}>
          <div style={{ fontSize: 11, color: C.gris, marginBottom: 8 }}>Revisa antes de confirmar — si el documento no traía desglose de etapas, la lista queda vacía y la armas a mano abajo.</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <input style={{ ...inp, width: 80 }} placeholder="N° OC" value={revision.numero} onChange={e => setRevision(r => ({ ...r, numero: e.target.value }))} />
            <input style={{ ...inp, width: 150 }} placeholder="Proveedor" value={revision.proveedor} onChange={e => setRevision(r => ({ ...r, proveedor: e.target.value }))} />
            <input style={{ ...inp, width: 110 }} placeholder="RUT proveedor" value={revision.rut} onChange={e => setRevision(r => ({ ...r, rut: e.target.value }))} />
            <select style={inp} value={revision.cc} onChange={e => setRevision(r => ({ ...r, cc: e.target.value }))}>{ccCodigos(p).map(id => <option key={id} value={id}>{id} · {nombreCC(p, id)}</option>)}</select>
            <input style={{ ...inp, width: 130 }} placeholder="Detalle" value={revision.detalle} onChange={e => setRevision(r => ({ ...r, detalle: e.target.value }))} />
            <input style={{ ...inp, width: 132 }} type="date" value={revision.fecha} onChange={e => setRevision(r => ({ ...r, fecha: e.target.value }))} />
            <input style={{ ...inp, width: 120 }} placeholder="Monto total CLP" value={revision.montoTotal} onChange={e => setRevision(r => ({ ...r, montoTotal: e.target.value }))} />
          </div>
          <div style={{ fontSize: 11.5, color: C.gris, marginTop: 10, marginBottom: 4 }}>Etapas de pago detectadas ({revision.etapas.length}):</div>
          {revision.etapas.map((e, i) => (
            <div key={e.id} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 6 }}>
              <input value={e.etiqueta} onChange={ev => setRevEtapa(i, { etiqueta: ev.target.value })} style={{ ...inp, width: 110 }} />
              <input value={e.monto} onChange={ev => setRevEtapa(i, { monto: ev.target.value })} placeholder="Monto" style={{ ...inp, width: 100, textAlign: 'right' }} />
              <button onClick={() => delRevEtapa(i)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.rojo }}><Trash2 size={13} /></button>
            </div>
          ))}
          <button onClick={addRevEtapa} style={{ background: 'none', border: '1px dashed #C9C4B8', padding: '4px 10px', fontSize: 11.5, cursor: 'pointer', marginTop: 4 }}>+ Agregar etapa</button>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button onClick={confirmarRevision} style={{ background: C.verde, color: '#fff', border: 'none', padding: '7px 14px', cursor: 'pointer', fontSize: 13 }}>Confirmar OC</button>
            <button onClick={() => setRevision(null)} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '7px 12px', cursor: 'pointer', fontSize: 13 }}>Cancelar</button>
          </div>
        </div>
      )}
      {creando && (
        <div style={{ background: '#fff', padding: 12, marginBottom: 8 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <input style={{ ...inp, width: 80 }} placeholder="N° OC" value={f.numero} onChange={e => setF({ ...f, numero: e.target.value })} />
            <input style={{ ...inp, width: 150 }} placeholder="Proveedor" value={f.proveedor} onChange={e => setF({ ...f, proveedor: e.target.value })} />
            <input style={{ ...inp, width: 110 }} placeholder="RUT proveedor" value={f.rut} onChange={e => setF({ ...f, rut: e.target.value })} />
            <select style={inp} value={f.cc} onChange={e => setF({ ...f, cc: e.target.value })}>{ccCodigos(p).map(id => <option key={id} value={id}>{id} · {nombreCC(p, id)}</option>)}</select>
            <input style={{ ...inp, width: 130 }} placeholder="Detalle" value={f.detalle} onChange={e => setF({ ...f, detalle: e.target.value })} />
            <input style={{ ...inp, width: 132 }} type="date" value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} />
            <input style={{ ...inp, width: 120 }} placeholder="Monto total CLP" value={f.montoTotal} onChange={e => setF({ ...f, montoTotal: e.target.value })} />
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button onClick={agregar} style={{ background: C.verde, color: '#fff', border: 'none', padding: '7px 14px', cursor: 'pointer', fontSize: 13 }}>Agregar OC</button>
            <button onClick={() => setCreando(false)} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '7px 12px', cursor: 'pointer', fontSize: 13 }}>Cancelar</button>
          </div>
        </div>
      )}
      {ocs.length === 0 ? (
        <div style={{ fontSize: 13, color: C.gris }}>Sin órdenes de compra a proveedores.</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, background: '#fff' }}>
            <thead><tr style={{ borderBottom: '1px solid #E4E8ED' }}>{['N° OC', 'Proveedor', 'CC', 'Fecha', 'Monto total', 'Pagado', 'Pendiente', ''].map((h, i) => <th key={i} style={{ textAlign: ['Monto total', 'Pagado', 'Pendiente'].includes(h) ? 'right' : 'left', padding: '5px 8px', fontSize: 11, color: C.gris, textTransform: 'uppercase', whiteSpace: 'nowrap', ...(h === '' ? { position: 'sticky', right: 0, background: '#fff', zIndex: 3 } : {}) }}>{h || 'Acciones'}</th>)}</tr></thead>
            <tbody>
              {ocs.map(oc => <FilaOCProveedor key={oc.id} oc={oc} p={p} upd={actualizar} onDelete={eliminar} onAddCompraEtapa={onAddCompraEtapa} contactos={contactos} setContactos={setContactos} />)}
            </tbody>
          </table>
        </div>
      )}
      {ocs.length > 0 && <div style={{ fontSize: 12, color: C.gris, marginTop: 6 }}>Comprometido: <b>{clp(totalComprometido)}</b> · Pagado: <b style={{ color: C.verde }}>{clp(totalPagado)}</b> · Pendiente: <b style={{ color: C.rojo }}>{clp(totalComprometido - totalPagado)}</b></div>}
    </div>
  )
}

// Recordatorio compacto, junto a Compras imputadas, de qué OC a proveedor
// siguen con saldo pendiente — mismo azul que el bloque de arriba para que
// se note que es el mismo tipo de item, no una compra ya realizada. El
// detalle completo (etapas, editar, eliminar) sigue viviendo solo arriba
// en BloqueOCProveedor; esto es solo una vista rápida, no un segundo editor.
function OCsProveedorActivas({ p }) {
  const activas = (p.ordenesCompra || []).filter(oc => ocProvNeto(oc) - ocProvPagado(oc, p) > 0)
  if (activas.length === 0) return null
  return (
    <div style={{ border: '1px solid ' + SEREIN.blue, borderRadius: 8, padding: 10, marginBottom: 12, background: SEREIN.blueSoft }}>
      <div style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', color: SEREIN.blue, marginBottom: 6 }}>Órdenes de compra a proveedores activas</div>
      {activas.map(oc => (
        <div key={oc.id} style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, fontSize: 12.5, padding: '3px 0' }}>
          <span>{oc.numero ? 'OC ' + oc.numero + ' · ' : ''}{oc.proveedor || '(sin proveedor)'} <span style={{ color: C.gris }}>({oc.cc})</span></span>
          <span style={{ color: SEREIN.blue, fontWeight: 600 }}>Pendiente {clp(ocProvNeto(oc) - ocProvPagado(oc, p))}</span>
        </div>
      ))}
    </div>
  )
}

function StatHeader({ label, valor, color }) {
  return (
    <div style={{ textAlign: 'right' }}>
      <div style={{ fontSize: 11, color: C.gris, textTransform: 'uppercase' }}>{label}</div>
      <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 16, color: color || C.carbon, whiteSpace: 'nowrap' }}>{valor}</div>
    </div>
  )
}

// ---------- Editor de la ficha del proyecto (datos, no fórmulas) ----------
function FichaEditor({ p, onUpdate, onClose }) {
  const [f, setF] = useState({ nombre: p.nombre || '', cliente: p.cliente || '', ot: p.ot || '', oc: p.oc || '', m2: p.m2 || '', periodo: p.periodo || '', venta: (p.venta_cotizada != null ? p.venta_cotizada : '') })
  const lab = { fontSize: 11, color: C.gris, display: 'flex', flexDirection: 'column', gap: 3 }
  function guardar() {
    onUpdate(p.id, { nombre: f.nombre.trim(), cliente: f.cliente.trim(), ot: f.ot.trim(), oc: f.oc.trim(), m2: num(f.m2) || null, periodo: f.periodo.trim(), venta_cotizada: num(f.venta) })
    onClose()
  }
  return (
    <div onClick={e => e.stopPropagation()} style={{ background: '#F2F4F7', border: '1px solid #DFE4EA', padding: 12, margin: '0 18px 12px' }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: C.gris, textTransform: 'uppercase', marginBottom: 8 }}>Editar ficha del proyecto</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
        <label style={{ ...lab, gridColumn: '1 / -1' }}>Nombre del proyecto<input style={inp} value={f.nombre} onChange={e => setF({ ...f, nombre: e.target.value })} /></label>
        <label style={lab}>OT (N° cotización)<input style={inp} value={f.ot} onChange={e => setF({ ...f, ot: e.target.value })} /></label>
        <label style={lab}>OC / NV<input style={inp} value={f.oc} onChange={e => setF({ ...f, oc: e.target.value })} /></label>
        <label style={lab}>Cliente<input style={inp} value={f.cliente} onChange={e => setF({ ...f, cliente: e.target.value })} /></label>
        <label style={lab}>m²<input style={inp} value={f.m2} onChange={e => setF({ ...f, m2: e.target.value })} /></label>
        <label style={lab}>Período<input style={inp} value={f.periodo} onChange={e => setF({ ...f, periodo: e.target.value })} /></label>
        <label style={lab}>Venta cotizada CLP<input style={inp} value={f.venta} onChange={e => setF({ ...f, venta: e.target.value })} /></label>
      </div>
      <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
        <button onClick={guardar} style={{ background: C.verde, color: '#fff', border: 'none', padding: '7px 16px', cursor: 'pointer', fontSize: 13 }}>Guardar ficha</button>
        <button onClick={onClose} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '7px 12px', cursor: 'pointer', fontSize: 13 }}>Cancelar</button>
      </div>
    </div>
  )
}

// Monto que le corresponde a un estado de avance — si el hito quedó
// definido en pesos (monto != null) se usa tal cual; si quedó en % se
// recalcula en vivo contra el monto total vigente de la OC (nunca queda
// "congelado": si se corrige el monto total de la OC despues, los hitos
// en % se ajustan solos).
const montoEstadoAvance = (estado, montoTotalOC) => estado.monto != null ? estado.monto : Math.round(((estado.pct || 0) / 100) * (montoTotalOC || 0))

// Orden de Compra del cliente + Estados de avance (EDP) — pedido
// explícito: "subir la OC de nosotros [el cliente a Serein] y que de ahí
// se vaya facturando según estados de avance". Se sube el documento real
// (lectura con IA, misma mecánica ya probada en toda la app: nunca
// escribe directo, siempre pasa por una vista previa editable) para sacar
// el monto total y, si el documento lo trae, el desglose de pago por
// hitos — si no lo trae, quedan en blanco y se arman a mano. El monto
// total de la OC pasa a ser el venta_cotizada del proyecto (la misma
// fuente que ya usan venta/facturado/porFacturar), asi no hay dos montos
// "totales" distintos dando vueltas.
// Al marcar un estado de avance como facturado, se reusa el MISMO camino
// que "Agregar factura manual" (p.facturasManuales, lo que ya lee
// facturadoDe/ventaDe) en vez de un mecanismo aparte — con vista previa
// para completar el folio real antes de confirmar.
function SeccionOCAvance({ p, onUpdate }) {
  const [subiendo, setSubiendo] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(null)
  const [agregandoManual, setAgregandoManual] = useState(false)
  const [nuevoHito, setNuevoHito] = useState({ nombre: '', pct: '', monto: '', cc: ccCodigos(p)[0] || CC_DEFS[0].id })
  const [facturando, setFacturando] = useState(null) // id del estado de avance que se esta facturando
  const [fFact, setFFact] = useState({ numero: '', fecha: '', monto: '' })

  const oc = p.ocDocumento || null
  const estados = p.estadosAvance || []
  const montoTotalOC = (oc && oc.montoTotal) || p.venta_cotizada || 0
  const totalHitos = estados.reduce((a, e) => a + montoEstadoAvance(e, montoTotalOC), 0)
  const totalFacturadoHitos = estados.filter(e => e.estado === 'Facturado').reduce((a, e) => a + montoEstadoAvance(e, montoTotalOC), 0)

  const subir = async e => {
    const fl = e.target.files && e.target.files[0]
    e.target.value = ''
    if (!fl) return
    setSubiendo(true); setError(''); setRevision(null)
    try {
      const base64 = await fileToBase64(fl)
      const { data, error: err } = await supabase.functions.invoke('extraer-oc-comercial', { body: { archivos: [{ base64, mimeType: fl.type || 'application/pdf', filename: fl.name }], filename: fl.name } })
      if (err) throw err
      if (!data || !data.ok) throw new Error((data && data.error) || 'No se pudo leer el documento.')
      const d = data.datos || {}
      setRevision({
        ocNumero: d.ocNumero || p.oc || '', cliente: d.cliente || p.cliente || '', fecha: d.fecha || '',
        montoTotal: d.montoTotal != null ? String(d.montoTotal) : '', exento: !!d.exento,
        estadosAvance: (d.estadosAvance || []).map((h, i) => ({ id: 'ea' + Date.now() + i, nombre: h.nombre || ('Estado ' + (i + 1)), pct: h.pct != null ? String(h.pct) : '', monto: h.monto != null ? String(h.monto) : '', cc: ccCodigos(p)[0] || CC_DEFS[0].id })),
      })
    } catch (err) { setError('No se pudo leer la OC: ' + ((err && err.message) || String(err))) }
    setSubiendo(false)
  }

  const confirmarOC = () => {
    if (!revision) return
    const montoTotal = num(revision.montoTotal)
    if (!montoTotal) { window.alert('Falta el monto total de la OC — revísalo antes de confirmar.'); return }
    onUpdate(p.id, {
      ocDocumento: { ocNumero: revision.ocNumero, cliente: revision.cliente, fecha: revision.fecha, montoTotal, exento: !!revision.exento },
      venta_cotizada: montoTotal,
      estadosAvance: revision.estadosAvance.map(h => ({ id: h.id, nombre: h.nombre, pct: h.pct !== '' ? num(h.pct) : null, monto: h.monto !== '' ? num(h.monto) : null, cc: h.cc, estado: 'Pendiente', facturaNumero: null, fechaFacturado: null })),
    })
    setRevision(null)
  }

  const agregarHitoManual = () => {
    if (!nuevoHito.nombre.trim()) return
    const nuevo = { id: 'ea' + Date.now(), nombre: nuevoHito.nombre.trim(), pct: nuevoHito.pct !== '' ? num(nuevoHito.pct) : null, monto: nuevoHito.monto !== '' ? num(nuevoHito.monto) : null, cc: nuevoHito.cc, estado: 'Pendiente', facturaNumero: null, fechaFacturado: null }
    onUpdate(p.id, { estadosAvance: [...estados, nuevo] })
    setNuevoHito({ nombre: '', pct: '', monto: '', cc: ccCodigos(p)[0] || CC_DEFS[0].id })
    setAgregandoManual(false)
  }
  const eliminarHito = id => { if (window.confirm('¿Eliminar este estado de avance?')) onUpdate(p.id, { estadosAvance: estados.filter(e => e.id !== id) }) }
  const eliminarOC = () => { if (window.confirm('¿Eliminar la OC subida? Los estados de avance ya cargados no se borran con esto — se editan o eliminan por separado.')) onUpdate(p.id, { ocDocumento: null }) }
  // Edición en el sitio (nombre/%/monto/CC) de un estado de avance ya
  // confirmado — pedido explícito: "que se puedan ir agregando o
  // quitando [y editando] siempre, porque finalmente siempre puede ir
  // variando" (ej. repartir el saldo en más hitos a medida que avanza el
  // proyecto). Mismo patrón updCompra ya usado en este archivo.
  const updHito = (id, cambios) => onUpdate(p.id, { estadosAvance: estados.map(e => e.id === id ? { ...e, ...cambios } : e) })

  const abrirFacturar = estado => { setFacturando(estado.id); setFFact({ numero: '', fecha: '', monto: String(montoEstadoAvance(estado, montoTotalOC)) }) }
  const confirmarFacturar = estado => {
    const numero = fFact.numero.trim()
    const montoF = num(fFact.monto)
    if (!numero || !montoF) { window.alert('Ingresa el N° de factura y el monto — sin eso no queda registrada.'); return }
    onUpdate(p.id, {
      facturasManuales: [...(p.facturasManuales || []), { id: 'fm' + Date.now(), numero, fecha_emision: fFact.fecha || '', neto: montoF, notaCredito: false, refNumero: '' }],
      estadosAvance: estados.map(e => e.id === estado.id ? { ...e, estado: 'Facturado', facturaNumero: numero, fechaFacturado: fFact.fecha || '' } : e),
    })
    setFacturando(null)
  }

  return (
    <div style={{ marginBottom: 16, border: '1px solid #DFE4EA', borderRadius: 8, padding: 12, background: '#F2F4F7' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 600, textTransform: 'uppercase', color: C.teal }}>Orden de Compra y Estados de Avance</span>
        <label style={{ cursor: subiendo ? 'wait' : 'pointer', background: C.carbon, color: '#fff', border: 'none', padding: '6px 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6, opacity: subiendo ? 0.7 : 1 }}>
          <Upload size={13} /> {subiendo ? 'Leyendo…' : (oc ? 'Actualizar OC (leer con IA)' : 'Subir OC (leer con IA)')}
          <input type="file" accept="application/pdf,image/*" onChange={subir} disabled={subiendo} style={{ display: 'none' }} />
        </label>
      </div>
      {error && <div style={{ fontSize: 12, color: C.rojo, marginBottom: 8 }}>{error}</div>}

      {revision && (
        <div style={{ background: '#fff', border: `2px solid ${C.teal}`, padding: 12, marginBottom: 10 }}>
          <div style={{ fontSize: 11, color: C.gris, marginBottom: 8 }}>Revisa antes de confirmar — si el documento no traía estados de avance, la lista queda vacía y los agregas a mano después.</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <input style={{ ...inp, width: 130 }} placeholder="N° OC" value={revision.ocNumero} onChange={e => setRevision(r => ({ ...r, ocNumero: e.target.value }))} />
            <input style={{ ...inp, width: 160 }} placeholder="Cliente" value={revision.cliente} onChange={e => setRevision(r => ({ ...r, cliente: e.target.value }))} />
            <input style={{ ...inp, width: 130 }} type="date" value={revision.fecha} onChange={e => setRevision(r => ({ ...r, fecha: e.target.value }))} />
            <input style={{ ...inp, width: 140 }} placeholder="Monto total neto CLP" value={revision.montoTotal} onChange={e => setRevision(r => ({ ...r, montoTotal: e.target.value }))} />
            <label style={{ fontSize: 12, color: C.gris, display: 'flex', alignItems: 'center', gap: 4 }}><input type="checkbox" checked={revision.exento} onChange={e => setRevision(r => ({ ...r, exento: e.target.checked }))} /> Exenta (sin IVA)</label>
          </div>
          <div style={{ fontSize: 11.5, color: C.gris, marginTop: 10, marginBottom: 4 }}>Estados de avance detectados ({revision.estadosAvance.length}):</div>
          {revision.estadosAvance.map((h, i) => (
            <div key={h.id} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4 }}>
              <input style={{ ...inp, width: 160 }} value={h.nombre} onChange={e => setRevision(r => ({ ...r, estadosAvance: r.estadosAvance.map((x, j) => j === i ? { ...x, nombre: e.target.value } : x) }))} />
              <input style={{ ...inp, width: 70 }} placeholder="%" value={h.pct} onChange={e => setRevision(r => ({ ...r, estadosAvance: r.estadosAvance.map((x, j) => j === i ? { ...x, pct: e.target.value, monto: '' } : x) }))} />
              <span style={{ fontSize: 11, color: C.gris }}>ó</span>
              <input style={{ ...inp, width: 110 }} placeholder="Monto CLP" value={h.monto} onChange={e => setRevision(r => ({ ...r, estadosAvance: r.estadosAvance.map((x, j) => j === i ? { ...x, monto: e.target.value, pct: '' } : x) }))} />
              <select value={h.cc} onChange={e => setRevision(r => ({ ...r, estadosAvance: r.estadosAvance.map((x, j) => j === i ? { ...x, cc: e.target.value } : x) }))} style={{ ...inp, width: 150 }}>
                {ccCodigos(p).map(id => <option key={id} value={id}>{id} · {nombreCC(p, id)}</option>)}
              </select>
              <button onClick={() => setRevision(r => ({ ...r, estadosAvance: r.estadosAvance.filter((_, j) => j !== i) }))} style={btnMini}><Trash2 size={13} /></button>
            </div>
          ))}
          <button onClick={() => setRevision(r => ({ ...r, estadosAvance: [...r.estadosAvance, { id: 'ea' + Date.now(), nombre: '', pct: '', monto: '', cc: ccCodigos(p)[0] || CC_DEFS[0].id }] }))} style={{ background: 'none', border: '1px dashed #C9C4B8', padding: '4px 10px', fontSize: 11.5, cursor: 'pointer', marginTop: 4 }}>+ Agregar estado de avance</button>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button onClick={confirmarOC} style={{ background: C.verde, color: '#fff', border: 'none', padding: '7px 14px', cursor: 'pointer', fontSize: 13 }}>Confirmar OC</button>
            <button onClick={() => setRevision(null)} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '7px 12px', cursor: 'pointer', fontSize: 13 }}>Cancelar</button>
          </div>
        </div>
      )}

      {oc && (
        <div style={{ fontSize: 12.5, marginBottom: 10, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span><b>OC {oc.ocNumero || '—'}</b> · {oc.cliente || p.cliente} · Monto total: <b>{clp(oc.montoTotal)}</b>{oc.fecha ? ' · ' + oc.fecha : ''}</span>
          <button onClick={eliminarOC} title="Eliminar OC subida" style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.rojo, display: 'inline-flex', alignItems: 'center' }}><Trash2 size={13} /></button>
        </div>
      )}
      {!oc && estados.length === 0 && <div style={{ fontSize: 12.5, color: C.gris, marginBottom: 8 }}>Todavía no hay OC subida ni estados de avance cargados — sube el documento o agrégalos a mano.</div>}

      {estados.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead><tr style={{ borderBottom: '1px solid #E4E8ED' }}>{['Estado de avance', '%', 'Monto fijo', 'CC', 'Facturable', 'Estado', 'Factura', ''].map((h, i) => <th key={i} style={{ textAlign: i === 4 ? 'right' : 'left', padding: '5px 8px', fontSize: 11, color: C.gris, textTransform: 'uppercase' }}>{h}</th>)}</tr></thead>
            <tbody>
              {estados.map(estado => {
                const monto = montoEstadoAvance(estado, montoTotalOC)
                const bloqueado = estado.estado === 'Facturado'
                return (
                  <tr key={estado.id} style={{ borderBottom: '1px solid #DFE4EA' }}>
                    <td style={{ padding: '5px 8px' }}><input value={estado.nombre} disabled={bloqueado} onChange={e => updHito(estado.id, { nombre: e.target.value })} style={{ ...inp, width: 150, padding: '4px 6px', fontWeight: 600 }} /></td>
                    <td style={{ padding: '5px 8px' }}><input value={estado.pct != null ? estado.pct : ''} disabled={bloqueado} placeholder="—" onChange={e => updHito(estado.id, { pct: e.target.value !== '' ? num(e.target.value) : null, monto: e.target.value !== '' ? null : estado.monto })} style={{ ...inp, width: 55, padding: '4px 6px', textAlign: 'right' }} /></td>
                    <td style={{ padding: '5px 8px' }}><input value={estado.monto != null ? estado.monto : ''} disabled={bloqueado} placeholder="—" onChange={e => updHito(estado.id, { monto: e.target.value !== '' ? num(e.target.value) : null, pct: e.target.value !== '' ? null : estado.pct })} style={{ ...inp, width: 100, padding: '4px 6px', textAlign: 'right' }} /></td>
                    <td style={{ padding: '5px 8px' }}>
                      <select value={estado.cc || ccCodigos(p)[0] || CC_DEFS[0].id} disabled={bloqueado} onChange={e => updHito(estado.id, { cc: e.target.value })} style={{ ...inp, padding: '4px 6px' }}>
                        {ccCodigos(p).map(id => <option key={id} value={id}>{id}</option>)}
                      </select>
                    </td>
                    <td style={{ padding: '5px 8px', textAlign: 'right', fontWeight: 600 }}>{clp(monto)}</td>
                    <td style={{ padding: '5px 8px' }}><span style={{ background: estado.estado === 'Facturado' ? '#E6F7EE' : '#FCEBEA', color: estado.estado === 'Facturado' ? C.verde : '#D9600A', padding: '3px 8px', borderRadius: 4, fontSize: 11, fontWeight: 700 }}>{estado.estado}</span></td>
                    <td style={{ padding: '5px 8px', color: C.gris }}>{estado.facturaNumero || '—'}</td>
                    <td style={{ padding: '5px 8px', whiteSpace: 'nowrap' }}>
                      {estado.estado !== 'Facturado' && <button onClick={() => abrirFacturar(estado)} style={{ background: 'none', border: `1px solid ${C.verde}`, color: C.verde, borderRadius: 4, padding: '3px 8px', fontSize: 11, cursor: 'pointer', marginRight: 4 }}>Facturar</button>}
                      <button onClick={() => eliminarHito(estado.id)} style={btnMini}><Trash2 size={13} /></button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div style={{ fontSize: 11.5, color: C.gris, marginTop: 6 }}>
            Total hitos: <b>{clp(totalHitos)}</b>{montoTotalOC > 0 && Math.abs(totalHitos - montoTotalOC) > 1 && <span style={{ color: '#D9600A' }}> — no calza con el monto total de la OC ({clp(montoTotalOC)})</span>} · Facturado por hitos: <b style={{ color: C.verde }}>{clp(totalFacturadoHitos)}</b>
          </div>
        </div>
      )}

      {facturando && (() => { const estado = estados.find(e => e.id === facturando); if (!estado) return null; return (
        <div style={{ background: '#fff', border: `2px solid ${C.verde}`, padding: 12, marginTop: 10 }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 8 }}>Facturar "{estado.nombre}"</div>
          {/* Subir el PDF real de la factura (IA lee folio/fecha/monto y la
              sube a Drive, mismo mecanismo que ya existia en Facturas) es
              la opcion recomendada; el formulario de abajo sigue
              disponible para cuando todavia no se tiene el PDF a mano. */}
          <ImportadorFacturaVenta p={p} onUpdate={onUpdate} estadoAvanceId={estado.id} onConfirmado={() => setFacturando(null)} />
          <div style={{ fontSize: 11, color: C.gris, margin: '10px 0 6px' }}>— o cárgala a mano si todavía no tienes el PDF —</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <input style={{ ...inp, width: 130 }} placeholder="N° de factura" value={fFact.numero} onChange={e => setFFact(f => ({ ...f, numero: e.target.value }))} />
            <input style={{ ...inp, width: 130 }} type="date" value={fFact.fecha} onChange={e => setFFact(f => ({ ...f, fecha: e.target.value }))} />
            <input style={{ ...inp, width: 140 }} placeholder="Monto neto CLP" value={fFact.monto} onChange={e => setFFact(f => ({ ...f, monto: e.target.value }))} />
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button onClick={() => confirmarFacturar(estado)} style={{ background: C.verde, color: '#fff', border: 'none', padding: '7px 14px', cursor: 'pointer', fontSize: 13 }}>Confirmar factura (sin PDF)</button>
            <button onClick={() => setFacturando(null)} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '7px 12px', cursor: 'pointer', fontSize: 13 }}>Cancelar</button>
          </div>
        </div>
      )})()}

      {agregandoManual ? (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 10, paddingTop: 10, borderTop: '1px dashed #DFE4EA' }}>
          <input style={{ ...inp, width: 160 }} placeholder="Nombre del estado de avance" value={nuevoHito.nombre} onChange={e => setNuevoHito(h => ({ ...h, nombre: e.target.value }))} />
          <input style={{ ...inp, width: 70 }} placeholder="%" value={nuevoHito.pct} onChange={e => setNuevoHito(h => ({ ...h, pct: e.target.value, monto: '' }))} />
          <span style={{ fontSize: 11, color: C.gris }}>ó</span>
          <input style={{ ...inp, width: 110 }} placeholder="Monto CLP" value={nuevoHito.monto} onChange={e => setNuevoHito(h => ({ ...h, monto: e.target.value, pct: '' }))} />
          <select value={nuevoHito.cc} onChange={e => setNuevoHito(h => ({ ...h, cc: e.target.value }))} style={{ ...inp, width: 150 }}>
            {ccCodigos(p).map(id => <option key={id} value={id}>{id} · {nombreCC(p, id)}</option>)}
          </select>
          <button onClick={agregarHitoManual} style={{ background: C.verde, color: '#fff', border: 'none', padding: '6px 12px', cursor: 'pointer', fontSize: 12 }}>Agregar</button>
          <button onClick={() => setAgregandoManual(false)} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '6px 10px', cursor: 'pointer', fontSize: 12 }}>Cancelar</button>
        </div>
      ) : (
        <button onClick={() => setAgregandoManual(true)} style={{ background: 'none', border: '1px dashed #C9C4B8', padding: '6px 12px', fontSize: 12, cursor: 'pointer', marginTop: 10 }}>+ Agregar estado de avance a mano</button>
      )}
    </div>
  )
}

// Registrar pago con metodo "Factoring": se ingresa el monto BRUTO de la
// factura factorizada, se elige cual factoring (misma lista de Parametros
// que ya usa el resto de la app) y se calcula la perdida con la misma
// formula (calcularPerdidaFactoring) que ya usan Facturas/Asesor/Consolidado
// — el abono queda guardado con el monto NETO (el que realmente entro a la
// cuenta) para no descuadrar el reparto/saldo de facturas que ya existia,
// y ademas con montoBruto/perdidaFactoring/factoringId para trazabilidad.
function AbonosOT({ p, facturasOT, onUpdate, params, onQuitarPago = null }) {
  const [add, setAdd] = useState(false)
  const [f, setF] = useState({ monto: '', fecha: '', banco: '', metodo: 'Transferencia', factoringId: '', dias: '30', diasMora: '', manualNombre: '', manualTasa: '', manualTasaMora: '', manualCostoOp: '' })
  const abonos = p.abonos || []
  const factoringList = (params && params.factoring) || []
  // "Otro (tasa manual)": para un factoring que no está en Parámetros —
  // mismo patrón ya usado en la tabla de Facturas de esta misma ficha
  // (ov.factoringId === 'manual').
  const factoringSel = f.factoringId === 'manual'
    ? { nombre: f.manualNombre.trim() || 'Otro', tasa: dec(f.manualTasa || '0'), tasaMora: dec(f.manualTasaMora || '0'), costoOp: num(f.manualCostoOp) || 0 }
    : factoringList.find(x => x.id === f.factoringId) || null
  const perdidaPreview = (f.metodo === 'Factoring' && factoringSel) ? calcularPerdidaFactoring(num(f.monto), num(f.dias), num(f.diasMora), factoringSel) : null
  // Total real de cada factura: usa el monto con IVA que ya viene calculado (exento => monto = neto)
  const totalDe = fac => Math.round(fac.monto || (fac.neto || 0) * 1.19)
  const inpA = { border: '1px solid #DFE4EA', borderRadius: 4, padding: '6px 8px', fontSize: 12 }
  // Facturas ordenadas de la mas antigua a la mas nueva (por fecha de emision)
  const facturasOrd = [...facturasOT].sort((a, b) => String(a.fecha_emision || '').localeCompare(String(b.fecha_emision || '')) || String(a.numero).localeCompare(String(b.numero)))
  // Reparto automatico: los abonos antiguos asignados a una factura (con .numero) se respetan;
  // los pagos nuevos (sin factura) forman una bolsa que se reparte de la mas antigua a la mas nueva.
  const alloc = {}; facturasOrd.forEach(fac => { alloc[fac.numero] = 0 })
  let bolsa = 0
  abonos.forEach(a => {
    const key = a.numero != null && a.numero !== '' ? String(a.numero) : null
    if (key && Object.prototype.hasOwnProperty.call(alloc, key)) alloc[key] += (+a.monto || 0)
    else bolsa += (+a.monto || 0)
  })
  facturasOrd.forEach(fac => { const t = totalDe(fac); if (alloc[fac.numero] > t) { bolsa += alloc[fac.numero] - t; alloc[fac.numero] = t } })
  facturasOrd.forEach(fac => { const t = totalDe(fac); const rem = t - alloc[fac.numero]; if (rem > 0 && bolsa > 0) { const take = Math.min(rem, bolsa); alloc[fac.numero] += take; bolsa -= take } })
  const saldoFavor = bolsa
  const totFacturado = facturasOrd.reduce((s, fac) => s + totalDe(fac), 0)
  const totRecibido = abonos.reduce((s, a) => s + (+a.monto || 0), 0)
  const totPendiente = Math.max(0, totFacturado - (totRecibido - saldoFavor))
  const guardar = () => {
    if (!(num(f.monto) > 0)) return
    const esFactoring = f.metodo === 'Factoring' && factoringSel
    const bruto = num(f.monto)
    const perdida = esFactoring ? perdidaPreview.total : 0
    const neto = esFactoring ? Math.max(0, bruto - perdida) : bruto
    onUpdate(p.id, { abonos: [...abonos, {
      id: 'ab' + Date.now(), monto: neto, fecha: f.fecha || '—', banco: f.banco || '',
      metodo: f.metodo, ...(esFactoring ? { montoBruto: bruto, factoringId: f.factoringId, factoringNombre: factoringSel.nombre, perdidaFactoring: perdida } : {})
    }] })
    setF({ monto: '', fecha: '', banco: '', metodo: 'Transferencia', factoringId: '', dias: '30', diasMora: '', manualNombre: '', manualTasa: '', manualTasaMora: '', manualCostoOp: '' }); setAdd(false)
  }
  const eliminar = id => {
    const a = abonos.find(x => x.id === id)
    if (a && a.pagoGeneral && onQuitarPago) {
      const n = (a.pagoGeneral.partes || []).length
      if (window.confirm('Este pago es parte de un pago general de ' + clp(a.pagoGeneral.total) + ' repartido en ' + n + ' OT. ¿Eliminar las ' + n + ' partes?')) onQuitarPago(a.pagoGeneral.id)
      return
    }
    if (window.confirm('¿Eliminar este pago?')) onUpdate(p.id, { abonos: abonos.filter(a => a.id !== id) })
  }
  return (
    <div style={{ marginBottom: 16, border: '1px solid #DFE4EA', borderRadius: 8, padding: 12, background: '#F2F4F7' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 600, textTransform: 'uppercase', color: C.teal }}>Pagos recibidos (abonos)</span>
        <button onClick={() => setAdd(v => !v)} style={{ background: C.azul, color: '#fff', border: 'none', padding: '6px 12px', cursor: 'pointer', fontSize: 12 }}>+ Registrar pago</button>
      </div>
      {facturasOT.length === 0 ? (<div style={{ fontSize: 12, color: C.gris }}>Esta OT aun no tiene facturas para abonar.</div>) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead><tr style={{ borderBottom: '1px solid #E4E8ED' }}>{['Factura', 'Total c/IVA', 'Abonado', 'Saldo', 'Estado'].map((h, i) => <th key={i} style={{ textAlign: i === 0 ? 'left' : 'right', padding: '5px 8px', fontSize: 11, color: C.gris, textTransform: 'uppercase' }}>{h}</th>)}</tr></thead>
            <tbody>
              {facturasOrd.map((fac, i) => {
                const tot = totalDe(fac); const ab = alloc[fac.numero] || 0; const saldo = tot - ab; const pagada = saldo <= 0
                return (
                  <tr key={i} style={{ borderBottom: '1px solid #DFE4EA' }}>
                    <td style={{ padding: '5px 8px', fontWeight: 600 }}>{fac.numero}</td>
                    <td style={{ padding: '5px 8px', textAlign: 'right' }}>{clp(tot)}</td>
                    <td style={{ padding: '5px 8px', textAlign: 'right', color: C.verde }}>{clp(ab)}</td>
                    <td style={{ padding: '5px 8px', textAlign: 'right', fontWeight: 600, color: pagada ? C.verde : '#D9600A' }}>{clp(Math.max(0, saldo))}</td>
                    <td style={{ padding: '5px 8px', textAlign: 'right' }}><span style={{ background: pagada ? '#E6F7EE' : '#FCEBEA', color: pagada ? C.verde : '#D9600A', padding: '3px 8px', borderRadius: 4, fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>{pagada ? 'PAGADA' : 'Falta ' + clp(saldo)}</span></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginTop: 8, fontSize: 12, color: C.gris }}>
            <span>Recibido: <b style={{ color: C.verde }}>{clp(totRecibido)}</b></span>
            <span>Pendiente por cobrar: <b style={{ color: totPendiente > 0 ? '#D9600A' : C.verde }}>{clp(totPendiente)}</b></span>
            {saldoFavor > 0 && <span>Saldo a favor del cliente: <b style={{ color: C.teal }}>{clp(saldoFavor)}</b></span>}
          </div>
        </div>
      )}
      {add && (
        <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px dashed #DFE4EA' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><label style={{ fontSize: 10, color: C.gris }}>Método de pago</label>
              <select value={f.metodo} onChange={e => setF({ ...f, metodo: e.target.value })} style={{ ...inpA, width: 150 }}>
                <option>Transferencia</option><option>Efectivo</option><option>Cheque</option><option>Factoring</option>
              </select>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><label style={{ fontSize: 10, color: C.gris }}>{f.metodo === 'Factoring' ? 'Monto bruto (factura)' : 'Monto pagado'}</label><input value={f.monto} onChange={e => setF({ ...f, monto: e.target.value })} placeholder="Total transferido" style={{ ...inpA, width: 140, textAlign: 'right' }} /></div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><label style={{ fontSize: 10, color: C.gris }}>Fecha</label><input type="date" value={f.fecha && f.fecha !== '—' ? f.fecha : ''} onChange={e => setF({ ...f, fecha: e.target.value })} style={{ ...inpA, width: 140 }} /></div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><label style={{ fontSize: 10, color: C.gris }}>Banco</label><input list="serein-bancos" value={f.banco} onChange={e => setF({ ...f, banco: e.target.value })} placeholder="Banco..." style={{ ...inpA, width: 130 }} /></div>
          </div>
          {f.metodo === 'Factoring' && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end', marginTop: 8 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><label style={{ fontSize: 10, color: C.gris }}>Factoring</label>
                <select value={f.factoringId} onChange={e => setF({ ...f, factoringId: e.target.value })} style={{ ...inpA, width: 160 }}>
                  <option value="">Selecciona...</option>
                  {factoringList.map(fc => <option key={fc.id} value={fc.id}>{fc.nombre}</option>)}
                  <option value="manual">Otro (tasa manual)</option>
                </select>
              </div>
              {f.factoringId === 'manual' && (<>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><label style={{ fontSize: 10, color: C.gris }}>Nombre</label><input value={f.manualNombre} onChange={e => setF({ ...f, manualNombre: e.target.value })} placeholder="Empresa de factoring" style={{ ...inpA, width: 150 }} /></div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><label style={{ fontSize: 10, color: C.gris }}>Tasa %/mes</label><input value={f.manualTasa} onChange={e => setF({ ...f, manualTasa: e.target.value })} placeholder="0,83" style={{ ...inpA, width: 70, textAlign: 'right' }} /></div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><label style={{ fontSize: 10, color: C.gris }}>Tasa mora %/mes</label><input value={f.manualTasaMora} onChange={e => setF({ ...f, manualTasaMora: e.target.value })} placeholder="3,5" style={{ ...inpA, width: 70, textAlign: 'right' }} /></div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><label style={{ fontSize: 10, color: C.gris }}>Costo op.</label><input value={f.manualCostoOp} onChange={e => setF({ ...f, manualCostoOp: e.target.value })} placeholder="0" style={{ ...inpA, width: 90, textAlign: 'right' }} /></div>
              </>)}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><label style={{ fontSize: 10, color: C.gris }}>Días crédito</label><input type="number" value={f.dias} onChange={e => setF({ ...f, dias: e.target.value })} style={{ ...inpA, width: 90, textAlign: 'right' }} /></div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><label style={{ fontSize: 10, color: C.gris }}>Días mora</label><input type="number" value={f.diasMora} onChange={e => setF({ ...f, diasMora: e.target.value })} placeholder="0" style={{ ...inpA, width: 90, textAlign: 'right' }} /></div>
              {perdidaPreview && (
                <div style={{ fontSize: 12, color: C.gris }}>Pérdida est.: <b style={{ color: C.rojo }}>{clp(perdidaPreview.total)}</b> → neto a recibir: <b style={{ color: C.verde }}>{clp(Math.max(0, num(f.monto) - perdidaPreview.total))}</b></div>
              )}
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button onClick={guardar} style={{ background: C.verde, color: '#fff', border: 'none', borderRadius: 4, padding: '7px 14px', fontSize: 13, cursor: 'pointer' }}>Agregar</button>
            <button onClick={() => setAdd(false)} style={{ background: 'none', border: '1px solid #DFE4EA', borderRadius: 4, padding: '7px 12px', fontSize: 13, cursor: 'pointer' }}>Cancelar</button>
          </div>
          <div style={{ fontSize: 11, color: C.gris, marginTop: 6 }}>El pago se reparte solo: cubre primero la factura mas antigua y el sobrante pasa a la siguiente.{f.metodo === 'Factoring' ? ' Con factoring, lo que se reparte/abona es el monto NETO (bruto menos la pérdida).' : ''}</div>
        </div>
      )}
      <div style={{ marginTop: 10 }}>
        <div style={{ fontSize: 10, color: C.gris, textTransform: 'uppercase', marginBottom: 4 }}>Pagos registrados</div>
        {abonos.length === 0 ? (
          <div style={{ fontSize: 12, color: C.gris }}>Sin pagos registrados todavía — usa "Registrar pago" arriba.</div>
        ) : abonos.map(a => (
          <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, padding: '3px 0', borderBottom: '1px solid #F2F4F7' }}>
            <span style={{ color: C.gris }}>{a.numero ? 'Factura ' + a.numero + ' · ' : 'Pago · '}{a.fecha}{a.banco ? ' · ' + a.banco : ''}{a.metodo && a.metodo !== 'Transferencia' ? ' · ' + a.metodo : ''}{a.perdidaFactoring > 0 && <span style={{ color: C.rojo }}> · bruto {clp(a.montoBruto)} − pérdida {clp(a.perdidaFactoring)} ({a.factoringNombre})</span>}{a.pagoGeneral && <span title={detallePago(a)} style={{ color: C.teal, cursor: 'help' }}> · {etiquetaPago(a)}</span>}{a.obs ? <span> · {a.obs}</span> : null}</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}><b>{clp(a.monto)}</b><button onClick={() => eliminar(a.id)} title="Eliminar pago" style={{ background: 'none', border: 'none', color: C.rojo, cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}><Trash2 size={13} /></button></span>
          </div>
        ))}
      </div>
    </div>
  )
}

function descargarProyectoXlsx(p, facturasProy, params, ppmPct) {
  const fs = facturasDeOT(facturasProy, p)
  const totalDe = f => Math.round(f.monto || (f.neto || 0) * 1.19)
  const estLoc = f => ((p.facEdp && p.facEdp[f.numero] && p.facEdp[f.numero].estado) || f.estado || '')
  const venta = ventaDe(p, facturasProy), fact = facturadoDe(p, facturasProy), cobr = cobradoDe(p, facturasProy)
  const costoReal = comprasDe(p), costoEst = costoEstDe(p), perd = perdidaFactDe(p, facturasProy, params)
  const ppm = Math.round(fact * ((ppmPct || 0) / 100)), utReal = venta - costoReal - perd - ppm
  const resumen = [
    ['INFORME OT ' + (p.ot || ''), ''], ['Cliente', p.cliente || ''], ['Nombre', p.nombre || ''],
    ['Estado', p.cerrado ? 'CERRADO' : 'Activo'], ['Fecha de cierre', p.fechaCierre || ''],
    ['Venta cotizada', venta], ['Facturado (neto)', fact], ['Cobrado (neto)', cobr], ['Por facturar', Math.max(0, venta - fact)],
    ['Costo estimado (topes CC)', costoEst], ['Costo real (compras)', costoReal],
    ['Perdida factoring', perd], ['PPM (' + (ppmPct || 0) + '%)', ppm], ['Utilidad real', utReal],
  ]
  const facturas = fs.map(f => { const ov = (p.facEdp || {})[f.numero] || {}; return { Factura: f.numero, Fecha: f.fecha_emision || '', EDP: ov.edp || '', Neto: f.neto || 0, 'Total c/IVA': totalDe(f), PPM: Math.round((f.neto || 0) * ((ppmPct || 0) / 100)), Estado: estLoc(f), 'Fecha pago': ov.fechaPago || '', Banco: ov.banco || '' } })
  const abonos = (p.abonos || []).map(a => ({ Fecha: a.fecha || '', Banco: a.banco || '', Factura: a.numero || '(reparto)', Monto: a.monto || 0 }))
  const compras = (p.compras || []).map(c => ({ CC: c.cc || '', Proveedor: c.proveedor || '', 'N doc': c.folio || '', Detalle: c.detalle || '', Fecha: c.fecha || '', 'Monto neto': c.monto || 0 }))
  const cc = ccActivos(p).map(x => ({ Codigo: x.id, Nombre: x.nombre, 'Tope neto': topeCC(p, x.id), Consumo: consumoCC(p, x.id), Saldo: topeCC(p, x.id) - consumoCC(p, x.id) }))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resumen), 'Resumen')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(facturas.length ? facturas : [{ Factura: 'Sin facturas' }]), 'Facturas')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(abonos.length ? abonos : [{ Fecha: 'Sin abonos' }]), 'Abonos')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(compras.length ? compras : [{ CC: 'Sin compras' }]), 'Compras')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(cc.length ? cc : [{ Codigo: 'Sin CC' }]), 'Centros de costo')
  XLSX.writeFile(wb, 'Proyecto_' + (p.ot || 'OT') + '_' + new Date().toISOString().slice(0, 10) + '.xlsx')
}

// ================= PAGO GENERAL REPARTIDO EN VARIAS OT (2026-12-12) =================
// Un cliente paga una vez por varias OT: se registra una sola vez aquí y se
// divide. Cada OT recibe su parte como un abono normal (así «Pagos recibidos»,
// cobrado y caja siguen calculando igual) con la marca pagoGeneral para
// mostrarlo y borrarlo junto.
function FormPagoGeneral({ proyectos, facturasProy, onGuardar, onCancel }) {
  const clientes = useMemo(() => Array.from(new Set(proyectos.filter(p => !p.cerrado).map(p => String(p.cliente || '').trim()).filter(Boolean))).sort(), [proyectos])
  const [f, setF] = useState({ cliente: '', monto: '', fecha: hoyISO(), banco: '', metodo: 'Transferencia', obs: '' })
  const [filas, setFilas] = useState([]) // [{ ot, monto }]
  const [error, setError] = useState('')
  const total = redondearPago(num(f.monto))
  const cand = useMemo(() => {
    const cli = f.cliente.trim().toLowerCase()
    return proyectos.filter(p => !p.cerrado && String(p.ot || '').trim() && (!cli || String(p.cliente || '').trim().toLowerCase() === cli))
      .map(p => ({ p, ot: String(p.ot).trim(), pendiente: pendienteDe(facturasDeOT(facturasProy, p), p.abonos) }))
  }, [proyectos, facturasProy, f.cliente])
  const elegida = ot => filas.some(x => x.ot === ot)
  const reNumerar = (lista, modo) => {
    if (!lista.length || modo === 'manual') return lista
    const montos = modo === 'pendiente' ? repartirPorPendiente(total, lista.map(x => (cand.find(c => c.ot === x.ot) || {}).pendiente || 0)) : iguales(total, lista.length)
    return lista.map((x, i) => ({ ...x, monto: montos[i] }))
  }
  const [modo, setModo] = useState('pendiente')
  const alternar = ot => { const lista = elegida(ot) ? filas.filter(x => x.ot !== ot) : [...filas, { ot, monto: 0 }]; setFilas(reNumerar(lista, modo)); setError('') }
  useEffect(() => { setFilas(fl => reNumerar(fl, modo)) }, [total, modo]) // eslint-disable-line react-hooks/exhaustive-deps
  // Al escribir una parte a mano, la ÚLTIMA fila se ajusta sola para cuadrar
  // con el total (salvo que sea la que se está editando), como en el prorrateo.
  const cambiarMonto = (ot, v) => {
    setFilas(fl => {
      const n = fl.map(x => x.ot === ot ? { ...x, monto: redondearPago(num(v)) } : x)
      const i = n.findIndex(x => x.ot === ot)
      if (i >= 0 && i < n.length - 1 && total > 0) { const resto = total - n.slice(0, -1).reduce((a, x) => a + redondearPago(x.monto), 0); if (resto >= 0) n[n.length - 1] = { ...n[n.length - 1], monto: resto } }
      return n
    })
    setModo('manual'); setError('')
  }
  const suma = filas.reduce((a, x) => a + redondearPago(x.monto), 0)
  const guardar = () => {
    const err = validarPago(total, filas)
    if (err) { setError(err); return }
    const base = { fecha: f.fecha || '—', banco: f.banco || '', metodo: f.metodo, ...(f.obs.trim() ? { obs: f.obs.trim() } : {}), ...(f.cliente.trim() ? { cliente: f.cliente.trim() } : {}) }
    if (onGuardar(abonosDePago(filas, base, total)) !== false) onCancel()
  }
  const inpA = { border: '1px solid #DFE4EA', borderRadius: 4, padding: '6px 8px', fontSize: 12.5 }
  const lbl = { fontSize: 10, color: C.gris }
  const chip = (txt, on, onClick, key) => <button key={key} type="button" onClick={onClick} style={{ background: on ? C.carbon : '#fff', color: on ? '#fff' : C.carbon, border: '1px solid ' + (on ? C.carbon : '#DFE4EA'), borderRadius: 20, padding: '4px 10px', fontSize: 11.5, cursor: 'pointer' }}>{txt}</button>
  return (
    <div onClick={onCancel} style={{ position: 'fixed', inset: 0, background: 'rgba(15,26,46,.55)', zIndex: 70, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '28px 16px', overflowY: 'auto' }}>
      <div onClick={e => e.stopPropagation()} style={{ background: '#fff', width: '100%', maxWidth: 820, boxShadow: '0 20px 60px -12px rgba(0,0,0,.4)', borderRadius: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid #DFE4EA' }}>
          <span style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 15, textTransform: 'uppercase' }}>Registrar pago y repartirlo en varias OT</span>
          <button onClick={onCancel} style={{ background: 'none', border: '1px solid #DFE4EA', cursor: 'pointer', padding: '5px 10px', display: 'flex', alignItems: 'center', gap: 5, fontSize: 13 }}><X size={15} /> Cerrar</button>
        </div>
        <div style={{ padding: 16 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><label style={lbl}>Cliente</label>
              <input list="serein-clientes-pago" value={f.cliente} onChange={e => { setF({ ...f, cliente: e.target.value }); setFilas([]) }} placeholder="Todos" style={{ ...inpA, width: 200 }} />
              <datalist id="serein-clientes-pago">{clientes.map(c => <option key={c} value={c} />)}</datalist>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><label style={lbl}>Monto pagado (con IVA)</label><input value={f.monto} onChange={e => setF({ ...f, monto: e.target.value })} placeholder="Total transferido" style={{ ...inpA, width: 150, textAlign: 'right' }} /></div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><label style={lbl}>Fecha</label><input type="date" value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} style={{ ...inpA, width: 140 }} /></div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><label style={lbl}>Banco</label><input list="serein-bancos" value={f.banco} onChange={e => setF({ ...f, banco: e.target.value })} placeholder="Banco..." style={{ ...inpA, width: 130 }} /></div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><label style={lbl}>Método</label>
              <select value={f.metodo} onChange={e => setF({ ...f, metodo: e.target.value })} style={{ ...inpA, width: 130 }}><option>Transferencia</option><option>Efectivo</option><option>Cheque</option></select>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 160 }}><label style={lbl}>Observación</label><input value={f.obs} onChange={e => setF({ ...f, obs: e.target.value })} placeholder="Ej: transferencia 12/12 cubre 3 OT" style={inpA} /></div>
          </div>

          <div style={{ marginTop: 14, fontSize: 11, color: C.gris, textTransform: 'uppercase', fontWeight: 600 }}>Marca las OT que cubre este pago</div>
          {cand.length === 0 ? <div style={{ fontSize: 12.5, color: C.gris, marginTop: 6 }}>No hay OT abiertas{f.cliente ? ' de ' + f.cliente : ''}.</div> : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
              {cand.map(c => chip(c.ot + (c.p.nombre ? ' · ' + String(c.p.nombre).replace(/^OT \S+ · /, '') : '') + (c.pendiente > 0 ? ' · falta ' + clp(c.pendiente) : ' · al día'), elegida(c.ot), () => alternar(c.ot), c.ot))}
            </div>
          )}

          {filas.length > 0 && (<>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 14 }}>
              <span style={{ fontSize: 11, color: C.gris }}>Repartir:</span>
              {chip('Según lo que falta por cobrar', modo === 'pendiente', () => setModo('pendiente'))}
              {chip('Partes iguales', modo === 'iguales', () => setModo('iguales'))}
              {modo === 'manual' && chip('A mano', true, () => {})}
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, marginTop: 8 }}>
              <thead><tr style={{ borderBottom: '1px solid #E4E8ED' }}>{['OT / proyecto', 'Falta por cobrar', 'Parte del pago', ''].map((h, i) => <th key={i} style={{ textAlign: i === 0 ? 'left' : 'right', padding: '4px 6px', fontSize: 10.5, color: C.gris, textTransform: 'uppercase' }}>{h}</th>)}</tr></thead>
              <tbody>
                {filas.map(x => { const c = cand.find(k => k.ot === x.ot) || { pendiente: 0, p: {} }; return (
                  <tr key={x.ot} style={{ borderBottom: '1px solid #EEF1F4' }}>
                    <td style={{ padding: '4px 6px' }}><b>OT {x.ot}</b> <span style={{ color: C.gris }}>{c.p.cliente || ''}</span></td>
                    <td style={{ padding: '4px 6px', textAlign: 'right', color: c.pendiente > 0 ? '#D9600A' : C.verde }}>{clp(c.pendiente)}</td>
                    <td style={{ padding: '4px 6px', textAlign: 'right' }}><input data-ot={x.ot} value={x.monto ? x.monto.toLocaleString('es-CL') : ''} onChange={e => cambiarMonto(x.ot, e.target.value)} style={{ ...inpA, width: 130, textAlign: 'right' }} /></td>
                    <td style={{ padding: '4px 6px', textAlign: 'right' }}><button onClick={() => alternar(x.ot)} title="Quitar" style={{ background: 'none', border: 'none', color: C.rojo, cursor: 'pointer' }}><Trash2 size={13} /></button></td>
                  </tr>
                ) })}
              </tbody>
              <tfoot><tr><td style={{ padding: '6px', fontWeight: 600 }}>Suma</td><td /><td style={{ padding: '6px', textAlign: 'right', fontWeight: 700, color: suma === total ? C.verde : C.rojo }}>{clp(suma)}{total > 0 && suma !== total ? ' de ' + clp(total) : ''}</td><td /></tr></tfoot>
            </table>
          </>)}

          {error && <div style={{ marginTop: 10, fontSize: 12.5, color: C.rojo }}>{error}</div>}
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <button onClick={guardar} style={{ background: C.verde, color: '#fff', border: 'none', borderRadius: 4, padding: '8px 16px', fontSize: 13, cursor: 'pointer', fontWeight: 600 }}>Guardar pago</button>
            <button onClick={onCancel} style={{ background: 'none', border: '1px solid #DFE4EA', borderRadius: 4, padding: '8px 12px', fontSize: 13, cursor: 'pointer' }}>Cancelar</button>
          </div>
          <div style={{ fontSize: 11, color: C.gris, marginTop: 8 }}>Cada OT recibe su parte como un pago normal y dentro de la OT se reparte a sus facturas de la más antigua a la más nueva. Un pago con factoring se registra dentro de la OT.</div>
        </div>
      </div>
    </div>
  )
}

function TarjetaProyecto({ p, onUpdate, onDelete, onAddCompra, onAddCompraEtapa, proyectosTodos = [], onAddCompraProrrateo = null, onQuitarProrrateo = null, onQuitarPago = null, params, contactos, setContactos, facturasProy = [], ppmPct = 2, enModal = false }) {
  const facturasOT = facturasDeOT(facturasProy, p)
  const factNetoOT = facturasOT.reduce((a, f) => a + (f.neto || 0), 0)
  const remIvaVenta = Math.round(facturasOT.reduce((a, f) => a + ((f.monto || Math.round((f.neto || 0) * 1.19)) - (f.neto || 0)), 0))
  const remIvaCompra = Math.round((p.compras || []).reduce((a, c) => a + (c.exento ? 0 : (+c.monto || 0)), 0) * 0.19)
  const remIva = remIvaVenta - remIvaCompra
  // Estimado a pagar en TODO el proyecto (no solo lo ya cargado): ambos lados
  // se proyectan a la venta/costo TOTAL del proyecto, no solo lo ya facturado
  // o comprado — si no, se compara venta parcial real contra costo total
  // proyectado y el resultado no significa nada.
  // Venta: IVA sobre la venta cotizada completa (no solo las facturas ya emitidas).
  // Compra: usa el presupuesto (tope) de cada Centro de Costo, no el consumo
  // real, respetando los CC marcados "exento" (esos no generan crédito de IVA).
  const ivaVentaEstimado = Math.round(ventaDe(p, facturasProy) * 0.19)
  const ivaCompraEstimadoCC = Math.round(ccCodigos(p).reduce((a, id) => {
    if ((p.ccIva && p.ccIva[id]) === 'exento') return a
    return a + topeCC(p, id)
  }, 0) * 0.19)
  const ivaEstimadoPagar = ivaVentaEstimado - ivaCompraEstimadoCC
  const [abierto, setAbierto] = useState(false)
  const [addEdp, setAddEdp] = useState(false)
  const [addCompra, setAddCompra] = useState(false)
  // Filtros de la tabla de compras: solo cambian lo que se VE — cada fila
  // conserva su índice original en p.compras (updCompra/eliminar trabajan
  // por índice), así que filtrar nunca puede editar o borrar otra compra.
  const [fCompCC, setFCompCC] = useState('')
  const [fCompProv, setFCompProv] = useState('')
  const [fCompEstado, setFCompEstado] = useState('')
  const [fCompTexto, setFCompTexto] = useState('')
  const [editFicha, setEditFicha] = useState(false)
  const [addFactManual, setAddFactManual] = useState(false)
  const [fFactManual, setFFactManual] = useState({ numero: '', fecha: '', neto: '', tipo: 'Factura', refNumero: '' })
  const updEdp = (i, cambios) => onUpdate(p.id, { edps: p.edps.map((x, j) => j === i ? { ...x, ...cambios } : x) })
  const updCompra = (i, cambios) => onUpdate(p.id, { compras: p.compras.map((x, j) => j === i ? { ...x, ...cambios } : x) })
  const updFac = (numero, cambios) => onUpdate(p.id, { facEdp: { ...(p.facEdp || {}), [numero]: { ...((p.facEdp || {})[numero] || {}), ...cambios } } })
  const agregarFacturaManual = () => {
    const numero = fFactManual.numero.trim()
    const montoIngresado = num(fFactManual.neto) // siempre se ingresa en positivo — el signo lo decide el tipo
    const esNC = fFactManual.tipo === 'Nota de crédito'
    if (!numero || !montoIngresado) { window.alert('Ingresa al menos el N° de ' + (esNC ? 'nota de crédito' : 'factura') + ' y el monto neto.'); return }
    const neto = esNC ? -montoIngresado : montoIngresado
    onUpdate(p.id, { facturasManuales: [...(p.facturasManuales || []), { id: 'fm' + Date.now(), numero, fecha_emision: fFactManual.fecha || '', neto, notaCredito: esNC, refNumero: esNC ? fFactManual.refNumero.trim() : '' }] })
    setFFactManual({ numero: '', fecha: '', neto: '', tipo: 'Factura', refNumero: '' })
    setAddFactManual(false)
  }
  const eliminarFacturaManual = id => { if (window.confirm('¿Eliminar esta factura manual?')) onUpdate(p.id, { facturasManuales: (p.facturasManuales || []).filter(x => x.id !== id) }) }

  const facturado = facturadoDe(p, facturasProy), cobrado = cobradoDe(p, facturasProy), pendiente = facturado - cobrado
  const venta = ventaDe(p, facturasProy), porFacturar = porFacturarDe(p, facturasProy)
  const costoEst = costoEstDe(p), costoReal = comprasDe(p), perdidaFact = perdidaFactDe(p, facturasProy, params)
  const utEst = venta - costoEst, pctUtEst = pct(utEst, venta)
  const ppm = Math.round(facturado * (ppmPct / 100))
  const utReal = venta - costoReal - perdidaFact - ppm, pctUtReal = pct(utReal, venta)
  const pctFact = pct(facturado, venta)
  const hayCompras = costoReal > 0 || perdidaFact > 0

  const alertasCC = ccActivos(p).map(cc => {
    const t = topeCC(p, cc.id), cons = consumoCC(p, cc.id)
    return { id: cc.id, nombre: nombreCC(p, cc.id), pc: t > 0 ? (cons / t) * 100 : 0, sobre: cons - t }
  }).filter(a => a.pc >= 80)

  return (
    <div style={{ background: '#fff', border: '1px solid #DFE4EA', marginBottom: 14 }}>
      <div onClick={() => { if (!enModal) setAbierto(!abierto) }} style={{ padding: '16px 18px', cursor: enModal ? 'default' : 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 15, color: C.carbon }}>{p.nombre}</div>
          <div style={{ fontSize: 12, color: C.gris, marginTop: 2 }}>{p.cliente}{p.m2 ? ` · ${p.m2} m²` : ''}{p.periodo ? ` · ${p.periodo}` : ''}{facturasOT.length > 0 && <span style={{ color: C.teal }}> · 🧾 {facturasOT.length} factura{facturasOT.length > 1 ? 's' : ''} ({clp(factNetoOT)})</span>}</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <StatHeader label="Venta cotizada" valor={clp(venta)} />
          <StatHeader label="Por facturar" valor={clp(porFacturar)} color={porFacturar > 0 ? C.ambar : C.verde} />
          <StatHeader label="UT est." valor={`${pctUtEst.toFixed(0)}%`} color={colorUT(pctUtEst)} />
          <StatHeader label="UT real" valor={hayCompras ? `${pctUtReal.toFixed(0)}%` : '—'} color={hayCompras ? colorUT(pctUtReal) : C.gris} />
          <button onClick={e => { e.stopPropagation(); setEditFicha(v => !v) }} title="Editar ficha" style={{ background: 'none', border: '1px solid #DFE4EA', cursor: 'pointer', color: C.teal, padding: '5px 7px', display: 'flex', alignItems: 'center' }}><Pencil size={15} /></button>
          <button onClick={e => { e.stopPropagation(); window.confirm(`¿Eliminar la OT "${p.nombre}" completa? Esta acción no se puede deshacer.`) && onDelete(p.id) }} title="Eliminar OT" style={{ background: 'none', border: '1px solid #DFE4EA', cursor: 'pointer', color: C.rojo, padding: '5px 7px', display: 'flex', alignItems: 'center' }}><Trash2 size={15} /></button>
          {!enModal && (abierto ? <ChevronUp size={18} color={C.gris} /> : <ChevronDown size={18} color={C.gris} />)}
        </div>
      </div>

      {editFicha && <FichaEditor p={p} onUpdate={onUpdate} onClose={() => setEditFicha(false)} />}

      {alertasCC.length > 0 && (
        <div style={{ margin: '0 18px 10px', display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {alertasCC.map(a => (
            <span key={a.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, fontWeight: 600, padding: '3px 8px', background: a.pc >= 100 ? '#FCEBEA' : '#FDECDD', color: a.pc >= 100 ? C.rojo : '#D9600A' }}>
              <AlertTriangle size={12} /> {a.id} {a.nombre}: {a.pc.toFixed(0)}%{a.pc >= 100 ? ` · sobre tope ${clp(a.sobre)}` : ' · cerca del tope'}
            </span>
          ))}
        </div>
      )}

      <div style={{ padding: '0 18px 14px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
        <div>
          <div style={{ fontSize: 12, color: C.gris, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 5 }}><Receipt size={13} /> Facturado vs venta cotizada</div>
          <Barra pct={pctFact} color={pctFact > 100 ? C.rojo : C.teal} />
          <div style={{ fontSize: 12, marginTop: 4, color: C.gris }}>{clp(facturado)} de {clp(venta)}{porFacturar > 0 && <span style={{ color: C.ambar }}> · por facturar {clp(porFacturar)}</span>}</div>
          <div style={{ fontSize: 12, marginTop: 10, color: C.gris }}>
            Costo estimado (topes CC): <b>{clp(costoEst)}</b> → UT est. <b style={{ color: colorUT(pctUtEst) }}>{clp(utEst)} ({pctUtEst.toFixed(1)}%)</b><br />
            Costo real (compras): <b>{clp(costoReal)}</b>{perdidaFact > 0 && <> + pérdida factoring <b style={{ color: C.rojo }}>{clp(perdidaFact)}</b></>}{ppm > 0 && <> + PPM <b style={{ color: C.teal }}>{clp(ppm)}</b></>} → UT real <b style={{ color: colorUT(pctUtReal) }}>{clp(utReal)} ({pctUtReal.toFixed(1)}%)</b>
          </div>
        </div>
        <div>
          <div style={{ fontSize: 12, color: C.gris, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 5 }}><Hammer size={13} /> Avance físico</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ flex: 1 }}><Barra pct={p.avance} color={C.azul} /></div>
            <input type="number" min="0" max="100" value={p.avance} onClick={e => e.stopPropagation()}
              onChange={e => onUpdate(p.id, { avance: Math.min(100, Math.max(0, +e.target.value)) })} style={{ ...inp, width: 52, textAlign: 'right' }} />
            <span style={{ fontSize: 12, color: C.gris }}>%</span>
          </div>
          <div style={{ fontSize: 12, color: C.gris, marginTop: 8, display: 'flex', alignItems: 'center', gap: 5 }}><Receipt size={13} /> Cobrado vs facturado</div>
          <Barra pct={pct(cobrado, facturado)} color={C.verde} />
          <div style={{ fontSize: 12, marginTop: 4, color: C.gris }}>{clp(cobrado)} cobrado{pendiente > 0 && <span style={{ color: C.rojo }}> · {clp(pendiente)} por cobrar</span>}</div>
        </div>
        </div>
        <div onClick={e => e.stopPropagation()} style={{ marginTop: 16 }}><BloqueCC p={p} onUpdate={onUpdate} /></div>
      </div>

      {(abierto || enModal) && (
        <div style={{ borderTop: '1px solid #DFE4EA', padding: 18 }}>
          <div style={{ background: remIva >= 0 ? '#F2F4F7' : '#E6F7EE', border: '1px solid ' + (remIva >= 0 ? '#FF9D5C' : '#1B9E5D'), borderRadius: 8, padding: '10px 14px', marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}><div><div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: C.gris, letterSpacing: '.03em' }}>Remanente de IVA del proyecto</div><div style={{ fontSize: 12, color: C.gris, marginTop: 2 }}>IVA ventas {clp(remIvaVenta)} - IVA compras {clp(remIvaCompra)}</div></div><div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 700, fontSize: 22, color: remIva >= 0 ? '#D9600A' : C.verde }}>{clp(remIva)}</div></div>
          <div style={{ background: ivaEstimadoPagar >= 0 ? '#FDECDD' : '#E6F7EE', border: '1px solid ' + (ivaEstimadoPagar >= 0 ? C.ambar : '#1B9E5D'), borderRadius: 8, padding: '10px 14px', marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: C.gris, letterSpacing: '.03em' }}>IVA estimado a pagar del proyecto completo</div>
              <div style={{ fontSize: 12, color: C.gris, marginTop: 2 }}>IVA ventas (sobre venta cotizada total) {clp(ivaVentaEstimado)} − IVA compras estimado según presupuesto CC {clp(ivaCompraEstimadoCC)}</div>
              <div style={{ fontSize: 10.5, color: C.gris, marginTop: 2 }}>A diferencia del remanente de arriba (solo lo ya facturado y comprado), este proyecta TODO el proyecto: IVA sobre la venta cotizada completa y sobre el TOPE de cada Centro de Costo, respetando los CC marcados "Exento".</div>
            </div>
            <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 700, fontSize: 22, color: ivaEstimadoPagar >= 0 ? C.rojo : C.verde }}>{clp(ivaEstimadoPagar)}</div>
          </div>
          <div style={{ background: '#E7EFFB', border: '1px solid #E7EFFB', borderRadius: 8, padding: '10px 14px', marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}><div><div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: C.gris, letterSpacing: '.03em' }}>Disponible del bruto (venta c/IVA − compras − PPM)</div><div style={{ fontSize: 12, color: C.gris, marginTop: 2 }}>Bruto {clp(Math.round(venta * 1.19))} − compras {clp(costoReal)} − PPM ({ppmPct}%) {clp(ppm)}</div></div><div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 700, fontSize: 22, color: (Math.round(venta * 1.19) - costoReal - ppm) >= 0 ? C.verde : C.rojo }}>{clp(Math.round(venta * 1.19) - costoReal - ppm)}</div></div>
          <div style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
              <div style={{ fontSize: 12, fontWeight: 600, textTransform: 'uppercase', color: C.teal }}>🧾 Facturas de esta OT · Estados de pago (EDP)</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <ImportadorFacturaVenta p={p} onUpdate={onUpdate} />
                <button onClick={() => setAddFactManual(v => !v)} style={{ background: C.teal, color: '#fff', border: 'none', padding: '5px 10px', cursor: 'pointer', fontSize: 11.5, display: 'flex', alignItems: 'center', gap: 5 }}><Plus size={12} /> Agregar factura manual</button>
              </div>
            </div>
            {addFactManual && (
              <div style={{ marginBottom: 10, padding: 10, background: '#F2F4F7' }}>
                <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                  {['Factura', 'Nota de crédito'].map(tp => (
                    <button key={tp} onClick={() => setFFactManual({ ...fFactManual, tipo: tp })}
                      style={{ background: fFactManual.tipo === tp ? (tp === 'Nota de crédito' ? C.rojo : C.teal) : '#fff', color: fFactManual.tipo === tp ? '#fff' : C.carbon, border: `1px solid ${fFactManual.tipo === tp ? (tp === 'Nota de crédito' ? C.rojo : C.teal) : '#DFE4EA'}`, padding: '6px 12px', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>
                      {tp}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  <label style={{ fontSize: 11, color: C.gris }}>{fFactManual.tipo === 'Nota de crédito' ? 'N° nota de crédito' : 'N° factura'}<input value={fFactManual.numero} onChange={e => setFFactManual({ ...fFactManual, numero: e.target.value })} style={{ ...inp, display: 'block', marginTop: 3, width: 130 }} /></label>
                  {fFactManual.tipo === 'Nota de crédito' && (
                    <label style={{ fontSize: 11, color: C.gris }}>Factura que rebaja/anula (opcional)<input value={fFactManual.refNumero} onChange={e => setFFactManual({ ...fFactManual, refNumero: e.target.value })} placeholder="N° factura" style={{ ...inp, display: 'block', marginTop: 3, width: 140 }} /></label>
                  )}
                  <label style={{ fontSize: 11, color: C.gris }}>Fecha<input type="date" value={fFactManual.fecha} onChange={e => setFFactManual({ ...fFactManual, fecha: e.target.value })} style={{ ...inp, display: 'block', marginTop: 3 }} /></label>
                  <label style={{ fontSize: 11, color: C.gris }}>Monto neto {fFactManual.tipo === 'Nota de crédito' && <span style={{ color: C.rojo }}>(se descuenta)</span>}<input value={fFactManual.neto} onChange={e => setFFactManual({ ...fFactManual, neto: e.target.value })} placeholder="Ingresa el monto en positivo" style={{ ...inp, display: 'block', marginTop: 3, width: 160, textAlign: 'right' }} /></label>
                  <button onClick={agregarFacturaManual} style={{ background: fFactManual.tipo === 'Nota de crédito' ? C.rojo : C.verde, color: '#fff', border: 'none', padding: '8px 14px', cursor: 'pointer', fontSize: 12.5 }}>Agregar</button>
                  <button onClick={() => setAddFactManual(false)} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '8px 12px', cursor: 'pointer', fontSize: 12.5, color: C.gris }}>Cancelar</button>
                </div>
              </div>
            )}
            {facturasOT.length > 0 && (
              <>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                  <thead><tr style={{ borderBottom: `1px solid ${C.carbon}` }}>{['N° factura', 'Fecha', 'Vence', 'EDP', 'Neto', 'Total c/IVA', 'PPM ' + ppmPct + '%', 'Estado pago', 'Fecha pago', 'Banco', ''].map(h => <th key={h} style={{ textAlign: (h === 'Neto' || h === 'Total c/IVA' || h.indexOf('PPM') === 0) ? 'right' : 'left', padding: '4px 6px', fontSize: 11, color: C.gris, textTransform: 'uppercase' }}>{h}</th>)}</tr></thead>
                  <tbody>
                    {facturasOT.map(fx => { const ov = (p.facEdp || {})[fx.numero] || {}; const est = ov.estado || fx.estado || 'Pendiente'; const esFact = /factor/i.test(est); const vencida = !!fx.vencimiento && !fx.notaCredito && !/pagad|factor|anulad/i.test(est) && fx.vencimiento < hoyISO(); const ppmF = Math.round((fx.neto || 0) * (ppmPct / 100)); const facs = (params && params.factoring) || []; const esManual = ov.factoringId === 'manual'; const fcSel = facs.find(x => x.id === ov.factoringId) || facs.find(x => (fx.banco || '').toLowerCase().includes((x.nombre || '').toLowerCase().split(' ')[0])) || facs[0]; const fcEfectivo = esManual ? { tasa: dec(ov.manualTasa || '0'), tasaMora: dec(ov.manualTasaMora || '0'), costoOp: ov.manualCostoOp || 0 } : fcSel; const baseF = fx.monto || Math.round((fx.neto || 0) * 1.19); const perdF = esFact && fcEfectivo ? calcularPerdidaFactoring(baseF, ov.plazo != null ? ov.plazo : (fx.plazo || fx.dias || 30), ov.diasMora || fx.diasMora || 0, fcEfectivo).total : 0; return (
                      <React.Fragment key={fx.id}>
                      <tr style={{ borderBottom: esFact ? 'none' : '1px solid #DFE4EA', background: fx.notaCredito ? '#FCEBEA' : 'transparent' }}>
                        <td style={{ padding: '4px 6px', fontWeight: 600 }}>
                          {fx.numero}
                          {fx.notaCredito && <span title={fx.refNumero ? `Rebaja/anula la factura ${fx.refNumero}` : 'Nota de crédito'} style={{ marginLeft: 5, fontSize: 10, fontWeight: 700, color: '#fff', background: C.rojo, padding: '1px 5px', borderRadius: 3 }}>NC{fx.refNumero ? ' → ' + fx.refNumero : ''}</span>}
                          {fx._manual && !fx.notaCredito && <span title="Agregada manualmente" style={{ marginLeft: 5, fontSize: 10, fontWeight: 700, color: C.teal, background: '#E5F1F3', padding: '1px 5px', borderRadius: 3 }}>MANUAL</span>}
                        </td>
                        <td style={{ padding: '4px 6px', color: C.gris }}>{fx.fecha_emision || '—'}</td>
                        <td style={{ padding: '4px 6px', whiteSpace: 'nowrap', color: vencida ? C.rojo : C.gris, fontWeight: vencida ? 600 : 400 }} title={fx.vencimiento ? (vencida ? 'Vencida: aún sin pagar' : 'Vencimiento de pago (según el plazo puesto en el Libro de Ventas o en Facturas)') : 'Sin vencimiento: ponle un plazo en el Libro de Ventas o en Facturas'}>{fx.vencimiento || '—'}</td>
                        <td style={{ padding: '4px 6px' }}><input value={ov.edp || ''} onChange={ev => updFac(fx.numero, { edp: ev.target.value })} placeholder="EDP" style={{ ...inp, width: 90, padding: '4px 6px' }} /></td>
                        <td style={{ padding: '4px 6px', textAlign: 'right', color: fx.neto < 0 ? C.rojo : 'inherit' }}>{clpSigned(fx.neto)}</td>
                        <td style={{ padding: '4px 6px', textAlign: 'right', fontWeight: 600, color: baseF < 0 ? C.rojo : 'inherit' }}>{clpSigned(baseF)}</td>
                        <td style={{ padding: '4px 6px', textAlign: 'right', color: C.teal }}>{clp(ppmF)}</td>
                        <td style={{ padding: '4px 6px' }}><select value={est} onChange={ev => updFac(fx.numero, { estado: ev.target.value })} style={{ border: 'none', background: est === 'Pagado' ? '#E6F7EE' : est === 'Factoring' ? '#FDECDD' : '#FCEBEA', color: est === 'Pagado' ? C.verde : est === 'Factoring' ? C.ambar : '#D9600A', padding: '3px 6px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}><option>Pendiente</option><option>Pagado</option><option>Factoring</option></select></td>
                        <td style={{ padding: '4px 6px' }}><input type="date" value={ov.fechaPago && ov.fechaPago !== '—' ? ov.fechaPago : ''} onChange={ev => updFac(fx.numero, { fechaPago: ev.target.value || '' })} style={{ ...inp, width: 140, padding: '4px 6px' }} /></td>
                        <td style={{ padding: '4px 6px' }}><input list="serein-bancos" value={ov.banco || ''} onChange={ev => updFac(fx.numero, { banco: ev.target.value })} placeholder="Banco..." style={{ ...inp, width: 120, padding: '4px 6px' }} /></td>
                        <td style={{ padding: '4px 6px' }}>{fx._manual && <button onClick={() => eliminarFacturaManual(fx.id)} title="Eliminar factura manual" style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.rojo }}><Trash2 size={13} /></button>}</td>
                      </tr>
                      {esFact && (
                      <tr style={{ borderBottom: '1px solid #DFE4EA', background: '#F2F4F7' }}>
                        <td colSpan={11} style={{ padding: '2px 8px 8px' }}>
                          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', fontSize: 11.5, color: '#D9600A' }}>
                            <span style={{ fontWeight: 700 }}>Factoring:</span>
                            <select value={ov.factoringId || (fcSel ? fcSel.id : '')} onChange={ev => updFac(fx.numero, { factoringId: ev.target.value })} style={{ ...inp, padding: '3px 6px' }}>{facs.length === 0 && <option value="">(define en Parámetros)</option>}{facs.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}<option value="manual">Otro (tasa manual)</option></select>
                            {esManual && (<>
                              <span>Tasa <input value={ov.manualTasa != null ? ov.manualTasa : ''} onChange={ev => updFac(fx.numero, { manualTasa: ev.target.value })} placeholder="0,83" style={{ ...inp, width: 50, padding: '3px 6px', textAlign: 'right' }} /> %/mes</span>
                              <span>Tasa mora <input value={ov.manualTasaMora != null ? ov.manualTasaMora : ''} onChange={ev => updFac(fx.numero, { manualTasaMora: ev.target.value })} placeholder="3,5" style={{ ...inp, width: 50, padding: '3px 6px', textAlign: 'right' }} /> %/mes</span>
                              <span>Costo op. <input value={ov.manualCostoOp || ''} onChange={ev => updFac(fx.numero, { manualCostoOp: num(ev.target.value) })} placeholder="0" style={{ ...inp, width: 70, padding: '3px 6px', textAlign: 'right' }} /></span>
                            </>)}
                            <span>Plazo <input value={ov.plazo != null ? ov.plazo : (fx.plazo || 30)} onChange={ev => updFac(fx.numero, { plazo: num(ev.target.value) })} style={{ ...inp, width: 54, padding: '3px 6px', textAlign: 'right' }} /> días</span>
                            <span>Mora <input value={ov.diasMora || ''} onChange={ev => updFac(fx.numero, { diasMora: num(ev.target.value) })} placeholder="0" style={{ ...inp, width: 54, padding: '3px 6px', textAlign: 'right' }} /> días</span>
                            <span>Pérdida factoring: <b style={{ color: C.rojo }}>{clp(perdF)}</b></span>
                          </div>
                        </td>
                      </tr>
                      )}
                      </React.Fragment>
                    )})}
                  </tbody>
                </table>
              </div>
              <div style={{ fontSize: 12, color: C.gris, marginTop: 4 }}>Facturado (facturas): <b>{clp(factNetoOT)}</b> · Cobrado: <b style={{ color: C.verde }}>{clp(cobrado)}</b> — las facturas reales se cargan solas desde la pestaña Facturas; las que agregues acá quedan marcadas como "Manual".</div>
              </>
            )}
          </div>
          <SeccionOCAvance p={p} onUpdate={onUpdate} />
          <AbonosOT p={p} facturasOT={facturasOT} onUpdate={onUpdate} params={params} onQuitarPago={onQuitarPago} />
          <datalist id="serein-bancos"><option value="Banco de Chile" /><option value="BancoEstado" /><option value="BCI" /><option value="Santander" /><option value="Scotiabank" /><option value="Itaú" /><option value="BICE" /><option value="Security" /><option value="Banco Falabella" /><option value="Banco Ripley" /><option value="Consorcio" /><option value="Internacional" /><option value="HSBC" /></datalist>

          <BloqueOCProveedor p={p} onUpdate={onUpdate} params={params} onAddCompraEtapa={onAddCompraEtapa} contactos={contactos} setContactos={setContactos} />

          {/* COMPRAS */}
          <OCsProveedorActivas p={p} />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '18px 0 8px' }}>
            <span style={{ fontSize: 12, fontWeight: 600, textTransform: 'uppercase', color: C.gris, display: 'flex', alignItems: 'center', gap: 5 }}><ShoppingCart size={13} /> Compras imputadas (por CC)</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <ImportadorFacturaCompra p={p} params={params} contactos={contactos} setContactos={setContactos} onAdd={c => onAddCompra(p.id, c)} />
              <button onClick={() => setAddCompra(true)} style={{ background: C.teal, color: '#fff', border: 'none', padding: '6px 12px', cursor: 'pointer', fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Plus size={13} /> Agregar compra</button>
            </div>
          </div>
          {(p.compras || []).length === 0 ? (
            <div style={{ fontSize: 13, color: C.gris }}>Sin compras imputadas.</div>
          ) : (() => {
            const normP = s => String(s || '').trim().toLowerCase()
            const proveedores = [...new Set(p.compras.map(c => String(c.proveedor || '').trim()).filter(Boolean).map(s => s.toUpperCase()))].sort()
            const comprasFilt = p.compras.map((c, i) => ({ c, i })).filter(({ c }) => {
              if (fCompCC && (c.cc || CC_DEFS[0].id) !== fCompCC) return false
              if (fCompProv && normP(c.proveedor) !== normP(fCompProv)) return false
              if (fCompEstado && estadoPagoCompra(c) !== fCompEstado) return false
              if (fCompTexto) { const q = normP(fCompTexto); if (![c.proveedor, c.detalle, c.folio].some(v => normP(v).includes(q))) return false }
              return true
            })
            const hayFiltro = !!(fCompCC || fCompProv || fCompEstado || fCompTexto)
            const totNeto = comprasFilt.reduce((a, { c }) => a + (+c.monto || 0), 0)
            const totBruto = comprasFilt.reduce((a, { c }) => a + montoBrutoCompra(c), 0)
            const totAbonado = comprasFilt.reduce((a, { c }) => a + (+c.abonado || 0), 0)
            const porCC = {}
            comprasFilt.forEach(({ c }) => { const id = c.cc || CC_DEFS[0].id; porCC[id] = (porCC[id] || 0) + (+c.monto || 0) })
            const selF = { ...inp, padding: '5px 7px', fontSize: 12.5 }
            return (
            <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
              <select value={fCompCC} onChange={e => setFCompCC(e.target.value)} style={selF}><option value="">Todos los CC</option>{ccCodigos(p).map(id => <option key={id} value={id}>{id} · {nombreCC(p, id)}</option>)}</select>
              <select value={fCompProv} onChange={e => setFCompProv(e.target.value)} style={selF}><option value="">Todos los proveedores</option>{proveedores.map(v => <option key={v} value={v}>{v}</option>)}</select>
              <select value={fCompEstado} onChange={e => setFCompEstado(e.target.value)} style={selF}><option value="">Todos los estados de pago</option>{Object.keys(COLOR_PAGO_COMPRA).map(v => <option key={v} value={v}>{v}</option>)}</select>
              <input value={fCompTexto} onChange={e => setFCompTexto(e.target.value)} placeholder="Buscar proveedor / detalle / N° doc…" style={{ ...selF, minWidth: 210 }} />
              {hayFiltro && <button onClick={() => { setFCompCC(''); setFCompProv(''); setFCompEstado(''); setFCompTexto('') }} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '5px 10px', cursor: 'pointer', fontSize: 12 }}>Limpiar filtros</button>}
            </div>
            <div style={{ padding: '8px 12px', background: hayFiltro ? '#FFF7E6' : '#F2F4F7', fontSize: 13, display: 'flex', gap: 18, flexWrap: 'wrap', marginBottom: 8 }}>
              <span>{hayFiltro ? 'Filtrado: ' : 'Total: '}<b>{comprasFilt.length}</b> de {p.compras.length} compras</span>
              <span>Neto: <b>{clp(totNeto)}</b></span>
              <span>Con IVA: <b>{clp(totBruto)}</b></span>
              <span>Abonado: <b style={{ color: C.verde }}>{clp(totAbonado)}</b></span>
              <span>Por pagar: <b style={{ color: (totBruto - totAbonado) > 0 ? C.rojo : C.verde }}>{clp(Math.max(0, totBruto - totAbonado))}</b></span>
            </div>
            {Object.keys(porCC).length > 1 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8, fontSize: 11.5 }}>
                {Object.entries(porCC).sort((a, b) => b[1] - a[1]).map(([id, v]) => (
                  <button key={id} onClick={() => setFCompCC(id)} title="Filtrar por este centro de costo" style={{ background: '#fff', border: '1px solid #DFE4EA', padding: '3px 8px', cursor: 'pointer', color: C.carbon }}><b>{id}</b> {nombreCC(p, id)}: {clp(v)}</button>
                ))}
              </div>
            )}
            {comprasFilt.length === 0 && <div style={{ fontSize: 13, color: C.gris, padding: '8px 0' }}>Ninguna compra coincide con los filtros.</div>}
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead><tr style={{ borderBottom: '1px solid #E4E8ED' }}>{['CC', 'Proveedor', 'N° doc', 'Detalle', 'Fecha', 'Pago', 'Monto neto', 'Abonado', 'Estado pago', ''].map((h, i) => <th key={i} style={{ textAlign: ['Monto neto', 'Abonado'].includes(h) ? 'right' : 'left', padding: '5px 8px', fontSize: 11, color: C.gris, textTransform: 'uppercase' }}>{h}</th>)}</tr></thead>
                <tbody>
                  {comprasFilt.map(({ c, i }) => { const estadoPago = estadoPagoCompra(c); const bruto = montoBrutoCompra(c); return (
                    <tr key={i} style={{ borderBottom: '1px solid #DFE4EA' }}>
                      <td style={{ padding: '5px 8px' }}><select value={c.cc || CC_DEFS[0].id} onChange={ev => updCompra(i, { cc: ev.target.value })} style={{ ...inp, padding: '5px 7px' }}>{ccCodigos(p).map(id => <option key={id} value={id}>{id} · {nombreCC(p, id)}</option>)}</select></td>
                      <td style={{ padding: '5px 8px' }}><input value={c.proveedor} onChange={ev => updCompra(i, { proveedor: ev.target.value })} style={{ ...inp, width: 130, padding: '5px 7px' }} /></td>
                      <td style={{ padding: '5px 8px' }}><input value={c.folio || ''} onChange={ev => updCompra(i, { folio: ev.target.value })} placeholder="N° doc" style={{ ...inp, width: 90, padding: '5px 7px' }} /></td>
                      <td style={{ padding: '5px 8px' }}><input value={c.detalle || ''} onChange={ev => updCompra(i, { detalle: ev.target.value })} placeholder="Detalle" style={{ ...inp, width: 130, padding: '5px 7px' }} />{c.ocId && <div style={{ fontSize: 10.5, color: SEREIN.blue, marginTop: 3 }}>OC {c.ocNumero || 's/n'} · {c.etapaEtiqueta}</div>}{c.prorrateo && <div title={detalleReparto(c.prorrateo.partes)} style={{ display: 'inline-block', fontSize: 10.5, fontWeight: 700, color: '#C2570B', background: '#FDEBDD', borderRadius: 10, padding: '1px 7px', marginTop: 3, cursor: 'help' }}>{etiquetaProrrateo(c)}</div>}</td>
                      <td style={{ padding: '5px 8px' }}><input type="date" value={c.fecha && c.fecha !== '—' ? c.fecha : ''} onChange={ev => updCompra(i, { fecha: ev.target.value || '—' })} style={{ ...inp, width: 140, padding: '5px 7px' }} /></td>
                      <td style={{ padding: '5px 8px', minWidth: 150 }}>
                        <select value={c.formaPago || 'Contado'} onChange={ev => updCompra(i, { formaPago: ev.target.value })} style={{ ...inp, width: '100%', padding: '5px 7px' }}>
                          <option value="Contado">Al contado</option>
                          <option value="Programado">Programado</option>
                        </select>
                        {c.formaPago === 'Programado' && (
                          <input type="date" value={c.vencimiento && c.vencimiento !== '—' ? c.vencimiento : ''} onChange={ev => updCompra(i, { vencimiento: ev.target.value || '' })} title="Vencimiento del pago" style={{ ...inp, width: '100%', padding: '5px 7px', marginTop: 3 }} />
                        )}
                        <label style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 3, fontSize: 10.5, color: C.gris }}>
                          <input type="checkbox" checked={!!c.factorizada} onChange={ev => updCompra(i, { factorizada: ev.target.checked, factoringNombre: ev.target.checked ? c.factoringNombre : '' })} /> Factorizada
                        </label>
                        {c.factorizada && (
                          <div style={{ marginTop: 3 }}>
                            <FactoringInput value={c.factoringNombre} onChange={v => updCompra(i, { factoringNombre: v })} style={{ ...inp, width: '100%', padding: '5px 7px' }} />
                            <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 3, fontSize: 10.5, color: C.gris }}>Plazo <input value={c.factoringPlazo || ''} onChange={ev => updCompra(i, { factoringPlazo: num(ev.target.value) })} style={{ ...inp, width: 50, padding: '3px 5px', textAlign: 'right' }} /> días</div>
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '5px 8px', textAlign: 'right' }}><input value={c.monto} onChange={ev => updCompra(i, { monto: num(ev.target.value) })} style={{ ...inp, width: 110, padding: '5px 7px', textAlign: 'right' }} /><label style={{ display: 'block', marginTop: 3, fontSize: 10.5, color: C.gris }}><input type="checkbox" checked={!!c.exento} onChange={ev => updCompra(i, { exento: ev.target.checked })} /> Exenta</label></td>
                      <td style={{ padding: '5px 8px', textAlign: 'right' }}>
                        <input value={c.abonado || ''} onChange={ev => updCompra(i, { abonado: num(ev.target.value) })} placeholder="0" style={{ ...inp, width: 100, padding: '5px 7px', textAlign: 'right' }} />
                        <button onClick={() => updCompra(i, { abonado: bruto })} title={`Marcar pagada por completo (${clp(bruto)})`} style={{ display: 'block', marginTop: 3, fontSize: 10, color: C.teal, background: 'none', border: 'none', cursor: 'pointer', padding: 0, textAlign: 'right', width: '100%' }}>Pagar completo</button>
                      </td>
                      <td style={{ padding: '5px 8px' }}><span style={{ background: COLOR_PAGO_COMPRA[estadoPago], color: '#fff', borderRadius: 10, padding: '2px 8px', fontSize: 10.5, fontWeight: 700, whiteSpace: 'nowrap' }}>{estadoPago}</span></td>
                      <td style={{ padding: '7px 4px', textAlign: 'right' }}><button onClick={() => { if (c.prorrateo && onQuitarProrrateo) { if (window.confirm(`Esta compra de ${c.proveedor} está prorrateada en ${c.prorrateo.partes.length} OT. ¿Eliminar las ${c.prorrateo.partes.length} partes (${clp(c.prorrateo.total)} en total)?`)) onQuitarProrrateo(c.prorrateo.id); return } if (window.confirm(`¿Eliminar compra de ${c.proveedor} (${clp(c.monto)})?`)) onUpdate(p.id, { compras: p.compras.filter((_, j) => j !== i) }) }} style={btnMini}><Trash2 size={14} /></button></td>
                    </tr>
                  )})}
                </tbody>
              </table>
            </div>
            </>
            )
          })()}
          {addCompra && <FormCompra p={p} params={params} contactos={contactos} setContactos={setContactos} proyectosTodos={proyectosTodos} onAddProrrateo={onAddCompraProrrateo ? cs => { if (onAddCompraProrrateo(cs)) setAddCompra(false) } : null} onAdd={c => { if (onAddCompra(p.id, c)) setAddCompra(false) }} onCancel={() => setAddCompra(false)} />}

          {/* Resumen */}
          <div style={{ marginTop: 16, padding: '10px 14px', background: '#F2F4F7', fontSize: 13, display: 'flex', gap: 20, flexWrap: 'wrap' }}>
            <span>Venta: <b>{clp(venta)}</b></span>
            <span>Facturado: <b>{clp(facturado)}</b></span>
            <span>Por facturar: <b style={{ color: porFacturar > 0 ? C.ambar : C.verde }}>{clp(porFacturar)}</b></span>
            <span>Costo est.: <b>{clp(costoEst)}</b></span>
            <span>Costo real: <b>{clp(costoReal)}</b></span>
            <span>PPM ({ppmPct}%): <b style={{ color: C.teal }}>{clp(ppm)}</b></span>
            <span>Neta real (fact − PPM): <b>{clp(facturado - ppm)}</b></span>
            <span>Pérdida factoring: <b style={{ color: perdidaFact > 0 ? C.rojo : C.gris }}>{clp(perdidaFact)}</b></span>
            <span>UT est.: <b style={{ color: colorUT(pctUtEst) }}>{clp(utEst)} ({pctUtEst.toFixed(1)}%)</b></span>
            <span>UT real: <b style={{ color: colorUT(pctUtReal) }}>{clp(utReal)} ({pctUtReal.toFixed(1)}%)</b></span>
          </div>
          <div style={{ marginTop: 14, display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button onClick={() => descargarProyectoXlsx(p, facturasProy, params, ppmPct)} style={{ background: C.verde, color: '#fff', border: 'none', padding: '7px 14px', cursor: 'pointer', fontSize: 12.5, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 5 }}><Table2 size={14} /> Descargar Excel</button>
              {p.cerrado
                ? <button onClick={() => window.confirm('¿Reabrir este proyecto? Volverá a la vista de proyectos activos.') && onUpdate(p.id, { cerrado: false })} style={{ background: C.azul, color: '#fff', border: 'none', padding: '7px 14px', cursor: 'pointer', fontSize: 12.5, fontWeight: 600 }}>Reabrir proyecto</button>
                : <button onClick={() => window.confirm('¿Cerrar el proyecto? Pasará a "Proyectos cerrados", pero seguirá sumando en el consolidado.') && onUpdate(p.id, { cerrado: true, fechaCierre: new Date().toISOString().slice(0, 10) })} style={{ background: C.carbon, color: '#fff', border: 'none', padding: '7px 14px', cursor: 'pointer', fontSize: 12.5, fontWeight: 600 }}>Cerrar proyecto</button>}
            </div>
            <button onClick={() => window.confirm(`¿Eliminar el proyecto "${p.nombre}" completo?`) && onDelete(p.id)} style={{ background: 'none', border: `1px solid ${C.rojo}`, color: C.rojo, padding: '6px 12px', cursor: 'pointer', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}><Trash2 size={13} /> Eliminar proyecto</button>
          </div>
        </div>
      )}
    </div>
  )
}

function TileProyecto({ p, facturasProy = [], onOpen, onDragStart, onDropOn }) {
  const venta = ventaDe(p, facturasProy), fact = facturadoDe(p, facturasProy)
  const activa = !p.cerrado
  return (
    <div onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); onDropOn() }} onClick={onOpen}
      style={{ background: '#fff', border: '1px solid #DFE4EA', borderTop: '2px solid ' + C.azul, padding: 14, cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
        <span style={{ fontFamily: "'JetBrains Mono',monospace", fontWeight: 700, fontSize: 12, background: C.carbon, color: '#fff', padding: '2px 7px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '60%' }}>{p.ot || 'OT'}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 10.5, fontWeight: 600, color: activa ? C.verde : C.gris, background: activa ? '#E6F7EE' : '#DFE4EA', padding: '2px 8px', borderRadius: 10 }}>{activa ? 'Activa' : 'Cerrada'}</span>
          <span draggable onDragStart={e => { e.stopPropagation(); onDragStart() }} onClick={e => e.stopPropagation()} title="Arrastrar para reordenar" style={{ cursor: 'grab', color: '#9AA3AD', fontSize: 15, userSelect: 'none', lineHeight: 1, letterSpacing: '-1px' }}>::</span>
        </div>
      </div>
      <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 14, color: C.carbon, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.nombre}</div>
      <div style={{ fontSize: 11.5, color: C.gris, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.cliente}</div>
      <div style={{ marginTop: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span style={{ fontSize: 10.5, color: C.gris, textTransform: 'uppercase' }}>Venta</span>
        <span style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 15, color: C.carbon }}>{clp(venta)}</span>
      </div>
      <Barra pct={venta > 0 ? (fact / venta) * 100 : 0} color={C.teal} alto={5} />
    </div>
  )
}

// ---------- Form nuevo proyecto (OT) ----------
function FormProyecto({ onAdd, onCancel }) {
  const [f, setF] = useState({ ot: '', cliente: '', m2: '', periodo: 'T1', venta: '' })
  const [tope, setTope] = useState({})
  const [nomb, setNomb] = useState({})
  return (
    <div style={{ background: '#fff', border: `2px solid ${C.azul}`, padding: 16, marginBottom: 14 }}>
      <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 14, textTransform: 'uppercase', marginBottom: 10 }}>Nuevo proyecto por OT</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input style={{ ...inp, width: 140 }} placeholder="OT (N° cotización) *" value={f.ot} onChange={e => setF({ ...f, ot: e.target.value })} />
        <input style={{ ...inp, flex: '1 1 200px' }} placeholder="Cliente *" value={f.cliente} onChange={e => setF({ ...f, cliente: e.target.value })} />
        <input style={{ ...inp, width: 90 }} placeholder="m²" value={f.m2} onChange={e => setF({ ...f, m2: e.target.value })} />
        <input style={{ ...inp, width: 90 }} placeholder="Período" value={f.periodo} onChange={e => setF({ ...f, periodo: e.target.value })} />
        <input style={{ ...inp, width: 170 }} placeholder="Venta cotizada CLP *" value={f.venta} onChange={e => setF({ ...f, venta: e.target.value })} />
      </div>
      <div style={{ fontSize: 12, color: C.gris, margin: '12px 0 6px' }}>Centros de costo — nombre (editable) y tope. La UT estimada = venta − suma de topes.</div>
      {CC_DEFS.map(c => (
        <div key={c.id} style={{ display: 'flex', gap: 6, marginBottom: 6, alignItems: 'center' }}>
          <span style={{ fontSize: 12, fontWeight: 600, width: 24 }}>{c.id}</span>
          <input value={nomb[c.id] ?? ''} onChange={e => setNomb({ ...nomb, [c.id]: e.target.value })} placeholder={nombreDefault(c.id)} style={{ ...inp, flex: 1 }} />
          <input value={tope[c.id] ?? ''} onChange={e => setTope({ ...tope, [c.id]: e.target.value })} placeholder="Tope CLP" style={{ ...inp, width: 120, textAlign: 'right' }} />
        </div>
      ))}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button onClick={() => {
          if (!f.ot || !f.cliente || num(f.venta) <= 0) return
          const cc = {}, ccNombres = {}
          CC_DEFS.forEach(c => { const v = num(tope[c.id]); if (v > 0) cc[c.id] = v; const nm = (nomb[c.id] || '').trim(); if (nm && nm !== nombreDefault(c.id)) ccNombres[c.id] = nm })
          onAdd({ id: 'ot-' + Date.now(), ot: f.ot, periodo: f.periodo || 'T1', nombre: `OT ${f.ot} · ${f.cliente}`, cliente: f.cliente, m2: num(f.m2) || null, oc: f.ot, venta_cotizada: num(f.venta), avance: 0, cc, ccNombres, edps: [], compras: [] })
        }} style={{ background: C.verde, color: '#fff', border: 'none', padding: '8px 18px', cursor: 'pointer', fontSize: 13 }}>Crear OT</button>
        <button onClick={onCancel} style={{ background: 'none', border: '1px solid #DFE4EA', padding: '8px 14px', cursor: 'pointer', fontSize: 13 }}>Cancelar</button>
      </div>
    </div>
  )
}

// ---------- Vista Consolidado (como la primera hoja) ----------
function Consolidado({ proyectos, facturasProy = [], params = { factoring: [] } }) {
  const periodos = useMemo(() => {
    const g = {}; proyectos.forEach(p => { (g[p.periodo || '—'] = g[p.periodo || '—'] || []).push(p) }); return Object.entries(g)
  }, [proyectos])
  const celda = (v, alignRight = true, bold = false, color) => <td style={{ padding: '6px 8px', textAlign: alignRight ? 'right' : 'left', fontWeight: bold ? 600 : 400, color, whiteSpace: 'nowrap' }}>{v}</td>
  const [expTipo, setExpTipo] = useState('mes')
  const [expRef, setExpRef] = useState(new Date().toISOString().slice(0, 10))
  const anioActual = new Date().getFullYear()
  const ventasAnio = (facturasProy || []).filter(f => String(f.fecha_emision || '').slice(0, 4) === String(anioActual)).reduce((a, f) => a + (f.neto || 0), 0)
  const enRango = fechaStr => {
    if (expTipo === 'todo') return true
    if (!fechaStr) return false
    const d = new Date(fechaStr + 'T00:00:00'), r = new Date(expRef + 'T00:00:00')
    if (isNaN(d.getTime())) return false
    if (expTipo === 'anio') return d.getFullYear() === r.getFullYear()
    if (expTipo === 'mes') return d.getFullYear() === r.getFullYear() && d.getMonth() === r.getMonth()
    if (expTipo === 'semestre') { const h = m => m < 6 ? 0 : 1; return d.getFullYear() === r.getFullYear() && h(d.getMonth()) === h(r.getMonth()) }
    if (expTipo === 'semana') { const ini = new Date(r); ini.setDate(ini.getDate() - ((ini.getDay() + 6) % 7)); const fin = new Date(ini); fin.setDate(ini.getDate() + 7); return d >= ini && d < fin }
    return true
  }
  const exportarXlsx = () => {
    const wb = XLSX.utils.book_new()
    const cons = proyectos.map(p => ({ OT: p.ot || '', Cliente: p.cliente || '', Estado: p.cerrado ? 'Cerrado' : 'Activo', Venta: ventaDe(p, facturasProy), Facturado: facturadoDe(p, facturasProy), 'Por facturar': porFacturarDe(p, facturasProy), 'Costo est': costoEstDe(p), 'Costo real': comprasDe(p), 'Perdida factoring': perdidaFactDe(p, facturasProy, params) }))
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(cons.length ? cons : [{ OT: 'Sin proyectos' }]), 'Consolidado')
    const vp = (facturasProy || []).filter(f => enRango(f.fecha_emision)).map(f => { const tot = f.monto || Math.round((f.neto || 0) * 1.19); return [f.numero, f.cliente || '', f.ot || '', f.fecha_emision || '', f.neto || 0, tot - (f.neto || 0), tot, f.estado || ''] })
    const totNeto = vp.reduce((a, r) => a + (r[4] || 0), 0)
    const aoa = [['Ventas ' + expTipo + ' - referencia ' + expRef], [], ['Factura', 'Cliente', 'OT', 'Fecha', 'Neto', 'IVA', 'Total', 'Estado'], ...vp, [], ['TOTAL NETO', '', '', '', totNeto]]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Ventas')
    XLSX.writeFile(wb, 'Consolidado_Proyectos_' + expTipo + '_' + expRef + '.xlsx')
  }

  return (
    <div style={{ background: '#fff', border: '1px solid #DFE4EA', padding: 12, overflowX: 'auto' }}>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
        <div style={{ fontSize: 13 }}>Ventas del año {anioActual}: <b style={{ color: C.azul }}>{clp(ventasAnio)}</b></div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, color: C.gris }}>Informe Excel:</span>
          <select value={expTipo} onChange={e => setExpTipo(e.target.value)} style={{ ...inp, fontSize: 12, padding: '5px 7px' }}><option value="semana">Semanal</option><option value="mes">Mensual</option><option value="semestre">Semestral</option><option value="anio">Anual</option><option value="todo">Todo</option></select>
          <input type="date" value={expRef} onChange={e => setExpRef(e.target.value)} style={{ ...inp, fontSize: 12, padding: '5px 7px' }} />
          <button onClick={exportarXlsx} style={{ background: C.verde, color: '#fff', border: 'none', padding: '7px 12px', cursor: 'pointer', fontSize: 12, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 5 }}><Table2 size={13} /> Descargar Excel</button>
        </div>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
        <thead><tr style={{ borderBottom: '1px solid #E4E8ED' }}>
          {['OT', 'Cliente', 'Venta', 'Facturado', 'Por facturar', 'Costo est.', 'Costo real', 'Pérdida fact.', 'UT est.', '%', ...CC_DEFS.map(c => c.id)].map((h, i) => (
            <th key={i} style={{ textAlign: i < 2 ? 'left' : 'right', padding: '6px 8px', fontSize: 10.5, color: C.gris, textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
          ))}
        </tr></thead>
        <tbody>
          {periodos.map(([per, ps]) => {
            const sub = { venta: 0, fact: 0, porFac: 0, costoEst: 0, costoReal: 0, perdFact: 0 }
            const filas = ps.map(p => {
              const venta = ventaDe(p, facturasProy), fact = facturadoDe(p, facturasProy), porFac = porFacturarDe(p, facturasProy), costoEst = costoEstDe(p), costoReal = comprasDe(p), perdFact = perdidaFactDe(p, facturasProy, params)
              sub.venta += venta; sub.fact += fact; sub.porFac += porFac; sub.costoEst += costoEst; sub.costoReal += costoReal; sub.perdFact += perdFact
              const ut = venta - costoEst, p2 = pct(ut, venta)
              return (
                <tr key={p.id} style={{ borderBottom: '1px solid #DFE4EA' }}>
                  {celda((p.ot || '—') + (p.cerrado ? ' · cerrado' : ''), false, true)}
                  {celda(p.cliente, false, false, C.gris)}
                  {celda(clp(venta))}
                  {celda(clp(fact))}
                  {celda(clp(porFac), true, false, porFac > 0 ? C.ambar : C.gris)}
                  {celda(clp(costoEst))}
                  {celda(costoReal ? clp(costoReal) : '—', true, false, C.gris)}
                  {celda(perdFact ? clp(perdFact) : '—', true, false, perdFact > 0 ? C.rojo : C.gris)}
                  {celda(clp(ut), true, true)}
                  {celda(p2.toFixed(0) + '%', true, false, colorUT(p2))}
                  {CC_DEFS.map(c => celda(consumoCC(p, c.id) ? clp(consumoCC(p, c.id)) : '—', true, false, C.gris))}
                </tr>
              )
            })
            const utSub = sub.venta - sub.costoEst
            return (
              <React.Fragment key={per}>
                <tr style={{ background: '#F2F4F7' }}><td colSpan={10 + CC_DEFS.length} style={{ padding: '5px 8px', fontWeight: 600, fontFamily: SEREIN.fontDisplay, textTransform: 'uppercase', fontSize: 12 }}>{per}</td></tr>
                {filas}
                <tr style={{ borderTop: '1px solid #CBD2D8', borderBottom: '1px solid #E4E8ED' }}>
                  {celda('COT', false, true)}{celda('', false)}
                  {celda(clp(sub.venta), true, true)}{celda(clp(sub.fact), true, true)}{celda(clp(sub.porFac), true, true, C.ambar)}
                  {celda(clp(sub.costoEst), true, true)}{celda(clp(sub.costoReal), true, true)}{celda(clp(sub.perdFact), true, true, sub.perdFact > 0 ? C.rojo : undefined)}
                  {celda(clp(utSub), true, true)}
                  {celda(sub.venta > 0 ? ((utSub / sub.venta) * 100).toFixed(0) + '%' : '—', true, true)}
                  {CC_DEFS.map(c => celda('', true))}
                </tr>
              </React.Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function ProyCotizacionesList({ setProyectos }) {
  const LSKEY = 'serein_proyCotizaciones'
  const cargar = () => { try { const s = localStorage.getItem(LSKEY); const o = s ? JSON.parse(s) : []; return Array.isArray(o) ? o : [] } catch (e) { return [] } }
  const [cots, setCots] = useState(cargar)
  const persist = a => { setCots(a); try { localStorage.setItem(LSKEY, JSON.stringify(a)) } catch (e) {} }
  const ESTADOS = ['Alta probabilidad de cierre', 'Mediana probabilidad de cierre', 'Rechazada', 'Aprobada']
  const colorEstado = e => ({ 'Aprobada': ['#E6F7EE', C.verde], 'Rechazada': ['#FCEBEA', C.rojo], 'Alta probabilidad de cierre': ['#E7EFFB', C.azul], 'Mediana probabilidad de cierre': ['#FDECDD', '#D9600A'] }[e] || ['#EEE', C.gris])
  const normEstado = e => { const t = String(e || '').toLowerCase(); if (t.includes('aprob')) return 'Aprobada'; if (t.includes('rechaz')) return 'Rechazada'; if (t.includes('median') || t.includes('baja')) return 'Mediana probabilidad de cierre'; if (t.includes('alta')) return 'Alta probabilidad de cierre'; return 'Alta probabilidad de cierre' }
  const crearOT = c => {
    const q = 'T' + (Math.floor(new Date().getMonth() / 3) + 1)
    const nueva = {
      id: 'otp' + Date.now(), ot: c.numero, oc: c.numero, periodo: q,
      nombre: (c.nombreProyecto ? c.nombreProyecto + ' · ' : '') + c.cliente, cliente: c.cliente, m2: null,
      venta_cotizada: c.ventaNeta, avance: 0, cc: {}, ccNombres: {}, edps: [], compras: [],
      origen: 'cotizador-proyecto',
      snapshotProy: { centros: c.centros, costoNeto: c.costoNeto, costoBruto: c.costoBruto, ventaNeta: c.ventaNeta, ventaBruta: c.ventaBruta, utilidad: c.utilidad, margenPct: c.margenPct, modoMargen: c.modoMargen, fecha: new Date().toISOString().slice(0, 10) },
    }
    ;(c.centros || []).forEach((cc, i) => { const key = (cc.codigo || '').trim() || ('C' + (i + 1)); nueva.cc[key] = cc.neto; nueva.ccNombres[key] = cc.nombre || key })
    // Pattern B (pull-fresh antes de anteponer), pero sin await directo:
    // el llamador (cambiarEstado) necesita el id de vuelta en el mismo
    // tick para guardarlo en la cotización, así que el pull-fresh + guardado
    // corre en segundo plano mientras el id (ya generado arriba) se
    // devuelve de inmediato.
    ;(async () => {
      try { await pullState() } catch (e) {}
      let fresco = null
      try { fresco = JSON.parse(localStorage.getItem('serein_proyectos') || 'null') } catch (e) {}
      if (Array.isArray(fresco)) {
        const nuevo = [nueva, ...fresco]
        try { localStorage.setItem('serein_proyectos', JSON.stringify(nuevo)) } catch (e) {}
        setProyectos(nuevo)
      } else {
        setProyectos(prev => [nueva, ...(prev || [])])
      }
      pushState()
    })()
    return nueva.id
  }
  const cambiarEstado = (c, nuevo) => {
    if (nuevo === 'Aprobada' && !c.otId) {
      if (!window.confirm('¿Aprobar ' + c.numero + ' y generar la ficha de OT de proyecto?')) return
      const otId = crearOT(c)
      persist(cots.map(x => x.id === c.id ? { ...x, estado: 'Aprobada', otId, snapshot: x.snapshot || null } : x))
    } else {
      persist(cots.map(x => x.id === c.id ? { ...x, estado: nuevo } : x))
    }
  }
  const borrar = id => { if (!window.confirm('¿Eliminar esta cotización de proyecto? (no elimina la OT si ya se creó)')) return; persist(cots.filter(x => x.id !== id)) }
  return (
    <div style={{ background: '#fff', border: '1px solid #DFE4EA', padding: 12, overflowX: 'auto' }}>
      <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 14, textTransform: 'uppercase', marginBottom: 10 }}>Cotizaciones de proyecto</div>
      {cots.length === 0 ? (
        <div style={{ fontSize: 13, color: C.gris }}>Aún no hay cotizaciones. Se agregan solas al guardar un borrador en la pestaña "Cotización Proyecto".</div>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr style={{ borderBottom: '1px solid #E4E8ED' }}>{['N°', 'Cliente', 'Proyecto', 'Fecha', 'Costo neto', 'Venta neta', 'Margen s/venta', 'Estado', 'OT', ''].map((h, i) => <th key={i} style={{ textAlign: ['Costo neto', 'Venta neta', 'Margen s/venta'].includes(h) ? 'right' : 'left', padding: '6px 8px', fontSize: 11, color: C.gris, textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>)}</tr></thead>
          <tbody>
            {cots.map(c => { const est = normEstado(c.estado); const col = colorEstado(est); return (
              <tr key={c.id} style={{ borderBottom: '1px solid #DFE4EA' }}>
                <td style={{ padding: '6px 8px', fontWeight: 600 }}>{c.numero}</td>
                <td style={{ padding: '6px 8px' }}>{c.cliente}</td>
                <td style={{ padding: '6px 8px', color: C.gris }}>{c.nombreProyecto || '—'}</td>
                <td style={{ padding: '6px 8px', color: C.gris, whiteSpace: 'nowrap' }}>{c.fecha || '—'}</td>
                <td style={{ padding: '6px 8px', textAlign: 'right' }}>{clp(c.costoNeto)}</td>
                <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 600 }}>{clp(c.ventaNeta)}</td>
                <td style={{ padding: '6px 8px', textAlign: 'right', color: C.verde }}>{(c.margenSobreVenta != null ? c.margenSobreVenta : 0)}%</td>
                <td style={{ padding: '6px 8px' }}><select value={est} onChange={e => cambiarEstado(c, e.target.value)} style={{ border: 'none', background: col[0], color: col[1], padding: '4px 6px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>{ESTADOS.map(sX => <option key={sX} value={sX}>{sX}</option>)}</select></td>
                <td style={{ padding: '6px 8px', fontSize: 11.5, color: c.otId ? C.teal : C.gris, whiteSpace: 'nowrap' }}>{c.otId ? 'OT creada' : '—'}</td>
                <td style={{ padding: '6px 4px', textAlign: 'right' }}><button onClick={() => borrar(c.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.rojo }}><Trash2 size={14} /></button></td>
              </tr>
            )})}
          </tbody>
        </table>
      )}
      <div style={{ fontSize: 11.5, color: '#9AA3AD', marginTop: 8 }}>Cambia el estado según la probabilidad de cierre. Al marcar <b>Aprobada</b> se genera la ficha de OT (pestaña Tarjetas) con el presupuesto por centro de costo.</div>
    </div>
  )
}

export default function ProyectosModule({ proyectos: proyExt, setProyectos: setProyExt, params = { factoring: [] }, facturas = {}, setFacturas = () => {}, comisionPct = 2, setComisionPct = () => {}, ppmPct = 2, setPpmPct = () => {}, clientesSugeridos = [], contactos, setContactos, ocultarResumenFinanciero = false }) {
  const [proyInt, setProyInt] = useState(PROYECTOS)
  const proyectos = proyExt ?? proyInt
  const setProyectos = setProyExt ?? setProyInt
  const factoringNombres = useMemo(() => nombresFactoringUsados(proyectos, params), [proyectos, params])
  const facturasProy = (facturas && facturas['Proyectos']) || []
  const [creando, setCreando] = useState(false)
  const [pagando, setPagando] = useState(false)
  const [vista, setVista] = useState('tarjetas')
  const [sel, setSel] = useState(null)
  const dragId = React.useRef(null)
  const mover = (fromId, toId) => {
    if (!fromId || fromId === toId) return
    const arr = [...proyectos]
    const from = arr.findIndex(x => x.id === fromId)
    const to = arr.findIndex(x => x.id === toId)
    if (from < 0 || to < 0) return
    const [it] = arr.splice(from, 1)
    arr.splice(to, 0, it)
    try { localStorage.setItem('serein_proyectos', JSON.stringify(arr)) } catch (e) {}
    setProyectos(arr)
    pushState()
  }
  const [emailUser, setEmailUser] = useState('')
  React.useEffect(() => { let v = true; supabase.auth.getUser().then(({ data }) => { if (v) setEmailUser((data && data.user && data.user.email) || '') }); return () => { v = false } }, [])
  const verCotizadorProy = COTIZADOR_PROY_EMAILS.includes((emailUser || '').trim().toLowerCase())

  // Pattern A (sin pull-fresh): actualizar() se usa tanto para ediciones de
  // campo simple como para agregar un EDP nuevo a p.edps. Distinguir
  // limpiamente "editar" de "agregar edp" exigiría un refactor mayor de
  // todos los call sites actuales, así que se prioriza no romperlos y se
  // usa aquí el patrón simple (persiste igual de inmediato, solo sin
  // pull-fresh previo).
  const actualizar = (id, cambios) => {
    const nuevo = proyectos.map(p => p.id === id ? { ...p, ...cambios } : p)
    try { localStorage.setItem('serein_proyectos', JSON.stringify(nuevo)) } catch (e) {}
    setProyectos(nuevo)
    pushState()
  }
  const eliminar = async id => {
    try { await pullState() } catch (e) {}
    let fresco = null
    try { fresco = JSON.parse(localStorage.getItem('serein_proyectos') || 'null') } catch (e) {}
    const base = Array.isArray(fresco) ? fresco : proyectos
    const nuevo = base.filter(p => p.id !== id)
    try { localStorage.setItem('serein_proyectos', JSON.stringify(nuevo)) } catch (e) {}
    setProyectos(nuevo)
    pushState()
  }

  // Alta de compra con anti-duplicado por folio + RUT (en TODO el consolidado)
  function agregarCompra(pId, compra) {
    if (compra.folio && compra.rut) {
      const dup = proyectos.some(p => (p.compras || []).some(c => c.folio && c.rut && c.folio.trim() === compra.folio.trim() && c.rut.trim() === compra.rut.trim()))
      if (dup && !window.confirm(`Ya existe una compra con folio ${compra.folio} y RUT ${compra.rut} en el consolidado. ¿Agregar de todas formas?`)) return false
    }
    // Pattern B en segundo plano: el llamador (FormCompra) usa el valor de
    // retorno síncrono (true/false) para cerrar el formulario, así que el
    // pull-fresh + guardado no puede bloquear ese return.
    ;(async () => {
      try { await pullState() } catch (e) {}
      let fresco = null
      try { fresco = JSON.parse(localStorage.getItem('serein_proyectos') || 'null') } catch (e) {}
      const base = Array.isArray(fresco) ? fresco : proyectos
      const nuevo = base.map(p => p.id === pId ? { ...p, compras: [...(p.compras || []), compra] } : p)
      try { localStorage.setItem('serein_proyectos', JSON.stringify(nuevo)) } catch (e) {}
      setProyectos(nuevo)
      pushState()
    })()
    return true
  }
  // Compra prorrateada (2026-12-11): una fila por proyecto, todas en la misma
  // escritura pull-fresh. `compras[i].prorrateo.partes[i].ot` dice a qué OT va cada una.
  function agregarCompraProrrateada(compras) {
    const c0 = compras[0]
    if (c0 && c0.folio && c0.rut) {
      const dup = proyectos.some(p => (p.compras || []).some(c => c.folio && c.rut && c.folio.trim() === c0.folio.trim() && c.rut.trim() === c0.rut.trim()))
      if (dup && !window.confirm(`Ya existe una compra con folio ${c0.folio} y RUT ${c0.rut} en el consolidado. ¿Agregar de todas formas?`)) return false
    }
    const sinProyecto = compras.filter(c => !proyectos.some(p => String(p.ot || '').trim() === c.prorrateo.partes[compras.indexOf(c)].ot))
    if (sinProyecto.length) { window.alert('No encuentro el proyecto de la OT ' + sinProyecto.map(c => c.prorrateo.partes[compras.indexOf(c)].ot).join(', ') + '.'); return false }
    ;(async () => {
      try { await pullState() } catch (e) {}
      let fresco = null
      try { fresco = JSON.parse(localStorage.getItem('serein_proyectos') || 'null') } catch (e) {}
      const base = Array.isArray(fresco) ? fresco : proyectos
      const nuevo = base.map(p => { const mias = compras.filter((c, i) => c.prorrateo.partes[i].ot === String(p.ot || '').trim()); return mias.length ? { ...p, compras: [...(p.compras || []), ...mias] } : p })
      try { localStorage.setItem('serein_proyectos', JSON.stringify(nuevo)) } catch (e) {}
      setProyectos(nuevo)
      pushState()
    })()
    return true
  }
  // Pago general (2026-12-12): un abono por OT, todos en la misma escritura pull-fresh.
  function agregarPagoGeneral(abonosNuevos) {
    const faltan = abonosNuevos.filter(a => !proyectos.some(p => String(p.ot || '').trim() === a.pagoGeneral.partes[abonosNuevos.indexOf(a)].ot))
    if (faltan.length) { window.alert('No encuentro el proyecto de la OT ' + faltan.map(a => a.pagoGeneral.partes[abonosNuevos.indexOf(a)].ot).join(', ') + '.'); return false }
    ;(async () => {
      try { await pullState() } catch (e) {}
      let fresco = null
      try { fresco = JSON.parse(localStorage.getItem('serein_proyectos') || 'null') } catch (e) {}
      const base = Array.isArray(fresco) ? fresco : proyectos
      const nuevo = base.map(p => { const mios = abonosNuevos.filter((a, i) => a.pagoGeneral.partes[i].ot === String(p.ot || '').trim()); return mios.length ? { ...p, abonos: [...(p.abonos || []), ...mios] } : p })
      try { localStorage.setItem('serein_proyectos', JSON.stringify(nuevo)) } catch (e) {}
      setProyectos(nuevo)
      pushState()
    })()
    return true
  }
  // Quita las N partes de un pago general en todos los proyectos.
  async function quitarPagoGeneral(pgId) {
    try { await pullState() } catch (e) {}
    let fresco = null
    try { fresco = JSON.parse(localStorage.getItem('serein_proyectos') || 'null') } catch (e) {}
    const base = Array.isArray(fresco) ? fresco : proyectos
    const nuevo = base.map(p => (p.abonos || []).some(a => a.pagoGeneral && a.pagoGeneral.id === pgId) ? { ...p, abonos: p.abonos.filter(a => !(a.pagoGeneral && a.pagoGeneral.id === pgId)) } : p)
    try { localStorage.setItem('serein_proyectos', JSON.stringify(nuevo)) } catch (e) {}
    setProyectos(nuevo)
    pushState()
  }
  // Quita las N partes de un prorrateo en todos los proyectos.
  async function quitarProrrateo(prId) {
    try { await pullState() } catch (e) {}
    let fresco = null
    try { fresco = JSON.parse(localStorage.getItem('serein_proyectos') || 'null') } catch (e) {}
    const base = Array.isArray(fresco) ? fresco : proyectos
    const nuevo = base.map(p => (p.compras || []).some(c => c.prorrateo && c.prorrateo.id === prId) ? { ...p, compras: p.compras.filter(c => !(c.prorrateo && c.prorrateo.id === prId)) } : p)
    try { localStorage.setItem('serein_proyectos', JSON.stringify(nuevo)) } catch (e) {}
    setProyectos(nuevo)
    pushState()
  }
  // Factura de una etapa de OC a proveedor: agrega la compra Y enlaza la etapa
  // (compraId) en la misma escritura pull-fresh — dos escrituras seguidas
  // (agregarCompra + actualizar) se pisarian entre si.
  function agregarCompraDeEtapa(pId, ocId, etapaId, compra) {
    if (compra.folio && compra.rut) {
      const dup = proyectos.some(p => (p.compras || []).some(c => c.folio && c.rut && c.folio.trim() === compra.folio.trim() && c.rut.trim() === compra.rut.trim()))
      if (dup && !window.confirm(`Ya existe una compra con folio ${compra.folio} y RUT ${compra.rut} en el consolidado. ¿Agregar de todas formas?`)) return false
    }
    ;(async () => {
      try { await pullState() } catch (e) {}
      let fresco = null
      try { fresco = JSON.parse(localStorage.getItem('serein_proyectos') || 'null') } catch (e) {}
      const base = Array.isArray(fresco) ? fresco : proyectos
      const nuevo = base.map(p => p.id === pId ? {
        ...p,
        compras: [...(p.compras || []), compra],
        ordenesCompra: (p.ordenesCompra || []).map(o => o.id === ocId ? { ...o, etapas: (o.etapas || []).map(e => e.id === etapaId ? { ...e, compraId: compra.id, facturaFolio: compra.folio || '' } : e) } : o),
      } : p)
      try { localStorage.setItem('serein_proyectos', JSON.stringify(nuevo)) } catch (e) {}
      setProyectos(nuevo)
      pushState()
    })()
    return true
  }
  // Puente entre una factura de subcontratista aceptada (SubcontratistasModule,
  // que solo conoce el N° de OT, no el id interno del proyecto) y
  // agregarCompra() de siempre — busca el proyecto por ot y reusa el mismo
  // camino que si la compra se hubiera cargado a mano.
  const agregarCompraPorOT = (ot, compra) => {
    const proy = proyectos.find(p => p.ot === ot)
    if (!proy) { window.alert(`No se encontró ningún proyecto con OT "${ot}" — la factura quedó aceptada pero no se pudo agregar a Compras. Avisa para revisarlo a mano.`); return }
    agregarCompra(proy.id, compra)
  }

  const totVenta = proyectos.reduce((a, p) => a + ventaDe(p, facturasProy), 0)
  const totFact = proyectos.reduce((a, p) => a + facturadoDe(p, facturasProy), 0)
  const totPorFac = proyectos.reduce((a, p) => a + porFacturarDe(p, facturasProy), 0)
  const totCostoEst = proyectos.reduce((a, p) => a + costoEstDe(p), 0)
  const totCostoReal = proyectos.reduce((a, p) => a + comprasDe(p), 0)
  const totPerdidaFact = facturasProy.reduce((a, f) => a + perdidaFactoringFactura(f, params), 0)
  const totCobradoCli = proyectos.reduce((a, p) => a + cobradoDe(p, facturasProy), 0)
  const totPPM = Math.round(totFact * (ppmPct / 100))
  const totSalidas = totCostoReal + totPerdidaFact + totPPM
  const cajaEsperada = totCobradoCli - totSalidas
  const kpi = (label, valor, color) => (
    <div style={{ background: '#fff', border: '1px solid #DFE4EA', padding: 14, flex: '1 1 140px' }}>
      <div style={{ fontSize: 11, color: C.gris, textTransform: 'uppercase' }}>{label}</div>
      <div style={{ fontFamily: SEREIN.fontDisplay, fontSize: 21, fontWeight: 600, color: color || C.carbon, whiteSpace: 'nowrap' }}>{valor}</div>
    </div>
  )

  return (
    <div>
      {!ocultarResumenFinanciero && (<>
      <div style={{ background: '#FDECDD', border: '1px solid #FF9D5C', borderLeft: '6px solid ' + C.ambar, padding: '14px 18px', marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}>
        <div>
          <div style={{ fontSize: 11, color: '#D9600A', textTransform: 'uppercase', fontWeight: 700, letterSpacing: 0.4 }}>Debería tener en caja</div>
          <div style={{ fontFamily: SEREIN.fontDisplay, fontSize: 30, fontWeight: 700, lineHeight: 1.15, color: cajaEsperada >= 0 ? C.ambar : C.rojo }}>{clp(cajaEsperada)}</div>
          <div style={{ fontSize: 11.5, color: C.gris, marginTop: 2 }}>Pagado por los clientes menos compras, pérdida factoring y PPM</div>
        </div>
        <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div>
            <div style={{ fontSize: 10.5, color: C.gris, textTransform: 'uppercase' }}>Pagado por clientes</div>
            <div style={{ fontFamily: SEREIN.fontDisplay, fontSize: 20, fontWeight: 600, color: C.verde, whiteSpace: 'nowrap' }}>{clp(totCobradoCli)}</div>
          </div>
          <div style={{ fontFamily: SEREIN.fontDisplay, fontSize: 18, color: C.gris, paddingBottom: 2 }}>−</div>
          <div>
            <div style={{ fontSize: 10.5, color: C.gris, textTransform: 'uppercase' }}>Compras</div>
            <div style={{ fontFamily: SEREIN.fontDisplay, fontSize: 20, fontWeight: 600, color: C.rojo, whiteSpace: 'nowrap' }}>{clp(totCostoReal)}</div>
          </div>
          <div style={{ fontFamily: SEREIN.fontDisplay, fontSize: 18, color: C.gris, paddingBottom: 2 }}>−</div>
          <div>
            <div style={{ fontSize: 10.5, color: C.gris, textTransform: 'uppercase' }}>Pérdida factoring</div>
            <div style={{ fontFamily: SEREIN.fontDisplay, fontSize: 20, fontWeight: 600, color: C.rojo, whiteSpace: 'nowrap' }}>{clp(totPerdidaFact)}</div>
          </div>
          <div style={{ fontFamily: SEREIN.fontDisplay, fontSize: 18, color: C.gris, paddingBottom: 2 }}>−</div>
          <div>
            <div style={{ fontSize: 10.5, color: C.gris, textTransform: 'uppercase' }}>PPM {ppmPct}%</div>
            <div style={{ fontFamily: SEREIN.fontDisplay, fontSize: 20, fontWeight: 600, color: C.rojo, whiteSpace: 'nowrap' }}>{clp(totPPM)}</div>
          </div>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        {kpi('Proyectos / OT', proyectos.length)}
        {kpi('Venta cotizada', clp(totVenta))}
        {kpi('Por facturar', clp(totPorFac), C.ambar)}
        {kpi('Costo est.', clp(totCostoEst))}
        {kpi('Costo real', clp(totCostoReal))}
        {kpi('Pérdida factoring', clp(totPerdidaFact), totPerdidaFact > 0 ? C.rojo : C.carbon)}
        {kpi('UT est. global', totVenta > 0 ? (((totVenta - totCostoEst) / totVenta) * 100).toFixed(0) + '%' : '0%', C.verde)}
      </div>
      </>)}

      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        {[['tarjetas', 'Tarjetas', LayoutGrid], ...(verCotizadorProy ? [['cotizarProy', 'Cotización Proyecto', Receipt], ['cotizacionesProy', 'Cotizaciones', Receipt], ['cotizarIntumescente', 'Cotización Intumescente', Flame], ['comprasSII', 'Compras SII', ShoppingCart]] : []), ['controlTaller', 'Control de Taller', Hammer], ['subcontratistas', 'Subcontratistas', UserCheck], ['consolidado', 'Consolidado', Table2], ['cerrados', 'Proyectos cerrados', LayoutGrid], ['facturas', 'Facturas', Receipt], ...(verCotizadorProy ? [['parametros', 'Parámetros Proyectos', Target]] : [])].map(([id, lbl, Icon]) => (
          <button key={id} onClick={() => setVista(id)} style={{ background: vista === id ? '#FDECDD' : '#fff', color: vista === id ? '#C2570B' : '#5A636E', border: '1px solid ' + (vista === id ? '#F7C89E' : '#DFE4EA'), borderRadius: 8, padding: '7px 14px', cursor: 'pointer', fontSize: 12.5, fontFamily: SEREIN.fontBody, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}><Icon size={14} />{lbl}</button>
        ))}
        {!creando && vista === 'tarjetas' && (<>
          <button onClick={() => setPagando(true)} title="Un pago del cliente que cubre varias OT: se registra una vez y se divide" style={{ background: '#fff', color: C.verde, border: '1px solid ' + C.verde, padding: '7px 14px', cursor: 'pointer', fontSize: 12.5, fontFamily: SEREIN.fontDisplay, fontWeight: 600, textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}><Receipt size={14} /> Registrar pago</button>
          <button onClick={() => setCreando(true)} style={{ background: C.azul, color: '#fff', border: 'none', padding: '7px 16px', cursor: 'pointer', fontSize: 12.5, fontFamily: SEREIN.fontDisplay, fontWeight: 600, textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 6 }}><Plus size={15} /> Nueva OT</button>
        </>)}
      </div>

      {pagando && <FormPagoGeneral proyectos={proyectos} facturasProy={facturasProy} onGuardar={agregarPagoGeneral} onCancel={() => setPagando(false)} />}
      {creando && <FormProyecto onAdd={p => {
        setCreando(false)
        // Pattern B en segundo plano (crear proyecto nuevo no es urgente
        // para la UI — el formulario ya se cerró arriba de inmediato).
        ;(async () => {
          try { await pullState() } catch (e) {}
          let fresco = null
          try { fresco = JSON.parse(localStorage.getItem('serein_proyectos') || 'null') } catch (e) {}
          if (Array.isArray(fresco)) {
            const nuevo = [p, ...fresco]
            try { localStorage.setItem('serein_proyectos', JSON.stringify(nuevo)) } catch (e) {}
            setProyectos(nuevo)
          } else {
            setProyectos(ps => [p, ...ps])
          }
          pushState()
        })()
      }} onCancel={() => setCreando(false)} />}

      {(vista === 'cotizarProy' && verCotizadorProy) ? (
        <ProyCotizador clientes={clientesSugeridos} proyectos={proyectos} setProyectos={setProyectos} />
      ) : (vista === 'cotizacionesProy' && verCotizadorProy) ? (
        <ProyCotizacionesList setProyectos={setProyectos} />
      ) : (vista === 'cotizarIntumescente' && verCotizadorProy) ? (
        <CotizadorIntumescenteModule clientesSugeridos={clientesSugeridos} />
      ) : (vista === 'comprasSII' && verCotizadorProy) ? (
        <ProyComprasLibro proyectos={proyectos} setProyectos={setProyectos} />
      ) : vista === 'controlTaller' ? (
        <ControlTallerModule proyectos={proyectos} />
      ) : vista === 'subcontratistas' ? (
        <SubcontratistasModule onAddCompraPorOT={agregarCompraPorOT} proyectos={proyectos} />
      ) : vista === 'consolidado' ? (
        <Consolidado proyectos={proyectos} facturasProy={facturasProy} params={params} />
      ) : vista === 'facturas' ? (
        <FacturasModule area="Proyectos" facturas={facturas} setFacturas={setFacturas} params={params} comisionPct={comisionPct} setComisionPct={setComisionPct} ppmPct={ppmPct} setPpmPct={setPpmPct} clientesSugeridos={clientesSugeridos} />
      ) : (vista === 'parametros' && verCotizadorProy) ? (
        <ProyParametros />
      ) : vista === 'cerrados' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 }}>
          {proyectos.filter(p => p.cerrado).map(p => <TileProyecto key={p.id} p={p} facturasProy={facturasProy} onOpen={() => setSel(p.id)} onDragStart={() => {}} onDropOn={() => {}} />)}
          {proyectos.filter(p => p.cerrado).length === 0 && <div style={{ gridColumn: '1 / -1', fontSize: 13, color: C.gris, padding: 12 }}>Aún no hay proyectos cerrados. Ciérralos desde la ficha de cada OT (botón "Cerrar proyecto").</div>}
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 }}>
          {proyectos.filter(p => !p.cerrado).map(p => <TileProyecto key={p.id} p={p} facturasProy={facturasProy} onOpen={() => setSel(p.id)} onDragStart={() => { dragId.current = p.id }} onDropOn={() => { mover(dragId.current, p.id); dragId.current = null }} />)}
        </div>
      )}
      {(() => { const sp = proyectos.find(x => x.id === sel); return (sp && (vista === 'tarjetas' || vista === 'cerrados')) ? (
            <div onClick={() => setSel(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,26,46,.55)', zIndex: 70, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '28px 16px', overflowY: 'auto' }}>
              <div onClick={e => e.stopPropagation()} style={{ background: '#F2F4F7', width: '100%', maxWidth: 1000, boxShadow: '0 20px 60px -12px rgba(0,0,0,.4)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid #DFE4EA', background: '#fff', position: 'sticky', top: 0, zIndex: 2 }}>
                  <span style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 15, textTransform: 'uppercase' }}>{sp.nombre}{sp.cerrado ? ' · CERRADO' : ''}</span>
                  <button onClick={() => setSel(null)} style={{ background: 'none', border: '1px solid #DFE4EA', cursor: 'pointer', padding: '5px 10px', display: 'flex', alignItems: 'center', gap: 5, fontSize: 13 }}><X size={15} /> Cerrar</button>
                </div>
                <div style={{ padding: 12 }}>
                  <FactoringCtx.Provider value={factoringNombres}>
                    <datalist id="serein-factoring-sugeridos">{factoringNombres.map(n => <option key={n} value={n} />)}</datalist>
                    <TarjetaProyecto p={sp} onUpdate={actualizar} onDelete={id => { eliminar(id); setSel(null) }} onAddCompra={agregarCompra} onAddCompraEtapa={agregarCompraDeEtapa} proyectosTodos={proyectos} onAddCompraProrrateo={agregarCompraProrrateada} onQuitarProrrateo={quitarProrrateo} onQuitarPago={quitarPagoGeneral} params={params} contactos={contactos} setContactos={setContactos} facturasProy={facturasProy} ppmPct={ppmPct} enModal />
                  </FactoringCtx.Provider>
                </div>
              </div>
            </div>
          ) : null })()}

      <div style={{ fontSize: 12, color: '#9AA3AD', textAlign: 'center', marginTop: 8 }}>
        Los cambios se guardan automáticamente en la nube (Supabase) y quedan sincronizados en todos los dispositivos.
      </div>
    </div>
  )
}
