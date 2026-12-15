/* =============================================================================
   recibir_de_cye · función de borde para SU Supabase (la del cliente)
   Por aquí CyE les devuelve lo que hizo con cada envío: si lo aceptó o rechazó, el contrato o anexo firmado (PDF) y
   el comprobante del registro en la Dirección del Trabajo (PDF). Lo guarda en el bucket privado 'cye' y lo anota en
   cye_envios (y en cye_fichas, si usan esa tabla).

   Publicar:   supabase functions deploy recibir_de_cye --no-verify-jwt   (CyE no tiene sesión en su sistema;
               la función revisa su propia llave)
   Secretos:   supabase secrets set CYE_VUELTA=<una llave larga al azar que generan ustedes>
               Generarla, por ejemplo:  openssl rand -base64 36
               Después le pasan a CyE, por otro canal (no por correo junto con este kit):
                 · la dirección  https://<su-proyecto>.supabase.co/functions/v1/recibir_de_cye
                 · la llave CYE_VUELTA

   Lo que manda CyE:   POST  header x-cye-vuelta: <CYE_VUELTA>
     { referencia: '<su id, el mismo que mandaron>', tipo: 'ficha'|'contrato'|'anexo',
       evento: 'aceptada' | 'rechazada' | 'firmado' | 'registrado_dt',
       motivo?: 'texto (si se rechazó o falta algo)',
       documento?: { nombre: 'Contrato firmado.pdf', base64: '…' },     // en 'firmado' y 'registrado_dt'
       datos?: { fecha_firma?, fecha_registro_dt?, folio_dt? } }
   Responde { ok: true } o { ok: false, error }.
   ============================================================================= */

const CYE_VUELTA = Deno.env.get('CYE_VUELTA') || '';
const URL_SB = Deno.env.get('SUPABASE_URL') || '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const json = (o: unknown, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { 'Content-Type': 'application/json' } });
const rest = (path: string, init: RequestInit = {}) =>
  fetch(URL_SB + '/rest/v1/' + path, { ...init, headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE, 'Content-Type': 'application/json', ...(init.headers || {}) } });

/* compara sin delatar por el tiempo cuántas letras calzan */
function igual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'Usa POST' }, 405);
  if (!CYE_VUELTA) return json({ ok: false, error: 'Falta el secreto CYE_VUELTA en esta función' }, 500);
  if (!igual(req.headers.get('x-cye-vuelta') || '', CYE_VUELTA)) return json({ ok: false, error: 'Llave no válida' }, 401);
  try {
    const B = await req.json();
    const ref = String(B.referencia || '').slice(0, 120);
    const evento = String(B.evento || '');
    if (!ref || !/^(aceptada|rechazada|firmado|registrado_dt)$/.test(evento)) return json({ ok: false, error: 'Faltan referencia o evento' }, 422);

    const cambio: Record<string, unknown> = { estado: evento, devuelto_at: new Date().toISOString() };
    if (B.documento?.base64) {
      const bytes = Uint8Array.from(atob(String(B.documento.base64)), (c) => c.charCodeAt(0));
      if (!(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) return json({ ok: false, error: 'El documento no es PDF' }, 422);
      const nombre = String(B.documento.nombre || evento + '.pdf').replace(/[^\w.\-]/g, '_');
      const ruta = ref.replace(/[^\w.\-]/g, '_') + '/' + nombre;
      const up = await fetch(URL_SB + '/storage/v1/object/cye/' + ruta, { method: 'POST', headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE, 'Content-Type': 'application/pdf', 'x-upsert': 'true' }, body: bytes });
      if (!up.ok) return json({ ok: false, error: 'No se pudo guardar el PDF (' + up.status + ')' }, 500);
      if (evento === 'registrado_dt') cambio.comprobante_dt_ruta = ruta; else cambio.contrato_firmado_ruta = ruta;
    }
    /* el último envío con esa referencia */
    const r = await rest('cye_envios?referencia=eq.' + encodeURIComponent(ref) + (B.tipo ? '&tipo=eq.' + encodeURIComponent(B.tipo) : '') + '&select=id,respuesta&order=enviado_at.desc&limit=1');
    const e = (await r.json())[0];
    if (!e) return json({ ok: false, error: 'No hay un envío con esa referencia' }, 404);
    cambio.respuesta = { ...(e.respuesta || {}), devolucion: { evento, motivo: B.motivo || null, datos: B.datos || null, cuando: cambio.devuelto_at } };
    await rest('cye_envios?id=eq.' + e.id, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(cambio) });
    /* si usan cye_fichas, la referencia es su id */
    if (/^[0-9a-f-]{36}$/i.test(ref)) await rest('cye_fichas?id=eq.' + ref, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ estado: evento, actualizado_at: cambio.devuelto_at }) }).catch(() => null);
    return json({ ok: true });
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.message || e) }, 500);
  }
});
