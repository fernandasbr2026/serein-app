-- ============================================================
-- SEREIN · Módulo Registros Fotográficos (2026-12-16)
-- Jocelyn registra en planta, por OT y marca, las fotos de cada etapa
-- (ambiental, granallado, capas, pintura terminada, certificados) con la
-- hora automática o manual; después, desde la pestaña Calidad, elige la
-- marca y las fotos se cargan en el protocolo.
-- Tabla propia (nada pasa por app_state): un registro = una fila; cada
-- dispositivo escribe solo la fila que edita, así una copia atrasada de
-- otro celular no puede borrar nada. Fotos en el bucket «fotos-ot»,
-- carpeta registros/. Todo aditivo.
-- ============================================================

create table if not exists public.registros_fotograficos (
  id uuid primary key default gen_random_uuid(),
  ot_numero text not null,            -- número de la OT del ERP ('OT-995', 'OT-2026-131')
  ot_id text,                         -- id interno de la OT, si se conoce
  ot_area text,
  cliente text,
  marca text not null default '',     -- se escribe a mano; se sugieren las de la OT
  tags text[] not null default '{}',  -- etiquetas libres adicionales (opcional)
  esquema text,
  -- Las etapas con sus fotos: {ambiental:{modo,fecha,hora,humedad,tAmbiente,fotos:[]},
  --  granallado:{fotos:[]}, capas:[{nombre,producto,solicitado,modo,fecha,hora,fotos:[]}],
  --  final:{fotos:[]}, certificados:[{path,url,nombre}]}
  -- foto = {path, url, fecha (ISO del momento de subir), hora ('HH:MM'), modo ('auto'|'manual'), por}
  etapas jsonb not null default '{}'::jsonb,
  estado text not null default 'en_curso' check (estado in ('en_curso', 'listo')),
  usado_en jsonb not null default '[]'::jsonb, -- [{protocoloId, docNro, tipo, fecha, por}]
  creado_por text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index if not exists registros_fotograficos_ot_idx on public.registros_fotograficos (ot_numero);
create index if not exists registros_fotograficos_fecha_idx on public.registros_fotograficos (actualizado_en desc);

alter table public.registros_fotograficos enable row level security;
drop policy if exists registros_fotograficos_internos on public.registros_fotograficos;
create policy registros_fotograficos_internos on public.registros_fotograficos
  for all using (public.es_interno_erp()) with check (public.es_interno_erp());
grant select, insert, update, delete on public.registros_fotograficos to authenticated;

drop trigger if exists registros_fotograficos_tocar on public.registros_fotograficos;
create trigger registros_fotograficos_tocar before update on public.registros_fotograficos
  for each row execute function public.cubicaciones_tocar();

-- Fotos: carpeta registros/ del bucket fotos-ot para cualquier interno del ERP
-- (las otras carpetas ya tienen sus políticas; esta es solo para la nueva).
drop policy if exists "registros_fotos_internos" on storage.objects;
create policy "registros_fotos_internos" on storage.objects
  for all to authenticated
  using (bucket_id = 'fotos-ot' and name like 'registros/%' and public.es_interno_erp())
  with check (bucket_id = 'fotos-ot' and name like 'registros/%' and public.es_interno_erp());

-- Verificación
select count(*) as registros from public.registros_fotograficos;
