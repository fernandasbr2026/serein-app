// Usuarios y permisos (Sistema). Solo lo ve administracion@sereinspa.com (o
// quien tenga USUARIOS en su lista de módulos). Lista a la izquierda, ficha a
// la derecha (maqueta 1 elegida por Gerencia el 2026-11-30).
//
// Todo lo que toca cuentas pasa por la función de servidor
// `gestionar-usuarios` (crear, guardar perfil, restablecer clave, desactivar,
// reactivar, eliminar): la llave maestra de Supabase nunca llega al navegador.
//
// Modelo de permisos (el mismo que ya aplica Dashboard.jsx, no se inventa otro):
//  - tipo 'gerencia'  → perfil.modulos = null y las 3 áreas: ve todo.
//  - tipo 'jefe' / 'supervisor' → perfil.modulos es la lista blanca de módulos.
//  - perfil.sin_valores: módulos que se usan sin ver pesos (GESTION_OT,
//    RESUMEN_FINANCIERO_PROYECTOS → Proyectos, ASISTENCIA). Solo esos tres
//    tienen el interruptor «Completo / Sin valores»; el resto no distingue.
//  - externos (subcontrato, taller_externo, cliente) no entran al panel.
import React, { useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase.js'
import { SEREIN as S } from './theme-serein.js'
import { Panel, Btn, Pill } from './ui.jsx'
import { Search, UserPlus, KeyRound, Ban, Trash2, Copy, Check, RotateCw, Undo2, Save } from 'lucide-react'

export const AREAS = ['Santa Rosa', 'Istria', 'Proyectos']
// Secciones y módulos del menú, con el mismo código que usa Dashboard.jsx.
// sv = clave de perfil.sin_valores que gobierna ese módulo (si la hay).
export const SECCIONES = [
  { nombre: 'General', mods: [['TODAS', 'Consolidado'], ['ORGANIGRAMA', 'Organigrama'], ['CRM', 'CRM'], ['ASESOR', 'Asesor IA'], ['Santa Rosa', 'Santa Rosa (planta)'], ['Istria', 'Istria (planta)']] },
  { nombre: 'Proyectos', mods: [['GESTION_PROYECTOS', 'Proyectos', 'RESUMEN_FINANCIERO_PROYECTOS']] },
  { nombre: 'Finanzas', mods: [['CALENDARIO_PAGOS', 'Calendario de pagos'], ['FINANZAS', 'Finanzas'], ['ORDENES_COMPRA', 'Órdenes de Compra'], ['PAGOS', 'Proveedores y Pagos'], ['LIBRO_COMPRAS', 'Libro de Compras'], ['LIBRO_VENTAS', 'Libro de Ventas'], ['REVISION_CONTABLE', 'Revisión contable'], ['CARTOLAS_BANCARIAS', 'Cartolas Bancarias']] },
  { nombre: 'Comercial', mods: [['TRAZABILIDAD', 'Trazabilidad y Alertas'], ['CORREOS', 'Correos: OC y cotizaciones'], ['COTIZADOR', 'Cotizaciones'], ['CLIENTES', 'Resumen ventas por cliente'], ['CREDITO', 'Crédito de clientes'], ['CONTACTOS', 'Clientes y Proveedores'], ['COMPRAS_OP', 'Compras Operativas']] },
  { nombre: 'Operaciones', mods: [['PRODUCCION', 'Producción'], ['GESTION_OT', 'Órdenes de Trabajo', 'GESTION_OT'], ['CUBICACIONES', 'Cubicaciones'], ['REGISTROS_FOTOS', 'Registros fotográficos'], ['ASISTENCIA', 'Asistencia', 'ASISTENCIA'], ['FICHAS_INGRESO', 'Fichas de ingreso (CyE)'], ['INVENTARIO', 'Inventario']] },
  { nombre: 'Sistema', mods: [['AVANCE', 'Avance de obra'], ['PARAMETROS', 'Parámetros'], ['USUARIOS', 'Usuarios y permisos']] },
]
const TODOS_LOS_MODULOS = SECCIONES.flatMap(s => s.mods.map(m => m[0]))
export const TIPOS = [
  ['gerencia', 'Gerencia (ve todo)'], ['jefe', 'Jefe / administrativo (elige módulos)'], ['supervisor', 'Supervisor de planta'],
  ['subcontrato', 'Subcontratista (solo su portal)'], ['taller_externo', 'Taller externo (solo su portal)'], ['cliente', 'Cliente de obra (solo su obra)'],
]
const EXTERNOS = ['subcontrato', 'taller_externo', 'cliente']
// Plantillas: una base razonable que después se ajusta módulo por módulo.
export const PLANTILLAS = [
  { nombre: 'Gerencia completa', tipo: 'gerencia', areas: AREAS, modulos: null, sin_valores: [] },
  { nombre: 'Jefe comercial', tipo: 'jefe', areas: AREAS, modulos: ['CRM', 'ASESOR', 'Santa Rosa', 'Istria', 'GESTION_PROYECTOS', 'ORDENES_COMPRA', 'LIBRO_COMPRAS', 'LIBRO_VENTAS', 'TRAZABILIDAD', 'CORREOS', 'COTIZADOR', 'CLIENTES', 'CREDITO', 'CONTACTOS', 'COMPRAS_OP', 'PRODUCCION', 'GESTION_OT', 'ASISTENCIA', 'INVENTARIO'], sin_valores: ['ASISTENCIA'] },
  { nombre: 'Jefe de facturación', tipo: 'jefe', areas: AREAS, modulos: ['Santa Rosa', 'Istria', 'GESTION_PROYECTOS', 'CALENDARIO_PAGOS', 'PAGOS', 'ORDENES_COMPRA', 'LIBRO_COMPRAS', 'LIBRO_VENTAS', 'REVISION_CONTABLE', 'CARTOLAS_BANCARIAS', 'COTIZADOR', 'CLIENTES', 'CONTACTOS', 'GESTION_OT', 'INVENTARIO'], sin_valores: [] },
  { nombre: 'Supervisor de planta', tipo: 'supervisor', areas: ['Santa Rosa'], modulos: ['GESTION_OT', 'PRODUCCION', 'COMPRAS_OP', 'LIBRO_COMPRAS', 'ASISTENCIA', 'INVENTARIO'], sin_valores: ['GESTION_OT', 'ASISTENCIA'] },
]

export async function llamarUsuarios(body) {
  const { data, error } = await supabase.functions.invoke('gestionar-usuarios', { body })
  if (error) throw new Error(error.message || 'No pude conectar con el servidor.')
  if (!data || data.ok === false) throw new Error((data && data.error) || 'Error desconocido.')
  return data
}

// Cómo se muestra el tipo de una cuenta ya existente (los perfiles antiguos
// no traen tipo: se deduce con la misma regla de Dashboard.jsx).
export function tipoEfectivo(p) {
  if (!p) return 'sin_perfil'
  if (p.tipo && TIPOS.some(t => t[0] === p.tipo)) return p.tipo
  const areas = Array.isArray(p.areas) ? p.areas : []
  if (!Array.isArray(p.modulos) && areas.length > 1) return 'gerencia'
  return 'jefe'
}
const ETIQUETA_TIPO = { gerencia: 'Gerencia', jefe: 'Jefe', supervisor: 'Supervisor', subcontrato: 'Subcontratista', taller_externo: 'Taller externo', cliente: 'Cliente obra', sin_perfil: 'Sin perfil' }
const TONO_TIPO = { gerencia: 'naranja', jefe: 'azul', supervisor: 'verde', subcontrato: 'gris', taller_externo: 'gris', cliente: 'gris', sin_perfil: 'rojo' }

function hace(iso) {
  if (!iso) return 'nunca'
  const d = (Date.now() - new Date(iso).getTime()) / 36e5
  if (d < 1) return 'hace minutos'
  if (d < 24) return 'hace ' + Math.round(d) + ' h'
  const dias = Math.round(d / 24)
  if (dias === 1) return 'ayer'
  if (dias < 60) return 'hace ' + dias + ' días'
  return new Date(iso).toLocaleDateString('es-CL')
}
const iniciales = s => (String(s || '?').trim().split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(p => p[0]).join('') || '?').toUpperCase()

// Perfil "en edición": siempre con las claves completas para que el formulario
// no tenga que preguntar por undefined.
function normalizar(p, email) {
  const tipo = tipoEfectivo(p)
  return {
    nombre: (p && p.nombre) || (email ? email.split('@')[0] : ''),
    rol: (p && p.rol) || '',
    tipo: tipo === 'sin_perfil' ? 'jefe' : tipo,
    areas: (p && Array.isArray(p.areas)) ? [...p.areas] : [],
    modulos: (p && Array.isArray(p.modulos)) ? [...p.modulos] : (tipo === 'gerencia' ? null : []),
    sin_valores: (p && Array.isArray(p.sin_valores)) ? [...p.sin_valores] : [],
    ocultar_inventario: !!(p && p.ocultar_inventario),
  }
}
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b)

const inputSt = { font: '13px ' + S.fontBody, border: '1px solid ' + S.line, borderRadius: S.radiusSm, padding: '8px 10px', color: S.text, background: '#fff', width: '100%', boxSizing: 'border-box' }
const labelSt = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '.06em', color: S.textFaint, fontWeight: 700 }
const Campo = ({ label, children }) => <label style={labelSt}>{label}{children}</label>

function CajaClave({ clave, onCerrar }) {
  const [copiado, setCopiado] = useState(false)
  const copiar = async () => { try { await navigator.clipboard.writeText(clave); setCopiado(true); setTimeout(() => setCopiado(false), 1800) } catch (e) { /* sin portapapeles */ } }
  return (
    <div style={{ background: '#FBF1DC', border: '1px solid #E9D3A4', borderRadius: 10, padding: 14, margin: '0 16px 14px', display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
      <div style={{ flex: 1, minWidth: 220 }}>
        <div style={{ fontWeight: 700, color: '#8A5A0B', fontSize: 13 }}>Clave inicial — se muestra una sola vez</div>
        <div style={{ fontSize: 12.5, color: '#8A5A0B', marginTop: 2 }}>Entrégasela a la persona. Al entrar, el sistema le pedirá cambiarla.</div>
      </div>
      <code style={{ fontSize: 20, fontWeight: 700, letterSpacing: 1, background: '#fff', border: '1px solid #E9D3A4', borderRadius: 8, padding: '8px 14px', color: S.ink }}>{clave}</code>
      <Btn variant="dark" icon={copiado ? Check : Copy} onClick={copiar}>{copiado ? 'Copiada' : 'Copiar'}</Btn>
      <button onClick={onCerrar} style={{ border: 'none', background: 'none', color: '#8A5A0B', cursor: 'pointer', fontSize: 12.5, textDecoration: 'underline' }}>Ya la anoté</button>
    </div>
  )
}

export default function UsuariosModule({ email }) {
  const [usuarios, setUsuarios] = useState(null)
  const [error, setError] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [selId, setSelId] = useState(null)        // id del usuario en la ficha, o 'nuevo'
  const [form, setForm] = useState(null)          // perfil en edición
  const [nuevoEmail, setNuevoEmail] = useState('')
  const [ocupado, setOcupado] = useState('')
  const [aviso, setAviso] = useState('')
  const [clave, setClave] = useState('')
  const [confirmar, setConfirmar] = useState(null) // { accion, texto }
  const yo = (email || '').toLowerCase()

  const cargar = async () => {
    try { const d = await llamarUsuarios({ accion: 'listar' }); setUsuarios(d.usuarios); setError('') } catch (e) { setError(e.message) }
  }
  useEffect(() => { cargar() }, [])

  const sel = useMemo(() => selId && selId !== 'nuevo' ? (usuarios || []).find(u => u.id === selId) : null, [selId, usuarios])
  // Sincroniza la ficha con lo que devuelve el servidor (también tras guardar);
  // el aviso y la clave inicial se limpian solo cuando se elige otra persona.
  useEffect(() => { if (sel) setForm(normalizar(sel.perfil, sel.email)) }, [sel && sel.id, sel && JSON.stringify(sel.perfil)])
  const elegir = id => { setSelId(id); setAviso(''); setClave('') }

  const lista = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return (usuarios || []).filter(u => !q || (u.perfil && u.perfil.nombre || '').toLowerCase().includes(q) || u.email.includes(q) || (u.perfil && u.perfil.rol || '').toLowerCase().includes(q))
  }, [usuarios, busqueda])

  const empezarNuevo = () => { setSelId('nuevo'); setNuevoEmail(''); setForm({ ...normalizar(null, ''), nombre: '', modulos: [] }); setAviso(''); setClave('') }
  const aplicarPlantilla = p => setForm(f => ({ ...f, tipo: p.tipo, areas: [...p.areas], modulos: p.modulos ? [...p.modulos] : null, sin_valores: [...p.sin_valores] }))
  const copiarDe = id => { const u = (usuarios || []).find(x => x.id === id); if (u) setForm(f => ({ ...normalizar(u.perfil, u.email), nombre: f.nombre, rol: f.rol })) }
  const cambiarTipo = tipo => setForm(f => {
    if (tipo === 'gerencia') return { ...f, tipo, areas: [...AREAS], modulos: null }
    if (EXTERNOS.includes(tipo)) return { ...f, tipo, modulos: [], sin_valores: [] }
    // FICHAS_INGRESO (datos personales y sueldos de contrato) no se regala por defecto: se marca a mano.
    return { ...f, tipo, modulos: Array.isArray(f.modulos) ? f.modulos : TODOS_LOS_MODULOS.filter(c => !['TODAS', 'USUARIOS', 'FICHAS_INGRESO'].includes(c)) }
  })
  const toggleMod = code => setForm(f => {
    const m = Array.isArray(f.modulos) ? f.modulos : []
    return { ...f, modulos: m.includes(code) ? m.filter(x => x !== code) : [...m, code] }
  })
  const setSinValores = (sv, sin) => setForm(f => ({ ...f, sin_valores: sin ? [...new Set([...f.sin_valores, sv])] : f.sin_valores.filter(x => x !== sv) }))
  const toggleArea = a => setForm(f => ({ ...f, areas: f.areas.includes(a) ? f.areas.filter(x => x !== a) : [...f.areas, a] }))

  const ejecutar = async (texto, fn) => {
    setOcupado(texto); setAviso(''); setError('')
    try { const r = await fn(); await cargar(); return r } catch (e) { setError(e.message) } finally { setOcupado('') }
  }
  const guardar = () => ejecutar('Guardando…', async () => {
    if (selId === 'nuevo') {
      const d = await llamarUsuarios({ accion: 'crear', email: nuevoEmail.trim(), perfil: form })
      await cargar(); setSelId(d.id); setClave(d.clave_inicial); setAviso('Cuenta creada.')
    } else {
      await llamarUsuarios({ accion: 'guardar', id: selId, perfil: form }); setAviso('Cambios guardados. Rigen cuando la persona vuelva a entrar.')
    }
  })
  const restablecer = () => ejecutar('Generando clave…', async () => { const d = await llamarUsuarios({ accion: 'restablecer_clave', id: selId }); setClave(d.clave_inicial); setAviso('Clave restablecida.') })
  const desactivar = () => ejecutar('Desactivando…', async () => { await llamarUsuarios({ accion: 'desactivar', id: selId }); setAviso('Cuenta desactivada: ya no puede entrar. Puedes reactivarla cuando quieras.') })
  const reactivar = () => ejecutar('Reactivando…', async () => { await llamarUsuarios({ accion: 'reactivar', id: selId }); setAviso('Cuenta reactivada.') })
  const eliminar = () => ejecutar('Eliminando…', async () => { await llamarUsuarios({ accion: 'eliminar', id: selId }); setSelId(null); setForm(null); setAviso('') })

  const pedirConfirmacion = (accion, texto) => setConfirmar({ accion, texto })

  const original = sel ? normalizar(sel.perfil, sel.email) : null
  const hayCambios = form && (selId === 'nuevo' || !igual(form, original))
  const esGerenciaForm = form && form.tipo === 'gerencia'
  const esExterno = form && EXTERNOS.includes(form.tipo)
  const soyYo = sel && sel.email === yo
  const esAdminFijo = sel && sel.email === 'administracion@sereinspa.com'
  const angosto = typeof window !== 'undefined' && window.innerWidth < 980

  return (
    <div style={{ fontFamily: S.fontBody, color: S.text }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <div style={{ fontSize: 13, color: S.textSoft, maxWidth: 640 }}>Quién entra al ERP y qué módulos ve cada uno. Los cambios rigen en el próximo inicio de sesión de esa persona.</div>
        <Btn icon={UserPlus} onClick={empezarNuevo}>Nuevo usuario</Btn>
      </div>
      {error && <div style={{ background: S.redSoft, color: S.red, padding: '9px 12px', borderRadius: 8, fontSize: 12.5, marginBottom: 12 }}>{error} <button onClick={cargar} style={{ marginLeft: 8, border: 'none', background: 'none', color: S.red, textDecoration: 'underline', cursor: 'pointer' }}>Reintentar</button></div>}

      <div style={{ display: 'grid', gridTemplateColumns: angosto ? '1fr' : '380px 1fr', gap: 18, alignItems: 'start' }}>
        {/* Lista */}
        <Panel>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', borderBottom: '1px solid ' + S.line }}>
            <span style={{ fontFamily: S.fontDisplay, fontSize: 12, letterSpacing: '.08em', textTransform: 'uppercase', fontWeight: 700 }}>{usuarios ? usuarios.length + ' usuarios' : 'Cargando…'}</span>
            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, border: '1px solid ' + S.line, borderRadius: 8, padding: '5px 8px', background: S.fog }}>
              <Search size={13} color={S.textFaint} /><input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="buscar…" style={{ border: 'none', background: 'none', outline: 'none', font: '12.5px ' + S.fontBody, width: 120 }} />
            </div>
          </div>
          {!usuarios && !error && <div style={{ padding: 20, color: S.textSoft, fontSize: 13 }}>Leyendo las cuentas…</div>}
          {usuarios && lista.map(u => {
            const t = tipoEfectivo(u.perfil); const act = u.id === selId
            return (
              <div key={u.id} onClick={() => elegir(u.id)} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid ' + S.line, cursor: 'pointer', background: act ? S.orangeSoft : '#fff', borderLeft: '3px solid ' + (act ? S.orange : 'transparent'), opacity: u.desactivado ? 0.55 : 1 }}>
                <div style={{ width: 34, height: 34, borderRadius: '50%', background: S.ink, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 12.5, flexShrink: 0 }}>{iniciales((u.perfil && u.perfil.nombre) || u.email)}</div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: 13.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{(u.perfil && u.perfil.nombre) || u.email.split('@')[0]}{u.desactivado && <span style={{ color: S.red, fontWeight: 500 }}> · desactivado</span>}</div>
                  <div style={{ fontSize: 11.5, color: S.textSoft, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.email} · {hace(u.ultimo_acceso)}</div>
                </div>
                <Pill variant={TONO_TIPO[t]}>{(u.perfil && u.perfil.rol) || ETIQUETA_TIPO[t]}</Pill>
              </div>
            )
          })}
          {usuarios && !lista.length && <div style={{ padding: 20, color: S.textSoft, fontSize: 13 }}>Nadie coincide con la búsqueda.</div>}
        </Panel>

        {/* Ficha */}
        <Panel>
          {!form ? (
            <div style={{ padding: 40, textAlign: 'center', color: S.textSoft, fontSize: 13.5 }}>Elige una persona de la lista o crea un usuario nuevo.</div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderBottom: '1px solid ' + S.line }}>
                <span style={{ fontFamily: S.fontDisplay, fontSize: 12, letterSpacing: '.08em', textTransform: 'uppercase', fontWeight: 700 }}>{selId === 'nuevo' ? 'Nuevo usuario' : 'Ficha · ' + (form.nombre || (sel && sel.email) || '')}</span>
                {sel && sel.desactivado && <Pill variant="rojo">Desactivado</Pill>}
                {sel && sel.debe_cambiar_clave && <Pill variant="naranja">debe cambiar su clave al entrar</Pill>}
                {sel && !sel.perfil && <Pill variant="rojo">sin perfil: no puede entrar hasta guardar</Pill>}
                <span style={{ marginLeft: 'auto', fontSize: 11.5, color: S.textFaint }}>{sel ? 'Último acceso: ' + hace(sel.ultimo_acceso) : ''}</span>
              </div>
              {clave && <div style={{ paddingTop: 14 }}><CajaClave clave={clave} onCerrar={() => setClave('')} /></div>}
              {aviso && !clave && <div style={{ margin: '14px 16px 0', background: S.greenSoft, color: S.green, padding: '8px 12px', borderRadius: 8, fontSize: 12.5 }}>{aviso}</div>}

              <div style={{ padding: 16, display: 'grid', gridTemplateColumns: angosto ? '1fr 1fr' : '1fr 1fr 1fr', gap: 12 }}>
                <Campo label="Nombre"><input style={inputSt} value={form.nombre} onChange={e => setForm({ ...form, nombre: e.target.value })} placeholder="Nombre y apellido" /></Campo>
                <Campo label="Correo (usuario)">{selId === 'nuevo' ? <input style={inputSt} value={nuevoEmail} onChange={e => setNuevoEmail(e.target.value)} placeholder="nombre@sereinspa.com" type="email" /> : <input style={{ ...inputSt, background: S.fog, color: S.textSoft }} value={sel ? sel.email : ''} disabled />}</Campo>
                <Campo label="Cargo"><input style={inputSt} value={form.rol} onChange={e => setForm({ ...form, rol: e.target.value })} placeholder="Jefe comercial, Supervisor…" /></Campo>
                <Campo label="Tipo de cuenta"><select style={inputSt} value={form.tipo} onChange={e => cambiarTipo(e.target.value)}>{TIPOS.map(t => <option key={t[0]} value={t[0]}>{t[1]}</option>)}</select></Campo>
                <Campo label="Áreas">
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', padding: '7px 0', fontSize: 12.5, textTransform: 'none', letterSpacing: 0, fontWeight: 500, color: S.text }}>
                    {AREAS.map(a => <label key={a} style={{ display: 'inline-flex', gap: 5, alignItems: 'center', opacity: esGerenciaForm ? 0.6 : 1 }}><input type="checkbox" checked={form.areas.includes(a)} disabled={esGerenciaForm || esExterno} onChange={() => toggleArea(a)} style={{ accentColor: S.orange }} />{a}</label>)}
                  </div>
                </Campo>
                <Campo label="Clave">
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '4px 0', textTransform: 'none', letterSpacing: 0, fontWeight: 500, fontSize: 12.5, color: S.textSoft }}>
                    {selId === 'nuevo' ? 'Se genera al crear la cuenta' : <><span>••••••••</span><button onClick={restablecer} disabled={!!ocupado} style={{ border: '1px solid ' + S.line, background: '#fff', borderRadius: 6, padding: '4px 9px', fontSize: 12, cursor: 'pointer', display: 'inline-flex', gap: 5, alignItems: 'center' }}><KeyRound size={12} />Restablecer</button></>}
                  </div>
                </Campo>
              </div>

              {!esExterno && (
                <div style={{ padding: '14px 16px', borderTop: '1px solid ' + S.line }}>
                  <div style={{ fontFamily: S.fontDisplay, fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>Plantilla rápida</div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    {PLANTILLAS.map(p => <button key={p.nombre} onClick={() => aplicarPlantilla(p)} style={{ border: '1px dashed ' + S.line, borderRadius: 20, padding: '4px 11px', fontSize: 12, background: '#fff', cursor: 'pointer', fontFamily: S.fontBody }}>{p.nombre}</button>)}
                    <select onChange={e => { if (e.target.value) copiarDe(e.target.value); e.target.value = '' }} defaultValue="" style={{ ...inputSt, width: 'auto', padding: '4px 8px', fontSize: 12, borderRadius: 20 }}>
                      <option value="">Copiar permisos de…</option>
                      {(usuarios || []).filter(u => u.id !== selId && u.perfil && !EXTERNOS.includes(tipoEfectivo(u.perfil))).map(u => <option key={u.id} value={u.id}>{u.perfil.nombre || u.email}</option>)}
                    </select>
                  </div>
                  <div style={{ fontSize: 11.5, color: S.textSoft, marginTop: 6 }}>Aplica una base y después ajustas módulo por módulo.</div>
                </div>
              )}

              <div style={{ padding: '14px 16px', borderTop: '1px solid ' + S.line }}>
                <div style={{ fontFamily: S.fontDisplay, fontSize: 12.5, fontWeight: 700, marginBottom: 8 }}>Módulos que ve <span style={{ fontWeight: 400, color: S.textSoft, fontFamily: S.fontBody, fontSize: 11.5 }}>· {esGerenciaForm ? 'Gerencia ve todos los módulos con montos' : esExterno ? 'las cuentas externas no entran al panel' : 'marca el módulo; en los que manejan pesos eliges si ve los montos'}</span></div>
                {esExterno ? (
                  <div style={{ fontSize: 12.5, color: S.textSoft }}>{form.tipo === 'cliente' ? 'El acceso del cliente se administra desde Avance de obra → Configuración de su OT.' : 'Entra a su propio portal (subcontratistas / taller externo); no ve módulos del ERP.'}</div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: angosto ? '1fr 1fr' : 'repeat(3, 1fr)', gap: '8px 18px' }}>
                    {SECCIONES.map(sec => (
                      <div key={sec.nombre}>
                        <div style={{ fontSize: 10.5, letterSpacing: '.08em', textTransform: 'uppercase', color: S.textFaint, fontWeight: 700, margin: '6px 0 4px' }}>{sec.nombre}</div>
                        {sec.mods.map(([code, label, sv]) => {
                          const on = esGerenciaForm || (Array.isArray(form.modulos) && form.modulos.includes(code))
                          const sin = sv && form.sin_valores.includes(sv)
                          return (
                            <div key={code} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, padding: '4px 0', opacity: on ? 1 : 0.55 }}>
                              <input type="checkbox" checked={on} disabled={esGerenciaForm} onChange={() => toggleMod(code)} style={{ accentColor: S.orange, width: 15, height: 15 }} />
                              <span style={{ flex: 1 }}>{label}</span>
                              {sv && on && !esGerenciaForm && (
                                <span style={{ display: 'inline-flex', border: '1px solid ' + S.line, borderRadius: 6, overflow: 'hidden', fontSize: 10.5 }}>
                                  <button onClick={() => setSinValores(sv, false)} style={{ border: 'none', padding: '2px 7px', cursor: 'pointer', background: !sin ? S.ink : '#fff', color: !sin ? '#fff' : S.textSoft }}>Completo</button>
                                  <button onClick={() => setSinValores(sv, true)} style={{ border: 'none', padding: '2px 7px', cursor: 'pointer', background: sin ? S.ink : '#fff', color: sin ? '#fff' : S.textSoft }}>Sin valores</button>
                                </span>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    ))}
                  </div>
                )}
                {!esGerenciaForm && !esExterno && (
                  <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 12, color: S.textSoft, marginTop: 10 }}><input type="checkbox" checked={form.ocultar_inventario} onChange={e => setForm({ ...form, ocultar_inventario: e.target.checked })} style={{ accentColor: S.orange }} />Ocultar Inventario aunque no esté marcado (por defecto todos lo ven)</label>
                )}
              </div>

              <div style={{ padding: '14px 16px', borderTop: '1px solid ' + S.line, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <Btn icon={Save} onClick={guardar} disabled={!!ocupado || !hayCambios || (selId === 'nuevo' && !nuevoEmail.trim()) || !form.nombre.trim()}>{ocupado || (selId === 'nuevo' ? 'Crear usuario' : 'Guardar cambios')}</Btn>
                {sel && hayCambios && <Btn variant="outline" icon={Undo2} onClick={() => setForm(original)}>Deshacer</Btn>}
                {sel && !soyYo && !esAdminFijo && (sel.desactivado
                  ? <Btn variant="outline" icon={RotateCw} onClick={reactivar} disabled={!!ocupado}>Reactivar</Btn>
                  : <Btn variant="outline" icon={Ban} onClick={() => pedirConfirmacion('desactivar', 'La persona no podrá entrar hasta que la reactives. Sus datos y registros se conservan.')} disabled={!!ocupado}>Desactivar</Btn>)}
                {sel && !soyYo && !esAdminFijo && <Btn variant="outline" icon={Trash2} onClick={() => pedirConfirmacion('eliminar', 'Se borra la cuenta y su perfil. No se puede deshacer; lo que registró en el ERP se conserva.')} disabled={!!ocupado} style={{ color: S.red }}>Eliminar usuario</Btn>}
                {selId === 'nuevo' && <Btn variant="outline" onClick={() => { setSelId(null); setForm(null) }}>Cancelar</Btn>}
                <span style={{ marginLeft: 'auto', fontSize: 11.5, color: S.textFaint }}>{soyYo ? 'Es tu propia cuenta: no puedes desactivarla ni eliminarla.' : esAdminFijo ? 'La cuenta de Administración no se desactiva ni se elimina.' : ''}</span>
              </div>
            </>
          )}
        </Panel>
      </div>

      {confirmar && (
        <div onClick={() => setConfirmar(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(16,19,21,.45)', zIndex: 9000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 14, padding: 22, maxWidth: 420, width: '100%', boxShadow: S.shadowMd, fontFamily: S.fontBody }}>
            <div style={{ fontFamily: S.fontDisplay, fontWeight: 700, fontSize: 16, marginBottom: 8 }}>{confirmar.accion === 'eliminar' ? 'Eliminar a ' : 'Desactivar a '}{form.nombre || (sel && sel.email)}</div>
            <div style={{ fontSize: 13.5, color: S.textSoft, marginBottom: 18 }}>{confirmar.texto}</div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <Btn variant="outline" onClick={() => setConfirmar(null)}>Cancelar</Btn>
              <Btn variant={confirmar.accion === 'eliminar' ? 'dark' : 'primary'} onClick={() => { const a = confirmar.accion; setConfirmar(null); a === 'eliminar' ? eliminar() : desactivar() }} style={confirmar.accion === 'eliminar' ? { background: S.red } : {}}>{confirmar.accion === 'eliminar' ? 'Sí, eliminar' : 'Sí, desactivar'}</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
