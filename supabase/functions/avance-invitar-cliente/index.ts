// ============================================================
// SEREIN · Módulo Avance de Obra · acceso del cliente
// Supabase Edge Function — avance-invitar-cliente
// ============================================================
// Dos caminos para que el cliente entre al portal de su obra (E3 del documento
// de conformidad, 2026-11-30):
//
//  1) INVITACIÓN por enlace de UN SOLO USO que VENCE A LOS 7 DÍAS
//     · accion 'invitar'  { ot_id, correo?, nombre?, enviar_correo }  → crea el
//       token, lo guarda en avance.invitaciones y, si hay correo y se pide,
//       manda la invitación con Resend. Devuelve el enlace.
//     · accion 'reenviar' { ot_id, invitacion_id } → token nuevo (el viejo deja
//       de servir) y correo otra vez si lo había.
//     · accion 'revocar_invitacion' { ot_id, invitacion_id }
//     · accion 'ver'      { token }  (SIN sesión) → datos mínimos para la
//       pantalla «Crea tu contraseña».
//     · accion 'aceptar'  { token, password, nombre? } (SIN sesión) → crea la
//       cuenta del cliente con la contraseña que él eligió, lo deja como
//       miembro 'cliente' de la OT y marca la invitación como usada.
//
//  2) ACCESO DIRECTO (lo de antes): usuario corto + clave inicial que SEREIN
//     entrega por otro canal.
//     · accion 'crear' | 'reiniciar' | 'revocar'  { ot_id, usuario, nombre }
//
// Auth exige un correo: si la invitación trae el correo del cliente, esa es su
// cuenta; si no, se usa uno técnico <usuario>@obras.sereinspa.com (Login.jsx
// agrega el dominio cuando escriben solo el usuario).
//
// Desplegar con «Verify JWT» DESACTIVADO: 'ver' y 'aceptar' llegan sin sesión
// y las demás acciones validan la sesión aquí mismo (admin de la OT).
// Secretos: SERVICE_ROLE_KEY (o SUPABASE_SERVICE_ROLE_KEY), SUPABASE_ANON_KEY,
// RESEND_API_KEY, ALERTAS_EMAIL_FROM; opcional PORTAL_URL.
// ============================================================
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const DOMINIO = "obras.sereinspa.com";
const DIAS_VIGENCIA = 7;
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const url = () => Deno.env.get("SUPABASE_URL") || "";
const srv = () => (Deno.env.get("SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
const portalUrl = () => (Deno.env.get("PORTAL_URL") || "https://app.sereinspa.com").replace(/\/+$/, "");
const H = (perfil?: string) => ({ apikey: srv(), Authorization: "Bearer " + srv(), "Content-Type": "application/json", ...(perfil ? { "Accept-Profile": perfil, "Content-Profile": perfil } : {}) });
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

async function get(path: string, perfil = "avance") { const r = await fetch(url() + "/rest/v1/" + path, { headers: H(perfil) }); if (!r.ok) throw new Error("GET " + path + ": " + (await r.text()).slice(0, 200)); return r.json(); }
async function post(path: string, body: unknown, perfil = "avance", prefer = "return=representation") { const r = await fetch(url() + "/rest/v1/" + path, { method: "POST", headers: { ...H(perfil), Prefer: prefer }, body: JSON.stringify(body) }); if (!r.ok) throw new Error("POST " + path + ": " + (await r.text()).slice(0, 200)); return prefer.includes("representation") ? r.json() : null; }
async function patch(path: string, body: unknown, perfil = "avance") { const r = await fetch(url() + "/rest/v1/" + path, { method: "PATCH", headers: { ...H(perfil), Prefer: "return=minimal" }, body: JSON.stringify(body) }); if (!r.ok) throw new Error("PATCH " + path + ": " + (await r.text()).slice(0, 200)); }
async function del(path: string, perfil = "avance") { await fetch(url() + "/rest/v1/" + path, { method: "DELETE", headers: H(perfil) }); }

// Sesión del que llama + rol en la OT (admin de la OT o administrador global del módulo).
async function autorizar(req: Request, otId: string) {
  const auth = (req.headers.get("Authorization") || "").trim();
  if (!/^Bearer\s+\S+/i.test(auth)) return { ok: false as const, error: "Debes iniciar sesión." };
  const u = await fetch(url() + "/auth/v1/user", { headers: { Authorization: auth, apikey: (Deno.env.get("SUPABASE_ANON_KEY") || "").trim() } });
  if (!u.ok) return { ok: false as const, error: "Tu sesión no es válida o venció." };
  const user = await u.json();
  const uid = String(user?.id || "");
  const m = await get(`miembros?select=rol&ot_id=eq.${otId}&user_id=eq.${uid}`);
  let rol = m[0]?.rol as string | undefined;
  if (rol !== "admin") {
    const pf = await get(`perfiles?select=avance_admin&id=eq.${uid}`, "public").catch(() => []);
    if (pf[0]?.avance_admin) rol = "admin";
  }
  if (rol !== "admin") return { ok: false as const, error: "Solo un administrador de la OT puede gestionar el acceso del cliente." };
  return { ok: true as const, uid, email: String(user?.email || "") };
}
const slug = (s: string) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "").slice(0, 40);
const claveInicial = (codigo: string) => String(codigo || "OT").replace(/[^A-Za-z0-9]/g, "").toUpperCase() + "-" + String(Math.floor(1000 + Math.random() * 9000));
const token = () => { const b = new Uint8Array(24); crypto.getRandomValues(b); return Array.from(b, x => x.toString(16).padStart(2, "0")).join(""); };
const correoValido = (s: string) => /^\S+@\S+\.\S+$/.test(s);

async function buscarUsuario(email: string): Promise<any | null> {
  const r = await fetch(url() + "/auth/v1/admin/users?page=1&per_page=1000", { headers: H() });
  if (!r.ok) return null;
  const d = await r.json();
  return (d.users || []).find((x: any) => String(x.email || "").toLowerCase() === email.toLowerCase()) || null;
}
async function crearUsuario(email: string, password: string, nombre: string, ot: any) {
  const c = await fetch(url() + "/auth/v1/admin/users", { method: "POST", headers: H(), body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { nombre, tipo: "cliente", ot: ot.codigo } }) });
  const d = await c.json();
  if (!c.ok) throw new Error("No pude crear el usuario: " + (d?.msg || d?.message || JSON.stringify(d)).slice(0, 200));
  return d;
}
async function asegurarPerfil(userId: string, nombre: string) {
  const pf = await fetch(url() + "/rest/v1/perfiles?on_conflict=id", { method: "POST", headers: { ...H(), Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ id: userId, nombre, tipo: "cliente", areas: [] }) });
  if (!pf.ok) {
    const pf2 = await fetch(url() + "/rest/v1/perfiles?on_conflict=id", { method: "POST", headers: { ...H(), Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ id: userId, nombre, tipo: "cliente" }) });
    if (!pf2.ok) throw new Error("No pude crear el perfil del cliente: " + (await pf2.text()).slice(0, 200));
  }
}
async function asegurarMiembro(otId: string, userId: string, usuario: string, debeCambiar: boolean) {
  const mb = await fetch(url() + "/rest/v1/miembros?on_conflict=ot_id,user_id", { method: "POST", headers: { ...H("avance"), Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ ot_id: otId, user_id: userId, rol: "cliente", usuario, debe_cambiar_clave: debeCambiar }) });
  if (!mb.ok) throw new Error("No pude asociar al cliente a la OT: " + (await mb.text()).slice(0, 200));
}
async function alerta(otId: string, titulo: string, cuerpo: string) {
  await post("alertas", { ot_id: otId, titulo, cuerpo, nivel: "info" }, "avance", "return=minimal").catch(() => {});
}

// Correo de invitación (Resend). Breve, remitente de SEREIN, logo.
async function enviarInvitacion(ot: any, inv: any, enlace: string): Promise<{ ok: boolean; error?: string }> {
  const apiKey = (Deno.env.get("RESEND_API_KEY") || "").trim();
  const from = (Deno.env.get("ALERTAS_EMAIL_FROM") || "").trim();
  if (!apiKey || !from) return { ok: false, error: "Faltan los secretos RESEND_API_KEY o ALERTAS_EMAIL_FROM: el enlace quedó creado, cópialo y envíalo tú." };
  const saludo = inv.nombre ? esc(inv.nombre) : "Estimado cliente";
  const html = `<div style="font-family:Inter,Arial,sans-serif;color:#191C20;max-width:560px;margin:0 auto">
<div style="display:flex;align-items:center;gap:10px;border-bottom:3px solid #F77716;padding-bottom:10px;margin-bottom:16px"><img src="${portalUrl()}/icons/icon-192.png" width="36" height="36" alt="SEREIN" style="border-radius:8px"><div><div style="font-size:11px;letter-spacing:.08em;color:#5A636E">SEREIN GROUP · AVANCE DE OBRA</div><div style="font-size:17px;font-weight:800">${esc(ot.codigo)} · ${esc(ot.nombre)}</div></div></div>
<p style="font-size:14px;line-height:1.6">${saludo}:</p>
<p style="font-size:14px;line-height:1.6">Desde hoy puede seguir su obra en línea: avance por proceso, libro de obra, documentos y estados de pago, en un solo lugar.</p>
<p style="margin:22px 0"><a href="${enlace}" style="background:#F77716;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:8px;display:inline-block">Entrar a mi obra</a></p>
<p style="font-size:12.5px;color:#5A636E;line-height:1.6">El enlace es personal, sirve una sola vez y vence en ${DIAS_VIGENCIA} días. Al abrirlo creará su contraseña; después entrará con su correo y contraseña en <a href="${portalUrl()}" style="color:#D9600A">${portalUrl().replace("https://", "")}</a>.<br>Si el enlace venció, pida a SEREIN que se lo reenvíe.</p>
<p style="font-size:12px;color:#9AA3AD;margin-top:18px">SEREIN Group · Gerencia de Proyectos · este correo lo genera el sistema de control de obra.</p></div>`;
  const res = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: [inv.correo], subject: `Su obra ${ot.codigo} en línea · SEREIN`, html }) });
  if (!res.ok) return { ok: false, error: "No se pudo enviar el correo (Resend " + res.status + "): " + (await res.text()).slice(0, 150) };
  return { ok: true };
}

const estadoDe = (inv: any) => inv.revocado_en ? "revocada" : inv.usado_en ? "usada" : new Date(inv.vence).getTime() < Date.now() ? "vencida" : "vigente";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const accion = String(body?.accion || "crear");

    // ---------- Sin sesión: el cliente abre el enlace ----------
    if (accion === "ver" || accion === "aceptar") {
      const tk = String(body?.token || "").replace(/[^a-f0-9]/gi, "");
      if (!tk) return json({ ok: false, error: "El enlace no es válido." });
      const inv = (await get(`invitaciones?select=*&token=eq.${tk}`))[0];
      if (!inv) return json({ ok: false, error: "El enlace no existe o ya fue reemplazado por uno nuevo. Pide a SEREIN que te reenvíe la invitación." });
      const ot = (await get(`ots?select=id,codigo,nombre,cliente,portal_publicado&id=eq.${inv.ot_id}`))[0];
      const estado = estadoDe(inv);
      if (accion === "ver") return json({ ok: true, estado, ot: ot ? { codigo: ot.codigo, nombre: ot.nombre, cliente: ot.cliente } : null, nombre: inv.nombre, correo: inv.correo, vence: inv.vence, entrada: portalUrl() });
      if (estado !== "vigente") return json({ ok: false, estado, error: estado === "usada" ? "Este enlace ya se usó. Entra con tu correo o usuario y tu contraseña." : estado === "vencida" ? "Este enlace venció (dura " + DIAS_VIGENCIA + " días). Pide a SEREIN que te reenvíe la invitación." : "Esta invitación fue revocada por SEREIN." });
      const password = String(body?.password || "");
      if (password.length < 8) return json({ ok: false, error: "La contraseña debe tener al menos 8 caracteres." });
      const nombre = String(body?.nombre || inv.nombre || ot?.cliente || "Cliente").slice(0, 120);
      // Cuenta: el correo invitado, o un usuario técnico corto si la invitación fue solo por enlace.
      let email = inv.correo && correoValido(inv.correo) ? inv.correo.toLowerCase() : "";
      let usuarioLogin = email;
      if (!email) {
        let base = slug(inv.usuario || nombre || ot?.cliente || "cliente") || "cliente";
        if (base.length < 3) base = base + ".cliente";
        let u = base, n = 1;
        while (await buscarUsuario(u + "@" + DOMINIO)) { n++; u = base + "." + n; if (n > 50) break; }
        email = u + "@" + DOMINIO; usuarioLogin = u;
      }
      let user = await buscarUsuario(email);
      let existente = false;
      if (!user) user = await crearUsuario(email, password, nombre, ot);
      else existente = true; // ya tenía cuenta (otra obra): no se le cambia la contraseña.
      await asegurarPerfil(user.id, nombre);
      await asegurarMiembro(inv.ot_id, user.id, usuarioLogin, false);
      await patch(`invitaciones?id=eq.${inv.id}`, { usado_en: new Date().toISOString(), user_id: user.id, nombre });
      await alerta(inv.ot_id, "El cliente aceptó la invitación: " + nombre, "Entra con " + usuarioLogin + (existente ? " (ya tenía cuenta)" : "") + ".");
      return json({ ok: true, email, usuario: usuarioLogin, existente, ot: ot ? { codigo: ot.codigo, nombre: ot.nombre } : null, mensaje: existente ? "Ya tenías una cuenta en SEREIN: entra con tu contraseña de siempre." : "Tu acceso quedó creado." });
    }

    // ---------- Con sesión: administrador de la OT ----------
    const otId = String(body?.ot_id || "");
    if (!otId) return json({ ok: false, error: "Falta ot_id." });
    const acceso = await autorizar(req, otId);
    if (!acceso.ok) return json({ ok: false, error: acceso.error });
    const ot = (await get(`ots?select=id,codigo,nombre,cliente,portal_publicado,correo_cliente&id=eq.${otId}`))[0];
    if (!ot) return json({ ok: false, error: "La OT no existe." });

    if (accion === "invitar" || accion === "reenviar") {
      let correo: string | null = null, nombre: string | null = null, enviar = false, anterior: any = null;
      if (accion === "reenviar") {
        anterior = (await get(`invitaciones?select=*&id=eq.${String(body?.invitacion_id || "")}&ot_id=eq.${otId}`))[0];
        if (!anterior) return json({ ok: false, error: "La invitación no existe." });
        if (anterior.usado_en) return json({ ok: false, error: "Esa invitación ya fue usada: el cliente ya tiene acceso." });
        correo = anterior.correo; nombre = anterior.nombre; enviar = !!anterior.correo;
        await patch(`invitaciones?id=eq.${anterior.id}`, { revocado_en: new Date().toISOString() });
      } else {
        correo = body?.correo ? String(body.correo).trim().toLowerCase() : null;
        if (correo && !correoValido(correo)) return json({ ok: false, error: "El correo del cliente no es válido." });
        nombre = body?.nombre ? String(body.nombre).slice(0, 120) : (ot.cliente || null);
        enviar = !!(body?.enviar_correo && correo);
      }
      const tk = token();
      const vence = new Date(Date.now() + DIAS_VIGENCIA * 864e5).toISOString();
      const [inv] = await post("invitaciones", { ot_id: otId, token: tk, correo, nombre, usuario: correo ? null : slug(nombre || ot.cliente || "cliente"), creado_por: acceso.uid, vence });
      const enlace = `${portalUrl()}/?invitacion=${tk}`;
      let correoEnviado = false, avisoCorreo = "";
      if (enviar) {
        const r = await enviarInvitacion(ot, inv, enlace);
        correoEnviado = r.ok; avisoCorreo = r.ok ? "" : (" " + r.error);
        if (r.ok) await patch(`invitaciones?id=eq.${inv.id}`, { enviado_correo: true });
      }
      await alerta(otId, (accion === "reenviar" ? "Invitación reenviada" : "Invitación al cliente creada") + (correo ? " · " + correo : " · por enlace"), "Vence el " + new Date(vence).toLocaleDateString("es-CL") + ". Un solo uso." + (correoEnviado ? " Correo enviado." : ""));
      return json({ ok: true, enlace, invitacion_id: inv.id, vence, correo_enviado: correoEnviado, mensaje: (correoEnviado ? "Invitación enviada a " + correo + "." : correo && enviar ? "El enlace quedó creado pero el correo no salió." + avisoCorreo : "Enlace listo: cópialo y envíaselo al cliente.") + " Vence el " + new Date(vence).toLocaleDateString("es-CL") + " y sirve una sola vez." });
    }
    if (accion === "revocar_invitacion") {
      await patch(`invitaciones?id=eq.${String(body?.invitacion_id || "")}&ot_id=eq.${otId}`, { revocado_en: new Date().toISOString() });
      return json({ ok: true, mensaje: "Invitación revocada: ese enlace ya no sirve." });
    }

    // ---------- Acceso directo (usuario corto + clave inicial) ----------
    const usuario = slug(body?.usuario || ot.cliente || "cliente");
    if (usuario.length < 3) return json({ ok: false, error: "El usuario debe tener al menos 3 letras o números." });
    const email = usuario.includes("@") ? usuario : usuario + "@" + DOMINIO;
    const nombre = String(body?.nombre || ot.cliente || usuario).slice(0, 120);

    if (accion === "revocar") {
      // El usuario puede ser el corto o el correo con que entra (invitaciones).
      const m = (await get(`miembros?select=user_id,usuario&ot_id=eq.${otId}&rol=eq.cliente`)).find((x: any) => String(x.usuario).toLowerCase() === String(body?.usuario || "").toLowerCase() || String(x.usuario).toLowerCase() === usuario);
      const u = m ? { id: m.user_id } : await buscarUsuario(email);
      if (u) {
        await del(`miembros?ot_id=eq.${otId}&user_id=eq.${u.id}`);
        const resto = await get(`miembros?select=ot_id&user_id=eq.${u.id}`);
        if (!resto.length) {
          await del(`perfiles?id=eq.${u.id}`, "public");
          await fetch(url() + `/auth/v1/admin/users/${u.id}`, { method: "DELETE", headers: H() });
        }
      }
      return json({ ok: true, mensaje: "Acceso revocado para " + (body?.usuario || usuario) + "." });
    }

    const clave = claveInicial(ot.codigo);
    if (accion === "crear") {
      let user = await buscarUsuario(email);
      if (!user) user = await crearUsuario(email, clave, nombre, ot);
      else await fetch(url() + `/auth/v1/admin/users/${user.id}`, { method: "PUT", headers: H(), body: JSON.stringify({ password: clave }) });
      await asegurarPerfil(user.id, nombre);
      await asegurarMiembro(otId, user.id, usuario, true);
      await alerta(otId, "Acceso del cliente creado: usuario «" + usuario + "»", "Debe cambiar la clave en su primer ingreso.");
      return json({ ok: true, usuario, clave_inicial: clave, entrada: portalUrl(), mensaje: "Usuario creado. Entrega la clave inicial por un canal seguro; se mostrará solo esta vez." });
    }
    if (accion === "reiniciar") {
      const m = (await get(`miembros?select=user_id,usuario&ot_id=eq.${otId}&rol=eq.cliente`)).find((x: any) => String(x.usuario).toLowerCase() === String(body?.usuario || "").toLowerCase());
      const user = m ? { id: m.user_id } : await buscarUsuario(email);
      if (!user) return json({ ok: false, error: "Ese usuario no existe. Usa «Compartir con el cliente»." });
      const r = await fetch(url() + `/auth/v1/admin/users/${user.id}`, { method: "PUT", headers: H(), body: JSON.stringify({ password: clave }) });
      if (!r.ok) return json({ ok: false, error: "No pude reiniciar la clave: " + (await r.text()).slice(0, 200) });
      await patch(`miembros?ot_id=eq.${otId}&user_id=eq.${user.id}`, { debe_cambiar_clave: true });
      return json({ ok: true, usuario: m ? m.usuario : usuario, clave_inicial: clave, mensaje: "Clave reiniciada. Se mostrará solo esta vez." });
    }
    return json({ ok: false, error: "Acción desconocida." });
  } catch (err) {
    console.error("avance-invitar-cliente error:", err);
    return json({ ok: false, error: String((err as Error)?.message || err) });
  }
});
