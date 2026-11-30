// deno-lint-ignore-file no-explicit-any
// ============================================================
// SEREIN · Usuarios y permisos del ERP
// Supabase Edge Function — gestionar-usuarios
// ============================================================
// Permite que administracion@sereinspa.com (o quien tenga el módulo USUARIOS
// en su perfil) cree cuentas, les asigne módulos y nivel de permiso, les
// entregue una clave inicial, las desactive, reactive o elimine, todo desde
// la pantalla «Usuarios y permisos» del ERP, sin entrar a Supabase.
//
// Por qué es una función de servidor: crear o borrar cuentas exige la llave
// maestra (service_role), que nunca puede viajar al navegador. Acá vive solo
// en el servidor y, antes de hacer nada, se comprueba quién llama.
//
// No envía correos: la cuenta nace confirmada con una clave inicial que se
// muestra UNA sola vez; user_metadata.debe_cambiar_clave = true hace que
// App.jsx exija cambiarla en el primer ingreso.
//
// POST { accion, ...datos }  →  siempre HTTP 200 con { ok, ... }
//   listar                      → usuarios (auth + perfil) con último acceso
//   crear { email, perfil }     → crea la cuenta + perfil; devuelve clave_inicial
//   guardar { id, perfil }      → actualiza nombre/rol/tipo/areas/modulos/sin_valores…
//   restablecer_clave { id }    → clave nueva de un solo uso
//   desactivar / reactivar { id }
//   eliminar { id }             → borra perfil y cuenta
//
// Secretos: SERVICE_ROLE_KEY (o SUPABASE_SERVICE_ROLE_KEY). Desplegar con
// «Verify JWT» activado (la función además valida la sesión por su cuenta).
// ============================================================
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const ADMIN_FIJO = "administracion@sereinspa.com";
const TIPOS = ["gerencia", "jefe", "supervisor", "subcontrato", "taller_externo", "cliente"];
const AREAS = ["Santa Rosa", "Istria", "Proyectos"];
const SIN_VALORES = ["GESTION_OT", "RESUMEN_FINANCIERO_PROYECTOS", "ASISTENCIA"];
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const url = () => Deno.env.get("SUPABASE_URL") || "";
const srv = () => (Deno.env.get("SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
const H = () => ({ apikey: srv(), Authorization: "Bearer " + srv(), "Content-Type": "application/json" });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class ErrorApp extends Error { constructor(m: string) { super(m); } }

// Clave inicial legible (sin 0/O/1/l/I): Ab3d-Efg7-hJ4
function claveInicial(): string {
  const MAY = "ABCDEFGHJKLMNPQRSTUVWXYZ", MIN = "abcdefghijkmnpqrstuvwxyz", NUM = "23456789", TODOS = MAY + MIN + NUM;
  const azar = (n: number) => { const b = new Uint32Array(1); const lim = Math.floor(0x100000000 / n) * n; let x = 0; do { crypto.getRandomValues(b); x = b[0]; } while (x >= lim); return x % n; };
  const el = (s: string) => s[azar(s.length)];
  const c = [el(MAY), el(MIN), el(NUM)]; while (c.length < 11) c.push(el(TODOS));
  for (let i = c.length - 1; i > 0; i--) { const j = azar(i + 1); [c[i], c[j]] = [c[j], c[i]]; }
  const s = c.join(""); return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}

async function usuarioDelToken(req: Request) {
  const auth = (req.headers.get("Authorization") || "").trim();
  if (!/^Bearer\s+\S+/i.test(auth)) throw new ErrorApp("Debes iniciar sesión.");
  const u = await fetch(url() + "/auth/v1/user", { headers: { Authorization: auth, apikey: (Deno.env.get("SUPABASE_ANON_KEY") || "").trim() } });
  if (!u.ok) throw new ErrorApp("Tu sesión no es válida o venció.");
  const d = await u.json();
  return { id: String(d?.id || ""), email: String(d?.email || "").toLowerCase() };
}
async function perfilDe(id: string): Promise<any | null> {
  const r = await fetch(url() + `/rest/v1/perfiles?select=*&id=eq.${id}`, { headers: H() });
  const f = r.ok ? await r.json() : [];
  return f[0] || null;
}
async function autorizar(req: Request) {
  const quien = await usuarioDelToken(req);
  if (quien.email === ADMIN_FIJO) return quien;
  const p = await perfilDe(quien.id);
  if (p && Array.isArray(p.modulos) && p.modulos.includes("USUARIOS")) return quien;
  throw new ErrorApp("Solo Administración puede gestionar usuarios.");
}

async function listarAuth(): Promise<any[]> {
  const todos: any[] = [];
  for (let page = 1; page <= 10; page++) {
    const r = await fetch(url() + `/auth/v1/admin/users?page=${page}&per_page=200`, { headers: H() });
    if (!r.ok) throw new ErrorApp("No pude leer las cuentas: " + (await r.text()).slice(0, 200));
    const d = await r.json(); const us = d.users || [];
    todos.push(...us); if (us.length < 200) break;
  }
  return todos;
}
async function authPorId(id: string): Promise<any | null> {
  const r = await fetch(url() + `/auth/v1/admin/users/${id}`, { headers: H() });
  return r.ok ? await r.json() : null;
}
const desactivado = (u: any) => !!u?.banned_until && new Date(u.banned_until).getTime() > Date.now();

// Limpia y valida lo que llega del formulario; solo se guardan columnas conocidas.
function perfilLimpio(p: any, parcial = false) {
  const out: Record<string, unknown> = {};
  if (!parcial || p.nombre !== undefined) { const n = String(p?.nombre || "").trim().slice(0, 120); if (!n) throw new ErrorApp("Falta el nombre."); out.nombre = n; }
  if (!parcial || p.rol !== undefined) out.rol = String(p?.rol || "").trim().slice(0, 120) || null;
  if (!parcial || p.tipo !== undefined) { const t = String(p?.tipo || "jefe"); if (!TIPOS.includes(t)) throw new ErrorApp("Tipo de cuenta no válido."); out.tipo = t; }
  if (!parcial || p.areas !== undefined) { const a = Array.isArray(p?.areas) ? p.areas.filter((x: unknown) => AREAS.includes(String(x))) : []; out.areas = [...new Set(a)]; }
  if (!parcial || p.modulos !== undefined) { out.modulos = p?.modulos === null ? null : (Array.isArray(p?.modulos) ? [...new Set(p.modulos.map((x: unknown) => String(x).slice(0, 40)))].slice(0, 60) : null); }
  if (!parcial || p.sin_valores !== undefined) { const s = Array.isArray(p?.sin_valores) ? p.sin_valores.filter((x: unknown) => SIN_VALORES.includes(String(x))) : []; out.sin_valores = [...new Set(s)]; }
  if (!parcial || p.ocultar_inventario !== undefined) out.ocultar_inventario = p?.ocultar_inventario === true;
  if (p?.proyectos_ids !== undefined) out.proyectos_ids = Array.isArray(p.proyectos_ids) && p.proyectos_ids.length ? p.proyectos_ids.map((x: unknown) => String(x).slice(0, 20)).slice(0, 200) : null;
  // Regla del panel: «Gerencia» = ve todo → sin lista blanca y con las 3 áreas
  // (Dashboard.jsx: esGerencia = areas.length > 1 && tipo !== 'supervisor').
  if (out.tipo === "gerencia") { out.modulos = null; out.areas = AREAS; }
  return out;
}

async function escribirPerfil(id: string, datos: Record<string, unknown>, upsert: boolean) {
  const r = upsert
    ? await fetch(url() + "/rest/v1/perfiles?on_conflict=id", { method: "POST", headers: { ...H(), Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ id, ...datos }) })
    : await fetch(url() + `/rest/v1/perfiles?id=eq.${id}`, { method: "PATCH", headers: { ...H(), Prefer: "return=minimal" }, body: JSON.stringify(datos) });
  if (!r.ok) throw new ErrorApp("No pude guardar el perfil: " + (await r.text()).slice(0, 300));
}

async function listar() {
  const [auth, pr] = await Promise.all([listarAuth(), fetch(url() + "/rest/v1/perfiles?select=*", { headers: H() })]);
  const perfiles: any[] = pr.ok ? await pr.json() : [];
  const porId = new Map(perfiles.map((p) => [p.id, p]));
  const usuarios = auth.map((u) => {
    const p = porId.get(u.id) || null;
    return {
      id: u.id, email: String(u.email || "").toLowerCase(), creado_en: u.created_at || null, ultimo_acceso: u.last_sign_in_at || null,
      desactivado: desactivado(u), debe_cambiar_clave: !!(u.user_metadata && u.user_metadata.debe_cambiar_clave),
      perfil: p ? { nombre: p.nombre, rol: p.rol, tipo: p.tipo, areas: p.areas || [], modulos: p.modulos ?? null, sin_valores: p.sin_valores || [], ocultar_inventario: !!p.ocultar_inventario, proyectos_ids: p.proyectos_ids ?? null } : null,
    };
  });
  usuarios.sort((a, b) => (a.perfil?.nombre || a.email).localeCompare(b.perfil?.nombre || b.email, "es"));
  return { ok: true, usuarios };
}

async function crear(body: any) {
  const email = String(body?.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ErrorApp("El correo no es válido.");
  const datos = perfilLimpio(body?.perfil || {});
  const clave = claveInicial();
  const r = await fetch(url() + "/auth/v1/admin/users", { method: "POST", headers: H(), body: JSON.stringify({ email, password: clave, email_confirm: true, user_metadata: { debe_cambiar_clave: true, nombre: datos.nombre } }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = String(d?.msg || d?.message || d?.error_description || "");
    if (/already|registered|exists/i.test(msg)) throw new ErrorApp("Ya existe una cuenta con ese correo.");
    throw new ErrorApp("No pude crear la cuenta: " + (msg || r.status));
  }
  await escribirPerfil(d.id, datos, true);
  return { ok: true, id: d.id, email, clave_inicial: clave };
}

async function guardar(body: any) {
  const id = String(body?.id || ""); if (!UUID.test(id)) throw new ErrorApp("Usuario no válido.");
  const datos = perfilLimpio(body?.perfil || {}, true);
  if (!Object.keys(datos).length) throw new ErrorApp("No hay cambios.");
  const existe = await perfilDe(id);
  await escribirPerfil(id, existe ? datos : perfilLimpio(body?.perfil || {}), !existe);
  return { ok: true };
}

async function actualizarAuth(id: string, cambios: Record<string, unknown>) {
  const r = await fetch(url() + `/auth/v1/admin/users/${id}`, { method: "PUT", headers: H(), body: JSON.stringify(cambios) });
  if (!r.ok) throw new ErrorApp("No pude actualizar la cuenta: " + (await r.text()).slice(0, 200));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
  try {
    const quien = await autorizar(req);
    const body = await req.json().catch(() => ({}));
    const accion = String(body?.accion || "listar");
    if (accion === "listar") return json(await listar());
    if (accion === "crear") return json(await crear(body));
    if (accion === "guardar") return json(await guardar(body));

    const id = String(body?.id || ""); if (!UUID.test(id)) throw new ErrorApp("Usuario no válido.");
    const u = await authPorId(id); if (!u) throw new ErrorApp("Esa cuenta ya no existe.");
    const esAdminFijo = String(u.email || "").toLowerCase() === ADMIN_FIJO;
    if (accion === "restablecer_clave") {
      const clave = claveInicial();
      await actualizarAuth(id, { password: clave, user_metadata: { ...(u.user_metadata || {}), debe_cambiar_clave: true } });
      return json({ ok: true, clave_inicial: clave });
    }
    if (accion === "desactivar") {
      if (id === quien.id) throw new ErrorApp("No puedes desactivar tu propia cuenta.");
      if (esAdminFijo) throw new ErrorApp("La cuenta de Administración no se puede desactivar.");
      await actualizarAuth(id, { ban_duration: "876000h" });
      return json({ ok: true });
    }
    if (accion === "reactivar") { await actualizarAuth(id, { ban_duration: "none" }); return json({ ok: true }); }
    if (accion === "eliminar") {
      if (id === quien.id) throw new ErrorApp("No puedes eliminar tu propia cuenta.");
      if (esAdminFijo) throw new ErrorApp("La cuenta de Administración no se puede eliminar.");
      await fetch(url() + `/rest/v1/perfiles?id=eq.${id}`, { method: "DELETE", headers: H() });
      const r = await fetch(url() + `/auth/v1/admin/users/${id}`, { method: "DELETE", headers: H() });
      if (!r.ok) throw new ErrorApp("No pude eliminar la cuenta: " + (await r.text()).slice(0, 200));
      return json({ ok: true });
    }
    throw new ErrorApp("Acción desconocida.");
  } catch (err) {
    if (!(err instanceof ErrorApp)) console.error("gestionar-usuarios error:", err);
    return json({ ok: false, error: String((err as Error)?.message || err) });
  }
});
