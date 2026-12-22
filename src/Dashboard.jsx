import React, { useState, useMemo, useEffect, useRef, lazy, Suspense } from 'react'
import { signoLibro, esFichaNC, esFacturaCobrada, foliosNCAplicados, netoVentaDe, brutoVentaDe, netoVentaLista } from './notasCredito.js'
const SEREIN_AI_ACTIVO = true
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts'
import { LogOut, TrendingUp, Wallet, AlertTriangle, Landmark, User } from 'lucide-react'
import { DATA } from './data.js'
import { semilla, vaciar } from './semillas.js'
import LogoSerein from './LogoSerein.jsx'
import { Sidebar, PageHeader, THEME, GlobalStyles, MontoNetoBruto, useEsMovil } from './ui.jsx'
import ProyectosModule from './ProyectosModule.jsx'
import OTModule, { OTS_INICIALES, resumenOTArea, abonosAlCambiarPago } from './OTModule.jsx'
import { sincronizarVentasConOT } from './ventasOT.js'
import ManoObraModule from './ManoObraModule.jsx'
import FinanzasModule, { FIN_SEED, calcularResumenFin, resumenGastosPeriodoArea, netoEf, PorPagar } from './FinanzasModule.jsx'
import CotizacionesModule from './CotizacionesModule.jsx'
import ProduccionModule, { AVANCES_SEED } from './ProduccionModule.jsx'
import ComprasOperativasModule, { COMPRAS_OP_SEED, CONFIG_COMPRAS_DEFAULT } from './ComprasOperativasModule.jsx'
import ProveedoresPagosModule, { PP_SEED } from './ProveedoresPagosModule.jsx'
import OrdenesCompraModule, { ocTotal, costoOCdeOT, listaProveedores } from './OrdenesCompraModule.jsx'
import ParametrosModule, { PARAMS_SEED, perdidaFactoringFactura } from './ParametrosModule.jsx'
import ClientesModule, { CLIENTES_SEED } from './ClientesModule.jsx'
import ConsolidadoModule, { ConsolidadoIntro } from './ConsolidadoModule.jsx'
import ContactosModule, { CONTACTOS_SEED, nombresClientes } from './ContactosModule.jsx'
import FacturasModule, { FACTURAS_SEED, saldoPendienteDe, montoFacturaDe, CobranzaAtrasadaModule } from './FacturasModule.jsx'
import { MO_SEED } from './ManoObraModule.jsx'
import { PROYECTOS } from './proyectos-data.js'
import { INVENTARIO_SEED } from './inventario-data.js'
import { pushState, pullState, aplicarSiSeguro } from './sync.js'
import { crearOTsAutomaticas } from './otAutomaticas.js'
import { supabase } from './supabase.js'

import { SEREIN } from './theme-serein.js'
// Carga diferida por módulo (auditoría X-2): el archivo principal baja solo lo que todos usan; cada una de
// estas pantallas se descarga la primera vez que se abre. Las que exportan helpers al Dashboard siguen estáticas.
const SereinChatWidget = lazy(() => import('./serein-ai/SereinChatWidget.jsx'))
const TrazabilidadModule = lazy(() => import('./TrazabilidadModule.jsx'))
const AvanceModule = lazy(() => import('./avance/AvanceModule.jsx'))
const LibroComprasModule = lazy(() => import('./LibroComprasModule.jsx'))
const LibroVentasModule = lazy(() => import('./LibroVentasModule.jsx'))
const CartolasBancariasModule = lazy(() => import('./CartolasBancariasModule.jsx'))
const AsesorModule = lazy(() => import('./AsesorModule.jsx'))
const OrganigramaModule = lazy(() => import('./OrganigramaModule.jsx'))
const CRMModule = lazy(() => import('./CRMModule.jsx'))
const CreditoModule = lazy(() => import('./CreditoModule.jsx'))
const CorreosModule = lazy(() => import('./CorreosModule.jsx'))
const UsuariosModule = lazy(() => import('./UsuariosModule.jsx'))
const RevisionContableModule = lazy(() => import('./RevisionContableModule.jsx'))
const InventarioModule = lazy(() => import('./InventarioModule.jsx'))
const CubicacionesModule = lazy(() => import('./cubicaciones/CubicacionesModule.jsx'))
const RegistrosFotograficosModule = lazy(() => import('./registros/RegistrosFotograficosModule.jsx'))
import VisorFotos from './VisorFotos.jsx'
import { PanelAlarmas, PendientesLimpieza } from './AlarmasPanel.jsx'
const CargandoModulo = () => <div style={{ padding: 28, color: '#6B7580', fontSize: 13 }}>Cargando módulo…</div>
// Paleta reskineada a la identidad Serein 2026 — mismas claves, solo cambian los valores hex.
const C = { azul: SEREIN.ink, teal: '#0E7A8F', ambar: SEREIN.orange, rojo: SEREIN.red, verde: SEREIN.green, carbon: SEREIN.text, niebla: SEREIN.fog }
const AREA_COLOR = { 'Santa Rosa': '#D9600A', 'Proyectos': '#F77716', 'Istria': '#101315' }
const clp = n => '$' + Math.round(n).toLocaleString('es-CL')
const clpM = n => '$' + Math.round(n / 1000000).toLocaleString('es-CL') + 'M'

// ---- Guardado local (persistencia en el navegador) ----
// Los datos que la usuaria ingresa/edita quedan guardados en localStorage y
// se recargan al abrir la app. Cambiar LS_VER limpia los datos si cambia la estructura de los SEED.
const LS_VER = '2026-07-08'
try {
  if (typeof localStorage !== 'undefined' && localStorage.getItem('serein_ver') !== LS_VER) {
    Object.keys(localStorage).filter(k => k.startsWith('serein_')).forEach(k => localStorage.removeItem(k))
    localStorage.setItem('serein_ver', LS_VER)
  }
} catch (e) {}
const LS = (k, fb) => {
  try { const v = localStorage.getItem('serein_' + k); return v ? JSON.parse(v) : fb } catch (e) { return fb }
}
const guardarSerein = obj => {
  try { Object.entries(obj).forEach(([k, v]) => localStorage.setItem('serein_' + k, JSON.stringify(v))) } catch (e) {}
}
// Repara/descarta clientes corruptos (ej. un string que se esparció letra
// por letra en vez de guardarse como {nombre: '...'} — pasó el 2026-08-07
// y tumbó toda la app con un error de React al intentar mostrar el objeto
// sin campo "nombre"). Se aplica en cada punto donde clientes puede
// llegar del navegador o de la nube, así un dato corrupto que haya
// quedado guardado (local o en otra sesión vieja) no vuelve a caer la app.
function sanearCliente(c) {
  if (c == null) return null
  if (typeof c === 'string') return { nombre: c }
  if (typeof c !== 'object') return null
  if (typeof c.nombre === 'string' && c.nombre.trim()) return c
  // Reconstruye el nombre si quedó esparcido en claves numéricas "0","1",...
  const claves = Object.keys(c).filter(k => /^\d+$/.test(k)).sort((a, b) => +a - +b)
  if (claves.length) {
    const nombre = claves.map(k => c[k]).join('')
    const limpio = { ...c }
    claves.forEach(k => delete limpio[k])
    return { ...limpio, nombre: nombre.trim() || '(cliente sin nombre)' }
  }
  return { ...c, nombre: c.nombre || '(cliente sin nombre)' }
}
const sanearClientesArr = arr => Array.isArray(arr) ? arr.map(sanearCliente).filter(Boolean) : arr
export function borrarDatosLocales() {
  try { Object.keys(localStorage).filter(k => k.startsWith('serein_')).forEach(k => localStorage.removeItem(k)); location.reload() } catch (e) {}
}

function Kpi({ label, valor, sub, color, icon: Icon }) {
  return (
    <div className="kpi-card" style={{ background: '#fff', border: '1px solid #DFE4EA', borderRadius: 14, boxShadow: '0 1px 2px rgba(16,19,21,.04), 0 6px 16px -10px rgba(16,19,21,.10)', padding: '16px 18px', flex: '1 1 180px', minWidth: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 11, color: '#9AA3AD', textTransform: 'uppercase', letterSpacing: 0.8, fontWeight: 600 }}>{label}</span>
        <Icon size={16} strokeWidth={1.75} color={color} />
      </div>
      <div className="kpi-v" style={{ fontFamily: SEREIN.fontDisplay, fontSize: 22, fontWeight: 700, letterSpacing: -0.4, color: C.carbon, marginTop: 8, whiteSpace: 'nowrap' }}>{valor}</div>
      {sub && <div style={{ fontSize: 12, color: '#9AA3AD', marginTop: 3 }}>{sub}</div>}
    </div>
  )
}

function Panel({ title, children, right, ayuda }) {
  return (
    <div style={{ background: '#fff', border: '1px solid #DFE4EA', borderRadius: 14, boxShadow: '0 1px 3px rgba(16,24,40,.06)', padding: 18, minWidth: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 14 }}>
        <h3 style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 14, letterSpacing: 0.5, textTransform: 'uppercase', margin: 0 }}>{title}</h3>
        {right}
      </div>
      {ayuda && <div style={{ fontSize: 12, color: '#9AA3AD', margin: '-8px 0 12px' }}>{ayuda}</div>}
      {children}
    </div>
  )
}

// Gráfico "Venta neta y bruta por mes" con la línea del punto de
// equilibrio, más la tabla desplegable con el detalle de cada mes —
// af viene de analisisFinancieroDe(area) en Dashboard, así que este
// gráfico siempre muestra exactamente los mismos números que el
// resumen/análisis financiero de arriba.
function GraficoVentaConEquilibrio({ af, area, color, clp }) {
  const [verTabla, setVerTabla] = useState(false)
  const eq = af.equilibrioNeto
  return (
    <Panel title={`Venta neta y bruta por mes · ${area}`} ayuda="Naranja: venta neta. Gris punteado: venta bruta. Línea roja: punto de equilibrio.">
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={af.porMes} margin={{ left: 4, right: 8 }}>
          <CartesianGrid stroke="#DFE4EA" vertical={false} />
          <XAxis dataKey="mes" tick={{ fontSize: 12, fill: '#9AA3AD' }} />
          <YAxis tickFormatter={v => `${Math.round(v / 1e6)}M`} tick={{ fontSize: 11, fill: '#9AA3AD' }} />
          <Tooltip formatter={(v, n) => [clp(v), n]} />
          <Line type="monotone" dataKey="neta" name="Venta neta" stroke={color || '#101315'} strokeWidth={3} dot={{ r: 4 }} />
          <Line type="monotone" dataKey="bruta" name="Venta bruta" stroke="#9AA3AD" strokeWidth={2} strokeDasharray="4 3" dot={{ r: 3 }} />
          {eq > 0 && <Line type="monotone" dataKey={() => eq} name="Punto de equilibrio" stroke={C.rojo} strokeWidth={1.5} strokeDasharray="6 4" dot={false} isAnimationActive={false} />}
        </LineChart>
      </ResponsiveContainer>
      <button onClick={() => setVerTabla(v => !v)} style={{ marginTop: 10, background: 'none', border: '1px solid #DFE4EA', padding: '6px 12px', fontSize: 12.5, cursor: 'pointer', color: C.carbon }}>
        {verTabla ? 'Ocultar detalle mensual' : 'Ver detalle mensual'}
      </button>
      {verTabla && (
        <div style={{ overflowX: 'auto', marginTop: 10 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead><tr style={{ borderBottom: '1px solid #E4E8ED' }}>
              {['Mes', 'Venta neta', 'Venta bruta', 'Equilibrio neto', 'Diferencia', '% Cumplimiento', 'Estado'].map(h => (
                <th key={h} style={{ textAlign: ['Mes', 'Estado'].includes(h) ? 'left' : 'right', padding: '5px 8px', fontSize: 10.5, color: '#9AA3AD', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
              ))}
            </tr></thead>
            <tbody>
              {af.porMes.map(m => {
                const dif = m.neta - eq
                const pct = eq > 0 ? (m.neta / eq) * 100 : 0
                const estado = eq <= 0 ? '—' : (dif >= 0 ? 'Sobre equilibrio' : (Math.abs(dif) / eq <= 0.10 ? 'Cerca del equilibrio' : 'Bajo equilibrio'))
                const colEstado = estado === 'Sobre equilibrio' ? C.verde : estado === 'Cerca del equilibrio' ? C.ambar : estado === 'Bajo equilibrio' ? C.rojo : '#9AA3AD'
                return (
                  <tr key={m.mesKey} style={{ borderBottom: '1px solid #DFE4EA' }}>
                    <td style={{ padding: '5px 8px' }}>{m.mes}</td>
                    <td style={{ padding: '5px 8px', textAlign: 'right' }}>{clp(m.neta)}</td>
                    <td style={{ padding: '5px 8px', textAlign: 'right' }}>{clp(m.bruta)}</td>
                    <td style={{ padding: '5px 8px', textAlign: 'right' }}>{clp(eq)}</td>
                    <td style={{ padding: '5px 8px', textAlign: 'right', color: dif >= 0 ? C.verde : C.rojo }}>{(dif >= 0 ? '+' : '') + clp(dif)}</td>
                    <td style={{ padding: '5px 8px', textAlign: 'right' }}>{eq > 0 ? pct.toFixed(0) + '%' : '—'}</td>
                    <td style={{ padding: '5px 8px', color: colEstado, fontWeight: 600 }}>{estado}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}


export default function Dashboard({ perfil, email, onLogout }) {
  const areasUsuario = perfil.areas || []
  const modulosPerfil = Array.isArray(perfil.modulos) ? perfil.modulos : null
  const sinValores = Array.isArray(perfil.sin_valores) ? perfil.sin_valores : []
  // Restriccion a proyectos puntuales (ej. un cliente externo que solo debe
  // ver 2 OT de Proyectos): perfil.proyectos_ids trae los N de OT
  // permitidos. null/ausente = sin restriccion (todo el mundo sigue viendo
  // lo mismo que antes). El filtro es solo de UI — ver la nota en el mismo
  // punto donde se arma proyectosVisibles, mas abajo, sobre por que esto no
  // reemplaza un control de acceso a nivel de base de datos.
  const proyectosIdsPermitidos = Array.isArray(perfil.proyectos_ids) ? perfil.proyectos_ids.map(String) : null
  const esGerencia = areasUsuario.length > 1 && perfil.tipo !== 'supervisor'
  const esSupervisor = perfil.tipo === 'supervisor'
  const tieneProyectos = areasUsuario.includes('Proyectos')
  const areasOT = areasUsuario.filter(a => a === 'Santa Rosa' || a === 'Istria')
  const puedeVer = code => modulosPerfil ? modulosPerfil.includes(code) : esGerencia
  // Fichas de ingreso (CyE): Gerencia siempre; el resto solo si en Usuarios le
  // marcaron FICHAS_INGRESO. La base aplica la misma regla (puede_fichas_cye()).
  const veFichasCyE = esGerencia || !!(modulosPerfil && modulosPerfil.includes('FICHAS_INGRESO'))
  // Cada usuario ve en paralelo las OT de su área asignada
  const EMAIL_AREA = { 'joce@sereinspa.com': 'Santa Rosa', 'jose@sereinspa.com': 'Santa Rosa', 'produccion@sereinspa.com': 'Istria', 'mario@sereinspa.com': 'Proyectos' }
  const _email = (email || '').toLowerCase()
  const areaPorEmail = EMAIL_AREA[_email] || null
  const veTodasLasOT = esGerencia || _email === 'caro@sereinspa.com'
  // Permiso puntual: puede editar/eliminar CUALQUIER registro de Asistencia
  // (hora, tipo, OT, trabajador) sin ser Gerencia — por eso NO ve montos en
  // pesos (sueldo/costo/descuento), solo desbloquea los botones de editar.
  const EDITORES_ASISTENCIA = ['joce@sereinspa.com']
  const editaAsistenciaSinValores = EDITORES_ASISTENCIA.includes(_email)
  const areasOTUsuario = veTodasLasOT
    ? ['Santa Rosa', 'Istria', 'Proyectos']
    : [...new Set([...areasUsuario.filter(a => ['Santa Rosa', 'Istria', 'Proyectos'].includes(a)), ...(areaPorEmail ? [areaPorEmail] : [])])]
  let tabs = esSupervisor ? [...(areasOTUsuario.length > 0 ? ['GESTION_OT'] : []), 'CUBICACIONES', 'REGISTROS_FOTOS', 'PRODUCCION', 'COMPRAS_OP', 'LIBRO_COMPRAS', 'ASISTENCIA'] : [
    ...(esGerencia ? ['TODAS'] : []),
    'ORGANIGRAMA',
    'CRM',
    ...(esGerencia ? ['ASESOR'] : []),
    ...areasUsuario.filter(a => a !== 'Proyectos'),
    ...(tieneProyectos ? ['GESTION_PROYECTOS'] : []),
    ...(esGerencia ? ['CALENDARIO_PAGOS'] : []),
    ...(esGerencia ? ['PAGOS'] : []),
    ...(esGerencia ? ['ORDENES_COMPRA'] : []),
      ...(esGerencia ? ['LIBRO_COMPRAS'] : []),
      ...(esGerencia ? ['LIBRO_VENTAS'] : []),
      ...(esGerencia ? ['REVISION_CONTABLE'] : []),
      ...(esGerencia ? ['CARTOLAS_BANCARIAS'] : []),
    ...(esGerencia ? ['TRAZABILIDAD'] : []),
    ...(esGerencia ? ['AVANCE'] : []),
    ...(esGerencia ? ['FINANZAS'] : []),
    'CLIENTES',
    ...(esGerencia ? ['CREDITO'] : []),
    ...(esGerencia ? ['CORREOS'] : []),
    'COTIZADOR',
    ...(areasOTUsuario.length > 0 ? ['GESTION_OT'] : []),
    ...(areasOTUsuario.length > 0 || esGerencia ? ['CUBICACIONES', 'REGISTROS_FOTOS'] : []),
    ...(esGerencia ? ['COMPRAS_OP'] : []),
    ...(areasOT.length > 0 || esGerencia ? ['PRODUCCION'] : []),
    'ASISTENCIA',
    'CONTACTOS',
    'INVENTARIO',
    ...(esGerencia ? ['PARAMETROS'] : []),
  ]
  const ORDEN_MODULOS = ['TODAS', 'ORGANIGRAMA', 'CRM', 'ASESOR', 'Santa Rosa', 'Istria', 'GESTION_PROYECTOS', 'CALENDARIO_PAGOS', 'FINANZAS', 'ORDENES_COMPRA', 'PAGOS', 'LIBRO_COMPRAS', 'LIBRO_VENTAS', 'REVISION_CONTABLE', 'CARTOLAS_BANCARIAS', 'TRAZABILIDAD', 'AVANCE', 'CORREOS', 'COTIZADOR', 'CLIENTES', 'CREDITO', 'CONTACTOS', 'COMPRAS_OP', 'PRODUCCION', 'GESTION_OT', 'CUBICACIONES', 'REGISTROS_FOTOS', 'ASISTENCIA', 'INVENTARIO', 'PARAMETROS', 'USUARIOS']
  // INVENTARIO se agrega siempre para los perfiles con lista blanca de
  // modulos (varios supervisores lo necesitan aunque no este en su lista) —
  // perfil.ocultar_inventario es la excepcion explicita para un perfil que
  // de verdad no debe ver nada mas que su lista (default false, no cambia
  // nada para nadie que no tenga esta columna en true).
  if (modulosPerfil) tabs = ORDEN_MODULOS.filter(c => (c === 'INVENTARIO' && !perfil.ocultar_inventario) || modulosPerfil.includes(c) || (c === 'ASISTENCIA' && veFichasCyE))
  // Usuarios y permisos: solo Administración, o a quien ella le marque USUARIOS
  // en su lista de módulos (la función de servidor aplica la misma regla).
  const gestionaUsuarios = _email === 'administracion@sereinspa.com' || !!(modulosPerfil && modulosPerfil.includes('USUARIOS'))
  if (gestionaUsuarios && !tabs.includes('USUARIOS')) tabs = [...tabs, 'USUARIOS']
  // Avance de obra: además de gerencia, quien tenga perfil.avance_admin (Gerencia de Proyectos) lo ve y administra todas las OT.
  if (perfil.avance_admin && !tabs.includes('AVANCE')) tabs = ORDEN_MODULOS.filter(c => tabs.includes(c) || c === 'AVANCE')
  // Recuerda la ultima pestana usada para que, si el panel se remonta por
  // algo ajeno (ej. un parpadeo de sesion al cambiar de pestana del navegador),
  // no caiga siempre en la primera pestana de la lista (que puede ser Asesor IA).
  const [areaSel, setAreaSel] = useState(() => {
    try { const g = sessionStorage.getItem('serein_areaSel'); if (g && tabs.includes(g)) return g } catch (e) {}
    return tabs[0]
  })
  useEffect(() => { try { sessionStorage.setItem('serein_areaSel', areaSel) } catch (e) {} }, [areaSel])
  const [sidebarColapsado, setSidebarColapsado] = useState(false)
  const [menuMovil, setMenuMovil] = useState(false)
  const esMovil = useEsMovil()
  const [tabFinanzasInicial, setTabFinanzasInicial] = useState(null)
  // Salto desde la ficha de una OT a Cubicaciones (evento que dispara OTModule).
  const [cubicar, setCubicar] = useState(null) // { ot, id }
  useEffect(() => { const f = e => { setCubicar({ ot: e.detail?.ot || null, id: e.detail?.id || null, t: Date.now() }); setAreaSel('CUBICACIONES') }; window.addEventListener('serein:cubicar', f); return () => window.removeEventListener('serein:cubicar', f) }, [])
  // Salto desde CRM › WhatsApp a Cotizaciones con el formulario prellenado (evento que dispara WhatsAppChats).
  const [cotWsp, setCotWsp] = useState(null)
  useEffect(() => { const f = e => { setCotWsp({ ...(e.detail || {}), t: Date.now() }); setAreaSel('COTIZADOR') }; window.addEventListener('serein:cotizar-wsp', f); return () => window.removeEventListener('serein:cotizar-wsp', f) }, [])

  const esModuloProyectos = areaSel === 'GESTION_PROYECTOS'
  const esModuloOrganigrama = areaSel === 'ORGANIGRAMA'
  const esModuloCRM = areaSel === 'CRM'
  const esModuloOT = areaSel === 'GESTION_OT'
  const esModuloMO = areaSel === 'ASISTENCIA'
  const esModuloFin = areaSel === 'FINANZAS'
  const esModuloPagos = areaSel === 'PAGOS'
  const esModuloCalendarioPagos = areaSel === 'CALENDARIO_PAGOS'
  const esModuloOC = areaSel === 'ORDENES_COMPRA'
  const esModuloTraza = areaSel === 'TRAZABILIDAD'
  const esModuloParams = areaSel === 'PARAMETROS'
  const esModuloClientes = areaSel === 'CLIENTES'
  const esModuloCredito = areaSel === 'CREDITO'
  const esModuloCorreos = areaSel === 'CORREOS'
  const esModuloContactos = areaSel === 'CONTACTOS'
  const esModuloCot = areaSel === 'COTIZADOR'
  const esModuloProd = areaSel === 'PRODUCCION'
  // Semillas de ejemplo solo en desarrollo; en producción se arranca vacío y manda la nube (auditoría F-1, ver semillas.js)
  const [avances, setAvances] = useState(() => LS('avances', semilla(AVANCES_SEED, [])))
  const [mo, setMo] = useState(() => LS('mo', MO_SEED))
  const esModuloComprasOp = areaSel === 'COMPRAS_OP'
  const esModuloLibroCompras = areaSel === 'LIBRO_COMPRAS'
  const esModuloLibroVentas = areaSel === 'LIBRO_VENTAS'
  const esModuloRevision = areaSel === 'REVISION_CONTABLE'
  const esModuloCartolas = areaSel === 'CARTOLAS_BANCARIAS'
  const esModuloAsesor = areaSel === 'ASESOR'
  const [comprasOp, setComprasOp] = useState(() => LS('comprasOp', semilla(COMPRAS_OP_SEED, [])))
  const [configCompras, setConfigCompras] = useState(() => LS('configCompras', CONFIG_COMPRAS_DEFAULT))
  // Puerta de versión ADITIVA: si cambia credVer se agregan las obligaciones nuevas de la semilla, nunca se reemplazan las guardadas (auditoría F-1)
  const [fin, setFin] = useState(() => { const _f = LS('fin', FIN_SEED); if (_f && _f.credVer !== FIN_SEED.credVer) { const ids = new Set((_f.obligaciones || []).map(o => o && o.id)); _f.obligaciones = [...(_f.obligaciones || []), ...(FIN_SEED.obligaciones || []).filter(o => o && !ids.has(o.id))]; _f.credVer = FIN_SEED.credVer } return _f })
  // Antes un cambio de ocsVer REEMPLAZABA todas las OC guardadas por las de la semilla; ahora solo se anota la versión (auditoría F-1)
  const [pp, setPp] = useState(() => { const s = LS('pp', null); if (!s) return semilla(PP_SEED, vaciar(PP_SEED)); return (s.ocsVer === PP_SEED.ocsVer) ? s : { ...s, ocsVer: PP_SEED.ocsVer } })
  const [params, setParams] = useState(() => LS('params', PARAMS_SEED))
  useEffect(() => { const uv = (params.uf && params.uf.valor) || 0; if ((fin.ufValor || 0) !== uv) setFin(f => ({ ...f, ufValor: uv })) }, [params.uf && params.uf.valor])
  // Antes la UF solo se traía de mindicador.cl si NUNCA se había cargado
  // un valor (ver SeccionUF en ParametrosModule.jsx) — una vez cargada la
  // primera vez, quedaba fija hasta que alguien entrara a Parámetros y
  // apretara "Actualizar" a mano. Para que las proyecciones de Finanzas
  // (Pagos, gastos en UF) siempre usen la UF del día sin depender de que
  // alguien visite esa pantalla, se revisa una vez por sesión si la fecha
  // guardada quedó atrás y, si es así, se trae la actual sola.
  useEffect(() => {
    const hoyStr = new Date().toISOString().slice(0, 10)
    if ((params.uf && params.uf.fecha) === hoyStr) return
    ;(async () => {
      try {
        const r = await fetch('https://mindicador.cl/api/uf')
        const d = await r.json()
        const s = d.serie && d.serie[0]
        if (s) setParams(p => ({ ...p, uf: { valor: Math.round(s.valor), fecha: (s.fecha || '').slice(0, 10) } }))
      } catch (e) { /* sin internet o API caída — se reintenta la próxima vez que se abra la app */ }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [clientes, setClientes] = useState(() => sanearClientesArr(LS('clientes', semilla(CLIENTES_SEED, []))))
  // Si cambia la versión de la ficha maestra se AGREGAN los contactos nuevos de la semilla (por nombre); los editados a mano se conservan (auditoría F-1)
  const [contactos, setContactos] = useState(() => {
    const s = LS('contactos', null)
    let base = s || CONTACTOS_SEED
    if (s && s.ver !== CONTACTOS_SEED.ver) {
      const n = x => ((x && x.nombre) || '').toString().trim().toLowerCase()
      const agrega = (mios, seed) => { const vistos = new Set((mios || []).map(n)); return [...(mios || []), ...(seed || []).filter(x => n(x) && !vistos.has(n(x)))] }
      base = { ...s, ver: CONTACTOS_SEED.ver, clientes: agrega(s.clientes, CONTACTOS_SEED.clientes), proveedores: agrega(s.proveedores, CONTACTOS_SEED.proveedores) }
    }
    return { ...base, clientes: sanearClientesArr(base.clientes) }
  })
  const [facturas, setFacturas] = useState(() => LS('facturas', semilla(FACTURAS_SEED, vaciar(FACTURAS_SEED))))
  const [cotizaciones, setCotizaciones] = useState(() => LS('cotizaciones', []))
  // Valores de las OT visibles solo para Gerencia, Caro y Mario
  const verValoresOT = (esGerencia || ['caro@sereinspa.com', 'mario@sereinspa.com'].includes((email || '').toLowerCase())) && !sinValores.includes('GESTION_OT')
  const [comisiones, setComisiones] = useState(() => LS('comisiones', { 'Santa Rosa': 3, 'Istria': 2, 'Proyectos': 2 }))
  const [ppmPct, setPpmPct] = useState(() => LS('ppmPct', 2))
  const [ots, setOts] = useState(() => LS('ots', semilla(OTS_INICIALES, [])))
  const [proyectos, setProyectos] = useState(() => LS('proyectos', semilla(PROYECTOS, [])))
  const [inventario, setInventario] = useState(() => LS('inventario', INVENTARIO_SEED))
  const [invMov, setInvMov] = useState(() => LS('invMov', []))

  useEffect(() => {
    window.__sereinAddSobrante = (d) => {
      try {
        const nombre = String((d && d.nombre) || '').trim(); const cant = +((d && d.cantidad)) || 0
        if (!nombre || cant <= 0) return { ok: false, msg: 'Indica producto y cantidad.' }
        const sede = (d && d.sede) || 'Santa Rosa'; const nm = nombre.toLowerCase()
        let arr = []; try { arr = JSON.parse(localStorage.getItem('serein_inventario') || '[]') } catch (e) { arr = [] }
        const idx = (arr || []).findIndex(p => String(p.nombre || '').trim().toLowerCase() === nm && p.sede === sede)
        let prodId, saldoRes
        if (idx >= 0) { prodId = arr[idx].id; saldoRes = (arr[idx].saldo || 0) + cant } else { prodId = 'inv-' + Date.now(); saldoRes = cant }
        setInventario(prev => {
          const a = (prev || []).slice()
          const j = a.findIndex(p => String(p.nombre || '').trim().toLowerCase() === nm && p.sede === sede)
          if (j >= 0) { a[j] = { ...a[j], saldo: (a[j].saldo || 0) + cant }; return a }
          return [{ id: prodId, codigo: '', nombre, color: (d && d.color) || '', proveedor: '', tipo: '', unidad: 'GALON', catalizador: '', saldo: cant, sede, estado: 'usable', costo: 0, descripcion: (d && d.color) || '' }, ...a]
        })
        setInvMov(prev => [{ id: 'mv-' + Date.now(), productoId: prodId, producto: nombre, sede, fecha: new Date().toISOString().slice(0, 10), tipo: 'entrada', cantidad: cant, motivo: 'sobrante de proyecto', ot: (d && d.ot) || '', usuario: (d && d.usuario) || '', saldoResultante: saldoRes }, ...(prev || [])])
        return { ok: true, saldoRes }
      } catch (e) { return { ok: false, msg: 'Error al ingresar.' } }
    }
    return () => { try { delete window.__sereinAddSobrante } catch (e) {} }
  }, [])

  // Guarda automáticamente en el navegador cada vez que cambian los datos
  // Solo se escriben los bloques que cambiaron en pantalla. Antes se reescribían LOS 17 con cada cambio de
  // cualquiera: si un módulo acababa de traer de la nube algo más nuevo (queda en localStorage antes que en
  // pantalla), ese guardado lo pisaba con la copia vieja y la subía como si fuera un cambio propio.
  const refsGuardadas = useRef(null)
  useEffect(() => {
    const todo = { avances, mo, comprasOp, configCompras, fin, pp, params, clientes, contactos, facturas, cotizaciones, comisiones, ppmPct, ots, proyectos, inventario, invMov }
    const cambiados = {}
    Object.keys(todo).forEach(k => { if (!refsGuardadas.current || refsGuardadas.current[k] !== todo[k]) cambiados[k] = todo[k] })
    refsGuardadas.current = todo
    guardarSerein(cambiados); try { clearTimeout(window.__sereinPushT); window.__sereinPushT = setTimeout(function () { pushState() }, 800) } catch (e) {}
  }, [avances, mo, comprasOp, configCompras, fin, pp, params, clientes, contactos, facturas, cotizaciones, comisiones, ppmPct, ots, proyectos, inventario, invMov])

  // Facturas del área (Facturas / Libro de Ventas) → ventas de la OT que indican, sin doble digitación
  // (ventasOT.js). Corre 3 s después de cualquier cambio en facturas u OT; si no hay diferencias no escribe nada.
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const r = sincronizarVentasConOT(ots, facturas, { abonosFn: abonosAlCambiarPago })
        if (r.cambios.length && r.ots !== ots) { try { localStorage.setItem('serein_ots', JSON.stringify(r.ots)) } catch (e) {} setOts(r.ots) }
      } catch (e) { console.warn('sincronizar facturas → OT', e) }
    }, 3000)
    return () => clearTimeout(t)
  }, [facturas, ots])

  // OC del cliente que llegan por correo y que ninguna OT ni proyecto tiene → OT «por revisar» creada sola
  // (otAutomaticas.js). Solo lo hace gerencia, 25 s después de entrar (cuando la nube ya se leyó) y cada 10 min.
  const [avisoOtAuto, setAvisoOtAuto] = useState(null)
  const [avisoOcRev, setAvisoOcRev] = useState(null) // OC del cliente que llegaron modificadas y actualizaron su OT
  const refAuto = useRef({ ots, proyectos })
  refAuto.current = { ots, proyectos }
  useEffect(() => {
    if (!esGerencia) return
    const correr = () => { try { crearOTsAutomaticas({ otsActuales: refAuto.current.ots, setOts, proyectos: refAuto.current.proyectos }).then(r => { if (r && r.actualizadas && r.actualizadas.length) setAvisoOcRev(r.actualizadas); if (r && r.creadas && r.creadas.length) setAvisoOtAuto(r.creadas.map(o => o.numero + ' · ' + o.cliente)) }) } catch (e) {} }
    const t = setTimeout(correr, 25000)
    const iv = setInterval(correr, 10 * 60 * 1000)
    return () => { clearTimeout(t); clearInterval(iv) }
  }, [esGerencia])
  // Sincronizacion con lo que hacen otros usuarios, en dos capas:
  // 1) Tiempo real (Supabase Realtime): en cuanto alguien guarda algo en
  //    cualquier modulo, esta pantalla lo recibe al instante.
  // 2) Respaldo por sondeo cada 15s (y al volver a la pestana): por si el
  //    tiempo real no esta activado en Supabase o se corta la conexion, esto
  //    igual trae lo ultimo sin depender de que nadie haga clic en nada.
  // En ambos casos se aplica pieza por pieza (un modulo a la vez) al estado
  // ya montado — nunca se remonta el Dashboard, asi que no se pierde la
  // pestana ni el formulario en el que la persona este trabajando.
  useEffect(() => {
    const setters = { avances: setAvances, mo: setMo, comprasOp: setComprasOp, configCompras: setConfigCompras, fin: setFin, pp: setPp, params: setParams, clientes: setClientes, contactos: setContactos, facturas: setFacturas, cotizaciones: setCotizaciones, comisiones: setComisiones, ppmPct: setPpmPct, ots: setOts, proyectos: setProyectos, inventario: setInventario, invMov: setInvMov }
    const aplicar = (clave, valorStr, actualizado) => {
      const setter = setters[clave]
      if (!setter || valorStr == null) return
      const key = 'serein_' + clave
      // aplicarSiSeguro() es la misma protección que usa pullState(): si
      // esta sesión tiene un cambio local sin confirmar subido, no lo pisa
      // con lo que llega de otro usuario (ni por el canal en tiempo real
      // ni por el sondeo de respaldo) — antes esto SOLO se respetaba en el
      // sondeo; el tiempo real pisaba directo, así que un cambio local sin
      // guardar podía borrarse apenas cualquier otra persona guardara
      // cualquier cosa, sin necesidad de refrescar ni esperar nada.
      if (!aplicarSiSeguro(key, valorStr, actualizado)) return
      try {
        // Se lee lo que quedó en localStorage (no valorStr): para las OT puede traer la fusión con las locales
        const valor = JSON.parse(localStorage.getItem(key) ?? valorStr)
        if (clave === 'clientes') setter(sanearClientesArr(valor))
        else if (clave === 'contactos') setter({ ...valor, clientes: sanearClientesArr(valor.clientes) })
        else setter(valor)
      } catch (e) {}
    }
    // Al subir, sync.js puede fusionar lo local con lo que otra persona guardó (ver fusionarOts3): la
    // pantalla toma ese resultado para no quedar atrás de localStorage.
    const onFusion = e => {
      const id = e && e.detail && e.detail.id
      if (typeof id !== 'string' || !id.startsWith('serein_')) return
      const clave = id.slice('serein_'.length), setter = setters[clave]
      if (!setter) return
      try {
        const valor = JSON.parse(localStorage.getItem(id))
        if (valor == null) return
        if (clave === 'clientes') setter(sanearClientesArr(valor))
        else if (clave === 'contactos') setter({ ...valor, clientes: sanearClientesArr(valor.clientes) })
        else setter(valor)
      } catch (err) {}
    }
    window.addEventListener('serein-sync-fusion', onFusion)
    let canal = null
    const suscribir = () => {
      canal = supabase.channel('app_state_vivo').on('postgres_changes', { event: '*', schema: 'public', table: 'app_state' }, payload => {
        const fila = payload.new
        if (!fila || typeof fila.id !== 'string' || !fila.id.startsWith('serein_')) return
        aplicar(fila.id.slice('serein_'.length), fila.value, fila.updated_at)
      }).subscribe()
    }
    suscribir()
    const refrescar = async () => {
      await pullState()
    }
    // 60s, no 15s: el canal en tiempo real ya cubre la sincronización
    // instantánea entre usuarios — este intervalo es solo respaldo por si
    // el canal muere en silencio (ver comentario abajo). A 15s, con varias
    // pestañas abiertas, cada una traía la tabla app_state COMPLETA
    // (incluye imágenes base64 de parámetros) cuatro veces por minuto,
    // contribuyendo a la saturación de Supabase que dejó a un usuario sin
    // poder ni leer su perfil (ver commit 0d1e8fa).
    const id = setInterval(refrescar, 60000)
    // Si la pestaña estuvo minimizada, con la pantalla bloqueada o en
    // segundo plano un buen rato (celular, wifi inestable de planta), el
    // canal en tiempo real puede quedar muerto EN SILENCIO — Supabase no
    // avisa, y esa pestaña deja de recibir los cambios de otros usuarios
    // hasta que alguien la recarga a mano. Por eso, al volver a la
    // pestaña, además de traer lo último con refrescar() se vuelve a
    // armar el canal desde cero — así una sesión que estuvo "dormida" una
    // hora no se queda desactualizada para siempre.
    const reconectar = () => {
      refrescar()
      try { supabase.removeChannel(canal) } catch (e) {}
      suscribir()
    }
    const onVis = () => { if (document.visibilityState === 'visible') reconectar() }
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('focus', reconectar)
    return () => {
      try { supabase.removeChannel(canal) } catch (e) {}
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('focus', reconectar)
      window.removeEventListener('serein-sync-fusion', onFusion)
    }
  }, [])

  // Aviso de versión nueva (2026-11-11). Una pestaña que queda abierta días sigue con la versión con la que
  // se abrió: el navegador solo busca la versión nueva al recargar. Mientras tanto esa pestaña guarda con las
  // reglas antiguas y puede pisar lo que otros ingresan. Cada 5 minutos (y al volver a la pestaña) se mira si
  // el index.html publicado apunta a otro paquete; si cambió, se muestra una franja con el botón «Actualizar».
  // Nunca recarga sola: recargar a mitad de un formulario perdería lo que la persona está escribiendo.
  const [versionNueva, setVersionNueva] = useState(false)
  useEffect(() => {
    const actual = () => { const sc = document.querySelector('script[type="module"][src]'); return sc ? (sc.getAttribute('src') || '') : '' }
    const mio = actual()
    if (!mio) return
    let vivo = true
    const revisar = async () => {
      try {
        const r = await fetch('/index.html?v=' + Date.now(), { cache: 'no-store' })
        if (!r.ok) return
        const html = await r.text()
        const m = html.match(/<script[^>]+type="module"[^>]+src="([^"]+)"/) || html.match(/<script[^>]+src="([^"]+)"[^>]+type="module"/)
        if (vivo && m && m[1] && m[1] !== mio) {
          setVersionNueva(true)
          // Pedirle al service worker que baje la versión nueva ya, para que el botón recargue a la nueva
          try { if (navigator.serviceWorker) navigator.serviceWorker.getRegistration().then(reg => reg && reg.update()) } catch (e) {}
        }
      } catch (e) { /* sin red: se vuelve a intentar */ }
    }
    const id = setInterval(revisar, 5 * 60 * 1000)
    const onVis = () => { if (document.visibilityState === 'visible') revisar() }
    document.addEventListener('visibilitychange', onVis)
    setTimeout(revisar, 20000)
    return () => { vivo = false; clearInterval(id); document.removeEventListener('visibilitychange', onVis) }
  }, [])

  // Trae la UF (valor del día) al cargar la app, desde mindicador.cl (Banco Central)
  useEffect(() => {
    fetch('https://mindicador.cl/api/uf')
      .then(r => r.json())
      .then(d => { const s = d.serie && d.serie[0]; if (s) setParams(p => ({ ...p, uf: { valor: Math.round(s.valor), fecha: (s.fecha || '').slice(0, 10) } })) })
      .catch(() => {})
  }, [])

  // Sincroniza los gastos en UF (arriendo Santa Rosa = 180 UF) con el valor vigente
  useEffect(() => {
    const ufv = (params.uf && params.uf.valor) || 0
    if (!ufv) return
    setFin(f => ({
      ...f,
      gastos: (f.gastos || []).map(g => {
        if (g.id === 'g1') return { ...g, uf: 180, tipo: 'fijo', categoria: 'Arriendo', nombre: 'Arriendo Santa Rosa · 180 UF', dist: [{ area: 'Santa Rosa', pct: 100 }], neto: Math.round(180 * ufv), iva: 0, obs: '180 UF × $' + Math.round(ufv).toLocaleString('es-CL') + ' (vence el 5 de cada mes)' }
        if (g.uf > 0) return { ...g, neto: Math.round(g.uf * ufv) }
        return g
      }),
    }))
  }, [params.uf && params.uf.valor])
  const vista = useMemo(() => (esGerencia && areaSel === 'TODAS') ? DATA.global : (DATA.areas[areaSel] || DATA.global), [areaSel, esGerencia])
  // Cobranza atrasada real (todas las áreas): facturas no pagadas con vencimiento anterior a hoy
  const atrasadasReales = useMemo(() => {
    const hoyStr = new Date().toISOString().slice(0, 10)
    const out = []
    Object.keys(facturas || {}).forEach(a => (facturas[a] || []).forEach(f => {
      if (!f || f.estado === 'Pagado' || !f.vencimiento || f.vencimiento >= hoyStr) return
      const pendiente = (saldoPendienteDe(f) || {}).bruto || 0
      if (!(pendiente > 0)) return
      const dias = Math.max(0, Math.round((new Date(hoyStr + 'T12:00:00') - new Date(f.vencimiento + 'T12:00:00')) / 86400000))
      out.push({ cliente: (f.cliente || '') + ' · ' + a + ' · F' + (f.numero || ''), pendiente, dias })
    }))
    return out.sort((x, y) => y.dias - x.dias)
  }, [facturas])

  const mesesVista = useMemo(() => {
    // Gráfico desde las FACTURAS reales (agrupadas por fecha_emision), no desde DATA.meses semilla.
    const AREAS_FACT = ['Santa Rosa', 'Istria', 'Proyectos']
    const esTodasV = esGerencia && areaSel === 'TODAS'
    const areasSel = esTodasV ? AREAS_FACT : (AREAS_FACT.includes(areaSel) ? [areaSel] : null)
    if (!areasSel) return DATA.meses.map(m => ({ mes: m.mes.slice(0, 3), total: m[areaSel] ?? 0 }))
    const NOMBRES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
    const acc = {}
    for (const a of areasSel)
      for (const f of (facturas[a] || [])) {
        const mk = (f.fecha_emision || '').slice(0, 7)
        if (/^\d{4}-\d{2}$/.test(mk)) acc[mk] = (acc[mk] || 0) + (f.neto || 0)
      }
    const claves = Object.keys(acc).sort()
    if (!claves.length) return []
    const [y0, m0] = claves[0].split('-').map(Number)
    const [y1, m1] = claves[claves.length - 1].split('-').map(Number)
    const out = []
    for (let y = y0, m = m0; y < y1 || (y === y1 && m <= m1);) {
      out.push({ mes: NOMBRES[m - 1], total: acc[y + '-' + String(m).padStart(2, '0')] || 0 })
      if (++m > 12) { m = 1; y++ }
    }
    return out
  }, [areaSel, esGerencia, facturas])


  // "Venta Neta" del panel principal podia quedar pisada por el cache
  // local del Excel de Ventas (serein_libroVentasXlsx) sin traer nunca la
  // tabla real libro_ventas — mismo bug ya encontrado y arreglado en
  // ConsolidadoModule (ver su comentario en la funcion que carga
  // libroCons), nunca replicado aca. En cualquier navegador donde nadie
  // hubiera vuelto a subir el Excel ahi mismo, la cifra quedaba
  // desactualizada o pisada por datos viejos aunque la tabla real tuviera
  // la informacion correcta.
  const [libroVentasDb, setLibroVentasDb] = useState(null)
  useEffect(() => {
    let vivo = true
    ;(async () => {
      try { await pullState() } catch (e) {}
      if (!vivo) return
      let lv = []
      try { lv = JSON.parse(localStorage.getItem('serein_libroVentasXlsx') || '[]') } catch (e) {}
      let db = []
      try { const res = await supabase.from('libro_ventas').select('document_number, neto, iva, total, document_type, oculto'); db = (res && res.data) || [] } catch (e) {}
      if (!vivo) return
      const key = r => String(r.document_number || '')
      const vistos = new Set(db.map(key))
      setLibroVentasDb([...db, ...lv.filter(r => !vistos.has(key(r)))])
    })()
    return () => { vivo = false }
  }, [])

  // Utilidad real por area (venta - costos fijos, sueldos incluidos, -
  // compras asignadas del Libro de Compras) — se calcula UNA vez aca y se
  // pasa a ConsolidadoModule Y se usa para "Rentabilidad estimada" del
  // panel principal, para que ambas pantallas muestren siempre el mismo
  // numero de utilidad en vez de dos calculos que podian divergir (o, como
  // pasaba antes con "Rentabilidad estimada", uno de los dos ni siquiera
  // estaba en vivo). Formula igual a la que ya se uso y probo en
  // ConsolidadoModule/AreaCostPanel.
  const [costosArea, setCostosArea] = useState(null)
  useEffect(() => {
    let vivo = true
    ;(async () => {
      try { await pullState() } catch (e) {}
      if (!vivo) return
      let asig = {}
      try { asig = JSON.parse(localStorage.getItem('serein_comprasAreas') || '{}') } catch (e) {}
      const { data: lc } = await supabase.from('libro_compras').select('id, neto')
      if (!vivo) return
      const AR = ['Santa Rosa', 'Istria', 'Proyectos']
      const gastos = (fin && fin.gastos) || []
      const fac = facturas || {}
      const fijoDe = a => gastos.filter(g => g.tipo === 'fijo' && g.estado !== 'Anulado').reduce((s, g) => { const dd = (g.dist || []).find(x => x.area === a); return s + netoEf(g, fin.ufValor) * ((dd && dd.pct) || 0) / 100 }, 0)
      const compraDe = a => (lc || []).reduce((s, r) => { const ar = asig[r.id] || []; return ar.includes(a) ? s + (r.neto || 0) / ar.length : s }, 0)
      const ventaDe = a => netoVentaLista(fac[a] || [])
      const rows = AR.map(a => { const fj = fijoDe(a), cp = compraDe(a), vt = ventaDe(a); return { a, fj, cp, vt, ut: vt - fj - cp } })
      const tot = rows.reduce((t, r) => ({ fj: t.fj + r.fj, cp: t.cp + r.cp, vt: t.vt + r.vt, ut: t.ut + r.ut }), { fj: 0, cp: 0, vt: 0, ut: 0 })
      setCostosArea({ rows, tot })
    })()
    return () => { vivo = false }
  }, [fin, facturas])

  // ----- Consolidado y áreas: suman desde las FACTURAS consolidadas (Venta Neta) -----
  const areasFact = ['Santa Rosa', 'Istria', 'Proyectos']
  // Las notas de crédito rebajan a su factura una sola vez (ver notasCredito.js): ni se suman como venta ni se restan dos veces
  const facNeto = a => netoVentaLista(facturas[a] || [])
  const facCobN = a => { const l = facturas[a] || []; const ap = foliosNCAplicados(l); return l.filter(esFacturaCobrada).reduce((s, x) => s + netoVentaDe(x, ap), 0) }
  const facCount = a => (facturas[a] || []).filter(x => !esFichaNC(x)).length
  const esTODAS = esGerencia && areaSel === 'TODAS'
  const esAreaFact = areasFact.includes(areaSel)
  let kVenta = esTODAS ? areasFact.reduce((s, a) => s + facNeto(a), 0) : (esAreaFact ? facNeto(areaSel) : vista.venta)
  const _lvR = libroVentasDb || []
  const _sgnR = signoLibro
  let kVentaLibroBruto = 0, kNFactLibro = 0, _kvLibro = 0
  for (const _r of _lvR) { if (_r.oculto) continue; const _g = _sgnR(_r); _kvLibro += _g * (Number(_r.neto) || 0); kVentaLibroBruto += _g * ((Number(_r.total) || 0) || ((Number(_r.neto) || 0) + (Number(_r.iva) || 0))); kNFactLibro++ }
  if (_lvR.length) kVenta = _kvLibro
  const kCobrado = esTODAS ? areasFact.reduce((s, a) => s + facCobN(a), 0) : (esAreaFact ? facCobN(areaSel) : vista.cobrado)
  const kPend = (esTODAS || esAreaFact) ? (kVenta - kCobrado) : vista.pendiente
  const perdFactArea = a => (facturas[a] || []).reduce((s, f) => s + perdidaFactoringFactura(f, params), 0)
  const kPerd = esTODAS ? areasFact.reduce((s, a) => s + perdFactArea(a), 0) : (esAreaFact ? perdFactArea(areaSel) : vista.perdidaFact)
  const kNFact = esTODAS ? areasFact.reduce((s, a) => s + facCount(a), 0) : (esAreaFact ? facCount(areaSel) : vista.nFacturas)
  const ventaAreaLive = areasFact.map(a => ({ area: a, venta: facNeto(a) }))

  // "Rentabilidad estimada" y "Estado facturas" del panel principal
  // mostraban vista.utilidad/vista.estados — la misma foto fija de data.js
  // que ya se reemplazo en ConsolidadoModule, nunca replicada aca. Ahora
  // usan datos en vivo: rentab sale de costosArea (mismo calculo que
  // ConsolidadoModule/AreaCostPanel, para no mostrar dos numeros de
  // utilidad distintos), y estados cuenta las facturas reales del area
  // seleccionada (o las 3 areas si es TODAS).
  const rentabArea = esTODAS ? (costosArea && costosArea.tot) : (costosArea && (costosArea.rows || []).find(r => r.a === areaSel))
  const rentab = rentabArea && rentabArea.vt > 0 ? (rentabArea.ut / rentabArea.vt) * 100 : 0
  const estadosMap = {}
  const facsParaEstados = esTODAS ? areasFact.flatMap(a => facturas[a] || []) : (esAreaFact ? (facturas[areaSel] || []) : [])
  for (const f of facsParaEstados) { const e = f.estado || 'Sin estado'; estadosMap[e] = (estadosMap[e] || 0) + 1 }
  const estados = Object.entries(estadosMap)
  const totalEst = estados.reduce((a, [, n]) => a + n, 0) || 1

  // "Principales clientes" (Santa Rosa/Istria) mostraba vista.topClientes,
  // el mismo ranking congelado de data.js — ahora se arma en vivo desde
  // las facturas reales del area.
  const topClientesLive = (() => {
    const mapa = {}
    const apTop = foliosNCAplicados(facturas[areaSel] || [])
    for (const f of (facturas[areaSel] || [])) { const k = (f.cliente || '-').toString().trim(); mapa[k] = (mapa[k] || 0) + netoVentaDe(f, apTop) }
    return Object.entries(mapa).map(([cliente, venta]) => ({ cliente, venta })).sort((a, b) => b.venta - a.venta).slice(0, 5)
  })()

  // ----- Flujo de caja proyectado (consolidado): lo que se debe pagar vs lo que va a entrar -----
  const _hoy = (() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') })()
  const _en7 = (() => { const d = new Date(); d.setDate(d.getDate() + 7); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') })()
  const gastosPend = (fin.gastos || []).filter(g => g.estado !== 'Pagado' && g.estado !== 'Anulado')
  const cuotasPend = (fin.obligaciones || []).flatMap(o => o.cuotas || []).filter(c => c.estado !== 'Pagada')
  const docsPend = (pp.docs || []).filter(d => !d.anulado).map(d => ({ venc: d.fecha_vencimiento, monto: Math.max(0, (d.total || 0) - (d.pagos || []).reduce((a, p) => a + (p.monto || 0), 0)) })).filter(d => d.monto > 0)
  // Órdenes de compra pendientes (no Pagadas/Canceladas/Anuladas) → cuentas por pagar y flujo
  const ocsPend = (pp.ocs || []).filter(o => !['Pagada', 'Anulada'].includes(o.estadoPago) && ocTotal(o) > 0).map(o => ({ venc: o.vencimiento || o.fecha, monto: ocTotal(o) }))
  const porPagarDocs = docsPend.concat(ocsPend)
  // Bruto (neto+iva), igual que cxpTotal más abajo — antes sumaba solo
  // g.neto acá pero neto+iva en cxpTotal, dos "total a pagar" con base
  // distinta mostrados uno junto al otro en el Consolidado.
  const gastoBruto = g => (g.neto || 0) + (g.iva || 0)
  const totalPagar = gastosPend.reduce((a, g) => a + gastoBruto(g), 0) + cuotasPend.reduce((a, c) => a + (c.total || 0), 0) + porPagarDocs.reduce((a, d) => a + d.monto, 0)
  const pagar7 = gastosPend.filter(g => g.vencimiento >= _hoy && g.vencimiento <= _en7).reduce((a, g) => a + gastoBruto(g), 0) + cuotasPend.filter(c => c.vencimiento >= _hoy && c.vencimiento <= _en7).reduce((a, c) => a + (c.total || 0), 0) + porPagarDocs.filter(d => d.venc >= _hoy && d.venc <= _en7).reduce((a, d) => a + d.monto, 0)
  const cobrosPend = (pp.cobros || []).filter(c => c.estado === 'Pendiente' || c.estado === 'Factoring')
  const factPend = ['Santa Rosa', 'Istria'].flatMap(a => (facturas[a] || [])).filter(f => f.estado !== 'Pagado' && f.estado !== 'Anulada')
  const proyPorCobrar = proyectos.flatMap(p => (p.edps || [])).filter(e => e.estado !== 'Pagado')
  const totalEntrar = cobrosPend.reduce((a, c) => a + (c.total || 0), 0) + factPend.reduce((a, f) => a + (f.monto || 0), 0) + proyPorCobrar.reduce((a, e) => a + (e.venta || 0), 0)
  const saldoProy = totalEntrar - totalPagar

  // ===== RESUMEN FINANCIERO TOTAL (montos con IVA / bruto) =====
  // Antes esta funcion usaba f.monto (si estaba cargado) o un 19% fijo
  // sobre el neto, mientras que analisisFinancieroDe (mas abajo, vista por
  // area) ya usaba montoFacturaDe — dos formulas de "venta bruta" que
  // podian no coincidir para una factura importada donde f.monto no
  // calzara con neto*1.19 exacto. Se unifica en la misma funcion.
  const brutoF = f => montoFacturaDe(f)
  const noPagada = f => f.estado !== 'Pagado' && f.estado !== 'Anulada' && f.estado !== 'Factoring' && !/factor/i.test(f.medioPago || '')
  const esPagada = f => f.estado === 'Pagado' || f.estado === 'Factoring' || /factor/i.test(f.medioPago || '')
  const facBrutoArea = (a, filtro) => (facturas[a] || []).filter(filtro).reduce((s, f) => s + brutoF(f), 0)
  // Cuentas por cobrar (bruto): facturas no pagadas de las tres áreas
  const cxcTotal = areasFact.reduce((s, a) => s + facBrutoArea(a, noPagada), 0)
  const kCobradoBruto = esTODAS ? areasFact.reduce((s, a) => s + facBrutoArea(a, esPagada), 0) : (esAreaFact ? facBrutoArea(areaSel, esPagada) : (vista.cobrado || 0))
  const kVentaBruto = esTODAS ? areasFact.reduce((s, a) => s + facBrutoArea(a, esPagada) + facBrutoArea(a, noPagada), 0) : (esAreaFact ? facBrutoArea(areaSel, esPagada) + facBrutoArea(areaSel, noPagada) : (vista.venta || 0))
  const kPendBruto = Math.max(0, kVentaBruto - kCobradoBruto)
  // Cuentas por pagar (bruto): gastos + cuotas + facturas de proveedores pendientes
  const cxpTotal = gastosPend.reduce((a, g) => a + ((g.neto || 0) + (g.iva || 0)), 0) + cuotasPend.reduce((a, c) => a + (c.total || 0), 0) + porPagarDocs.reduce((a, d) => a + d.monto, 0)
  // OT en curso por facturar: OT (SR/Istria) + saldo de proyectos vs presupuesto
  const meOT = o => (o.montoCotizado > 0 ? o.montoCotizado : (o.ventas || []).reduce((x, v) => x + (v.neta || 0), 0))
  // Las OT creadas solas desde una OC (porRevisar) no cuentan en totales ni en los módulos que solo leen hasta que alguien las confirma en Órdenes de trabajo.
  const otsVigentes = useMemo(() => (ots || []).filter(o => !o.porRevisar), [ots])
  const otEnCurso = (otsVigentes || []).filter(o => ['Cotizada', 'En ejecución', 'Terminada'].includes(o.estado)).reduce((a, o) => a + meOT(o), 0)
  const facturadoDeP = p => (p.edps || []).reduce((a, e) => a + (e.venta || 0), 0)
  const proyPorFacturar = (proyectos || []).reduce((a, p) => a + ((p.venta_cotizada > 0) ? Math.max(0, p.venta_cotizada - facturadoDeP(p)) : 0), 0)
  const otEnCursoTotal = otEnCurso + proyPorFacturar
  // Caja = saldo inicial + cobros registrados − pagos registrados (desde Finanzas/Pagos)
  const cobrosReg = (pp.cobros || []).filter(c => c.estado === 'Pagada').reduce((a, c) => a + (c.total || 0), 0)
  const pagosReg = (fin.gastos || []).filter(g => g.estado === 'Pagado').reduce((a, g) => a + ((g.neto || 0) + (g.iva || 0)), 0)
    + (fin.obligaciones || []).flatMap(o => o.cuotas || []).filter(c => c.estado === 'Pagada').reduce((a, c) => a + (c.total || 0), 0)
    + (pp.docs || []).flatMap(d => d.pagos || []).reduce((a, p) => a + (p.monto || 0), 0)
  const caja = (pp.saldoInicial || 0) + cobrosReg - pagosReg
  const posicionFin = caja + cxcTotal - cxpTotal + otEnCursoTotal
  // % factorizado sobre venta neta total
  const netoFactTotal = areasFact.reduce((s, a) => s + (facturas[a] || []).filter(f => f.estado === 'Factoring' || /factor/i.test(f.medioPago || '')).reduce((x, f) => x + (f.neto || 0), 0), 0)
  const netoTotalFact = areasFact.reduce((s, a) => s + facNeto(a), 0)
  const pctFactorizado = netoTotalFact > 0 ? (netoFactTotal / netoTotalFact * 100) : 0
  // Cuentas por pagar atribuidas a un área (para el resumen por módulo)
  const pagarArea = a => {
    const g = (fin.gastos || []).filter(x => x.estado !== 'Pagado' && x.estado !== 'Anulado').reduce((s, x) => s + ((x.neto || 0) + (x.iva || 0)) * (((x.dist || []).find(d => d.area === a) || {}).pct || 0) / 100, 0)
    const doc = (pp.docs || []).filter(d => !d.anulado && d.area === a).reduce((s, d) => s + Math.max(0, (d.total || 0) - (d.pagos || []).reduce((x, p) => x + (p.monto || 0), 0)), 0)
    const cuo = (fin.obligaciones || []).flatMap(o => (o.cuotas || []).filter(c => c.estado !== 'Pagada').map(c => ({ c, o }))).reduce((s, { c, o }) => s + (c.total || 0) * (((o.dist || []).find(d => d.area === a) || {}).pct || 0) / 100, 0)
    return g + doc + cuo
  }
  // ===== Filtro de periodo unificado (Resumen financiero Santa Rosa/Istria) =====
  // Controla en conjunto: resumen financiero, análisis financiero, punto de
  // equilibrio y el gráfico mensual con su tabla desplegable.
  const [periodoModo, setPeriodoModo] = useState('anio') // 'anio' | 'mes' | 'rango' | 'todo'
  const [periodoAnio, setPeriodoAnio] = useState(new Date().getFullYear())
  const [periodoMesNum, setPeriodoMesNum] = useState(new Date().getMonth() + 1)
  const [periodoDesde, setPeriodoDesde] = useState('')
  const [periodoHasta, setPeriodoHasta] = useState('')
  const NOMBRES_MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
  const rangoMeses = (y0, m0, y1, m1) => { const out = []; for (let y = y0, m = m0; y < y1 || (y === y1 && m <= m1);) { out.push(y + '-' + String(m).padStart(2, '0')); if (++m > 12) { m = 1; y++ } } return out }
  const mesesDelPeriodo = a => {
    if (periodoModo === 'mes') return [periodoAnio + '-' + String(periodoMesNum).padStart(2, '0')]
    if (periodoModo === 'rango') {
      const d0 = (periodoDesde || '').slice(0, 7), d1 = (periodoHasta || '').slice(0, 7)
      if (!/^\d{4}-\d{2}$/.test(d0) || !/^\d{4}-\d{2}$/.test(d1)) return []
      const [y0, m0] = d0.split('-').map(Number), [y1, m1] = d1.split('-').map(Number)
      return rangoMeses(y0, m0, y1, m1)
    }
    if (periodoModo === 'todo') {
      const claves = new Set()
      ;(facturas[a] || []).forEach(f => { const mk = (f.fecha_emision || '').slice(0, 7); if (/^\d{4}-\d{2}$/.test(mk)) claves.add(mk) })
      ;(fin.gastos || []).forEach(g => { const mk = (g.vencimiento || '').slice(0, 7); if (/^\d{4}-\d{2}$/.test(mk)) claves.add(mk) })
      const ord = [...claves].sort()
      if (!ord.length) return [new Date().toISOString().slice(0, 7)]
      const [y0, m0] = ord[0].split('-').map(Number), [y1, m1] = ord[ord.length - 1].split('-').map(Number)
      return rangoMeses(y0, m0, y1, m1)
    }
    return rangoMeses(periodoAnio, 1, periodoAnio, 12)
  }
  const selPeriodo = { padding: '6px 8px', border: '1px solid #DFE4EA', fontSize: 12.5, borderRadius: 4, background: '#fff' }
  const PeriodoSelector = () => (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
      <select value={periodoModo} onChange={e => setPeriodoModo(e.target.value)} style={selPeriodo}>
        <option value="anio">Año</option>
        <option value="mes">Mes</option>
        <option value="rango">Rango personalizado</option>
        <option value="todo">Todo el periodo</option>
      </select>
      {periodoModo === 'anio' && (
        <select value={periodoAnio} onChange={e => setPeriodoAnio(Number(e.target.value))} style={selPeriodo}>
          {[0, 1, 2, 3].map(k => { const y = new Date().getFullYear() - k; return <option key={y} value={y}>{y}</option> })}
        </select>
      )}
      {periodoModo === 'mes' && (<>
        <select value={periodoMesNum} onChange={e => setPeriodoMesNum(Number(e.target.value))} style={selPeriodo}>
          {NOMBRES_MES.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
        </select>
        <select value={periodoAnio} onChange={e => setPeriodoAnio(Number(e.target.value))} style={selPeriodo}>
          {[0, 1, 2, 3].map(k => { const y = new Date().getFullYear() - k; return <option key={y} value={y}>{y}</option> })}
        </select>
      </>)}
      {periodoModo === 'rango' && (<>
        <input type="month" value={periodoDesde} onChange={e => setPeriodoDesde(e.target.value)} style={selPeriodo} />
        <span style={{ color: '#9AA3AD', fontSize: 12 }}>a</span>
        <input type="month" value={periodoHasta} onChange={e => setPeriodoHasta(e.target.value)} style={selPeriodo} />
      </>)}
    </div>
  )
  const itemAnalisis = (label, valor, color) => (
    <div><div style={{ fontSize: 11, color: '#9AA3AD', textTransform: 'uppercase' }}>{label}</div><div style={{ fontFamily: SEREIN.fontDisplay, fontSize: 17, fontWeight: 600, color: color || C.carbon, whiteSpace: 'nowrap' }}>{valor}</div></div>
  )

  // Único cálculo — resumen, análisis financiero, punto de equilibrio y el
  // gráfico mensual leen todos de aquí, para no correr el riesgo de mostrar
  // dos números distintos para lo mismo en la misma pantalla.
  const analisisFinancieroDe = a => {
    const meses = mesesDelPeriodo(a)
    const nMeses = meses.length || 1
    const facsArea = facturas[a] || []
    const facsPeriodo = facsArea.filter(f => meses.includes((f.fecha_emision || '').slice(0, 7)) && f.estado !== 'Anulada')
    const apPer = foliosNCAplicados(facsArea)
    const ventaNetaTot = facsPeriodo.reduce((s, f) => s + netoVentaDe(f, apPer), 0)
    const ventaBrutaTot = facsPeriodo.reduce((s, f) => s + brutoVentaDe(f, apPer, montoFacturaDe), 0)
    const saldoTot = facsPeriodo.reduce((acc, f) => { const s = saldoPendienteDe(f); return { neto: acc.neto + s.neto, bruto: acc.bruto + s.bruto } }, { neto: 0, bruto: 0 })
    const porPercibirNeto = Math.max(0, saldoTot.neto), porPercibirBruto = Math.max(0, saldoTot.bruto)
    const cobradoNeto = Math.max(0, ventaNetaTot - porPercibirNeto), cobradoBruto = Math.max(0, ventaBrutaTot - porPercibirBruto)
    const { fijos: fijosTot, variables: varTot, sinClasificar } = resumenGastosPeriodoArea(fin, meses, a)
    const fijosProm = fijosTot / nMeses, varProm = varTot / nMeses
    const ventaNetaProm = ventaNetaTot / nMeses, ventaBrutaProm = ventaBrutaTot / nMeses
    const hayDatos = ventaNetaProm > 0 && (fijosTot > 0 || varTot > 0)
    const pctCostoVariable = ventaNetaProm > 0 ? (varProm / ventaNetaProm) : 0
    const margenContribucion = 1 - pctCostoVariable
    const equilibrioNeto = margenContribucion > 0 ? (fijosProm / margenContribucion) : 0
    // Bruto del equilibrio: se usa la proporción neto/bruto real del
    // periodo (no un 19% fijo) para no inventar el efecto de documentos
    // exentos o una composición tributaria distinta.
    const factorBruto = ventaNetaTot > 0 ? (ventaBrutaTot / ventaNetaTot) : 1.19
    const equilibrioBruto = equilibrioNeto * factorBruto
    const cumplimientoPct = equilibrioNeto > 0 ? (ventaNetaProm / equilibrioNeto) * 100 : 0
    const resultadoEstimado = ventaNetaProm - varProm - fijosProm
    const diferenciaEquilibrio = ventaNetaProm - equilibrioNeto
    let semaforo = 'rojo'
    if (hayDatos) {
      if (ventaNetaProm > equilibrioNeto && resultadoEstimado > 0) semaforo = 'verde'
      else if (equilibrioNeto > 0 && Math.abs(diferenciaEquilibrio) / equilibrioNeto <= 0.10) semaforo = 'amarillo'
    }
    const porMes = meses.map(mk => {
      const [y, m] = mk.split('-')
      const fMes = facsArea.filter(f => (f.fecha_emision || '').slice(0, 7) === mk && f.estado !== 'Anulada')
      const neta = fMes.reduce((s, f) => s + netoVentaDe(f, apPer), 0)
      const bruta = fMes.reduce((s, f) => s + brutoVentaDe(f, apPer, montoFacturaDe), 0)
      return { mesKey: mk, mes: NOMBRES_MES[Number(m) - 1] + ' ' + y.slice(2), neta, bruta }
    })
    return { meses, nMeses, ventaNetaTot, ventaBrutaTot, cobradoNeto, cobradoBruto, porPercibirNeto, porPercibirBruto, fijosProm, varProm, ventaNetaProm, ventaBrutaProm, hayDatos, pctCostoVariable, margenContribucion, equilibrioNeto, equilibrioBruto, cumplimientoPct, resultadoEstimado, diferenciaEquilibrio, semaforo, sinClasificar, porMes }
  }

  const SEMAFORO_COLOR = { verde: C.verde, amarillo: C.ambar, rojo: C.rojo }
  const SEMAFORO_TXT = { verde: 'Situación favorable', amarillo: 'Situación ajustada', rojo: 'Situación desfavorable' }

  // Recuadro reutilizable: resumen financiero simplificado de un área +
  // análisis financiero + punto de equilibrio, todo sobre el periodo
  // elegido en PeriodoSelector.
  const resumenFinancieroArea = a => {
    const af = analisisFinancieroDe(a)
    return (
      <div>
        <PeriodoSelector />
        <div style={{ background: '#fff', border: '1px solid #DFE4EA', borderTop: `2px solid ${AREA_COLOR[a] || C.teal}`, borderRadius: 14, overflow: 'hidden', boxShadow: '0 1px 2px rgba(16,19,21,.04)', marginBottom: 16 }}>
          <div style={{ padding: '14px 18px 6px', fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 14, textTransform: 'uppercase' }}>Resumen financiero · {a}<span style={{ display: 'block', fontFamily: SEREIN.fontBody, fontWeight: 400, textTransform: 'none', fontSize: 12, color: '#9AA3AD', marginTop: 2, letterSpacing: 0 }}>Lo que el área vendió y cobró en el período elegido, y lo que falta por cobrar. A la derecha, el gasto promedio por mes.</span></div>
          <div style={{ padding: '4px 18px 18px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14 }}>
            <MontoNetoBruto label="Venta total" neto={clp(af.ventaNetaTot)} bruto={clp(af.ventaBrutaTot)} icon={TrendingUp} iconColor={C.azul} iconBg="#E7EFFB" />
            <MontoNetoBruto label="Total cobrado" neto={clp(af.cobradoNeto)} bruto={clp(af.cobradoBruto)} icon={Wallet} iconColor={C.verde} iconBg="#E6F7EE" />
            <MontoNetoBruto label="Total por percibir" neto={clp(af.porPercibirNeto)} bruto={clp(af.porPercibirBruto)} icon={AlertTriangle} iconColor={af.porPercibirNeto > 0 ? C.rojo : C.verde} iconBg={af.porPercibirNeto > 0 ? '#FCEBEA' : '#E6F7EE'} />
            <MontoNetoBruto label="Promedio gastos variables" neto={clp(af.varProm) + ' /mes'} icon={Landmark} iconColor={C.ambar} iconBg="#FDECDD" />
            <MontoNetoBruto label="Promedio gastos fijos" neto={clp(af.fijosProm) + ' /mes'} icon={Landmark} iconColor={C.carbon} iconBg="#F2F4F7" />
          </div>
          {af.sinClasificar > 0 && <div style={{ padding: '0 18px 14px', fontSize: 12, color: C.ambar }}>⚠ Hay {clp(af.sinClasificar)} en gastos de este periodo sin clasificar como fijo/variable — no se incluyen en los promedios de arriba. Clasifícalos en Finanzas para un cálculo más preciso.</div>}
        </div>

        <div style={{ background: '#fff', border: '1px solid #DFE4EA', borderRadius: 14, overflow: 'hidden', boxShadow: '0 1px 2px rgba(16,19,21,.04)', marginBottom: 16 }}>
          <div style={{ padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 14, textTransform: 'uppercase' }}>Análisis financiero<span style={{ display: 'block', fontFamily: SEREIN.fontBody, fontWeight: 400, textTransform: 'none', fontSize: 12, color: '#9AA3AD', marginTop: 2, letterSpacing: 0 }}>Compara lo que vende el área con lo que le cuesta funcionar cada mes.</span></span>
            {af.hayDatos && <span style={{ background: SEMAFORO_COLOR[af.semaforo] + '22', color: SEMAFORO_COLOR[af.semaforo], padding: '4px 10px', borderRadius: 20, fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', display: 'inline-flex', alignItems: 'center', gap: 6 }}><span style={{ width: 8, height: 8, borderRadius: 8, background: SEMAFORO_COLOR[af.semaforo] }} />{SEMAFORO_TXT[af.semaforo]}</span>}
          </div>
          {!af.hayDatos ? (
            <div style={{ padding: '0 18px 18px', fontSize: 13, color: '#9AA3AD' }}>No hay suficientes datos clasificados (venta y/o gastos fijos/variables) en este periodo para un análisis confiable. Registra gastos con tipo fijo/variable y ventas del periodo para verlo aquí.</div>
          ) : (<>
            <div style={{ padding: '0 18px 14px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 14 }}>
              {itemAnalisis('Venta neta promedio', clp(af.ventaNetaProm) + '/mes')}
              {itemAnalisis('Venta bruta promedio', clp(af.ventaBrutaProm) + '/mes')}
              {itemAnalisis('Gastos fijos promedio', clp(af.fijosProm) + '/mes')}
              {itemAnalisis('Gastos variables promedio', clp(af.varProm) + '/mes')}
              {itemAnalisis('Gastos totales promedio', clp(af.fijosProm + af.varProm) + '/mes')}
              {itemAnalisis('% costo variable', (af.pctCostoVariable * 100).toFixed(1) + '%')}
              {itemAnalisis('Margen de contribución', (af.margenContribucion * 100).toFixed(1) + '%')}
              {itemAnalisis('Punto de equilibrio mensual', clp(af.equilibrioNeto) + ' neto')}
              {itemAnalisis('Diferencia vs. equilibrio', (af.diferenciaEquilibrio >= 0 ? '+' : '') + clp(af.diferenciaEquilibrio), af.diferenciaEquilibrio >= 0 ? C.verde : C.rojo)}
              {itemAnalisis('Cumplimiento del equilibrio', af.cumplimientoPct.toFixed(0) + '%')}
              {itemAnalisis('Resultado estimado mensual', (af.resultadoEstimado >= 0 ? '+' : '') + clp(af.resultadoEstimado), af.resultadoEstimado >= 0 ? C.verde : C.rojo)}
            </div>
            <div style={{ padding: '12px 18px 18px', fontSize: 13, color: C.carbon, borderTop: '1px solid #DFE4EA' }}>
              {a} {af.diferenciaEquilibrio >= 0 ? 'se encuentra sobre' : 'se encuentra bajo'} su punto de equilibrio mensual en <b>{clp(Math.abs(af.diferenciaEquilibrio))}</b> netos, con un cumplimiento de <b>{af.cumplimientoPct.toFixed(0)}%</b>. La situación financiera del periodo es <b style={{ color: SEMAFORO_COLOR[af.semaforo] }}>{SEMAFORO_TXT[af.semaforo].toLowerCase()}</b>.
            </div>
          </>)}
        </div>

        <div style={{ background: '#fff', border: '1px solid #DFE4EA', borderRadius: 14, overflow: 'hidden', boxShadow: '0 1px 2px rgba(16,19,21,.04)', marginBottom: 16 }}>
          <div style={{ padding: '14px 18px 6px', fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 14, textTransform: 'uppercase' }}>Punto de equilibrio<span style={{ display: 'block', fontFamily: SEREIN.fontBody, fontWeight: 400, textTransform: 'none', fontSize: 12, color: '#9AA3AD', marginTop: 2, letterSpacing: 0 }}>La venta mínima al mes para cubrir los gastos. La barra muestra cuánto de ese mínimo se está cubriendo.</span></div>
          <div style={{ padding: '4px 18px 10px', display: 'flex', gap: 28, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            {itemAnalisis('Equilibrio neto mensual', clp(af.equilibrioNeto))}
            {itemAnalisis('Equilibrio bruto mensual', clp(af.equilibrioBruto))}
            {itemAnalisis('Venta neta promedio', clp(af.ventaNetaProm))}
            {itemAnalisis('Venta bruta promedio', clp(af.ventaBrutaProm))}
            {af.diferenciaEquilibrio >= 0 ? itemAnalisis('Excedente neto', clp(af.diferenciaEquilibrio), C.verde) : itemAnalisis('Falta para el equilibrio', clp(-af.diferenciaEquilibrio), C.rojo)}
            {itemAnalisis('Cumplimiento', af.cumplimientoPct.toFixed(1) + '%')}
          </div>
          <div style={{ padding: '0 18px 18px' }}>
            <div style={{ height: 10, background: '#DFE4EA', borderRadius: 6, overflow: 'hidden' }}>
              <div style={{ width: Math.min(100, af.cumplimientoPct) + '%', height: '100%', background: af.cumplimientoPct >= 100 ? C.verde : af.cumplimientoPct >= 90 ? C.ambar : C.rojo }} />
            </div>
          </div>
        </div>
      </div>
    )
  }

  const nombreTab = t => t === 'ASESOR' ? 'Asesor IA' : t === 'TODAS' ? 'Consolidado' : t === 'ORGANIGRAMA' ? '🗂️ Organigrama' : t === 'CRM' ? '📞 CRM' : t === 'GESTION_PROYECTOS' ? 'Proyectos' : t === 'GESTION_OT' ? '🔧 Órdenes de Trabajo' : t === 'ASISTENCIA' ? '👷 Asistencia' : t === 'FINANZAS' ? '💰 Finanzas' : t === 'CALENDARIO_PAGOS' ? '🗓️ Pagos' : t === 'PAGOS' ? '💵 Proveedores y Pagos' : t === 'ORDENES_COMPRA' ? '🧾 Órdenes de Compra' : t === 'TRAZABILIDAD' ? '🔗 Trazabilidad y Alertas' : t === 'AVANCE' ? '🏗️ Avance de obra' : t === 'INVENTARIO' ? '📦 Inventario' : t === 'PARAMETROS' ? '🧮 Parámetros' : t === 'CLIENTES' ? '🏢 Resumen ventas por cliente' : t === 'CONTACTOS' ? '📇 Clientes y Proveedores' : t === 'COTIZADOR' ? '📋 Cotizaciones' : t === 'PRODUCCION' ? '🏭 Producción' : t === 'COMPRAS_OP' ? '🛒 Compras Operativas' : t === 'LIBRO_COMPRAS' ? 'Libro de Compras' : t === 'LIBRO_VENTAS' ? 'Libro de Ventas' : t === 'REVISION_CONTABLE' ? 'Revisión contable' : t === 'CORREOS' ? 'Correos: OC y cotizaciones' : t === 'CREDITO' ? 'Crédito de clientes' : t === 'CARTOLAS_BANCARIAS' ? 'Cartolas Bancarias' : t === 'USUARIOS' ? '👥 Usuarios y permisos' : t === 'CUBICACIONES' ? '📐 Cubicaciones' : t === 'REGISTROS_FOTOS' ? '📷 Registros fotográficos' : t

  return (
    <>
    <VisorFotos />
    {avisoOcRev && avisoOcRev.length > 0 && (<div style={{ position: 'fixed', right: 18, bottom: avisoOtAuto && avisoOtAuto.length ? 110 : 18, zIndex: 1200, background: '#1F2937', color: '#fff', borderRadius: 12, padding: '12px 14px', boxShadow: '0 10px 30px rgba(0,0,0,.3)', maxWidth: 380, fontSize: 13 }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>OC del cliente actualizadas desde el correo</div>
      {avisoOcRev.slice(0, 5).map((a, i) => <div key={i} style={{ opacity: .9 }}>{a.ot} · OC {a.oc}: neto {Number(a.antes || 0).toLocaleString('es-CL')} → {Number(a.ahora || 0).toLocaleString('es-CL')}</div>)}
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><button type="button" onClick={() => setAvisoOcRev(null)} style={{ background: 'transparent', color: '#fff', border: '1px solid rgba(255,255,255,.4)', borderRadius: 8, padding: '5px 10px', cursor: 'pointer', fontSize: 12 }}>Cerrar</button></div>
    </div>)}
    {avisoOtAuto && avisoOtAuto.length > 0 && (
      <div role="status" style={{ position: 'fixed', right: 18, bottom: 18, zIndex: 95, background: '#1C1E21', color: '#fff', borderRadius: 12, padding: '12px 16px', boxShadow: '0 12px 32px rgba(0,0,0,.28)', maxWidth: 360, fontSize: 13 }}>
        <div style={{ fontWeight: 700, marginBottom: 4 }}>{avisoOtAuto.length === 1 ? 'Se creó 1 OT desde una orden de compra del correo' : 'Se crearon ' + avisoOtAuto.length + ' OT desde órdenes de compra del correo'}</div>
        <div style={{ color: '#D7DBE0', lineHeight: 1.5 }}>{avisoOtAuto.slice(0, 4).join(' · ')}{avisoOtAuto.length > 4 ? ' · …' : ''}</div>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button type="button" onClick={() => { setAvisoOtAuto(null); setAreaSel('GESTION_OT'); try { window.dispatchEvent(new CustomEvent('serein-ir-ot-revisar')) } catch (e) {} }} style={{ background: '#F77716', color: '#fff', border: 'none', borderRadius: 8, padding: '6px 12px', fontWeight: 700, cursor: 'pointer' }}>Revisar en Órdenes de trabajo</button>
          <button type="button" onClick={() => setAvisoOtAuto(null)} style={{ background: 'transparent', color: '#D7DBE0', border: '1px solid #4A4F57', borderRadius: 8, padding: '6px 10px', cursor: 'pointer' }}>Cerrar</button>
        </div>
      </div>
    )}
    <div style={{ display: 'flex', minHeight: 'var(--alto-pantalla)', background: THEME.bg, fontFamily: THEME.font }}>
      <GlobalStyles />
      {versionNueva && (
        <div role="status" style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14, flexWrap: 'wrap', padding: '9px 16px', background: '#101315', color: '#fff', fontSize: 13.5, boxShadow: '0 2px 10px rgba(0,0,0,.25)' }}>
          <span>Hay una versión nueva del ERP. Termina lo que estás escribiendo y actualiza: una pestaña con la versión anterior puede pisar lo que otros guardan.</span>
          <button type="button" onClick={() => { try { clearTimeout(window.__sereinPushT) } catch (e) {} pushState().finally(() => window.location.reload()) }} style={{ background: '#F77716', color: '#fff', border: 0, borderRadius: 6, padding: '6px 14px', fontWeight: 700, cursor: 'pointer', fontSize: 13 }}>Actualizar ahora</button>
        </div>
      )}
      <Sidebar tabs={tabs} areaSel={areaSel} setAreaSel={setAreaSel} nombreTab={nombreTab} perfil={perfil} email={email} onLogout={onLogout} colapsado={sidebarColapsado} setColapsado={setSidebarColapsado} onReset={borrarDatosLocales} movilAbierto={menuMovil} setMovilAbierto={setMenuMovil} />

      <main style={{ flex: 1, minWidth: 0, height: 'var(--alto-pantalla)', overflowY: 'auto', backgroundImage: 'radial-gradient(820px 300px at 88% -90px, rgba(247,119,22,.075), transparent 70%)', backgroundRepeat: 'no-repeat' }}>
      <div style={{ padding: esMovil ? '14px 12px' : '26px 30px', maxWidth: 1280, margin: '0 auto' }}>
              <PageHeader titulo={nombreTab(areaSel)} perfil={perfil} email={email} onMenu={() => setMenuMovil(true)} />
        {esGerencia && !['ORGANIGRAMA', 'CRM', 'ASESOR', 'USUARIOS'].includes(areaSel) && <PanelAlarmas ocs={pp.ocs || []} facturas={facturas} onIr={setAreaSel} />}
        {!['ORGANIGRAMA', 'CRM', 'ASESOR', 'USUARIOS', 'AVANCE', 'CUBICACIONES', 'REGISTROS_FOTOS'].includes(areaSel) && <PendientesLimpieza ots={ots} ocs={pp.ocs || []} facturas={facturas} clientes={(contactos && contactos.clientes) || []} cotizaciones={cotizaciones} puedeVer={d => esGerencia || puedeVer(d) || (d === 'Santa Rosa' && (puedeVer('Istria') || puedeVer('Proyectos')))} onIr={setAreaSel} />}
        {esModuloOrganigrama ? (<Suspense fallback={<CargandoModulo />}><OrganigramaModule esGerencia={esGerencia} /></Suspense>) : esModuloCRM ? (<Suspense fallback={<CargandoModulo />}><CRMModule /></Suspense>) : esModuloAsesor && puedeVer('ASESOR') ? (<Suspense fallback={<CargandoModulo />}><AsesorModule fin={fin} pp={pp} proyectos={proyectos} ots={ots} params={params} onIr={setAreaSel} /></Suspense>) : esModuloLibroCompras && puedeVer('LIBRO_COMPRAS') ? (<Suspense fallback={<CargandoModulo />}><LibroComprasModule esGerencia={esGerencia} ots={ots} factoringList={params.factoring || []} proyectos={proyectos} setProyectos={setProyectos} pp={pp} setPp={setPp} /></Suspense>) : esModuloLibroVentas && puedeVer('LIBRO_VENTAS') ? (<Suspense fallback={<CargandoModulo />}><LibroVentasModule ots={ots} proyectos={proyectos} facturas={facturas} setFacturas={setFacturas} params={params} onIr={setAreaSel} /></Suspense>) : esModuloProyectos && puedeVer('GESTION_PROYECTOS') ? (() => {
          // proyectosIdsPermitidos filtra por p.ot (el N de OT/cotizacion del
          // proyecto). setProyectosSeguro fusiona el resultado del modulo
          // (que solo conoce su subconjunto filtrado) de vuelta sobre la
          // lista completa, tocando solo los proyectos permitidos — para no
          // pisar/borrar el resto cuando este perfil restringido guarda algo
          // (mismo riesgo que "reescribir el array completo" que ya se
          // corrigio en otros modulos este mes).
          const proyectosVisibles = proyectosIdsPermitidos ? proyectos.filter(p => proyectosIdsPermitidos.includes(String(p.ot))) : proyectos
          const setProyectosSeguro = actualizado => {
            if (!proyectosIdsPermitidos) { setProyectos(actualizado); return }
            const noVisibles = proyectos.filter(p => !proyectosIdsPermitidos.includes(String(p.ot)))
            setProyectos([...noVisibles, ...actualizado])
          }
          return (
            <>
            {!sinValores.includes('RESUMEN_FINANCIERO_PROYECTOS') && resumenFinancieroArea('Proyectos')}
            <ProyectosModule proyectos={proyectosVisibles} setProyectos={setProyectosSeguro} params={params} facturas={facturas} setFacturas={setFacturas} comisionPct={comisiones['Proyectos'] ?? 2} setComisionPct={v => setComisiones(c => ({ ...c, Proyectos: v }))} ppmPct={ppmPct} setPpmPct={setPpmPct} clientesSugeridos={nombresClientes(contactos)} contactos={contactos} setContactos={setContactos} ocultarResumenFinanciero={sinValores.includes('RESUMEN_FINANCIERO_PROYECTOS')} />
            </>
          )
        })() : esModuloOT ? (
          <OTModule areasPermitidas={areasOTUsuario} ots={ots} setOts={setOts} proyectos={proyectos} setProyectos={setProyectos} usuarioEmail={email} verValores={verValoresOT} clientes={contactos.clientes || []} ordenesCompra={pp.ocs || []} mo={mo} instrumentos={params.instrumentos} pp={pp} setPp={setPp} comprasOp={comprasOp} />
        ) : esModuloComprasOp && puedeVer('COMPRAS_OP') ? (
          <ComprasOperativasModule
            esGerencia={esGerencia}
            planta={esSupervisor ? areasUsuario[0] : null}
            usuario={perfil.nombre || email}
            ots={otsVigentes}
            proyectos={proyectos}
            mo={mo}
            comprasOp={comprasOp}
            setComprasOp={setComprasOp}
            config={configCompras}
            setConfig={setConfigCompras}
            proveedores={listaProveedores(pp)}
          />
        ) : esModuloProd ? (
          <ProduccionModule
            esGerencia={esGerencia}
            plantaFija={esSupervisor ? areasUsuario[0] : null}
            plantasVisibles={esGerencia ? ['Santa Rosa', 'Istria'] : areasUsuario.filter(a => a === 'Santa Rosa' || a === 'Istria')}
            ots={otsVigentes}
            avances={avances}
            setAvances={setAvances}
            usuario={email}
            mo={mo}
          />
        ) : esModuloCot ? (
          <CotizacionesModule cotizaciones={cotizaciones} setCotizaciones={setCotizaciones} ots={ots} setOts={setOts} pp={pp} setPp={setPp} clientes={contactos.clientes || []} desdeWsp={cotWsp} onWspConsumido={() => setCotWsp(null)} onAddCliente={cli => {
            // Blindaje: si alguna vez llega un string suelto en vez de un
            // objeto {nombre,...} (como pasó hoy — tumbó toda la app con
            // un error de React al desarmar el string letra por letra con
            // "...cli"), se normaliza acá en vez de corromper el cliente.
            const datos = (cli && typeof cli === 'object') ? cli : { nombre: String(cli || '') }
            const nuevoCli = { id: 'cf' + Date.now(), estado: 'Activo', giro: '', direccion: '', comuna: '', vendedor: '', ...datos }
            setContactos(prev => ({ ...prev, clientes: [nuevoCli, ...(prev.clientes || [])] }))
            setClientes(prev => [nuevoCli, ...(prev || [])])
          }} onUpdateCliente={d => {
            // Correo y WhatsApp que se escribieron en una cotización con seguimiento quedan en la ficha del
            // cliente (y si el cliente no existía, se crea), para no volver a escribirlos la próxima vez.
            const n = x => String(x || '').trim().toLowerCase().replace(/\s+/g, ' ')
            if (!d || !n(d.nombre)) return
            const cambios = {}
            if (d.correo) cambios.correo = String(d.correo).trim()
            if (d.telefono) cambios.telefono = String(d.telefono).trim()
            if (d.contacto) cambios.contacto = String(d.contacto).trim()
            if (!Object.keys(cambios).length) return
            setContactos(prev => {
              const lista = prev.clientes || []
              const i = lista.findIndex(c => n(c.nombre) === n(d.nombre))
              if (i < 0) return { ...prev, clientes: [{ id: 'cf' + Date.now(), estado: 'Activo', giro: '', direccion: '', comuna: '', vendedor: '', nombre: String(d.nombre).trim(), rut: d.rut || '', ...cambios }, ...lista] }
              const c = lista[i]
              if (Object.keys(cambios).every(k => (c[k] || '') === cambios[k])) return prev
              return { ...prev, clientes: lista.map((x, j) => j === i ? { ...x, ...cambios } : x) }
            })
          }} />
        ) : esModuloFin && puedeVer('FINANZAS') ? (
          <FinanzasModule otsDisponibles={otsVigentes.map(o => o.numero)} fin={fin} setFin={setFin} proyectos={proyectos} params={params} setParams={setParams} tabInicial={tabFinanzasInicial} />
        ) : esModuloCalendarioPagos && puedeVer('CALENDARIO_PAGOS') ? (
          <PorPagar fin={fin} setFin={setFin} proyectos={proyectos} setProyectos={setProyectos} params={params} setParams={setParams} contactos={contactos} setContactos={setContactos} otsDisponibles={otsVigentes.map(o => o.numero)} irA={tabId => { setTabFinanzasInicial(tabId); setAreaSel('FINANZAS') }} />
        ) : esModuloPagos && puedeVer('PAGOS') ? (
          <ProveedoresPagosModule pp={pp} setPp={setPp} gastos={fin.gastos || []} />
        ) : esModuloOC && puedeVer('ORDENES_COMPRA') ? (
          <OrdenesCompraModule pp={pp} setPp={setPp} ots={otsVigentes} />
        ) : areaSel === 'AVANCE' && (puedeVer('AVANCE') || perfil.avance_admin) ? (
          <Suspense fallback={<CargandoModulo />}><AvanceModule ots={otsVigentes} email={email} /></Suspense>
        ) : esModuloTraza && puedeVer('TRAZABILIDAD') ? (
          <Suspense fallback={<CargandoModulo />}><TrazabilidadModule cotizaciones={cotizaciones} ots={ots} setOts={setOts} ordenesCompra={pp.ocs || []} /></Suspense>
        ) : esModuloCartolas && puedeVer('CARTOLAS_BANCARIAS') ? (
          <Suspense fallback={<CargandoModulo />}><CartolasBancariasModule esGerencia={esGerencia} pp={pp} proyectos={proyectos} setProyectos={setProyectos} usuarioEmail={email} /></Suspense>
        ) : areaSel === 'CUBICACIONES' && (puedeVer('CUBICACIONES') || tabs.includes('CUBICACIONES')) ? (
          <Suspense fallback={<CargandoModulo />}><CubicacionesModule key={cubicar ? cubicar.t : 'c'} ots={otsVigentes} email={email} otInicial={cubicar && !cubicar.id ? cubicar.ot : null} abrirId={cubicar ? cubicar.id : null} /></Suspense>
        ) : areaSel === 'REGISTROS_FOTOS' && (puedeVer('REGISTROS_FOTOS') || puedeVer('CUBICACIONES') || tabs.includes('REGISTROS_FOTOS')) ? (
          <Suspense fallback={<CargandoModulo />}><RegistrosFotograficosModule ots={otsVigentes} email={email} /></Suspense>
        ) : (areaSel === 'INVENTARIO') ? (
          <Suspense fallback={<CargandoModulo />}><InventarioModule inventario={inventario} setInventario={setInventario} movimientos={invMov} setMovimientos={setInvMov} usuario={email} /></Suspense>
        ) : areaSel === 'USUARIOS' && gestionaUsuarios ? (
          <Suspense fallback={<CargandoModulo />}><UsuariosModule email={email} /></Suspense>
        ) : esModuloParams && puedeVer('PARAMETROS') ? (
          <ParametrosModule params={params} setParams={setParams} />
        ) : esModuloCorreos && puedeVer('CORREOS') ? (
          <Suspense fallback={<CargandoModulo />}><CorreosModule esGerencia={esGerencia} ots={ots} proyectos={proyectos} facturas={facturas} /></Suspense>
        ) : esModuloRevision && puedeVer('REVISION_CONTABLE') ? (
          <Suspense fallback={<CargandoModulo />}><RevisionContableModule facturas={facturas} /></Suspense>
        ) : esModuloCredito && puedeVer('CREDITO') ? (
          <Suspense fallback={<CargandoModulo />}><CreditoModule esGerencia={esGerencia} /></Suspense>
        ) : esModuloClientes ? (
          <ClientesModule clientes={clientes} setClientes={setClientes} proyectos={proyectos} ots={otsVigentes} />
        ) : esModuloContactos ? (
          <ContactosModule contactos={contactos} setContactos={setContactos} />
        ) : esModuloMO ? (
          <ManoObraModule
            esGerencia={esGerencia && !sinValores.includes('ASISTENCIA')}
            editaRegistros={editaAsistenciaSinValores}
            veFichas={veFichasCyE}
            soloFichas={veFichasCyE && !esGerencia && !puedeVer('ASISTENCIA')}
            otsDisponibles={otsVigentes.map(o => o.numero)}
            usuario={email}
            mo={mo} setMo={setMo}
            areas={esSupervisor || !esGerencia ? areasUsuario : ['Santa Rosa', 'Istria', 'Proyectos']}
          />
        ) : (
        <>
        {esGerencia && areaSel === 'TODAS' && <ConsolidadoIntro />}
        {!(areaSel === 'Santa Rosa' || areaSel === 'Istria') && (
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
          <Kpi label="Venta Neta" valor={clp(kVenta)} sub={`Bruto ${clp(_lvR.length ? kVentaLibroBruto : kVentaBruto)} · ${_lvR.length ? kNFactLibro : kNFact} facturas`} color={C.azul} icon={TrendingUp} />
          <Kpi label="Cobrado" valor={clp(kCobrado)} sub={`Bruto ${clp(kCobradoBruto)} · ${((kCobrado / ((kCobrado + kPend) || 1)) * 100).toFixed(0)}% cartera`} color={C.verde} icon={Wallet} />
          <Kpi label="Por Cobrar" valor={clp(kPend)} sub={`Bruto ${clp(kPendBruto)} · pendiente`} color={C.rojo} icon={AlertTriangle} />
          <Kpi label="Pérdida Factoring" valor={clp(kPerd)} sub={kVenta > 0 ? `${((kPerd / kVenta) * 100).toFixed(2)}% s/ venta` : '—'} color={C.ambar} icon={Landmark} />
          {esGerencia && <Kpi label="Carga financiera" valor={clp(calcularResumenFin(fin, new Date().toISOString().slice(0, 7)).deudaVigente)} sub="deuda total propia" color="#101315" icon={Landmark} />}
            {esTODAS && <Kpi label="% Factorizado" valor={`${pctFactorizado.toFixed(1)}%`} sub={`${clp(netoFactTotal)} de ${clp(netoTotalFact)}`} color={C.teal} icon={Landmark} />}
        </div>
        )}

        {esGerencia && areaSel === 'TODAS' && (<ConsolidadoModule cc={{ caja, cxcTotal, cxpTotal, otEnCursoTotal, posicionFin, totalPagar, pagar7, totalEntrar, saldoProy, netoFactTotal, netoTotalFact, pctFactorizado, kVenta, kCobrado, kPend, kPerd }} costosArea={costosArea} facturas={facturas} ots={ots} proyectos={proyectos} cotizaciones={cotizaciones} clientes={clientes} params={params} fin={fin} pp={pp} ppmPct={ppmPct} onIr={setAreaSel} />)}
        {/* La version en vivo de este bloque (caja, cxc, cxp, saldo proyectado,
            posicion financiera) ya la muestra ConsolidadoModule arriba, con
            los mismos datos. Este bloque quedaba deshabilitado con
            "{false && ...}" — nunca se renderizaba — y las funciones que
            usaba (ResumenFinancieroCard, CardModulo, ResumenModulos) no
            tenian ninguna otra referencia en el archivo. Se elimina como
            limpieza; "OT en curso (por facturar)" es lo unico que no tenia
            equivalente en vivo en ningun lado — se agrego a las tarjetas del
            resumen ejecutivo de ConsolidadoModule. */}

        {(areaSel === 'Santa Rosa' || areaSel === 'Istria') && resumenFinancieroArea(areaSel)}

        {(areaSel === 'Santa Rosa' || areaSel === 'Istria') && (() => {
          const r = resumenOTArea(ots, areaSel, { ordenesCompra: pp.ocs || [], mo, comprasOp })
          return (
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 13, textTransform: 'uppercase', color: '#9AA3AD', marginBottom: 8 }}>Órdenes de Trabajo — cartera y utilidad<span style={{ display: 'block', fontFamily: SEREIN.fontBody, fontWeight: 400, textTransform: 'none', fontSize: 12, color: '#9AA3AD', marginTop: 2, letterSpacing: 0 }}>Trabajos de planta: cuántos están activos, cuánto valen y la utilidad estimada.</span></div>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                <Kpi label="OT activas" valor={r.otActivas} color={C.azul} icon={TrendingUp} />
                <Kpi label="Venta en proceso" valor={clp(r.ventaEnProceso)} color={C.ambar} icon={Wallet} />
                <Kpi label="Cerradas por facturar" valor={clp(r.cerradasPorFacturarMonto)} color={C.ambar} icon={AlertTriangle} />
                <Kpi label="Facturado por percibir" valor={clp(r.facturadoPorPercibirMonto)} color={C.verde} icon={Wallet} />
                <Kpi label="Utilidad estimada" valor={clp(r.utilidadTotal)} sub={`${r.margenProm.toFixed(0)}% margen`} color={r.margenProm >= 15 ? C.verde : C.rojo} icon={TrendingUp} />
              </div>
            </div>
          )
        })()}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16, marginBottom: 16 }}>
          <div style={{ gridColumn: 'span 1' }}>
            {(areaSel === 'Santa Rosa' || areaSel === 'Istria') ? (
              <GraficoVentaConEquilibrio af={analisisFinancieroDe(areaSel)} area={areaSel} color={AREA_COLOR[areaSel]} clp={clp} />
            ) : (
            <Panel title={`Venta neta por mes · ${areaSel === 'TODAS' ? 'consolidado' : areaSel}`}>
              <ResponsiveContainer width="100%" height={240}>
                <LineChart data={mesesVista} margin={{ left: 4, right: 8 }}>
                  <CartesianGrid stroke="#DFE4EA" vertical={false} />
                  <XAxis dataKey="mes" tick={{ fontSize: 12, fill: '#9AA3AD' }} />
                  <YAxis tickFormatter={v => `${Math.round(v / 1e6)}M`} tick={{ fontSize: 11, fill: '#9AA3AD' }} />
                  <Tooltip formatter={v => clp(v)} />
                  <Line type="monotone" dataKey="total" name="Venta neta" stroke={areaSel === 'TODAS' ? C.azul : AREA_COLOR[areaSel]} strokeWidth={3} dot={{ r: 4 }} />
                </LineChart>
              </ResponsiveContainer>
            </Panel>
            )}
          </div>

          <Panel title="Estado facturas" ayuda="Cuántas facturas hay en cada estado de pago.">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 4 }}>
              {estados.map(([est, n]) => {
                const col = est === 'Pagado' ? C.verde : est === 'Pendiente' ? C.rojo : est === 'Factoring' ? C.ambar : '#9AA3AD'
                return (
                  <div key={est}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
                      <span>{est}</span><span style={{ fontWeight: 600, color: col }}>{n}</span>
                    </div>
                    <div style={{ height: 8, background: '#DFE4EA' }}>
                      <div style={{ width: `${(n / totalEst) * 100}%`, height: '100%', background: col }} />
                    </div>
                  </div>
                )
              })}
              <div style={{ borderTop: '1px solid #DFE4EA', paddingTop: 10, marginTop: 4, fontSize: 13, color: '#9AA3AD' }}>
                Rentabilidad estimada: <b style={{ color: C.carbon }}>{rentab.toFixed(1)}%</b>
              </div>
            </div>
          </Panel>
        </div>

        {esGerencia && areaSel === 'TODAS' && (
          <div style={{ marginBottom: 16 }}>
            <Panel title="Venta por área (facturas)">
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={ventaAreaLive} margin={{ left: 4 }}>
                  <CartesianGrid stroke="#DFE4EA" vertical={false} />
                  <XAxis dataKey="area" tick={{ fontSize: 11, fill: '#9AA3AD' }} />
                  <YAxis tickFormatter={v => `${Math.round(v / 1e6)}M`} tick={{ fontSize: 11, fill: '#9AA3AD' }} />
                  <Tooltip formatter={v => clp(v)} />
                  <Bar dataKey="venta" name="Venta neta">
                    {ventaAreaLive.map(d => <Cell key={d.area} fill={AREA_COLOR[d.area]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </Panel>
          </div>
        )}

        {areaSel !== 'TODAS' && (
          <>
            {/* Riesgo de cobro primero, contexto de clientes después — lectura
                más propia de finanzas (Fase K del plan). */}
            <div style={{ marginBottom: 16 }}>
              {(areaSel === 'Santa Rosa' || areaSel === 'Istria' || areaSel === 'Proyectos') ? (
                <CobranzaAtrasadaModule area={areaSel} facturas={facturas} setFacturas={setFacturas} usuarioEmail={email} />
              ) : (
              // TODAS: se arma con las facturas reales de las tres áreas (antes mostraba una lista de ejemplo de data.js; auditoría F-6)
              <Panel title="Cobranza atrasada" right={<span style={{ fontSize: 12, color: C.rojo }}>{atrasadasReales.length} facturas</span>}>
                {atrasadasReales.length === 0 ? (
                  <div style={{ color: C.verde, fontSize: 14, padding: '10px 0' }}>✓ Sin facturas atrasadas en esta área.</div>
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid #E4E8ED' }}>
                          <th style={{ textAlign: 'left', padding: '6px 8px', fontSize: 11, color: '#9AA3AD', textTransform: 'uppercase' }}>Cliente</th>
                          <th style={{ textAlign: 'right', padding: '6px 8px', fontSize: 11, color: '#9AA3AD', textTransform: 'uppercase' }}>Pendiente</th>
                          <th style={{ textAlign: 'right', padding: '6px 8px', fontSize: 11, color: '#9AA3AD', textTransform: 'uppercase' }}>Días</th>
                        </tr>
                      </thead>
                      <tbody>
                        {atrasadasReales.map((r, i) => (
                          <tr key={i} style={{ borderBottom: '1px solid #DFE4EA' }}>
                            <td style={{ padding: 8 }}>{r.cliente}</td>
                            <td style={{ padding: 8, textAlign: 'right' }}>{clp(r.pendiente)}</td>
                            <td style={{ padding: 8, textAlign: 'right' }}>
                              <span style={{ background: r.dias > 30 ? '#FCEBEA' : '#FDECDD', color: r.dias > 30 ? C.rojo : C.ambar, padding: '2px 8px', fontWeight: 600 }}>{r.dias}d</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>
              )}
            </div>

            <div style={{ marginBottom: 16 }}>
              <Panel title="Principales clientes">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {topClientesLive.length === 0 && <div style={{ fontSize: 12.5, color: '#9AA3AD' }}>Sin facturas registradas en esta área todavía.</div>}
                  {topClientesLive.map((c, i) => {
                    const max = topClientesLive[0].venta || 1
                    return (
                      <div key={i}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 3 }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '62%' }}>{c.cliente}</span>
                          <span style={{ color: '#9AA3AD' }}>{clpM(c.venta)}</span>
                        </div>
                        <div style={{ height: 6, background: '#DFE4EA' }}>
                          <div style={{ width: `${(c.venta / max) * 100}%`, height: '100%', background: AREA_COLOR[areaSel] }} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </Panel>
            </div>
          </>
        )}
        {(areaSel === 'Santa Rosa' || areaSel === 'Istria') && (
          <FacturasModule area={areaSel} proyectos={proyectos} ots={otsVigentes} facturas={facturas} setFacturas={setFacturas} params={params} comisionPct={comisiones[areaSel] ?? 0} setComisionPct={v => setComisiones(c => ({ ...c, [areaSel]: v }))} ppmPct={ppmPct} setPpmPct={setPpmPct} clientesSugeridos={nombresClientes(contactos)} clientes={(contactos && contactos.clientes) || []} contactos={contactos} setContactos={setContactos} />
        )}
        </>
        )}

        <div style={{ textAlign: 'center', color: '#9AA3AD', fontSize: 11, marginTop: 20 }}>
          SEREIN SpA · Datos: VENTAS_SEREIN_SPA_2026
        </div>
      </div>
      </main>
            {SEREIN_AI_ACTIVO && (
        <Suspense fallback={<CargandoModulo />}><SereinChatWidget perfil={perfil} email={email} areaSel={areaSel} onNavegar={setAreaSel} datos={{ ots, proyectos, facturas, cotizaciones, avances, params, pp }} /></Suspense>
      )}
    </div>
    </>
  )
}
