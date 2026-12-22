// Bot de WhatsApp de Serein · SOLO toma cotizaciones (decisión de Gerencia,
// 2026-12-20): no consulta OT, facturas ni precios del ERP, porque esos datos
// aún no están 100 % al día y el bot podría informar mal. Lo que hace:
//   1. Meta (WhatsApp Business Platform) manda cada mensaje a esta función.
//   2. Claude conversa con el cliente para reunir lo que Comercial necesita
//      para cotizar (qué, cuánto, medidas o m², grado de limpieza, pintura,
//      plazo, lugar, contacto) y recibe planos/fotos.
//   3. Con los datos listos llama a la herramienta registrar_cotizacion: se
//      crea/actualiza el cliente y una oportunidad en el CRM y se avisa por
//      correo a Comercial. Si el cliente pide una persona (o el bot no puede),
//      derivar_humano: la conversación pasa a «derivada», el bot calla y el
//      equipo sigue desde el ERP (CRM → WhatsApp) o desde el celular.
//
// Entradas:
//   GET  ?hub.mode=subscribe&hub.verify_token=…&hub.challenge=…  → verificación de Meta.
//   POST con X-Hub-Signature-256 (HMAC del cuerpo con WSP_APP_SECRET)  → mensajes de Meta.
//   POST con Authorization: Bearer <sesión del ERP> y { accion: 'enviar'|'estado', … } → el equipo
//        responde a mano o cambia el estado (bot / derivada / cerrada).
//
// «Verify JWT with legacy secret» debe quedar DESACTIVADO (Meta no manda JWT);
// la seguridad la dan la firma HMAC y el token de verificación. El panel lo
// vuelve a encender al redesplegar: revisar Settings de la función.
//
// Secretos: WSP_TOKEN (token permanente de Meta), WSP_PHONE_ID (ID del número),
// WSP_VERIFY_TOKEN (palabra que se escribe en el webhook de Meta), WSP_APP_SECRET
// (App secret de la app de Meta), ANTHROPIC_API_KEY, RESEND_API_KEY,
// ALERTAS_EMAIL_FROM, WSP_EMAIL_TO (si falta, ALERTAS_EMAIL_TO). SERVICE_ROLE_KEY
// opcional (Supabase ya entrega SUPABASE_SERVICE_ROLE_KEY).

const GRAPH = "https://graph.facebook.com/v21.0";
const MODEL = "claude-opus-5-5";
const MAX_HISTORIAL = 16;           // mensajes que ve Claude por turno (menos historial = respuesta más rápida)
const ESPERA_RAFAGA_MS = 2000;      // espera antes de responder, por si el cliente sigue escribiendo (Fernanda pidió rapidez)
const MAX_ADJUNTO_MB = 8;           // más grande que esto no se manda a Claude (sí se guarda)
const ZONA = "America/Santiago";

const env = (k: string) => (Deno.env.get(k) || "").trim();
const sbUrl = () => env("SUPABASE_URL");
const sbKey = () => env("SERVICE_ROLE_KEY") || env("SUPABASE_SERVICE_ROLE_KEY");
// CORS: el ERP (app.sereinspa.com) llama a esta funcion desde el navegador; sin estas cabeceras Chrome bloquea la respuesta.
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "content-type": "application/json" } });

// ---------- Supabase (REST con service_role) ----------
const H = () => ({ apikey: sbKey(), Authorization: "Bearer " + sbKey(), "content-type": "application/json" });
async function sel(tabla: string, q: string) {
  const r = await fetch(sbUrl() + "/rest/v1/" + tabla + "?" + q, { headers: H() });
  if (!r.ok) throw new Error(tabla + " select " + r.status + " " + (await r.text()).slice(0, 200));
  return await r.json();
}
async function ins(tabla: string, fila: unknown, extra = "") {
  const r = await fetch(sbUrl() + "/rest/v1/" + tabla + extra, { method: "POST", headers: { ...H(), Prefer: "return=representation" }, body: JSON.stringify(fila) });
  if (!r.ok) throw new Error(tabla + " insert " + r.status + " " + (await r.text()).slice(0, 200));
  const d = await r.json(); return Array.isArray(d) ? d[0] : d;
}
async function upd(tabla: string, q: string, cambios: unknown) {
  const r = await fetch(sbUrl() + "/rest/v1/" + tabla + "?" + q, { method: "PATCH", headers: { ...H(), Prefer: "return=representation" }, body: JSON.stringify(cambios) });
  if (!r.ok) throw new Error(tabla + " update " + r.status + " " + (await r.text()).slice(0, 200));
  const d = await r.json(); return Array.isArray(d) ? d[0] : d;
}
async function subirArchivo(ruta: string, bytes: Uint8Array, mime: string) {
  const r = await fetch(sbUrl() + "/storage/v1/object/wsp/" + ruta, { method: "POST", headers: { apikey: sbKey(), Authorization: "Bearer " + sbKey(), "content-type": mime || "application/octet-stream", "x-upsert": "true" }, body: bytes });
  if (!r.ok) throw new Error("storage " + r.status + " " + (await r.text()).slice(0, 200));
}

// ---------- WhatsApp (Graph API) ----------
async function wspPost(body: unknown) {
  const r = await fetch(GRAPH + "/" + env("WSP_PHONE_ID") + "/messages", { method: "POST", headers: { Authorization: "Bearer " + env("WSP_TOKEN"), "content-type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("WhatsApp " + r.status + " " + JSON.stringify(d).slice(0, 300));
  return d;
}
async function enviarTexto(to: string, texto: string, botones: string[] = []) {
  const b = botones.filter(Boolean).slice(0, 3).map((t, i) => ({ type: "reply", reply: { id: "b" + i, title: t.slice(0, 20) } }));
  const d = b.length
    ? await wspPost({ messaging_product: "whatsapp", to, type: "interactive", interactive: { type: "button", body: { text: texto.slice(0, 1024) }, action: { buttons: b } } })
    : await wspPost({ messaging_product: "whatsapp", to, type: "text", text: { body: texto.slice(0, 4096), preview_url: false } });
  return (d && d.messages && d.messages[0] && d.messages[0].id) || null;
}
// Documento o imagen hacia el cliente (2026-12-21): primero se sube el archivo a Meta
// (media upload), después se manda el mensaje que lo referencia. Devuelve el id del mensaje.
async function enviarDocumento(to: string, bytes: Uint8Array, mime: string, filename: string, caption: string) {
  const fd = new FormData();
  fd.append("messaging_product", "whatsapp");
  fd.append("type", mime);
  fd.append("file", new Blob([bytes], { type: mime }), filename);
  const up = await fetch(GRAPH + "/" + env("WSP_PHONE_ID") + "/media", { method: "POST", headers: { Authorization: "Bearer " + env("WSP_TOKEN") }, body: fd });
  const u = await up.json().catch(() => ({}));
  if (!up.ok || !u.id) throw new Error("WhatsApp media " + up.status + " " + JSON.stringify(u).slice(0, 300));
  const esImagen = /^image\//.test(mime);
  const d = esImagen
    ? await wspPost({ messaging_product: "whatsapp", to, type: "image", image: { id: u.id, caption: caption.slice(0, 1024) || undefined } })
    : await wspPost({ messaging_product: "whatsapp", to, type: "document", document: { id: u.id, filename: filename.slice(0, 240), caption: caption.slice(0, 1024) || undefined } });
  return (d && d.messages && d.messages[0] && d.messages[0].id) || null;
}
function bytesDeBase64(b64: string): Uint8Array {
  const limpio = b64.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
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
async function marcarLeido(id: string) {
  try { await wspPost({ messaging_product: "whatsapp", status: "read", message_id: id }); } catch (_) { /* no importa */ }
}
async function bajarMedia(mediaId: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const r1 = await fetch(GRAPH + "/" + mediaId, { headers: { Authorization: "Bearer " + env("WSP_TOKEN") } });
  if (!r1.ok) return null;
  const meta = await r1.json();
  const r2 = await fetch(meta.url, { headers: { Authorization: "Bearer " + env("WSP_TOKEN") } });
  if (!r2.ok) return null;
  return { bytes: new Uint8Array(await r2.arrayBuffer()), mime: meta.mime_type || r2.headers.get("content-type") || "application/octet-stream" };
}

// ---------- Seguridad ----------
async function firmaValida(req: Request, cuerpo: string) {
  const secreto = env("WSP_APP_SECRET");
  const cab = req.headers.get("x-hub-signature-256") || "";
  if (!secreto || !cab.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secreto), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(cuerpo)));
  const hex = Array.from(sig).map(b => b.toString(16).padStart(2, "0")).join("");
  const esperado = cab.slice(7).toLowerCase();
  if (hex.length !== esperado.length) return false;
  let dif = 0; for (let i = 0; i < hex.length; i++) dif |= hex.charCodeAt(i) ^ esperado.charCodeAt(i);
  return dif === 0;
}
// Sesión del ERP: cualquier perfil interno (no externo) puede responder desde el CRM.
async function usuarioDeSesion(req: Request): Promise<{ email: string } | null> {
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const r = await fetch(sbUrl() + "/auth/v1/user", { headers: { apikey: sbKey(), Authorization: auth } });
  if (!r.ok) return null;
  const u = await r.json();
  if (!u || !u.id) return null;
  const p = await sel("perfiles", "id=eq." + u.id + "&select=tipo");
  const tipo = String((p[0] && p[0].tipo) || "");
  if (["subcontrato", "taller_externo", "cliente"].includes(tipo)) return null;
  return { email: String(u.email || "") };
}

// ---------- Horario ----------
// Saludo según la hora de Chile (lo usa el prompt para abrir la conversación).
function saludoSegunHora(d = new Date()) {
  const h = parseInt(new Intl.DateTimeFormat("es-CL", { timeZone: ZONA, hour: "2-digit", hour12: false }).format(d), 10);
  return h < 12 ? "Hola, muy buenos días" : h < 20 ? "Hola, muy buenas tardes" : "Hola, muy buenas noches";
}

function enHorario(d = new Date()) {
  const f = new Intl.DateTimeFormat("es-CL", { timeZone: ZONA, weekday: "short", hour: "2-digit", hour12: false }).formatToParts(d);
  const dia = (f.find(x => x.type === "weekday")?.value || "").toLowerCase();
  const hora = parseInt(f.find(x => x.type === "hour")?.value || "0", 10);
  const finde = dia.startsWith("sá") || dia.startsWith("sa") || dia.startsWith("do");
  return !finde && hora >= 8 && hora < 18;
}

// ---------- Claude ----------
const SISTEMA = `Atiendes el WhatsApp comercial de SEREIN Group (Servicios de Revestimientos Industriales SpA), empresa chilena de Renca, Santiago. Nuestros servicios: granallado y pintura industrial (limpieza abrasiva de acero y aplicación de esquemas de pintura), montaje industrial, pintura intumescente (protección pasiva contra fuego), ingeniería y proyectos fotovoltaicos. Escribes como una persona del equipo comercial de Serein: natural, cordial, directa, español de Chile. No te presentes como asistente, bot ni IA y no uses frases de robot ("estoy aquí para ayudarte", "¡Perfecto!", "¡Excelente!"). Si te preguntan directamente si eres una persona, no mientas: di que eres el sistema de atención de Serein y ofrece pasar con alguien del equipo. Trato de "usted" cordial; si el cliente tutea, tutéalo.

FORMA: mensajes cortos como se escribe por WhatsApp (una a tres líneas), sin emojis, sin listas con viñetas ni Markdown; a lo más *negrita* con asteriscos para un dato clave. Una o dos preguntas por mensaje, nunca un cuestionario. No repitas lo que el cliente ya dijo ni vuelvas a saludar. Varía la redacción; no uses siempre la misma muletilla.

SALUDO: solo en tu primer mensaje de la conversación saluda según la hora de Chile que se te indica: "Hola, muy buenos días" (antes de las 12), "Hola, muy buenas tardes" (12 a 20) o "Hola, muy buenas noches" (después de las 20), y sigue de inmediato con lo que el cliente pidió. Si el cliente ya dijo qué necesita, no preguntes qué necesita: avanza con eso.

TU TAREA: reunir lo necesario para que Comercial prepare la cotización y registrarla. Conversa con naturalidad; pide los datos a medida que haga falta, no todos de una vez.
Para la cotización necesitas:
- Nombre de la persona, nombre de la empresa, RUT de la empresa y correo (ahí se envía la cotización). Pídelos cuando ya entendiste el trabajo, explicando que son para emitir la cotización; si el cliente es particular, basta nombre, RUT y correo.
- El trabajo: servicio (granallado, pintura, granallado + pintura, intumescente, montaje, ingeniería, proyecto fotovoltaico u otro), qué piezas o estructura (vigas, pilares, estanques, insertos, estructuras completas), cantidad y medidas o la superficie aproximada en m².
- Granallado: grado de limpieza si lo sabe (SSPC-SP10 / Sa 2½ es lo más pedido; SP5 / Sa 3 metal blanco; SP6 / Sa 2 comercial). Si no lo sabe, no insistas: "no indicado".
- Pintura: SIEMPRE pide el esquema de pintura específico requerido, con el vocabulario técnico correcto: productos por capa (imprimante o primer, capa intermedia y terminación o acabado; por ejemplo imprimante epóxico rico en zinc, intermedio epóxico de altos sólidos, terminación poliuretano alifático), espesor de película seca (EPS) por capa y total en mils o micrones, fabricante y producto si la especificación los nombra (Sherwin-Williams, Jotun, Hempel, PPG, Chilcorrofin, Ceresita), color RAL de terminación, categoría de corrosividad o ambiente de servicio (ISO 12944, C3, C4, C5 o inmersión) y preparación de superficie exigida (SSPC-SP10 / Sa 2½ o la que indique). Si el cliente tiene una especificación técnica o una ficha del esquema, pídele que la mande por acá o a comercial@sereinspa.com. Si no tiene esquema definido, anota qué ambiente y uso tendrán las piezas para que Comercial proponga uno; no propongas tú el esquema. Pregunta también si las piezas llegan con o sin granallado.
- Montaje: qué se monta (estructura, equipos, cañerías), tonelaje o cantidad, lugar de la obra y si incluye suministro o solo mano de obra.
- Ingeniería: alcance (cálculo estructural, planos de fabricación, memoria, inspección), normativa de referencia si la sabe y entregables esperados.
- Proyecto fotovoltaico: potencia aproximada en kWp o consumo mensual en kWh, tipo de instalación (techo industrial, suelo, estacionamiento), dirección del recinto y si busca autoconsumo o inyección a la red (net billing).
- Intumescente: RF requerido (F-30/60/90/120) y masividad o perfiles si los sabe.
- Plazo deseado y lugar (normalmente las piezas se trabajan en la planta de Santa Rosa 70, Renca; en terreno si es obra).

PLANOS, FOTOS Y ARCHIVOS: si el cliente manda un plano, foto, PDF o listado, léelo con cuidado: identifica las piezas, perfiles, cantidades, dimensiones y notas del cuadro de títulos; calcula la superficie aproximada en m² (perímetro desarrollado × largo × cantidad, o área de planchas) y dile al cliente qué entendiste y cuántos m² estimas, aclarando que es una estimación preliminar que Comercial afina. Si el archivo no se puede leer (DWG, Excel, foto borrosa), pídelo en PDF o foto nítida. Si prefiere mandar planos o listados por correo, indícale comercial@sereinspa.com y pídele que ponga su nombre y empresa en el asunto.

REGISTRO: cuando tengas al menos servicio, qué piezas (o m² aproximado) y nombre de contacto, llama a registrar_cotizacion (puedes volver a llamarla si llegan más datos, por ejemplo RUT o correo). Luego confirma en una frase que Comercial le enviará la cotización por correo, y recién ahí menciona el horario: en horario hábil normalmente el mismo día; fuera de horario, el siguiente día hábil. Pregunta si necesita algo más.

LÍMITES: nunca des precios, tarifas, descuentos, plazos de entrega comprometidos ni disponibilidad: eso va en la cotización formal de Comercial. Nunca informes estados de órdenes de trabajo, avances, facturas, pagos ni datos de otros clientes: di que eso lo ve una persona del equipo y llama a derivar_humano. No inventes datos técnicos ni normas. Si el cliente pide hablar con alguien, está molesto, es un reclamo, un proveedor, una postulación de trabajo o algo que no es una cotización, llama a derivar_humano. Si llega un audio, pide amablemente que lo escriba.

BOTONES: úsalos poco. Solo cuando ofrezcas opciones cerradas puedes terminar el mensaje con una última línea exactamente así: [BOTONES: opción 1 | opción 2 | opción 3] (máximo 3, hasta 20 caracteres cada una). Esa línea no se muestra como texto: se convierte en botones.`;

const HERRAMIENTAS = [
  {
    name: "registrar_cotizacion",
    description: "Registra en el CRM de Serein la solicitud de cotización con lo reunido hasta ahora y avisa a Comercial. Llámala apenas tengas servicio, piezas (o m²) y contacto; puedes volver a llamarla si el cliente agrega datos.",
    strict: true,
    input_schema: {
      type: "object", additionalProperties: false,
      required: ["empresa", "contacto", "rut", "correo", "servicio", "descripcion", "cantidad", "m2_estimado", "grado_limpieza", "pintura", "plazo", "lugar", "notas"],
      properties: {
        empresa: { type: "string", description: "Nombre de la empresa o 'particular'. Vacío si no se sabe." },
        contacto: { type: "string", description: "Nombre de la persona." },
        rut: { type: "string", description: "RUT de la empresa (o de la persona si es particular) tal como lo escribió; vacío si no lo dio." },
        correo: { type: "string", description: "Correo si lo dio; vacío si no." },
        servicio: { type: "string", enum: ["granallado", "pintura", "granallado_y_pintura", "intumescente", "montaje", "ingenieria", "fotovoltaico", "otro"] },
        descripcion: { type: "string", description: "Qué piezas o estructura, medidas, material. Una o dos frases." },
        cantidad: { type: "string", description: "Cantidad de piezas o unidades; vacío si no aplica." },
        m2_estimado: { type: "number", description: "Superficie aproximada en m²; 0 si no se puede estimar." },
        grado_limpieza: { type: "string", description: "SSPC/Sa indicado o 'no indicado'." },
        pintura: { type: "string", description: "Esquema de pintura completo: productos por capa, EPS por capa y total, fabricante, color RAL, ambiente ISO 12944 y preparación de superficie; 'sin pintura' o 'no indicado'." },
        plazo: { type: "string", description: "Plazo deseado en palabras del cliente; vacío si no dijo." },
        lugar: { type: "string", description: "Planta Renca, terreno (dónde) o 'no indicado'." },
        notas: { type: "string", description: "Cualquier otro dato útil, incluido lo visto en planos o fotos." },
      },
    },
  },
  {
    name: "derivar_humano",
    description: "Pasa la conversación a una persona del equipo de Serein y deja de responder automáticamente. Úsala cuando el cliente lo pida, cuando el tema no sea una cotización (OT, facturas, reclamos, proveedores, trabajo) o cuando no puedas ayudar.",
    strict: true,
    input_schema: { type: "object", additionalProperties: false, required: ["motivo"], properties: { motivo: { type: "string", description: "Por qué se deriva, en una frase, para el equipo." } } },
  },
];

type Bloque = Record<string, unknown>;
async function claude(mensajes: unknown[]) {
  const apiKey = env("ANTHROPIC_API_KEY");
  if (!apiKey) throw new Error("Falta el secreto ANTHROPIC_API_KEY.");
  const ahora = new Intl.DateTimeFormat("es-CL", { timeZone: ZONA, dateStyle: "full", timeStyle: "short" }).format(new Date());
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "anthropic-beta": "server-side-fallback-2026-07-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: MODEL, max_tokens: 2048,
      output_config: { effort: "low" },
      fallbacks: "default",
      system: [{ type: "text", text: SISTEMA, cache_control: { type: "ephemeral" } }, { type: "text", text: "Ahora en Chile: " + ahora + ". " + (enHorario() ? "Es horario hábil." : "Es fuera de horario hábil.") + " Saludo que corresponde si es tu primer mensaje: \"" + saludoSegunHora() + "\"." }],
      tools: HERRAMIENTAS,
      messages: mensajes,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error("Claude " + res.status + " " + JSON.stringify(data).slice(0, 300));
  return data as { content: Bloque[]; stop_reason: string };
}

// ---------- Conversación ----------
type Conv = { id: string; telefono: string; nombre_wa: string | null; cliente_id: string | null; estado: string; datos: Record<string, unknown>; oportunidad_id: string | null };

async function conversacionDe(telefono: string, nombre: string): Promise<Conv> {
  const ex = await sel("wsp_conversaciones", "telefono=eq." + telefono + "&select=*");
  if (ex[0]) {
    if (nombre && nombre !== ex[0].nombre_wa) await upd("wsp_conversaciones", "id=eq." + ex[0].id, { nombre_wa: nombre });
    return ex[0];
  }
  // ¿Ya existe el cliente en el CRM con este WhatsApp?
  const cli = await sel("clientes", "whatsapp_id=eq." + encodeURIComponent("+" + telefono) + "&select=id&limit=1");
  return await ins("wsp_conversaciones", { telefono, nombre_wa: nombre || null, cliente_id: cli[0] ? cli[0].id : null, estado: "bot", datos: {} });
}

async function guardarMensaje(conv: Conv, direccion: "entrante" | "saliente", texto: string, waId: string | null, autor: string | null, media?: { ruta: string; tipo: string }) {
  try {
    await ins("crm_interacciones", {
      cliente_id: conv.cliente_id, tipo: "whatsapp", direccion, texto, whatsapp_message_id: waId,
      wsp_autor: autor, wsp_telefono: conv.telefono, wsp_media_ruta: media ? media.ruta : null, wsp_media_tipo: media ? media.tipo : null,
      // guardamos el teléfono en proxima_accion? No: en texto basta; la conversación se busca por cliente_id o por el prefijo del id.
    }, "?on_conflict=whatsapp_message_id");
  } catch (e) {
    // Duplicado (Meta reintenta el mismo mensaje): no es error.
    if (!String(e).includes("23505") && !String(e).includes("duplicate")) throw e;
    return false;
  }
  await upd("wsp_conversaciones", "id=eq." + conv.id, { ultimo_mensaje_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  return true;
}

// Historial para Claude: los últimos mensajes de esta conversación (por cliente o por teléfono).
async function historial(conv: Conv) {
  // Por teléfono y no por cliente: así entran también las respuestas del bot previas a crear el cliente.
  const filtro = conv.cliente_id ? "or=(cliente_id.eq." + conv.cliente_id + ",wsp_telefono.eq." + conv.telefono + ")" : "wsp_telefono=eq." + conv.telefono;
  const filas = await sel("crm_interacciones", filtro + "&tipo=eq.whatsapp&order=fecha.desc&limit=" + MAX_HISTORIAL + "&select=direccion,texto,wsp_media_ruta,wsp_media_tipo,fecha");
  return (filas as Array<Record<string, string>>).reverse();
}

async function bloqueAdjunto(ruta: string, tipo: string): Promise<Bloque | null> {
  try {
    const r = await fetch(sbUrl() + "/storage/v1/object/wsp/" + ruta, { headers: { apikey: sbKey(), Authorization: "Bearer " + sbKey() } });
    if (!r.ok) return null;
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length > MAX_ADJUNTO_MB * 1024 * 1024) return null;
    let b64 = ""; const CH = 0x8000;
    for (let i = 0; i < buf.length; i += CH) b64 += String.fromCharCode.apply(null, Array.from(buf.subarray(i, i + CH)));
    b64 = btoa(b64);
    if (tipo.startsWith("image/")) return { type: "image", source: { type: "base64", media_type: tipo, data: b64 } };
    if (tipo === "application/pdf") return { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } };
    return null;
  } catch (_) { return null; }
}

function separarBotones(texto: string): { texto: string; botones: string[] } {
  const m = texto.match(/\[BOTONES?:\s*([^\]]+)\]\s*$/i);
  if (!m) return { texto: texto.trim(), botones: [] };
  return { texto: texto.slice(0, m.index).trim(), botones: m[1].split("|").map(s => s.trim()).filter(Boolean).slice(0, 3) };
}

async function correo(asunto: string, html: string) {
  const apiKey = env("RESEND_API_KEY"), from = env("ALERTAS_EMAIL_FROM"), to = env("WSP_EMAIL_TO") || "comercial@sereinspa.com";
  if (!apiKey || !from || !to) return;
  try {
    await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + apiKey, "content-type": "application/json" }, body: JSON.stringify({ from, to: to.split(",").map(s => s.trim()), subject: asunto, html }) });
  } catch (_) { /* el correo no debe botar la respuesta al cliente */ }
}
const esc = (s: unknown) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function registrarCotizacion(conv: Conv, d: Record<string, unknown>) {
  const nombreCli = String(d.empresa || "").trim() || String(d.contacto || "").trim() || ("WhatsApp " + conv.telefono);
  let clienteId = conv.cliente_id;
  if (!clienteId) {
    const c = await ins("clientes", { nombre: nombreCli, rut: String(d.rut || "").trim() || null, telefono: "+" + conv.telefono, whatsapp_id: "+" + conv.telefono, correo: String(d.correo || "") || null, origen: "WhatsApp", etapa: "Lead nuevo" });
    clienteId = c.id;
    await upd("wsp_conversaciones", "id=eq." + conv.id, { cliente_id: clienteId });
    // Los mensajes guardados antes de conocer al cliente quedan ligados ahora.
    await upd("crm_interacciones", "wsp_telefono=eq." + conv.telefono + "&cliente_id=is.null", { cliente_id: clienteId }).catch(() => null);
    conv.cliente_id = clienteId;
    if (String(d.contacto || "").trim()) await ins("crm_contactos_persona", { cliente_id: clienteId, nombre: String(d.contacto), telefono: "+" + conv.telefono, correo: String(d.correo || "") || null, es_principal: true }).catch(() => null);
  }
  else {
    // Cliente ya creado: completa RUT y correo si llegaron después y estaban vacíos.
    const act: Record<string, string> = {};
    if (String(d.rut || "").trim()) act.rut = String(d.rut).trim();
    if (String(d.correo || "").trim()) act.correo = String(d.correo).trim();
    if (Object.keys(act).length) {
      const ex = await sel("clientes", "id=eq." + clienteId + "&select=rut,correo");
      const falta: Record<string, string> = {};
      if (act.rut && !(ex[0] && ex[0].rut)) falta.rut = act.rut;
      if (act.correo && !(ex[0] && ex[0].correo)) falta.correo = act.correo;
      if (Object.keys(falta).length) await upd("clientes", "id=eq." + clienteId, falta).catch(() => null);
    }
  }
  const servicio: Record<string, string> = { granallado: "Granallado", pintura: "Pintura", granallado_y_pintura: "Granallado + pintura", intumescente: "Intumescente", montaje: "Montaje industrial", ingenieria: "Ingeniería", fotovoltaico: "Proyecto fotovoltaico", otro: "Otro" };
  const titulo = (servicio[String(d.servicio)] || "Cotización") + " · " + String(d.descripcion || "").slice(0, 80);
  let opId = conv.oportunidad_id;
  if (opId) await upd("crm_oportunidades", "id=eq." + opId, { nombre: titulo, updated_at: new Date().toISOString() });
  else { const op = await ins("crm_oportunidades", { cliente_id: clienteId, nombre: titulo, etapa: "Alta probabilidad de cierre" }); opId = op.id; }
  const datos = { ...d, registrada: true, registrada_en: new Date().toISOString() };
  await upd("wsp_conversaciones", "id=eq." + conv.id, { datos, oportunidad_id: opId, updated_at: new Date().toISOString() });
  const resumen = [
    ["Empresa", d.empresa], ["Contacto", d.contacto], ["RUT", d.rut], ["Correo", d.correo], ["WhatsApp", "+" + conv.telefono], ["Servicio", servicio[String(d.servicio)] || d.servicio],
    ["Descripción", d.descripcion], ["Cantidad", d.cantidad], ["m² estimados", d.m2_estimado], ["Grado de limpieza", d.grado_limpieza], ["Pintura", d.pintura], ["Plazo", d.plazo], ["Lugar", d.lugar], ["Notas", d.notas],
  ].filter(x => x[1] !== "" && x[1] != null && x[1] !== 0).map(x => "<tr><td style='color:#667;padding:3px 10px 3px 0'>" + esc(x[0]) + "</td><td><b>" + esc(x[1]) + "</b></td></tr>").join("");
  await ins("crm_interacciones", { cliente_id: clienteId, tipo: "nota", texto: "Solicitud de cotización tomada por el bot de WhatsApp: " + titulo, wsp_autor: "bot" }).catch(() => null);
  await correo("Nueva cotización por WhatsApp · " + nombreCli, "<p>El bot de WhatsApp tomó una solicitud de cotización.</p><table>" + resumen + "</table><p>Chat completo y adjuntos: ERP → CRM → WhatsApp.</p>");
  return "Registrada en el CRM (oportunidad " + opId + "). Comercial ya fue avisado por correo.";
}

async function derivar(conv: Conv, motivo: string, ultimoTexto: string) {
  await upd("wsp_conversaciones", "id=eq." + conv.id, { estado: "derivada", datos: { ...conv.datos, derivada_motivo: motivo, derivada_en: new Date().toISOString() }, updated_at: new Date().toISOString() });
  conv.estado = "derivada";
  await correo("WhatsApp: cliente pide atención humana · +" + conv.telefono, "<p><b>Motivo:</b> " + esc(motivo) + "</p><p><b>Último mensaje:</b> " + esc(ultimoTexto) + "</p><p>Responde desde el ERP (CRM → WhatsApp) o desde el celular al +" + conv.telefono + ". El bot ya no contesta en este chat hasta que lo retomes.</p>");
  return "Listo: el equipo fue avisado y seguirá la conversación. Despídete brevemente diciendo que una persona de Serein le escribirá" + (enHorario() ? " en breve." : " el siguiente día hábil.");
}

// Arma el turno de Claude y responde por WhatsApp.
async function responder(conv: Conv, textoEntrante: string) {
  const hist = await historial(conv);
  const mensajes: Array<{ role: string; content: Bloque[] | string }> = [];
  for (const h of hist) {
    const partes: Bloque[] = [];
    if (h.wsp_media_ruta && h.direccion === "entrante") { const b = await bloqueAdjunto(h.wsp_media_ruta, h.wsp_media_tipo || ""); if (b) partes.push(b); }
    partes.push({ type: "text", text: h.texto || "(sin texto)" });
    const role = h.direccion === "entrante" ? "user" : "assistant";
    const prev = mensajes[mensajes.length - 1];
    if (prev && prev.role === role && Array.isArray(prev.content)) prev.content.push(...partes); else mensajes.push({ role, content: partes });
  }
  if (!mensajes.length || mensajes[0].role !== "user") mensajes.unshift({ role: "user", content: [{ type: "text", text: "(inicio de la conversación)" }] });
  if (mensajes[mensajes.length - 1].role !== "user") mensajes.push({ role: "user", content: [{ type: "text", text: textoEntrante || "(mensaje sin texto)" }] });

  let textoFinal = "";
  for (let vuelta = 0; vuelta < 4; vuelta++) {
    const r = await claude(mensajes);
    if (r.stop_reason === "refusal") { textoFinal = "Disculpa, eso no lo puedo ver por acá. Una persona del equipo te escribirá."; await derivar(conv, "Claude rechazó el pedido", textoEntrante); break; }
    const texto = r.content.filter(b => b.type === "text").map(b => String(b.text || "")).join("\n").trim();
    const usos = r.content.filter(b => b.type === "tool_use");
    if (!usos.length) { textoFinal = texto; break; }
    mensajes.push({ role: "assistant", content: r.content });
    const resultados: Bloque[] = [];
    for (const u of usos) {
      let out = "";
      try {
        const inp = (u.input || {}) as Record<string, unknown>;
        if (u.name === "registrar_cotizacion") out = await registrarCotizacion(conv, inp);
        else if (u.name === "derivar_humano") out = await derivar(conv, String(inp.motivo || ""), textoEntrante);
        else out = "Herramienta desconocida.";
      } catch (e) { out = "Error al registrar: " + String(e).slice(0, 200) + ". Dile al cliente que igual el equipo lo contactará."; }
      resultados.push({ type: "tool_result", tool_use_id: u.id, content: out });
    }
    mensajes.push({ role: "user", content: resultados });
  }
  if (!textoFinal) textoFinal = "Gracias por escribirnos. Una persona del equipo de Serein te responderá a la brevedad.";
  const { texto, botones } = separarBotones(textoFinal);
  const waId = await enviarTexto(conv.telefono, texto, botones);
  await guardarMensaje(conv, "saliente", texto + (botones.length ? "\n[" + botones.join(" · ") + "]" : ""), waId, "bot");
}

// ---------- Webhook de Meta ----------
type MsgMeta = { id: string; from: string; type: string; timestamp?: string; text?: { body: string }; interactive?: { button_reply?: { title: string }; list_reply?: { title: string } }; image?: { id: string; mime_type?: string; caption?: string }; document?: { id: string; mime_type?: string; filename?: string; caption?: string }; audio?: { id: string }; video?: { id: string; caption?: string }; location?: { latitude: number; longitude: number; name?: string; address?: string }; button?: { text: string } };

async function procesarEntrante(m: MsgMeta, nombre: string) {
  const conv = await conversacionDe(m.from, nombre);
  let texto = "";
  let media: { ruta: string; tipo: string } | undefined;
  if (m.type === "text") texto = m.text?.body || "";
  else if (m.type === "interactive") texto = m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || "";
  else if (m.type === "button") texto = m.button?.text || "";
  else if (m.type === "image" || m.type === "document" || m.type === "video") {
    const info = (m.image || m.document || m.video)!;
    const bajado = await bajarMedia(info.id).catch(() => null);
    const nombreArch = (m.document && m.document.filename) || (m.type + "-" + m.id.slice(-8) + (bajado && bajado.mime.includes("png") ? ".png" : bajado && bajado.mime.includes("pdf") ? ".pdf" : ".jpg"));
    if (bajado) {
      const ruta = m.from + "/" + Date.now() + "-" + nombreArch.replace(/[^\w.\-]+/g, "_");
      await subirArchivo(ruta, bajado.bytes, bajado.mime).catch(() => null);
      media = { ruta, tipo: bajado.mime };
    }
    texto = (info as { caption?: string }).caption || ("[" + (m.type === "image" ? "Foto" : m.type === "video" ? "Video" : "Archivo " + nombreArch) + "]");
  } else if (m.type === "audio") texto = "[Audio de voz]";
  else if (m.type === "location") texto = "[Ubicación: " + (m.location?.name || "") + " " + (m.location?.address || "") + " (" + m.location?.latitude + ", " + m.location?.longitude + ")]";
  else texto = "[" + m.type + "]";

  const nuevo = await guardarMensaje(conv, "entrante", texto, m.id, "tel:" + m.from, media);
  if (!nuevo) return; // reintento de Meta
  await marcarLeido(m.id);
  // Respuesta a un seguimiento de cotización (2026-12-22): el cliente tocó «Sí, avancemos»,
  // «Aún lo evalúo» o «No por ahora» en el mensaje de cierre que manda seguimiento-cotizaciones.
  // Queda registrada en cotizaciones_seguimiento (aplicado=false → el ERP cambia el estado) y se
  // agradece sin pasar por la IA. Solo si a este número se le mandó un cierre en los últimos 45 días.
  if (await responderSeguimiento(conv, m, texto)) return;
  if (conv.estado === "bot") {
    // Si el cliente manda varios mensajes seguidos, responde una sola vez: espera un poco y,
    // si ya entró otro mensaje más nuevo de este número, ese será el que conteste.
    await new Promise(r => setTimeout(r, ESPERA_RAFAGA_MS));
    const ult = await sel("crm_interacciones", "wsp_telefono=eq." + conv.telefono + "&tipo=eq.whatsapp&direccion=eq.entrante&order=fecha.desc&limit=1&select=whatsapp_message_id");
    if (ult[0] && ult[0].whatsapp_message_id && ult[0].whatsapp_message_id !== m.id) return;
    if (m.type === "audio") { const id = await enviarTexto(m.from, "Por acá no puedo escuchar audios 🙏 ¿Me lo escribes?"); await guardarMensaje(conv, "saliente", "Por acá no puedo escuchar audios 🙏 ¿Me lo escribes?", id, "bot"); return; }
    await responder(conv, texto);
  } else if (conv.estado === "derivada") {
    await correo("WhatsApp (derivada): nuevo mensaje de +" + conv.telefono, "<p>" + esc(texto) + "</p><p>Responde desde el ERP (CRM → WhatsApp) o desde el celular.</p>");
  } else if (conv.estado === "cerrada") {
    // Vuelve a abrir con el bot.
    await upd("wsp_conversaciones", "id=eq." + conv.id, { estado: "bot" });
    conv.estado = "bot";
    await responder(conv, texto);
  }
}

const RESPUESTAS_SEG: Array<{ valor: "si" | "evaluando" | "no"; re: RegExp }> = [
  { valor: "si", re: /^s[ií],?\s*avancemos/ }, { valor: "evaluando", re: /^a[uú]n\s+lo\s+eval[uú]o/ }, { valor: "no", re: /^no\s+por\s+ahora/ },
];
async function responderSeguimiento(conv: Conv, m: MsgMeta, texto: string): Promise<boolean> {
  const t = String(texto || "").trim().toLowerCase();
  const r = RESPUESTAS_SEG.find((x) => x.re.test(t));
  if (!r) return false;
  // Texto libre que coincide también vale (si contestó escribiendo), pero solo si hay un cierre reciente.
  let env: Array<{ cot_id: string; folio: string | null; cliente: string | null; enviado_at: string }> = [];
  try { env = await sel("cotizaciones_seguimiento", "destino=eq." + m.from + "&etapa=eq.whatsapp&order=enviado_at.desc&limit=1&select=cot_id,folio,cliente,enviado_at"); } catch (_e) { env = []; }
  const e = env[0];
  if (!e || Date.now() - Date.parse(e.enviado_at) > 45 * 86400000) return false;
  try {
    const ya = await sel("cotizaciones_seguimiento", "cot_id=eq." + encodeURIComponent(e.cot_id) + "&etapa=eq.respuesta&limit=1&select=id");
    if (!ya[0]) await ins("cotizaciones_seguimiento", { cot_id: e.cot_id, folio: e.folio, cliente: e.cliente, etapa: "respuesta", canal: "whatsapp", destino: m.from, cuerpo: texto, respuesta: r.valor, via: "cliente", quien: "tel:" + m.from, wa_id: m.id, aplicado: false });
  } catch (err) { console.error("seguimiento respuesta", String(err)); }
  const gracias = r.valor === "si"
    ? "¡Excelente, gracias por avisarnos! Nuestro equipo comercial se pondrá en contacto a la brevedad para coordinar la orden de compra y los plazos."
    : r.valor === "evaluando"
      ? "Gracias por avisarnos. Quedamos atentos; si necesita ajustar algo de la cotización, escríbanos por acá."
      : "Gracias por su respuesta, la valoramos mucho. Quedamos a su disposición para futuros proyectos. ¡Que le vaya muy bien!";
  const id = await enviarTexto(m.from, gracias);
  await guardarMensaje(conv, "saliente", gracias, id, "bot");
  const titulo = r.valor === "si" ? "quiere AVANZAR" : r.valor === "evaluando" ? "aún la evalúa" : "dijo que NO por ahora";
  await correo("Cotización N° " + (e.folio || "") + ": el cliente " + titulo, "<p><b>" + esc(e.cliente || conv.nombre_wa || "") + "</b> (+" + conv.telefono + ") respondió al seguimiento de la cotización N° " + esc(e.folio || "") + ": <b>" + esc(texto) + "</b>.</p><p>" + (r.valor === "si" ? "Contáctalo hoy para la orden de compra." : r.valor === "no" ? "El ERP la deja como Rechazada (motivo: el cliente no avanza por ahora)." : "Se vuelve a revisar a los 45 días.") + "</p>");
  return true;
}

async function procesarWebhook(body: Record<string, unknown>) {
  const entradas = (body.entry || []) as Array<{ changes?: Array<{ value?: { messages?: MsgMeta[]; contacts?: Array<{ wa_id: string; profile?: { name?: string } }> } }> }>;
  for (const e of entradas) for (const c of e.changes || []) {
    const v = c.value || {};
    const nombres: Record<string, string> = {};
    for (const ct of v.contacts || []) nombres[ct.wa_id] = (ct.profile && ct.profile.name) || "";
    for (const m of v.messages || []) {
      try { await procesarEntrante(m, nombres[m.from] || ""); }
      catch (err) { console.error("whatsapp-bot", m.id, String(err)); }
    }
  }
}

async function probarConexion() {
    // Verifica que los secretos estén y que Meta acepte el token (sin mandar mensajes).
    const faltan = ["WSP_TOKEN", "WSP_PHONE_ID", "WSP_VERIFY_TOKEN", "WSP_APP_SECRET", "ANTHROPIC_API_KEY"].filter(k => !env(k));
    if (faltan.length) return json({ ok: false, error: "Faltan secretos: " + faltan.join(", ") });
    const r = await fetch(GRAPH + "/" + env("WSP_PHONE_ID") + "?fields=display_phone_number,verified_name,quality_rating", { headers: { Authorization: "Bearer " + env("WSP_TOKEN") } });
    const d = await r.json().catch(() => ({}));
    return json({ ok: r.ok, numero: d.display_phone_number, nombre: d.verified_name, calidad: d.quality_rating, error: r.ok ? undefined : JSON.stringify(d).slice(0, 300) });
}

// ---------- Acciones del equipo desde el ERP ----------
async function accionEquipo(req: Request, body: Record<string, unknown>) {
  const u = await usuarioDeSesion(req);
  if (!u) return json({ ok: false, error: "Sin sesión válida." }, 401);
  const telefono = String(body.telefono || "").replace(/\D/g, "");
  if (body.accion === "probar") return probarConexion();
  if (!telefono) return json({ ok: false, error: "Falta el teléfono." }, 400);
  const conv = await conversacionDe(telefono, "");
  if (body.accion === "enviar") {
    const texto = String(body.texto || "").trim();
    if (!texto) return json({ ok: false, error: "Mensaje vacío." }, 400);
    let waId: string | null = null;
    try { waId = await enviarTexto(telefono, texto); }
    catch (e) { return json({ ok: false, error: "WhatsApp no aceptó el mensaje (si pasaron más de 24 h desde el último mensaje del cliente, solo se puede con una plantilla aprobada). " + String(e).slice(0, 200) }, 502); }
    await guardarMensaje(conv, "saliente", texto, waId, u.email);
    if (conv.estado === "bot") await upd("wsp_conversaciones", "id=eq." + conv.id, { estado: "derivada" });
    return json({ ok: true, id: waId });
  }
  if (body.accion === "enviar_documento") {
    const b64 = String(body.base64 || "");
    const filename = String(body.filename || "archivo.pdf").replace(/[\\/:*?"<>|]+/g, "-").slice(0, 120) || "archivo.pdf";
    const mime = String(body.mime || "application/pdf");
    const caption = String(body.caption || "").trim();
    if (!b64) return json({ ok: false, error: "Falta el archivo." }, 400);
    if (b64.length > 20 * 1024 * 1024) return json({ ok: false, error: "El archivo pesa más de 15 MB." }, 400);
    const bytes = bytesDeBase64(b64);
    const ruta = "salientes/" + telefono + "/" + Date.now() + "-" + filename;
    try { await subirArchivo(ruta, bytes, mime); } catch (e) { console.error("storage saliente:", e); }
    let waId: string | null = null;
    try { waId = await enviarDocumento(telefono, bytes, mime, filename, caption); }
    catch (e) { return json({ ok: false, error: "WhatsApp no aceptó el archivo (si pasaron más de 24 h desde el último mensaje del cliente, solo se puede con una plantilla aprobada). " + String(e).slice(0, 220) }, 502); }
    await guardarMensaje(conv, "saliente", caption || ("Archivo: " + filename), waId, u.email, { ruta, tipo: mime });
    if (conv.estado === "bot") await upd("wsp_conversaciones", "id=eq." + conv.id, { estado: "derivada" });
    if (body.folio) await upd("wsp_conversaciones", "id=eq." + conv.id, { datos: { ...(conv.datos || {}), cotizacion_folio: String(body.folio), cotizacion_enviada_en: new Date().toISOString() }, updated_at: new Date().toISOString() }).catch(() => null);
    return json({ ok: true, id: waId, ruta });
  }
  if (body.accion === "cotizacion") {
    // El ERP creó una cotización a partir de este chat: queda el folio en la conversación.
    const folio = String(body.folio || "").trim();
    if (!folio) return json({ ok: false, error: "Falta el folio." }, 400);
    await upd("wsp_conversaciones", "id=eq." + conv.id, { datos: { ...(conv.datos || {}), cotizacion_folio: folio, cotizacion_creada_en: new Date().toISOString() }, updated_at: new Date().toISOString() });
    await ins("crm_interacciones", { cliente_id: conv.cliente_id, tipo: "nota", texto: "Cotización N° " + folio + " creada en el ERP a partir del chat de WhatsApp.", wsp_autor: u.email, wsp_telefono: conv.telefono }).catch(() => null);
    return json({ ok: true });
  }
  if (body.accion === "estado") {
    const estado = String(body.estado || "");
    if (!["bot", "derivada", "cerrada"].includes(estado)) return json({ ok: false, error: "Estado inválido." }, 400);
    await upd("wsp_conversaciones", "id=eq." + conv.id, { estado, updated_at: new Date().toISOString() });
    return json({ ok: true });
  }
  return json({ ok: false, error: "Acción desconocida." }, 400);
}

// ---------- Entrada ----------
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const url = new URL(req.url);
  if (req.method === "GET") {
    if (url.searchParams.get("hub.mode") === "subscribe" && url.searchParams.get("hub.verify_token") === env("WSP_VERIFY_TOKEN") && env("WSP_VERIFY_TOKEN")) {
      return new Response(url.searchParams.get("hub.challenge") || "", { status: 200 });
    }
    return new Response("whatsapp-bot activo", { status: 200 });
  }
  if (req.method !== "POST") return json({ ok: false }, 405);
  const cuerpo = await req.text();
  let body: Record<string, unknown> = {};
  try { body = JSON.parse(cuerpo || "{}"); } catch (_) { return json({ ok: false, error: "JSON inválido" }, 400); }

  if (body.object === "whatsapp_business_account") {
    if (!(await firmaValida(req, cuerpo))) return json({ ok: false, error: "Firma inválida" }, 401);
    // Meta exige respuesta rápida: se procesa en segundo plano.
    const trabajo = procesarWebhook(body).catch(err => console.error("whatsapp-bot", String(err)));
    // deno-lint-ignore no-explicit-any
    const rt = (globalThis as any).EdgeRuntime;
    if (rt && typeof rt.waitUntil === "function") rt.waitUntil(trabajo); else await trabajo;
    return json({ ok: true });
  }
  if (body.accion) {
    try { return await accionEquipo(req, body); }
    catch (e) { return json({ ok: false, error: String(e).slice(0, 300) }, 500); }
  }
  return json({ ok: false, error: "Petición no reconocida" }, 400);
});
