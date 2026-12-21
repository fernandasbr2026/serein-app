-- 2026-12-20 · Bot de WhatsApp para tomar cotizaciones (Serein).
-- Una conversación por número. Los mensajes se guardan en crm_interacciones
-- (tipo 'whatsapp', ya existía con whatsapp_message_id único), los adjuntos en
-- el bucket privado 'wsp'. Todo aditivo: no borra ni renombra nada.
-- Correr en el SQL Editor del proyecto fyupirswsvojdswpzvjm.

create table if not exists public.wsp_conversaciones (
  id                 uuid primary key default gen_random_uuid(),
  telefono           text not null unique,              -- E.164 sin «+», como lo manda Meta (569…)
  nombre_wa          text,                              -- nombre de perfil de WhatsApp
  cliente_id         uuid references public.clientes(id) on delete set null,
  -- bot: responde la IA · derivada: la atiende una persona, el bot calla · cerrada: terminó
  estado             text not null default 'bot' check (estado in ('bot','derivada','cerrada')),
  datos              jsonb not null default '{}'::jsonb, -- lo que el bot ya recogió de la cotización
  oportunidad_id     uuid references public.crm_oportunidades(id) on delete set null,
  ultimo_mensaje_at  timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists wsp_conversaciones_ultimo_idx on public.wsp_conversaciones (ultimo_mensaje_at desc);

-- Ruta del adjunto en el bucket 'wsp' (foto, plano PDF) de un mensaje de WhatsApp.
alter table public.crm_interacciones add column if not exists wsp_media_ruta text;
alter table public.crm_interacciones add column if not exists wsp_media_tipo text;
-- Quién escribió el mensaje saliente: 'bot' o el correo de la persona del equipo.
alter table public.crm_interacciones add column if not exists wsp_autor text;
create index if not exists crm_interacciones_wsp_idx on public.crm_interacciones (whatsapp_message_id) where whatsapp_message_id is not null;

-- Mismo criterio abierto que el resto del CRM: el equipo autenticado lee y
-- cambia el estado; insertar lo hace solo la función (service_role).
alter table public.wsp_conversaciones enable row level security;
drop policy if exists wsp_conv_lee on public.wsp_conversaciones;
create policy wsp_conv_lee on public.wsp_conversaciones for select to authenticated using (true);
drop policy if exists wsp_conv_edita on public.wsp_conversaciones;
create policy wsp_conv_edita on public.wsp_conversaciones for update to authenticated using (true) with check (true);

insert into storage.buckets (id, name, public) values ('wsp', 'wsp', false) on conflict (id) do nothing;
drop policy if exists wsp_bucket_lee on storage.objects;
create policy wsp_bucket_lee on storage.objects for select to authenticated using (bucket_id = 'wsp');

-- Avisa al ERP cuando llega o sale un mensaje (Realtime sobre la tabla de conversaciones).
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'wsp_conversaciones') then
    alter publication supabase_realtime add table public.wsp_conversaciones;
  end if;
exception when others then null; end $$;
