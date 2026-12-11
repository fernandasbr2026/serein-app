-- ============================================================
-- Módulo Avance de Obra · Revisión 3 del documento de conformidad (10-12-2026)
-- ============================================================
--   R9   Interruptores «Qué ve el cliente» por OT: modelo 3D, tablero de
--        estadísticas y proyección de EDP (ver_modelo_3d, ver_tablero,
--        ver_proyeccion_edp). El de término proyectado/ritmo ya existía
--        (mostrar_proyeccion_cliente, apagado por defecto).
--   R9   Curva de avance programa vs. real: la serie REAL sale de los partes
--        cargados, pero el cliente no puede leer partes_diarios (son internos).
--        avance.serie_avance(ot) entrega solo el dato agregado (fecha, % global)
--        a quien tenga acceso a la OT; la misma función la usa la vista interna,
--        así las dos curvas no pueden diferir (regla R4).
--   R12  Carga de avance por archivo: tabla avance.importaciones (quién, cuándo,
--        archivo, filas cargadas y rechazadas), columnas nuevas en
--        partes_diarios (eje, marca, formato, unidad, fotos, importacion_id),
--        bucket privado avance-partes para las fotos de respaldo (internas) y
--        avance.deshacer_importacion(id) que borra los partes de una importación
--        (el disparador existente descuenta el avance y deja registro).
-- Todo aditivo: no borra ni renombra nada existente.
-- ============================================================

-- ---------- R9 · Qué ve el cliente ----------
alter table avance.ots add column if not exists ver_modelo_3d boolean not null default true;
alter table avance.ots add column if not exists ver_tablero boolean not null default true;
alter table avance.ots add column if not exists ver_proyeccion_edp boolean not null default true;
comment on column avance.ots.ver_modelo_3d is 'R9: el portal del cliente muestra la pestaña Modelo 3D';
comment on column avance.ots.ver_tablero is 'R9: el portal del cliente muestra el tablero de estadísticas (medidor, curva, cadena, kg)';
comment on column avance.ots.ver_proyeccion_edp is 'R9: el portal del cliente muestra la proyección de EDP por kg';

-- ---------- R9 · Serie de avance real (agregado, apto para el cliente) ----------
-- Una fila por fecha con parte: avance global ponderado por duración de cada
-- proceso (mismo criterio que calc.js: peso = duracion_sem; avance del proceso
-- = acumulado / cantidad_total, tope 1). Solo devuelve datos si quien pregunta
-- es interno de la OT o cliente con el portal publicado. security definer
-- porque el cliente no tiene permiso de leer partes_diarios directamente.
create or replace function avance.serie_avance(p_ot uuid) returns jsonb
language sql stable security definer set search_path = avance, public as $$
  with acceso as (
    select 1 from avance.ots o
    where o.id = p_ot and (avance.es_interno(o.id) or (avance.rol_en(o.id) = 'cliente' and o.portal_publicado))
  ),
  pesos as (
    select id, coalesce(duracion_sem, 0)::numeric as peso, greatest(cantidad_total, 0.000001)::numeric as total
    from avance.procesos where ot_id = p_ot
  ),
  fechas as (select distinct fecha from avance.partes_diarios where ot_id = p_ot),
  acum as (
    select f.fecha, pe.id, pe.peso,
           least(1, coalesce((select sum(pt.cantidad) from avance.partes_diarios pt where pt.proceso_id = pe.id and pt.fecha <= f.fecha), 0) / pe.total) as av
    from fechas f cross join pesos pe
  ),
  serie as (
    select fecha, case when sum(peso) > 0 then sum(peso * av) / sum(peso) else 0 end as real
    from acum group by fecha order by fecha
  )
  select case when exists (select 1 from acceso)
    then coalesce((select jsonb_agg(jsonb_build_object('fecha', to_char(fecha, 'YYYY-MM-DD'), 'real', round(real, 6)) order by fecha) from serie), '[]'::jsonb)
    else '[]'::jsonb end
$$;
grant execute on function avance.serie_avance(uuid) to authenticated, service_role;

-- ---------- R12 · Importación de avance por archivo ----------
create table if not exists avance.importaciones (
  id uuid primary key default gen_random_uuid(),
  ot_id uuid not null references avance.ots(id) on delete cascade,
  archivo text not null,
  filas_total int not null default 0,
  filas_ok int not null default 0,
  filas_rechazadas int not null default 0,
  rechazadas jsonb not null default '[]'::jsonb,   -- [{fila, motivo, datos}] para descargarlas y corregirlas
  creado_por uuid references auth.users(id),
  creado_en timestamptz not null default now(),
  deshecha_en timestamptz,
  deshecha_por uuid references auth.users(id)
);
alter table avance.importaciones enable row level security;
drop policy if exists importaciones_interno on avance.importaciones;
create policy importaciones_interno on avance.importaciones for all
  using (avance.es_interno(ot_id)) with check (avance.es_interno(ot_id));

alter table avance.partes_diarios add column if not exists eje text;
alter table avance.partes_diarios add column if not exists marca text;
alter table avance.partes_diarios add column if not exists formato text;
alter table avance.partes_diarios add column if not exists unidad text;
alter table avance.partes_diarios add column if not exists fotos text[] not null default '{}';
alter table avance.partes_diarios add column if not exists importacion_id uuid references avance.importaciones(id) on delete set null;
comment on column avance.partes_diarios.marca is 'R12: marca de la pieza del listado (sirve para colorear el 3D pieza a pieza)';
comment on column avance.partes_diarios.fotos is 'R12: rutas en el bucket avance-partes (fotos de respaldo del parte, internas)';
-- Para detectar «ya existe» (misma OT + N° de parte + proceso) sin recorrer todo.
create index if not exists partes_diarios_dup_idx on avance.partes_diarios (ot_id, proceso_id, n_parte);
create index if not exists partes_diarios_importacion_idx on avance.partes_diarios (importacion_id);

-- Deshacer una importación completa: borra sus partes (el disparador
-- partes_quitar descuenta el avance y registra cada uno) y deja la huella.
create or replace function avance.deshacer_importacion(p_id uuid) returns int
language plpgsql security definer set search_path = avance, public as $$
declare
  v_imp avance.importaciones%rowtype;
  v_n int;
begin
  select * into v_imp from avance.importaciones where id = p_id for update;
  if v_imp.id is null then raise exception 'La importación no existe'; end if;
  if not avance.es_interno(v_imp.ot_id) then raise exception 'Solo el equipo interno puede deshacer una importación'; end if;
  if v_imp.deshecha_en is not null then raise exception 'Esta importación ya fue deshecha'; end if;
  -- Del último al primero para que el descuento respete al predecesor.
  with borrados as (
    delete from avance.partes_diarios where importacion_id = p_id returning 1
  ) select count(*) into v_n from borrados;
  update avance.importaciones set deshecha_en = now(), deshecha_por = auth.uid() where id = p_id;
  insert into avance.registros (ot_id, fecha, titulo, detalle, respaldo, origen, interno)
  values (v_imp.ot_id, current_date, 'Importación deshecha · ' || v_imp.archivo,
          v_n || ' parte(s) quitados; el avance de cada proceso se descontó',
          'por ' || coalesce((select email from auth.users where id = auth.uid()), 'sistema'), 'importacion', true);
  return v_n;
end $$;
grant execute on function avance.deshacer_importacion(uuid) to authenticated, service_role;

-- Bucket privado para las fotos de respaldo de los partes (solo internos de la OT).
insert into storage.buckets (id, name, public, file_size_limit)
values ('avance-partes', 'avance-partes', false, 15728640)
on conflict (id) do nothing;
drop policy if exists "avance_partes_subir" on storage.objects;
create policy "avance_partes_subir" on storage.objects for insert
  with check (bucket_id = 'avance-partes' and avance.es_interno(avance.ot_de_ruta(name)));
drop policy if exists "avance_partes_leer" on storage.objects;
create policy "avance_partes_leer" on storage.objects for select
  using (bucket_id = 'avance-partes' and avance.es_interno(avance.ot_de_ruta(name)));
drop policy if exists "avance_partes_borrar" on storage.objects;
create policy "avance_partes_borrar" on storage.objects for delete
  using (bucket_id = 'avance-partes' and avance.es_interno(avance.ot_de_ruta(name)));

-- ---------- R4 · Propuestas antiguas del chat con cifras erradas ----------
-- Las propuestas pendientes que dejó el chat antes de que leyera las cifras del
-- tablero se descartan (no se aplican a nada; quedan como 'desc' para auditoría).
update avance.propuestas set estado = 'desc'
 where estado = 'pend' and origen = 'ia';

-- Comprobación
select column_name from information_schema.columns
 where table_schema = 'avance' and table_name = 'ots' and column_name in ('ver_modelo_3d', 'ver_tablero', 'ver_proyeccion_edp');
select count(*) as partes_con_columnas_nuevas from information_schema.columns
 where table_schema = 'avance' and table_name = 'partes_diarios' and column_name in ('eje', 'marca', 'formato', 'unidad', 'fotos', 'importacion_id');
select id from storage.buckets where id = 'avance-partes';
