// ============================================================
// SEREIN · Subida automática de protocolos cerrados a Google Drive
// Supabase Edge Function — subir-protocolo-drive
// ============================================================
// Recibe el PDF ya armado de un protocolo (generado en el navegador con
// jsPDF/html-to-image, ver src/protocolo-pdf.js) como base64, y lo sube
// a la carpeta de Drive de SEREIN, organizada por cliente y, dentro de
// cada cliente, por NV (nota de venta): crea (o reutiliza) la carpeta del
// cliente dentro de la raiz, y dentro de esa, si el protocolo trae NV,
// una subcarpeta con ese NV — el archivo queda ahi. Si no hay NV, queda
// directo en la carpeta del cliente (mismo comportamiento de antes).
//
// Autenticacion: cuenta de servicio de Google Cloud (JWT firmado con su
// clave privada, cambiado por un access token OAuth2) — no requiere que
// nadie inicie sesion en Google, la cuenta de servicio ya tiene permiso
// de Editor sobre la carpeta (se le compartio a mano una vez).
//
// Requiere los secretos:
//   GOOGLE_SERVICE_ACCOUNT_JSON  (el JSON completo de la cuenta de servicio)
//   DRIVE_ROOT_FOLDER_ID         (opcional — si no esta, usa el ID de abajo)
// ============================================================

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Carpeta "PROTOCOLOS SEREIN GROUP" en Drive, compartida como Editor con
// la cuenta de servicio erp-protocolos-drive@serein-erp-drive.iam.gserviceaccount.com
const ROOT_FOLDER_ID_DEFAULT = "1ITXE9qjXKDAEm-kOoTYnbc7QfeOYYLWY";

function base64UrlFromBytes(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
// Decodifica base64 a bytes por trozos de 1 MB de texto (múltiplo de 4), para no
// crear una cadena binaria del tamaño completo del archivo.
function bytesDeBase64(b64: string): Uint8Array {
  const limpio = b64.replace(/\s+/g, "");
  const relleno = limpio.endsWith("==") ? 2 : limpio.endsWith("=") ? 1 : 0;
  const total = Math.floor(limpio.length / 4) * 3 - relleno;
  const out = new Uint8Array(total);
  const PASO = 1 << 20;
  let pos = 0;
  for (let i = 0; i < limpio.length; i += PASO) {
    const bin = atob(limpio.slice(i, i + PASO));
    for (let j = 0; j < bin.length && pos < total; j++) out[pos++] = bin.charCodeAt(j);
  }
  return out;
}
function base64Url(obj: object): string {
  return base64UrlFromBytes(new TextEncoder().encode(JSON.stringify(obj)));
}

async function importPrivateKey(pem: string): Promise<CryptoKey> {
  const clean = pem.replace(/-----BEGIN PRIVATE KEY-----/, "").replace(/-----END PRIVATE KEY-----/, "").replace(/\s+/g, "");
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return crypto.subtle.importKey("pkcs8", bytes.buffer, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
}

// Cambia la cuenta de servicio por un access token OAuth2 de corta
// duracion (1 hora) — se pide uno nuevo en cada invocacion, mas simple
// que cachear y suficiente para el volumen de protocolos que se cierran.
async function tokenDeServicio(credJson: any): Promise<string> {
  const ahora = Math.floor(Date.now() / 1000);
  const claims = {
    iss: credJson.client_email,
    scope: "https://www.googleapis.com/auth/drive",
    aud: credJson.token_uri || "https://oauth2.googleapis.com/token",
    iat: ahora,
    exp: ahora + 3600,
  };
  const header = { alg: "RS256", typ: "JWT" };
  const unsigned = `${base64Url(header)}.${base64Url(claims)}`;
  const key = await importPrivateKey(credJson.private_key);
  const sigBuf = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const jwt = `${unsigned}.${base64UrlFromBytes(new Uint8Array(sigBuf))}`;

  const res = await fetch(credJson.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
  });
  if (!res.ok) throw new Error("No se pudo autenticar con Google: " + (await res.text()).slice(0, 400));
  const data = await res.json();
  return data.access_token;
}

// Busca una subcarpeta por nombre dentro de un padre dado (Unidad
// compartida); si no existe, la crea. Genérica — se usa tanto para la
// carpeta del cliente (dentro de la raiz) como para la carpeta del NV
// (dentro de la del cliente), encadenando llamadas. La raiz es una Unidad
// compartida (Shared Drive) — las cuentas de servicio no tienen cuota
// propia para escribir en una carpeta normal de "Mi unidad" (Google lo
// rechaza con 403), asi que TODAS las llamadas necesitan
// supportsAllDrives=true (y las de busqueda ademas
// includeItemsFromAllDrives + corpora=drive + driveId) para que la API
// funcione dentro de una unidad compartida — driveId siempre es el id de
// la Unidad compartida raiz, no el de la carpeta padre inmediata.
async function buscarOCrearCarpeta(token: string, driveId: string, parentId: string, nombre: string): Promise<string> {
  const limpio = nombre.trim() || "Sin nombre";
  const q = `'${parentId}' in parents and name = '${limpio.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const params = new URLSearchParams({
    q, fields: "files(id,name)",
    supportsAllDrives: "true", includeItemsFromAllDrives: "true",
    corpora: "drive", driveId,
  });
  const buscar = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const encontrado = await buscar.json();
  if (encontrado.files && encontrado.files.length) return encontrado.files[0].id;

  const crear = await fetch("https://www.googleapis.com/drive/v3/files?fields=id&supportsAllDrives=true", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ name: limpio, mimeType: "application/vnd.google-apps.folder", parents: [parentId] }),
  });
  if (!crear.ok) throw new Error(`No se pudo crear la carpeta "${limpio}": ` + (await crear.text()).slice(0, 400));
  const creado = await crear.json();
  return creado.id;
}


// ============================================================
// Autorización (auditoría 2026-10-27, hallazgo S-7/S-12)
// ============================================================
// Antes cualquiera que llegara a esta URL podía ejecutarla (y, en las de IA, gastar créditos). Ahora:
// 1) la petición debe traer la sesión del usuario (supabase.functions.invoke la manda sola),
// 2) el perfil de ese usuario tiene que estar en PERMITIDOS,
// 3) hay tope de archivos y tamaño por llamada, y 4) cada llamada a la IA queda anotada en ia_uso.
// Se responde con HTTP 200 y { ok: false, error } para que la app muestre el motivo tal cual.
const PERMITIDOS: string[] = ['gerencia', 'admin', 'comercial', 'proyectos', 'jefe', 'supervisor'];
const MAX_ARCHIVOS = 8;
const MAX_MB_ARCHIVOS = 25;
async function autorizarPeticion(req: Request): Promise<{ ok: true; uid: string; tipo: string } | { ok: false; error: string }> {
  const auth = (req.headers.get("Authorization") || "").trim();
  if (!/^Bearer\s+\S+/i.test(auth)) return { ok: false, error: "Debes iniciar sesión para usar esta función." };
  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = (Deno.env.get("SUPABASE_ANON_KEY") || "").trim();
  const srv = (Deno.env.get("SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
  try {
    const u = await fetch(url + "/auth/v1/user", { headers: { Authorization: auth, apikey: anon || srv } });
    if (!u.ok) return { ok: false, error: "Tu sesión no es válida o venció: vuelve a iniciar sesión." };
    const user = await u.json();
    const uid = user && user.id ? String(user.id) : "";
    if (!uid) return { ok: false, error: "Tu sesión no es válida: vuelve a iniciar sesión." };
    const p = await fetch(url + "/rest/v1/perfiles?select=tipo&id=eq." + encodeURIComponent(uid), { headers: { apikey: srv, Authorization: "Bearer " + srv } });
    const filas = p.ok ? await p.json() : [];
    const tipo = String((Array.isArray(filas) && filas[0] && filas[0].tipo) || "");
    if (!tipo || !PERMITIDOS.includes(tipo)) return { ok: false, error: "Tu perfil no tiene permiso para usar esta función." };
    return { ok: true, uid, tipo };
  } catch (_e) { return { ok: false, error: "No se pudo comprobar tu sesión. Inténtalo de nuevo." }; }
}
function limitarArchivos(archivos: any[]) {
  if (!Array.isArray(archivos)) return;
  if (archivos.length > MAX_ARCHIVOS) throw new Error("Máximo " + MAX_ARCHIVOS + " archivos por lectura.");
  const bytes = archivos.reduce((a: number, x: any) => a + Math.floor(String((x && x.base64) || "").length * 3 / 4), 0);
  if (bytes > MAX_MB_ARCHIVOS * 1024 * 1024) throw new Error("Los archivos superan " + MAX_MB_ARCHIVOS + " MB en total: súbelos en menos partes o con menor resolución.");
}
// Deja constancia de cada llamada a la IA (tokens reales). Si la tabla no existe, no interrumpe nada.
async function registrarUsoIA(funcion: string, modelo: string | null, uso: any, referencia: string, ok: boolean, error?: string) {
  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const srv = (Deno.env.get("SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
    await fetch(url + "/rest/v1/ia_uso", {
      method: "POST",
      headers: { apikey: srv, Authorization: "Bearer " + srv, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({
        funcion, modelo,
        tokens_entrada: uso?.input_tokens ?? null, tokens_salida: uso?.output_tokens ?? null,
        tokens_cache_escritura: uso?.cache_creation_input_tokens ?? null, tokens_cache_lectura: uso?.cache_read_input_tokens ?? null,
        referencia, ok, error: error ? String(error).slice(0, 300) : null,
      }),
    });
  } catch (_e) { /* sin registro */ }
}


// ============================================================
// Avisos automáticos al cliente (2026-12-10)
// ============================================================
// Al cerrar un protocolo, además de subirlo, se puede (a) compartir la
// carpeta de Drive como LECTOR con los correos del cliente y (b) mandarle
// un correo con el PDF adjunto: de bienvenida la primera vez (presenta la
// carpeta) y de aviso en cada protocolo siguiente. El ERP decide si es la
// primera vez y pasa los correos; aquí no se guarda estado. Si el correo
// o la compartición fallan, el PDF igual quedó en Drive: se devuelve
// error_aviso y la app lo muestra sin deshacer nada.
// Secretos usados: RESEND_API_KEY, CALIDAD_EMAIL_FROM (remitente; si falta,
// ALERTAS_EMAIL_FROM) y CALIDAD_EMAIL_TO (copia interna; si falta, ALERTAS_EMAIL_TO).
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const correoValido = (c: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c);

// Comparte la carpeta como lector con cada correo (sin el aviso de Google:
// el nuestro ya lleva el enlace). Devuelve cuáles quedaron nuevos; si uno
// ya estaba compartido no se repite. Un correo que no sea cuenta de Google
// igual recibe el enlace y Google le pide iniciar sesión al abrirlo.
async function compartirCarpeta(token: string, folderId: string, correos: string[]): Promise<{ nuevos: string[]; errores: string[] }> {
  const nuevos: string[] = [], errores: string[] = [];
  const lista = await fetch(`https://www.googleapis.com/drive/v3/files/${folderId}/permissions?supportsAllDrives=true&fields=permissions(emailAddress,role)`, { headers: { Authorization: `Bearer ${token}` } });
  const ya = new Set<string>();
  if (lista.ok) for (const pm of ((await lista.json()).permissions || [])) if (pm.emailAddress) ya.add(String(pm.emailAddress).toLowerCase());
  for (const correo of correos) {
    if (ya.has(correo.toLowerCase())) continue;
    const compartir = (notificar: boolean) => fetch(`https://www.googleapis.com/drive/v3/files/${folderId}/permissions?supportsAllDrives=true&sendNotificationEmail=${notificar}`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ role: "reader", type: "user", emailAddress: correo }),
    });
    let r = await compartir(false);
    // Un correo que no es cuenta de Google (ej. anavarrete@ingomar.cl, 2026-12-23) solo se puede
    // compartir si Google le manda su propio aviso: se reintenta con la notificación encendida.
    if (!r.ok) { const txt = await r.text(); if (/no Google account|sendNotificationEmail/i.test(txt)) r = await compartir(true); else { errores.push(correo + ": " + txt.slice(0, 160)); continue; } }
    if (r.ok) nuevos.push(correo); else errores.push(correo + ": " + (await r.text()).slice(0, 160));
  }
  return { nuevos, errores };
}

type Aviso = { correos: string[]; bienvenida: boolean; ot?: string; protocolo?: string; tipo?: string; oc?: string; encargado?: string };

function htmlAviso(a: Aviso, carpetaLink: string | null, archivo: string, cliente: string, nv: string): string {
  const saludo = a.encargado ? "Estimado/a " + esc(a.encargado) : "Estimado cliente";
  const ref = [a.ot ? "OT " + esc(a.ot) : "", nv ? "NV " + esc(nv) : "", a.oc ? "OC " + esc(a.oc) : ""].filter(Boolean).join(" · ");
  const boton = carpetaLink ? `<p style="margin:22px 0"><a href="${carpetaLink}" style="background:#F77716;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:8px;display:inline-block">Abrir la carpeta de protocolos</a></p>` : "";
  const cuerpo = a.bienvenida
    ? `<p style="font-size:14px;line-height:1.6">${saludo}:</p>
<p style="font-size:14px;line-height:1.6">Le damos la bienvenida al <b>acceso en línea a sus protocolos de calidad</b> de SEREIN. Desde hoy, cada vez que Control de Calidad cierre un protocolo de un trabajo suyo, usted lo recibirá en este correo con el PDF adjunto, sin tener que pedirlo.</p>
<p style="font-size:14px;line-height:1.6"><b>¿Qué protocolos recibirá?</b><br>
· <b>PIG</b> – Protocolo de inicio de granallado: condiciones ambientales, perfil de anclaje y grado de limpieza.<br>
· <b>PGP</b> – Protocolo de granallado y pintura: espesores de película por capa y total, con los instrumentos y sus certificados.<br>
· <b>Ensayo de adherencia</b>: resultado del ensayo según la norma aplicada.</p>
<p style="font-size:14px;line-height:1.6"><b>Su carpeta compartida.</b> Cada trabajo (por nota de venta u orden de trabajo) tiene una carpeta en Google Drive donde quedan todos sus protocolos, siempre al día. La compartimos como lectura con este mismo correo; si usa una cuenta Google, la verá en «Compartido conmigo». Cuando iniciemos un trabajo nuevo le llegará el enlace de su carpeta sin un nuevo correo de bienvenida.</p>
${boton}
<p style="font-size:14px;line-height:1.6">Adjuntamos el primer protocolo: <b>${esc(a.protocolo || archivo)}</b>.</p>
<p style="font-size:14px;line-height:1.6">Si desea que estos avisos lleguen también a otra persona de su empresa, responda este correo y lo agregamos.</p>`
    : `<p style="font-size:14px;line-height:1.6">${saludo}:</p>
<p style="font-size:14px;line-height:1.6">Se cerró un nuevo protocolo de calidad de su trabajo: <b>${esc(a.protocolo || archivo)}</b>. Va adjunto en PDF y ya quedó también en su carpeta compartida.</p>
${boton}`;
  return `<div style="font-family:Inter,Arial,sans-serif;color:#191C20;max-width:560px;margin:0 auto">
<div style="border-bottom:3px solid #F77716;padding-bottom:10px;margin-bottom:16px"><div style="font-size:11px;letter-spacing:.08em;color:#5A636E">SEREIN GROUP · CONTROL DE CALIDAD</div><div style="font-size:17px;font-weight:800">${esc(cliente)}${ref ? ' <span style="color:#5A636E;font-weight:600">· ' + ref + "</span>" : ""}</div></div>
${cuerpo}
<p style="font-size:12.5px;color:#5A636E;line-height:1.6">Si tiene observaciones sobre este protocolo, responda este correo y lo atenderá Control de Calidad de SEREIN.</p>
<p style="font-size:12px;color:#9AA3AD;margin-top:18px">SEREIN Group · Servicios de Revestimientos Industriales · este correo lo genera el sistema de gestión al cerrar cada protocolo.</p></div>`;
}

// Resend acepta hasta ~40 MB por correo; sobre este tamaño de base64 (≈18 MB de
// PDF) el protocolo no se adjunta y el correo lleva el enlace directo al archivo.
const MAX_ADJUNTO_B64 = 24 * 1024 * 1024;
async function enviarAvisoCliente(a: Aviso, pdfBase64: string, archivo: string, carpetaLink: string | null, cliente: string, nv: string, archivoLink: string | null = null): Promise<{ ok: boolean; error?: string; aviso?: string }> {
  const apiKey = (Deno.env.get("RESEND_API_KEY") || "").trim();
  // Los protocolos salen desde la casilla de Calidad si está definida (CALIDAD_EMAIL_FROM),
  // y si no, desde la general de avisos. Lo mismo para la copia interna y el reply-to.
  const from = (Deno.env.get("CALIDAD_EMAIL_FROM") || Deno.env.get("ALERTAS_EMAIL_FROM") || "").trim();
  const copia = (Deno.env.get("CALIDAD_EMAIL_TO") || Deno.env.get("ALERTAS_EMAIL_TO") || "").split(",").map(x => x.trim()).filter(correoValido);
  if (!apiKey || !from) return { ok: false, error: "Faltan los secretos RESEND_API_KEY o ALERTAS_EMAIL_FROM." };
  const asunto = a.bienvenida
    ? `Bienvenida: acceso a sus protocolos de calidad · ${cliente} · SEREIN`
    : `Nuevo protocolo: ${a.protocolo || archivo}${nv ? " · NV " + nv : ""} · SEREIN`;
  const adjuntar = pdfBase64.length <= MAX_ADJUNTO_B64;
  let html = htmlAviso(a, carpetaLink, archivo, cliente, nv);
  if (!adjuntar) html += `<p style="font-size:13px;line-height:1.6;color:#5A636E">El PDF de este protocolo pesa más de lo que admite el correo, por eso no va adjunto: ${archivoLink ? `<a href="${archivoLink}" style="color:#F77716;font-weight:700">ábralo directamente aquí</a>` : "lo encuentra en su carpeta compartida"}.</p>`;
  const mandar = (remitente: string) => fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ from: remitente, to: a.correos, cc: copia.length ? copia : undefined, reply_to: copia[0] || undefined, subject: asunto, html, attachments: adjuntar ? [{ filename: archivo, content: pdfBase64 }] : undefined }),
  });
  let res = await mandar(from);
  if (!res.ok) {
    const txt = await res.text();
    // Si el remitente de Calidad está mal escrito o su dominio no está verificado en Resend
    // (2026-12-23: CALIDAD_EMAIL_FROM decía «sereinspa.cpm»), el aviso sale igual desde el remitente general.
    const general = (Deno.env.get("ALERTAS_EMAIL_FROM") || "").trim();
    if (res.status === 403 && /not verified/i.test(txt) && general && general !== from) {
      // Misma casilla general pero firmando como Calidad, para que el cliente no vea «Avance de obra».
      const direccion = (general.match(/<([^>]+)>/) || [, general])[1].trim();
      const respaldo = "SEREIN Control de Calidad <" + direccion + ">";
      res = await mandar(respaldo);
      if (!res.ok) return { ok: false, error: "Resend " + res.status + ": " + (await res.text()).slice(0, 160) };
      return { ok: true, aviso: "Enviado desde " + direccion + " porque el secreto CALIDAD_EMAIL_FROM está mal escrito o sin verificar en Resend (corrígelo en Supabase › Edge Functions › Secrets)." };
    }
    return { ok: false, error: "Resend " + res.status + ": " + txt.slice(0, 160) };
  }
  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const acceso = await autorizarPeticion(req);
  if (!acceso.ok) return new Response(JSON.stringify({ ok: false, error: acceso.error }), { status: 200, headers: { ...CORS, "Content-Type": "application/json" } });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: "Method not allowed" }), { status: 405, headers: { ...CORS, "Content-Type": "application/json" } });
  }

  try {
    const credRaw = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON");
    if (!credRaw) throw new Error("Falta el secreto GOOGLE_SERVICE_ACCOUNT_JSON en este proyecto Supabase (Edge Functions > Secrets).");
    const cred = JSON.parse(credRaw);
    const rootId = Deno.env.get("DRIVE_ROOT_FOLDER_ID") || ROOT_FOLDER_ID_DEFAULT;

    const { pdfBase64, filename, cliente, nv, ot, aviso } = await req.json();
    if (!pdfBase64) throw new Error("Falta pdfBase64 en la solicitud.");
    if (!filename) throw new Error("Falta filename en la solicitud.");

    const token = await tokenDeServicio(cred);
    const carpetaCliente = await buscarOCrearCarpeta(token, rootId, rootId, cliente || "Sin cliente");
    const nvLimpio = String(nv || "").trim();
    // Sin NV, la subcarpeta se arma por OT (pedido de Fernanda, 2026-12-23): antes el PDF
    // caia suelto en la carpeta del cliente y se mezclaban trabajos distintos.
    const otLimpio = String(ot || "").trim().replace(/^OT[\s-]*/i, "");
    const subcarpeta = (nvLimpio && nvLimpio !== "—") ? "NV " + nvLimpio : (otLimpio && otLimpio !== "—" ? "OT " + otLimpio : "");
    const folderId = subcarpeta ? await buscarOCrearCarpeta(token, rootId, carpetaCliente, subcarpeta) : carpetaCliente;

    // Un PDF con muchas fotos puede pesar decenas de MB: decodificar con un solo
    // atob() creaba una cadena binaria enorme además del arreglo final, y la
    // función se caía por «Memory limit exceeded». Se decodifica por trozos.
    const pdfBytes = bytesDeBase64(pdfBase64);

    const boundary = "serein-" + crypto.randomUUID();
    const metadata = { name: filename, parents: [folderId] };
    const parteMeta = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`;
    const parteArchivoInicio = `--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`;
    const cierre = `\r\n--${boundary}--`;

    // Blob en vez de copiar todo a un Uint8Array nuevo: una copia menos del PDF en memoria.
    const cuerpo = new Blob([parteMeta, parteArchivoInicio, pdfBytes, cierre]);

    const subida = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink&supportsAllDrives=true", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": `multipart/related; boundary=${boundary}` },
      body: cuerpo,
    });
    if (!subida.ok) throw new Error("No se pudo subir el archivo a Drive: " + (await subida.text()).slice(0, 400));
    const resultado = await subida.json();

    // Aviso al cliente (opcional): compartir la carpeta y mandar el correo con el PDF.
    let avisoOut: any = null;
    if (aviso && Array.isArray(aviso.correos)) {
      const correos = [...new Set((aviso.correos as unknown[]).map(c => String(c || "").trim().toLowerCase()).filter(correoValido))];
      if (correos.length) {
        const carpetaLink = `https://drive.google.com/drive/folders/${folderId}`;
        const comp = await compartirCarpeta(token, folderId, correos).catch(e => ({ nuevos: [] as string[], errores: [String(e?.message || e)] }));
        const a: Aviso = { ...aviso, correos, bienvenida: !!aviso.bienvenida };
        const env = await enviarAvisoCliente(a, pdfBase64, filename, carpetaLink, cliente || "Sin cliente", nvLimpio && nvLimpio !== "—" ? nvLimpio : "", resultado.webViewLink || null).catch(e => ({ ok: false, error: String(e?.message || e) }));
        avisoOut = { correos, bienvenida: a.bienvenida, carpetaLink, compartidos: comp.nuevos, enviado: env.ok, error: [env.ok ? "" : "Correo: " + env.error, (env as any).aviso || "", ...comp.errores.map(x => "Compartir: " + x)].filter(Boolean).join(" · ") || null };
      } else avisoOut = { correos: [], enviado: false, error: "Ningún correo válido para avisar." };
    }

    return new Response(JSON.stringify({ ok: true, fileId: resultado.id, webViewLink: resultado.webViewLink, carpetaLink: `https://drive.google.com/drive/folders/${folderId}`, aviso: avisoOut }), {
      status: 200,
      headers: { ...CORS, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("subir-protocolo-drive error:", err);
    return new Response(JSON.stringify({ ok: false, error: String(err?.message || err) }), {
      status: 200,
      headers: { ...CORS, "Content-Type": "application/json" },
    });
  }
});
