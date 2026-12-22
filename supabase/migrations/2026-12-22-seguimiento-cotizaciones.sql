-- ============================================================
-- SEREIN · Seguimiento automático de cotizaciones (2026-12-22)
-- Cada cotización con «Hacer seguimiento» recibe, sin que nadie se acuerde:
--   1) un correo breve a los N días (5; 3 si el cliente es nuevo),
--   2) un WhatsApp de cierre con botones a los M días (12; 8 si es nuevo) —
--      por correo mientras Meta no habilite el número—,
--   3) a los 21 días sin respuesta la cotización pasa a «Sin respuesta».
-- La función seguimiento-cotizaciones (pg_cron, cada mañana) deja una fila por
-- envío acá; el ERP la lee para mostrar «Seguimiento: correo 12-ene · WhatsApp
-- 19-ene» y para aplicar los cierres y las respuestas del cliente (las filas
-- etapa = cierre / respuesta con aplicado = false). La función NUNCA escribe en
-- app_state: el cambio de estado lo hace el ERP como una edición normal, así no
-- choca con la sincronización. Todo aditivo.
-- ============================================================
create table if not exists public.cotizaciones_seguimiento (
  id          uuid primary key default gen_random_uuid(),
  cot_id      text not null,                 -- id de la cotización en serein_cotizaciones
  folio       text,
  cliente     text,
  -- correo: primer recordatorio · whatsapp: mensaje de cierre con botones · cierre: 21 días sin
  -- respuesta (el ERP la pasa a «Sin respuesta») · respuesta: lo que contestó el cliente
  etapa       text not null check (etapa in ('correo','whatsapp','cierre','respuesta')),
  canal       text not null default 'correo' check (canal in ('correo','whatsapp','sistema')),
  destino     text,                          -- correo o teléfono al que se mandó
  cuerpo      text,                          -- texto enviado (para que quede constancia)
  respuesta   text check (respuesta is null or respuesta in ('si','evaluando','no')),
  via         text not null default 'auto' check (via in ('auto','erp','cliente')),
  quien       text,                          -- 'cron', correo del usuario o el teléfono del cliente
  resend_id   text,
  wa_id       text,
  aplicado    boolean not null default true, -- false = el ERP todavía no reflejó el cierre / la respuesta en la cotización
  aplicado_at timestamptz,
  enviado_at  timestamptz not null default now()
);
create index if not exists cotizaciones_seguimiento_cot_idx on public.cotizaciones_seguimiento (cot_id, enviado_at desc);
create index if not exists cotizaciones_seguimiento_pend_idx on public.cotizaciones_seguimiento (aplicado) where aplicado = false;
-- Un automático por cotización y etapa: si el cron corre dos veces, no manda dos veces.
create unique index if not exists cotizaciones_seguimiento_auto_unico on public.cotizaciones_seguimiento (cot_id, etapa) where via = 'auto' and etapa in ('correo','whatsapp','cierre');
alter table public.cotizaciones_seguimiento enable row level security;
drop policy if exists "equipo lee seguimiento" on public.cotizaciones_seguimiento;
create policy "equipo lee seguimiento" on public.cotizaciones_seguimiento
  for select to authenticated
  using (exists (select 1 from public.perfiles p where p.id = auth.uid() and coalesce(p.tipo, '') not in ('subcontrato', 'taller_externo', 'cliente')));
-- El ERP marca aplicado = true cuando ya reflejó el cierre o la respuesta; no inserta ni borra.
drop policy if exists "equipo marca aplicado" on public.cotizaciones_seguimiento;
create policy "equipo marca aplicado" on public.cotizaciones_seguimiento
  for update to authenticated
  using (exists (select 1 from public.perfiles p where p.id = auth.uid() and coalesce(p.tipo, '') not in ('subcontrato', 'taller_externo', 'cliente')))
  with check (true);

-- Cron: 11:45 UTC = 08:45 Chile en verano (un cuarto de hora después de alertas-diarias).
do $$
begin
  if exists (select 1 from cron.job where jobname = 'seguimiento-cotizaciones') then
    perform cron.unschedule('seguimiento-cotizaciones');
  end if;
end $$;
select cron.schedule(
  'seguimiento-cotizaciones',
  '45 11 * * *',
  $$
  select net.http_post(
    url := 'https://fyupirswsvojdswpzvjm.supabase.co/functions/v1/seguimiento-cotizaciones',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'respaldo_service_role' limit 1)
    ),
    body := '{"enviar": true}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);
select jobname, schedule, active from cron.job where jobname in ('seguimiento-cotizaciones', 'alertas-diarias');
