-- ============================================================
-- SEREIN · Módulo Avance de Obra · conformidad con la maqueta (2026-11-30)
-- Responde al documento «Requisitos de conformidad» de Gerencia de Proyectos.
-- Todo es aditivo: no borra ni renombra nada existente.
--   E2  Gerencia de Proyectos administra TODAS las OT (perfiles.avance_admin)
--   E3  Invitaciones al cliente por enlace de un solo uso (avance.invitaciones)
--   E1  Lista de OT con resumen (avance.lista_ots)
--   R5  Una alerta por hecho (alertas.clave) y limpieza de las repetidas
--   R7  Eliminar un parte deja huella y recalcula el avance
--   R9  Interruptor «Mostrar proyección al cliente» (ots.mostrar_proyeccion_cliente)
--   R3  Inicio de fabricación por OT (ots.inicio_fabricacion) para medir el ritmo
--   E1  Estado «terminada» de la OT para el filtro de la lista
-- ============================================================

-- ---------- E2 · Gerencia de Proyectos con control total ----------
alter table public.perfiles add column if not exists avance_admin boolean not null default false;
comment on column public.perfiles.avance_admin is 'Administra el Módulo Avance de Obra en todas las OT, existentes y nuevas, sin asignación manual por obra.';

update public.perfiles set avance_admin = true
where id in (select id from auth.users where lower(email) in ('mario@sereinspa.com', 'administracion@sereinspa.com'));

-- Las OT que ya existen: quedan como admin en todas.
insert into avance.miembros (ot_id, user_id, rol, usuario)
select o.id, p.id, 'admin', coalesce(u.email, p.id::text)
from avance.ots o cross join public.perfiles p left join auth.users u on u.id = p.id
where p.avance_admin
on conflict (ot_id, user_id) do update set rol = 'admin';

-- El rol en una OT: lo que diga miembros; si no figura y es administrador global del módulo, 'admin'.
create or replace function avance.rol_en(p_ot uuid) returns text
language sql stable security definer set search_path = avance, public as $$
  select coalesce(
    (select rol from avance.miembros where ot_id = p_ot and user_id = auth.uid()),
    (select case when avance_admin then 'admin' end from public.perfiles where id = auth.uid())
  )
$$;

-- Al crear una OT: avance_admin ⇒ admin (además de la regla de gerencia por áreas).
create or replace function avance.crear_ot(datos jsonb) returns uuid
language plpgsql security definer set search_path = avance, public as $$
declare
  v_id uuid;
  v_uid uuid := auth.uid();
  p jsonb;
  pid uuid;
  perf record;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión'; end if;
  insert into avance.ots (codigo, nombre, cliente, fecha_inicio_contractual, plazo_dias, kg_contrato, precio_contrato,
    suma_partidas, anticipo, retencion_pct, amortizacion, amortizacion_pct, multa_dia, drive_folder_id, remitentes_cliente, correo_cliente)
  values (
    datos->>'codigo', datos->>'nombre', datos->>'cliente', (datos->>'fecha_inicio_contractual')::date, (datos->>'plazo_dias')::int,
    coalesce((datos->>'kg_contrato')::numeric, 0), coalesce((datos->>'precio_contrato')::numeric, 0), coalesce((datos->>'suma_partidas')::numeric, 0),
    coalesce((datos->>'anticipo')::numeric, 0), coalesce((datos->>'retencion_pct')::numeric, 0.10), coalesce(datos->>'amortizacion', 'total'),
    coalesce((datos->>'amortizacion_pct')::numeric, 0.30), coalesce((datos->>'multa_dia')::numeric, 0), nullif(datos->>'drive_folder_id', ''),
    coalesce(array(select jsonb_array_elements_text(coalesce(datos->'remitentes_cliente', '[]'::jsonb))), '{}'), nullif(datos->>'correo_cliente', ''))
  returning id into v_id;

  insert into avance.miembros (ot_id, user_id, rol, usuario) values (v_id, v_uid, 'admin', coalesce((select email from auth.users where id = v_uid), 'admin'));
  for perf in select pf.id, pf.tipo, pf.areas, pf.avance_admin from public.perfiles pf where pf.id <> v_uid and coalesce(pf.tipo, '') not in ('subcontrato', 'taller_externo', 'cliente') loop
    insert into avance.miembros (ot_id, user_id, rol, usuario)
    values (v_id, perf.id,
      case when perf.avance_admin or (coalesce(jsonb_array_length(to_jsonb(perf.areas)), 0) > 1 and coalesce(perf.tipo, '') <> 'supervisor') then 'admin' else 'operador' end,
      coalesce((select email from auth.users where id = perf.id), perf.id::text))
    on conflict do nothing;
  end loop;

  for p in select * from jsonb_array_elements(coalesce(datos->'partidas', '[]'::jsonb)) loop
    insert into avance.partidas (ot_id, codigo, nombre, monto) values (v_id, p->>'codigo', p->>'nombre', coalesce((p->>'monto')::numeric, 0));
  end loop;

  for p in select * from jsonb_array_elements(coalesce(datos->'procesos', '[]'::jsonb)) loop
    insert into avance.procesos (ot_id, codigo, nombre, orden, duracion_sem, peso_edp, partida, unidad, cantidad_total, plan_inicio, plan_fin, predecesor, req_lib_externa, libera_externo, visible_cliente)
    values (v_id, p->>'codigo', p->>'nombre', (p->>'orden')::int, (p->>'duracion_sem')::numeric, coalesce((p->>'peso_edp')::numeric, 100), p->>'partida', p->>'unidad',
      greatest(coalesce((p->>'cantidad_total')::numeric, 1), 0.000001), (p->>'plan_inicio')::date, (p->>'plan_fin')::date, nullif(p->>'predecesor', ''),
      coalesce((p->>'req_lib_externa')::boolean, false), nullif(p->>'libera_externo', ''), coalesce((p->>'visible_cliente')::boolean, true))
    returning id into pid;
    insert into avance.liberaciones (proceso_id, tipo) values (pid, 'interna'), (pid, 'externa');
  end loop;

  insert into avance.libro_obra (ot_id, fecha, tipo, titulo) values (v_id, (datos->>'fecha_inicio_contractual')::date, 'ini', 'Inicio contractual');
  return v_id;
end $$;

-- ---------- Columnas nuevas de la OT ----------
alter table avance.ots add column if not exists mostrar_proyeccion_cliente boolean not null default false;
alter table avance.ots add column if not exists inicio_fabricacion date;
alter table avance.ots add column if not exists terminada boolean not null default false;
comment on column avance.ots.mostrar_proyeccion_cliente is 'R9: el cliente solo ve término proyectado, atraso y multa si esto está encendido (apagado por defecto).';
comment on column avance.ots.inicio_fabricacion is 'R3: desde esta fecha se mide el ritmo de fabricación (si está vacía, desde el primer parte de taller).';
-- OT914: la fabricación partió con el Transmittal N°1 (29-10-2026), como en la semilla del paquete.
update avance.ots set inicio_fabricacion = '2026-10-29' where codigo = 'OT914' and inicio_fabricacion is null;

-- ---------- R5 · Una alerta por hecho ----------
alter table avance.alertas add column if not exists clave text;
alter table avance.alertas add column if not exists actualizado_en timestamptz;
create unique index if not exists alertas_clave_unica on avance.alertas (ot_id, clave) where clave is not null;
-- Limpieza: de las alertas diarias repetidas «Respuesta del cliente vencida: X (N días…)» queda solo la más reciente por aprobación.
delete from avance.alertas a
using (
  select id, row_number() over (partition by ot_id, split_part(titulo, ' (', 1) order by creado_en desc) as n
  from avance.alertas where titulo like 'Respuesta del cliente vencida:%'
) r
where a.id = r.id and r.n > 1;

-- ---------- R7 · Eliminar un parte deja huella ----------
create or replace function avance.quitar_parte() returns trigger
language plpgsql security definer set search_path = avance, public as $$
declare
  p avance.procesos%rowtype;
  anterior numeric;
  nuevo numeric;
begin
  select * into p from avance.procesos where id = old.proceso_id for update;
  if p.id is null then return old; end if;
  anterior := p.avance;
  nuevo := greatest(0, p.avance - old.cantidad / p.cantidad_total);
  update avance.procesos set avance = nuevo where id = p.id;
  insert into avance.registros (ot_id, fecha, titulo, detalle, respaldo, origen, interno)
  values (old.ot_id, current_date, 'Parte eliminado · ' || p.nombre,
          old.cantidad::text || ' ' || p.unidad || ' del ' || to_char(old.fecha, 'DD-MM-YYYY') || coalesce(' · zona ' || old.zona, '') ||
          ' · ' || p.codigo || ' pasa de ' || round(anterior * 100, 1) || ' % a ' || round(nuevo * 100, 1) || ' %',
          'eliminado por ' || coalesce((select email from auth.users where id = auth.uid()), 'sistema') || coalesce(' · era ' || old.n_parte, ''),
          'parte', true);
  return old;
end $$;
drop trigger if exists partes_quitar on avance.partes_diarios;
create trigger partes_quitar before delete on avance.partes_diarios
for each row execute function avance.quitar_parte();

-- ---------- E3 · Invitaciones al cliente (enlace de un solo uso, vence a los 7 días) ----------
create table if not exists avance.invitaciones (
  id uuid primary key default gen_random_uuid(),
  ot_id uuid not null references avance.ots(id) on delete cascade,
  token text not null unique,
  correo text,
  nombre text,
  usuario text,
  creado_por uuid,
  creado_en timestamptz not null default now(),
  vence timestamptz not null,
  enviado_correo boolean not null default false,
  usado_en timestamptz,
  user_id uuid,
  revocado_en timestamptz
);
alter table avance.invitaciones enable row level security;
drop policy if exists invitaciones_leer on avance.invitaciones;
create policy invitaciones_leer on avance.invitaciones for select using (avance.es_interno(ot_id));
-- Solo la función de servidor (clave de servicio) crea, usa o revoca invitaciones.
grant select on avance.invitaciones to authenticated;
revoke insert, update, delete on avance.invitaciones from authenticated;
grant all on avance.invitaciones to service_role;

-- ---------- E1 · Lista de todas las OT con lo justo para la tarjeta ----------
-- security invoker: cada usuario ve solo las OT que las políticas le permiten.
create or replace function avance.lista_ots() returns jsonb
language sql stable security invoker set search_path = avance, public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'ot', to_jsonb(o),
    'procesos', (select coalesce(jsonb_agg(jsonb_build_object('codigo', p.codigo, 'duracion_sem', p.duracion_sem, 'peso_edp', p.peso_edp, 'avance', p.avance,
                  'plan_inicio', p.plan_inicio, 'plan_fin', p.plan_fin, 'partida', p.partida, 'unidad', p.unidad, 'cantidad_total', p.cantidad_total,
                  'predecesor', p.predecesor, 'visible_cliente', p.visible_cliente) order by p.orden), '[]'::jsonb) from avance.procesos p where p.ot_id = o.id),
    'libro', (select coalesce(jsonb_agg(jsonb_build_object('fecha', l.fecha, 'hasta', l.hasta, 'tipo', l.tipo)), '[]'::jsonb) from avance.libro_obra l where l.ot_id = o.id and l.tipo in ('ini', 'renov', 'det')),
    'alertas_pendientes', (select count(*) from avance.alertas a where a.ot_id = o.id and not a.leida),
    'aprobaciones_pendientes', (select count(*) from avance.aprobaciones a join avance.libro_obra l on l.id = a.evento_id where l.ot_id = o.id and a.estado = 'pend'),
    'propuestas_pendientes', (select count(*) from avance.propuestas pr where pr.ot_id = o.id and pr.estado = 'pend'),
    'ultimo_parte', (select max(pd.fecha) from avance.partes_diarios pd where pd.ot_id = o.id),
    'clientes', (select count(*) from avance.miembros m where m.ot_id = o.id and m.rol = 'cliente')
  ) order by o.terminada, o.creado_en desc), '[]'::jsonb)
  from avance.ots o
$$;
grant execute on function avance.lista_ots() to authenticated, service_role;

-- ---------- Verificación ----------
select
  (select count(*) from public.perfiles where avance_admin) as admins_globales,
  (select count(*) from avance.invitaciones) as invitaciones,
  (select count(*) from avance.alertas where titulo like 'Respuesta del cliente vencida:%') as alertas_vencimiento,
  (select jsonb_array_length(avance.lista_ots())) as ots_en_lista;
