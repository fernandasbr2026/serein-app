import React, { useState, useEffect, lazy, Suspense } from 'react'
import { supabase } from './supabase.js'
import Login from './Login.jsx'
const AceptarInvitacion = lazy(() => import('./avance/AceptarInvitacion.jsx'))
import Dashboard from './Dashboard.jsx'
import SubcontratoApp from './SubcontratoApp.jsx'
import TallerExternoApp from './TallerExternoApp.jsx'
import ClienteObraApp from './ClienteObraApp.jsx'
import LogoSerein from './LogoSerein.jsx'
import { pullState, pushState, obtenerEstadoGuardado, configurarSync } from './sync.js'
import { SEREIN } from './theme-serein.js'

// Captura errores de render para que la app no se quede en blanco y muestre el detalle
class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: null } }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error, info) { console.error('Error en la app:', error, info) }
  render() {
    if (this.state.error) {
      const msg = (this.state.error && this.state.error.message) || String(this.state.error)
      // «Failed to fetch dynamically imported module» = se publicó una versión nueva mientras esta
      // pestaña tenía la anterior: basta recargar. Antes el único botón borraba TODOS los datos locales
      // (serein_*) y eso, el 2026-11-17, hizo que Parámetros apareciera vacío.
      const esErrorDeVersion = /dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError/i.test(msg)
      if (esErrorDeVersion) {
        try { if (!sessionStorage.getItem('serein_recarga_version')) { sessionStorage.setItem('serein_recarga_version', '1'); location.reload(); return null } } catch (e) {}
        return (
          <div style={{ minHeight: 'var(--alto-pantalla)', background: '#101315', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 14, fontFamily: "'Inter',sans-serif", padding: 24, textAlign: 'center' }}>
            <div style={{ color: '#fff', fontSize: 16, fontWeight: 600 }}>Hay una versión nueva del ERP</div>
            <div style={{ color: '#9AA3AD', fontSize: 13, maxWidth: 520 }}>Esta pestaña tenía la versión anterior. Recarga para seguir; tus datos no se tocan.</div>
            <button onClick={() => { try { sessionStorage.removeItem('serein_recarga_version') } catch (e) {} location.reload() }}
              style={{ background: '#F77716', color: '#fff', border: 'none', padding: '10px 20px', cursor: 'pointer', fontWeight: 600 }}>Recargar</button>
          </div>
        )
      }
      return (
        <div style={{ minHeight: 'var(--alto-pantalla)', background: '#101315', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 14, fontFamily: "'Inter',sans-serif", padding: 24, textAlign: 'center' }}>
          <div style={{ color: '#C5453D', fontSize: 16, fontWeight: 600 }}>Se produjo un error al mostrar el panel</div>
          <div style={{ color: '#9AA3AD', fontSize: 13, maxWidth: 620, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{msg}</div>
          <button onClick={() => location.reload()} style={{ background: '#F77716', color: '#fff', border: 'none', padding: '10px 20px', cursor: 'pointer', fontWeight: 600 }}>Recargar</button>
          <button onClick={() => { if (!window.confirm('Esto borra la copia local de esta pestaña y vuelve a bajar todo desde la nube. Lo que no haya alcanzado a subir se pierde. ¿Continuar?')) return; try { Object.keys(localStorage).filter(k => k.startsWith('serein_')).forEach(k => localStorage.removeItem(k)) } catch (e) {} location.reload() }}
            style={{ background: 'transparent', color: '#9AA3AD', border: '1px solid #4A5158', padding: '8px 16px', cursor: 'pointer', fontSize: 12 }}>
            Reiniciar datos locales (solo si Recargar no lo arregla)
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

export default function App() {
  const [session, setSession] = useState(null)
  const [perfil, setPerfil] = useState(null)
  const [cargando, setCargando] = useState(true)
  const [errorPerfil, setErrorPerfil] = useState(null)
  const [reintentoPerfil, setReintentoPerfil] = useState(0)
  const [sincronizado, setSincronizado] = useState(false)
  const [recovery, setRecovery] = useState(false)
  // Cuentas creadas desde «Usuarios y permisos» nacen con una clave inicial y
  // user_metadata.debe_cambiar_clave = true: antes de ver nada deben fijar la suya.
  const [claveLista, setClaveLista] = useState(false)
  const [invitacionToken, setInvitacionToken] = useState(() => { try { return new URLSearchParams(window.location.search).get('invitacion') || '' } catch (e) { return '' } })
  const [hayVersionNueva, setHayVersionNueva] = useState(false)

  // Cuando se publica un arreglo, las pestanas ya abiertas siguen corriendo
  // el codigo viejo hasta que alguien recarga a mano — asi que un bug ya
  // corregido puede "seguir pasando" para quien no recargo. Este chequeo
  // detecta si el HTML publicado cambio (nuevo build) y avisa para recargar.
  useEffect(() => {
    let html0 = null
    const chequear = async () => {
      try {
        const r = await fetch('/', { cache: 'no-store' })
        const t = await r.text()
        if (html0 === null) { html0 = t; return }
        if (t !== html0) setHayVersionNueva(true)
      } catch (e) {}
    }
    chequear()
    const id = setInterval(chequear, 60 * 1000)
    const onVis = () => { if (document.visibilityState === 'visible') chequear() }
    document.addEventListener('visibilitychange', onVis)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVis) }
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setCargando(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((evento, s) => {
      if (evento === 'PASSWORD_RECOVERY') setRecovery(true)
      // Supabase a veces dispara este evento con sesion nula al revisar el
      // token justo al volver a la pestana (ej. despues de mirar WhatsApp),
      // antes de reconfirmarla — si lo tomamos al pie de la letra, se
      // desmonta el Dashboard y al volver a montar pierde la pestana en la
      // que estaba (cae en la primera de su lista). Solo cerramos sesion
      // de verdad ante un SIGNED_OUT explicito.
      if (!s && evento !== 'SIGNED_OUT') return
      setSession(s)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session) { setPerfil(null); setErrorPerfil(null); return }
    let vivo = true
    supabase
      .from('perfiles')
      .select('id, nombre, rol, areas, tipo, modulos, sin_valores, proyectos_ids, ocultar_inventario, avance_admin')
      .eq('id', session.user.id)
      .single()
      .then(({ data, error }) => {
        if (!vivo) return
        if (error) setErrorPerfil('No pude leer tu perfil. Detalle técnico: ' + error.message + (error.code ? ' [código ' + error.code + ']' : '') + '\n\nUsuario: ' + (session.user.email || '') + ' · id: ' + session.user.id)
        else if (!data) setErrorPerfil('Tu cuenta existe pero no tiene perfil asignado. Pide al administrador que te asigne un área.')
        else { setErrorPerfil(null); setPerfil(data) }
      })
      .catch(e => { if (vivo) setErrorPerfil('Error de conexión al leer el perfil: ' + (e && e.message ? e.message : String(e))) })
    return () => { vivo = false }
  }, [session, reintentoPerfil])

  // Trae lo inicial y sigue empujando los cambios locales. Antes cada 2s —
  // eso multiplicaba las escrituras contra Supabase (una por pestaña abierta,
  // sin contar el push inmediato que ya dispara cada cambio real vía
  // Dashboard.jsx) y contribuyó a la saturación que dejó a Mario sin poder
  // ni leer su perfil (ver commit 0d1e8fa). 5s sigue siendo un respaldo más
  // que suficiente. Traer de vuelta lo que cambian OTROS usuarios (en vivo +
  // respaldo periodico) ya no pasa aca — pasa dentro de Dashboard.jsx, pieza
  // por pieza, para poder aplicarlo sin remontar nada ni interrumpir a nadie
  // a mitad de una tarea.
  useEffect(() => {
    // Un perfil "subcontrato" (Portal de Subcontratistas, ver
    // SubcontratoApp.jsx) NUNCA debe traer el blob de app_state — es
    // justo la razon de que ese portal exista aparte: app_state hoy se
    // puede leer completo por cualquier autenticado (ver comentario en
    // supabase/migrations/2026-07-25-fix-permisos-app-state.sql), y un
    // subcontratista es externo. Se marca "sincronizado" igual, sin
    // pullState/pushState, para no dejarlo colgado en la pantalla de
    // carga.
    if (!perfil) return
    if (perfil.tipo === 'subcontrato' || perfil.tipo === 'taller_externo' || perfil.tipo === 'cliente') { setSincronizado(true); return }
    configurarSync(perfil)
    let vivo = true
    pullState().then(res => { if (res.ok && res.n === 0) pushState() }).finally(() => { if (vivo) setSincronizado(true) })
    const id = setInterval(() => { pushState() }, 5000)
    // pushState() acá es "dispara y olvida" — si el navegador cierra la
    // pestaña antes de que la subida termine, el fetch se corta a mitad de
    // camino: queda guardado en localStorage de este equipo, pero nunca
    // llega a la nube ni a nadie más (fue justo lo que le pasó a la
    // cotización 865 de Carolina — folio asignado, PDF generado y enviado,
    // pero no llegó a subirse antes de cerrar). Como no hay forma
    // confiable de terminar un fetch autenticado durante el unload (a
    // diferencia de navigator.sendBeacon, que no sirve para esto), la
    // única defensa real es avisar y dejar que el navegador retenga el
    // cierre si todavía hay algo "guardando" en este momento.
    const onHide = e => {
      pushState()
      if (obtenerEstadoGuardado().fase === 'guardando') {
        e.preventDefault()
        e.returnValue = 'Todavía se está guardando un cambio en la nube. Si sales ahora podrías perderlo.'
        return e.returnValue
      }
    }
    const onVisible = () => { if (document.visibilityState !== 'visible') pushState() }
    window.addEventListener('beforeunload', onHide)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      vivo = false; clearInterval(id)
      window.removeEventListener('beforeunload', onHide)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [perfil])

  async function salir() {
    await supabase.auth.signOut()
    // Al cerrar sesión no queda nada del ERP en el equipo (celulares y PC compartidos de planta):
    // se borran los datos locales y las marcas de sincronización. Lo que no alcanzó a subir ya
    // lo retiene el aviso de «guardando» al cerrar la pestaña (más arriba).
    try {
      const claves = []
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && /^(serein_|__serein_|cotizador_|__pushok_|__protdesde_)/.test(k)) claves.push(k) }
      claves.forEach(k => localStorage.removeItem(k))
    } catch (e) { /* sin localStorage */ }
    configurarSync(null)
    setPerfil(null)
    setErrorPerfil(null)
    setRecovery(false)
  }

  if (cargando) return <Pantalla msg="Cargando…" />
  if (recovery && session) return <NuevaClave onListo={() => setRecovery(false)} />
  if (session && !claveLista && session.user && session.user.user_metadata && session.user.user_metadata.debe_cambiar_clave === true) return <NuevaClave primerIngreso onListo={() => setClaveLista(true)} />
  // Invitación al portal de obra (E3): el cliente abre el enlace sin sesión y crea su contraseña.
  if (!session && invitacionToken) return <Suspense fallback={<Pantalla msg="Cargando…" />}><AceptarInvitacion token={invitacionToken} onListo={() => { setInvitacionToken(''); try { window.history.replaceState(null, '', window.location.pathname) } catch (e) {} }} /></Suspense>
  if (!session) return <Login />
  if (errorPerfil) return (
    <Pantalla
      msg={errorPerfil}
      accion={() => setReintentoPerfil(n => n + 1)}
      accionTxt="Reintentar"
      accionSecundaria={salir}
      accionSecundariaTxt="Cerrar sesión de todas formas"
    />
  )
  if (!perfil) return <Pantalla msg="Verificando tu perfil…" />
  // Portal de Subcontratistas: app completamente aparte, nunca monta
  // Dashboard.jsx ni nada que dependa de app_state (ver comentario del
  // useEffect de sincronizacion, arriba).
  if (perfil.tipo === 'subcontrato') return <SubcontratoApp perfil={perfil} email={session.user.email} onLogout={salir} />
  if (perfil.tipo === 'taller_externo') return <TallerExternoApp perfil={perfil} email={session.user.email} onLogout={salir} />
  // Cliente del Módulo Avance de Obra: solo ve su obra publicada (esquema `avance`), nunca app_state.
  if (perfil.tipo === 'cliente') return <ClienteObraApp perfil={perfil} email={session.user.email} userId={session.user.id} onLogout={salir} />
  if (!sincronizado) return <Pantalla msg="Sincronizando datos con la nube..." />
  return (
    <ErrorBoundary>
      <Dashboard perfil={perfil} email={session.user.email} onLogout={salir} />
      {hayVersionNueva && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 10000, background: '#2A5FB0', color: '#fff', padding: '9px 16px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14, fontFamily: "'Inter',sans-serif", fontSize: 13, boxShadow: '0 2px 10px rgba(0,0,0,.3)' }}>
          <span>Hay una versión nueva de la app — recarga para tener los últimos arreglos</span>
          <button onClick={() => location.reload()}
            style={{ background: '#fff', color: '#2A5FB0', border: 'none', borderRadius: 6, padding: '5px 14px', cursor: 'pointer', fontWeight: 700, fontSize: 13 }}>
            Recargar ahora
          </button>
        </div>
      )}
    </ErrorBoundary>
  )
}

function Pantalla({ msg, accion, accionTxt, accionSecundaria, accionSecundariaTxt }) {
  return (
    <div style={{ minHeight: 'var(--alto-pantalla)', background: '#101315', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 16, fontFamily: "'Inter',sans-serif", padding: 20, textAlign: 'center' }}>
      <div style={{ color: '#9AA3AD', fontSize: 15, maxWidth: 620, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{msg}</div>
      {accion && (
        <button onClick={accion} style={{ background: '#F77716', border: 'none', padding: '10px 20px', cursor: 'pointer', fontWeight: 600 }}>
          {accionTxt}
        </button>
      )}
      {accionSecundaria && (
        <button onClick={accionSecundaria} style={{ background: 'transparent', color: '#9AA3AD', border: '1px solid #444', padding: '8px 16px', cursor: 'pointer', fontSize: 13 }}>
          {accionSecundariaTxt}
        </button>
      )}
    </div>
  )
}

// Pantalla de recuperacion: aparece cuando el usuario llega desde el enlace
// "Olvidaste tu contrasena" del correo. Permite fijar una nueva contrasena.
function NuevaClave({ onListo, primerIngreso = false }) {
  const [p1, setP1] = useState('')
  const [p2, setP2] = useState('')
  const [err, setErr] = useState('')
  const [ok, setOk] = useState(false)
  const [cargando, setCargando] = useState(false)

  const inputBase = {
    width: '100%', boxSizing: 'border-box', padding: '11px 12px', margin: '6px 0 16px',
    border: '1px solid #DFE4EA', borderRadius: 6, fontSize: 14, background: '#fff',
    outline: 'none', fontFamily: "'Inter',sans-serif",
  }

  async function guardar() {
    setErr('')
    if (p1.length < 6) { setErr('La contraseña debe tener al menos 6 caracteres.'); return }
    if (p1 !== p2) { setErr('Las contraseñas no coinciden.'); return }
    setCargando(true)
    // data: apaga la marca de «debe cambiar clave» que pone gestionar-usuarios.
    const { error } = await supabase.auth.updateUser({ password: p1, data: { debe_cambiar_clave: false } })
    setCargando(false)
    if (error) setErr('No se pudo actualizar: ' + error.message)
    else setOk(true)
  }

  return (
    <div style={{ minHeight: 'var(--alto-pantalla)', background: 'linear-gradient(180deg, #F2F4F7 0%, #F2F4F7 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Inter',sans-serif", padding: 20 }}>
      <div style={{ width: '100%', maxWidth: 400 }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: 24 }}>
          <LogoSerein alto={54} />
        </div>
        <div style={{ background: '#fff', border: '1px solid #DFE4EA', borderTop: '4px solid #F77716', borderRadius: 4, padding: 30, boxShadow: '0 12px 40px -12px rgba(29,29,27,0.18)' }}>
          {ok ? (
            <>
              <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 18, textTransform: 'uppercase', marginBottom: 8 }}>Contraseña actualizada</div>
              <p style={{ fontSize: 13.5, color: '#5A636E', lineHeight: 1.5, marginBottom: 18 }}>Tu nueva contraseña quedó guardada. Ya puedes ingresar al panel.</p>
              <button onClick={onListo} style={{ width: '100%', padding: 12, background: '#101315', color: '#fff', border: 'none', borderRadius: 6, fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 15, letterSpacing: 1, cursor: 'pointer', textTransform: 'uppercase' }}>Entrar al panel</button>
            </>
          ) : (
            <>
              <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 18, textTransform: 'uppercase', marginBottom: 14 }}>{primerIngreso ? 'Elige tu contraseña' : 'Crear nueva contraseña'}</div>
              {primerIngreso && <p style={{ fontSize: 13, color: '#5A636E', lineHeight: 1.5, margin: '0 0 14px' }}>Entraste con la clave inicial que te entregó Administración. Por seguridad, fija ahora una contraseña propia.</p>}
              <label style={{ fontSize: 12, fontWeight: 600, letterSpacing: 0.5 }}>NUEVA CONTRASEÑA</label>
              <input type="password" value={p1} onChange={e => setP1(e.target.value)} placeholder="••••••••" style={inputBase} />
              <label style={{ fontSize: 12, fontWeight: 600, letterSpacing: 0.5 }}>REPETIR CONTRASEÑA</label>
              <input type="password" value={p2} onChange={e => setP2(e.target.value)} onKeyDown={e => e.key === 'Enter' && guardar()} placeholder="••••••••" style={inputBase} />
              {err && <div style={{ color: '#C5453D', fontSize: 13, marginBottom: 12 }}>{err}</div>}
              <button onClick={guardar} disabled={cargando} style={{ width: '100%', padding: 12, background: '#101315', color: '#fff', border: 'none', borderRadius: 6, fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 15, letterSpacing: 1, cursor: 'pointer', textTransform: 'uppercase', opacity: cargando ? 0.7 : 1 }}>{cargando ? 'Guardando…' : 'Guardar contraseña'}</button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
