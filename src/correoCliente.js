// ============================================================
// Correo de cobranza del cliente (2026-12-21).
// Lo escribe el recuadro «Clientes sin correo» de Facturas › Cobranza y queda en la
// ficha de Clientes y Proveedores (serein_contactos.clientes), que es de donde la
// función alertas-diarias saca el destinatario de la cobranza automática. Mismo
// patrón pull-fresh + merge + push que cuentasProveedor.js: se trae lo más fresco
// de la nube antes de escribir para no pisar ediciones de otra pestaña.
// ============================================================
import { pullState, pushState } from './sync.js'

const norm = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ')

export async function guardarCorreoCliente(contactos, setContactos, nombre, correo) {
  const n = String(nombre || '').trim()
  const c = String(correo || '').trim()
  if (!setContactos || !n || !c) return false
  try { await pullState() } catch (e) {}
  let fresco = null
  try { fresco = JSON.parse(localStorage.getItem('serein_contactos') || 'null') } catch (e) {}
  const base = fresco && typeof fresco === 'object' ? fresco : (contactos || {})
  const clientes = [...(base.clientes || [])]
  const i = clientes.findIndex(k => k && norm(k.nombre) === norm(n))
  if (i >= 0) clientes[i] = { ...clientes[i], correo: c }
  else clientes.unshift({ id: 'cf' + Date.now(), nombre: n, rut: '', giro: '', direccion: '', comuna: '', telefono: '', correo: c, estado: 'Activo', vendedor: '' })
  const nuevo = { ...base, clientes }
  try { localStorage.setItem('serein_contactos', JSON.stringify(nuevo)) } catch (e) {}
  setContactos(nuevo)
  pushState()
  return true
}
