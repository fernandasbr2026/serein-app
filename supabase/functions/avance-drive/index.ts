// ============================================================
// SEREIN · Módulo Avance de Obra · carpeta de Drive por OT
// Supabase Edge Function — avance-drive
// ============================================================
// Crea (o encuentra) la carpeta de la OT dentro de la Unidad compartida del
// ERP: <raíz> / Proyectos / «OT914 · Nombre de la obra» / subcarpetas fijas, y
// deja el id en avance.ots.drive_folder_id para que «Actualizar proyecto» la
// lea. Así cada OT nueva tiene su carpeta sin que nadie comparta nada a mano
// (la cuenta de servicio ya es miembro de la Unidad compartida, como en
// subir-factura-venta-drive). Idempotente: si ya existe, la reutiliza.
//
// Secretos: GOOGLE_SERVICE_ACCOUNT_JSON, DRIVE_ROOT_FOLDER_ID (Unidad compartida
// raíz), SERVICE_ROLE_KEY. «Verify JWT» activado; solo admin/operador de la OT.
// ============================================================
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const ROOT_FOLDER_ID_DEFAULT = "1ITXE9qjXKDAEm-kOoTYnbc7QfeOYYLWY";
const CARPETA_PROYECTOS = "Proyectos";
const SUBCARPETAS = ["01 Contrato y EDP", "02 Planos", "03 Transmittals y correos", "04 Protocolos y partes", "05 Fotos", "06 Certificados y calidad"];
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const url = () => Deno.env.get("SUPABASE_URL") || "";
const srv = () => (Deno.env.get("SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
const H = () => ({ apikey: srv(), Authorization: "Bearer " + srv(), "Content-Type": "application/json", "Accept-Profile": "avance", "Content-Profile": "avance" });

function b64urlBytes(bytes: Uint8Array): string { let bin = ""; for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]); return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
const b64url = (o: object) => b64urlBytes(new TextEncoder().encode(JSON.stringify(o)));
async function tokenDeServicio(cred: any): Promise<string> {
  const ahora = Math.floor(Date.now() / 1000);
  const unsigned = b64url({ alg: "RS256", typ: "JWT" }) + "." + b64url({ iss: cred.client_email, scope: "https://www.googleapis.com/auth/drive", aud: cred.token_uri || "https://oauth2.googleapis.com/token", iat: ahora, exp: ahora + 3600 });
  const pem = String(cred.private_key).replace(/-----BEGIN PRIVATE KEY-----/, "").replace(/-----END PRIVATE KEY-----/, "").replace(/\s+/g, "");
  const bin = atob(pem); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const key = await crypto.subtle.importKey("pkcs8", bytes.buffer, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const r = await fetch(cred.token_uri || "https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: unsigned + "." + b64urlBytes(new Uint8Array(sig)) }) });
  if (!r.ok) throw new Error("No se pudo autenticar con Google: " + (await r.text()).slice(0, 300));
  return (await r.json()).access_token;
}
// driveId = Unidad compartida raíz: la API lo exige para buscar dentro de ella.
async function buscarOCrearCarpeta(token: string, driveId: string, parentId: string, nombre: string): Promise<{ id: string; nueva: boolean }> {
  const limpio = nombre.trim();
  const q = `'${parentId}' in parents and name = '${limpio.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const p = new URLSearchParams({ q, fields: "files(id,name)", supportsAllDrives: "true", includeItemsFromAllDrives: "true", corpora: "drive", driveId });
  const b = await fetch("https://www.googleapis.com/drive/v3/files?" + p.toString(), { headers: { Authorization: "Bearer " + token } });
  const enc = await b.json();
  if (enc.files && enc.files.length) return { id: enc.files[0].id, nueva: false };
  const c = await fetch("https://www.googleapis.com/drive/v3/files?fields=id&supportsAllDrives=true", { method: "POST", headers: { Authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify({ name: limpio, mimeType: "application/vnd.google-apps.folder", parents: [parentId] }) });
  if (!c.ok) throw new Error(`No se pudo crear la carpeta «${limpio}»: ` + (await c.text()).slice(0, 300));
  return { id: (await c.json()).id, nueva: true };
}
async function autorizar(req: Request, otId: string) {
  const auth = (req.headers.get("Authorization") || "").trim();
  if (!/^Bearer\s+\S+/i.test(auth)) return { ok: false as const, error: "Debes iniciar sesión." };
  const u = await fetch(url() + "/auth/v1/user", { headers: { Authorization: auth, apikey: (Deno.env.get("SUPABASE_ANON_KEY") || "").trim() } });
  if (!u.ok) return { ok: false as const, error: "Tu sesión no es válida o venció." };
  const uid = String((await u.json())?.id || "");
  const r = await fetch(url() + `/rest/v1/miembros?select=rol&ot_id=eq.${otId}&user_id=eq.${uid}&rol=in.(admin,operador)&limit=1`, { headers: H() });
  const m = r.ok ? await r.json() : [];
  if (!m.length) return { ok: false as const, error: "Solo el equipo interno de la OT puede crear su carpeta." };
  return { ok: true as const };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const otId = String(body?.ot_id || "");
    if (!otId) return json({ ok: false, error: "Falta la OT." });
    const acceso = await autorizar(req, otId);
    if (!acceso.ok) return json({ ok: false, error: acceso.error });
    const rr = await fetch(url() + `/rest/v1/ots?select=id,codigo,nombre,drive_folder_id&id=eq.${otId}`, { headers: H() });
    const [ot] = rr.ok ? await rr.json() : [];
    if (!ot) return json({ ok: false, error: "La OT no existe." });
    const credRaw = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON");
    if (!credRaw) return json({ ok: false, error: "Falta el secreto GOOGLE_SERVICE_ACCOUNT_JSON en las funciones." });
    const rootId = (Deno.env.get("DRIVE_ROOT_FOLDER_ID") || ROOT_FOLDER_ID_DEFAULT).trim();
    const token = await tokenDeServicio(JSON.parse(credRaw));
    const proyectos = await buscarOCrearCarpeta(token, rootId, rootId, CARPETA_PROYECTOS);
    const nombreOT = `${String(ot.codigo).trim()} · ${String(ot.nombre || "").trim()}`.replace(/[\\/:*?"<>|]/g, "-").slice(0, 120);
    const carpeta = await buscarOCrearCarpeta(token, rootId, proyectos.id, nombreOT);
    const sub: string[] = [];
    for (const s of SUBCARPETAS) { const r = await buscarOCrearCarpeta(token, rootId, carpeta.id, s); if (r.nueva) sub.push(s); }
    const enlace = "https://drive.google.com/drive/folders/" + carpeta.id;
    const up = await fetch(url() + `/rest/v1/ots?id=eq.${otId}`, { method: "PATCH", headers: { ...H(), Prefer: "return=minimal" }, body: JSON.stringify({ drive_folder_id: enlace }) });
    if (!up.ok) throw new Error("No se pudo guardar la carpeta en la OT: " + (await up.text()).slice(0, 200));
    return json({ ok: true, carpeta_id: carpeta.id, enlace, nueva: carpeta.nueva, subcarpetas_creadas: sub.length, nombre: nombreOT });
  } catch (err) {
    console.error("avance-drive error:", err);
    return json({ ok: false, error: String((err as Error)?.message || err) });
  }
});
