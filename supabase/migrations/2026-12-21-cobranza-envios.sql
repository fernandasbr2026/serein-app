-- ============================================================
-- SEREIN · Registro de cobranzas enviadas a clientes (2026-12-21)
-- Cada correo de cobranza (automático de alertas-diarias cada mañana, o manual
-- desde Facturas › «Enviar cobranza») deja una fila. Así la función no repite la
-- misma etapa para la misma factura (índice único por etapa para los automáticos)
-- y el ERP muestra «Último aviso» aunque lo haya mandado el servidor.
-- Etapas: por_vencer · vencida (1–7 días) · segundo (8–14) · boletin (15+).
-- Escriben solo las funciones (service_role); el equipo solo lee. Todo aditivo.
-- ============================================================
create table if not exists public.cobranza_envios (
  id          uuid primary key default gen_random_uuid(),
  area        text not null,                 -- Santa Rosa / Istria / Proyectos (bloque de serein_facturas)
  factura_id  text,                          -- id interno de la factura en el ERP (puede cambiar si se reimporta: por eso también el número)
  numero      text not null,                 -- folio de la factura de venta
  cliente     text,
  correo      text not null,
  etapa       text not null check (etapa in ('por_vencer','vencida','segundo','boletin')),
  dias        integer,                       -- días para vencer (negativo = atraso) al momento de enviar
  saldo       numeric,
  via         text not null default 'auto' check (via in ('auto','erp')),
  quien       text,                          -- correo del usuario (via erp) o 'cron'
  resend_id   text,
  enviado_at  timestamptz not null default now()
);
create index if not exists cobranza_envios_area_numero_idx on public.cobranza_envios (area, numero, enviado_at desc);
-- Un automático por factura y etapa: si el cron corre dos veces, no manda dos correos.
create unique index if not exists cobranza_envios_auto_unico on public.cobranza_envios (area, numero, etapa) where via = 'auto';

alter table public.cobranza_envios enable row level security;
drop policy if exists "equipo lee cobranzas" on public.cobranza_envios;
create policy "equipo lee cobranzas" on public.cobranza_envios
  for select to authenticated
  using (exists (select 1 from public.perfiles p where p.id = auth.uid() and coalesce(p.tipo, '') not in ('subcontrato', 'taller_externo', 'cliente')));
-- Sin política de insert/update/delete para authenticated: escribe solo service_role (las funciones).

select count(*) as filas from public.cobranza_envios;
