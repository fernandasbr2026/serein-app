-- ============================================================
-- SEREIN · Módulo Cubicaciones (2026-12-01)
-- Reemplaza la hoja del cuaderno: fecha, cliente, GD, OT, marcas con fotos,
-- líneas de multiplicación (ext/int), cantidad de piezas, unitario y total.
-- Tablas propias en public (nada pasa por app_state). Todo aditivo.
-- Lo usa cualquier usuario interno del ERP (public.es_interno_erp(): ni subcontrato, ni taller externo, ni cliente de obra).
-- Fotos: bucket existente «fotos-ot», carpeta cubicaciones/ (ya tiene política para internos).
-- ============================================================

-- Interno del ERP: la función es_interno() de 2026-10-28 no conocía el tipo 'cliente' (portal de obra); esta sí lo excluye.
create or replace function public.es_interno_erp() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and coalesce(tipo, '') not in ('subcontrato', 'taller_externo', 'cliente'));
$$;

create sequence if not exists public.cubicaciones_numero_seq start 1;

create table if not exists public.cubicaciones (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique default ('CUB-' || lpad(nextval('public.cubicaciones_numero_seq')::text, 4, '0')),
  fecha date not null default current_date,
  cliente text,
  gd text,
  ot_numero text,            -- numero de la OT del ERP (p. ej. '914' u 'OT-2026-114'); se muestra en su ficha
  ot_area text,
  cubico text,               -- quién midió (nombre libre; por defecto el usuario)
  nota text,
  estado text not null default 'borrador' check (estado in ('borrador', 'cerrada')),
  -- Totales calculados en la app y guardados para listar y para la ficha de la OT sin recalcular
  total_piezas numeric not null default 0,
  total_ext numeric not null default 0,
  total_int numeric not null default 0,
  total_m2 numeric not null default 0,
  creado_por uuid references auth.users(id),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index if not exists cubicaciones_ot_idx on public.cubicaciones (ot_numero);
create index if not exists cubicaciones_fecha_idx on public.cubicaciones (fecha desc);

-- Cada marca guarda sus líneas tal cual se escribieron (jsonb) para poder
-- reabrir y editar; los totales se guardan ya calculados.
create table if not exists public.cubicacion_marcas (
  id uuid primary key default gen_random_uuid(),
  cubicacion_id uuid not null references public.cubicaciones(id) on delete cascade,
  orden int not null default 0,
  nombre text not null default '',
  cantidad numeric not null default 1,
  ext jsonb not null default '[]'::jsonb,   -- [{casillas:['4,0','2,25','',''], veces:'1'}, …]
  int jsonb not null default '[]'::jsonb,
  fotos jsonb not null default '[]'::jsonb, -- [{path, nombre, fecha, por}]
  nota text,
  ext_pieza numeric not null default 0,
  int_pieza numeric not null default 0,
  ext_total numeric not null default 0,
  int_total numeric not null default 0,
  total numeric not null default 0
);
create index if not exists cubicacion_marcas_cub_idx on public.cubicacion_marcas (cubicacion_id, orden);

alter table public.cubicaciones enable row level security;
alter table public.cubicacion_marcas enable row level security;
drop policy if exists cubicaciones_internos on public.cubicaciones;
create policy cubicaciones_internos on public.cubicaciones for all using (public.es_interno_erp()) with check (public.es_interno_erp());
drop policy if exists cubicacion_marcas_internos on public.cubicacion_marcas;
create policy cubicacion_marcas_internos on public.cubicacion_marcas for all using (public.es_interno_erp()) with check (public.es_interno_erp());
grant select, insert, update, delete on public.cubicaciones, public.cubicacion_marcas to authenticated;
grant usage, select on sequence public.cubicaciones_numero_seq to authenticated;

-- actualizado_en automático
create or replace function public.cubicaciones_tocar() returns trigger language plpgsql as $$
begin new.actualizado_en = now(); return new; end $$;
drop trigger if exists cubicaciones_tocar on public.cubicaciones;
create trigger cubicaciones_tocar before update on public.cubicaciones for each row execute function public.cubicaciones_tocar();

-- Verificación
select (select count(*) from public.cubicaciones) as cubicaciones, (select count(*) from public.cubicacion_marcas) as marcas;
