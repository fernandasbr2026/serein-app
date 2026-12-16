-- 2026-12-17 · Permiso «Fichas de ingreso (CyE)» asignable desde Usuarios y permisos.
-- Hasta ahora las fichas, los envíos y el bucket 'cye' eran solo de gerencia/admin.
-- Desde hoy también los ve y edita quien tenga 'FICHAS_INGRESO' en perfil.modulos
-- (la casilla nueva de Usuarios → Operaciones). No borra ni renombra nada.
-- Correr en el SQL Editor del proyecto fyupirswsvojdswpzvjm.

create or replace function public.puede_fichas_cye()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1 from public.perfiles
    where id = auth.uid()
      and (
        tipo in ('gerencia', 'admin')
        or (jsonb_typeof(modulos) = 'array' and modulos ? 'FICHAS_INGRESO')
      )
  );
$$;

revoke all on function public.puede_fichas_cye() from public;
grant execute on function public.puede_fichas_cye() to authenticated, service_role;

drop policy if exists cye_fichas_todo on public.cye_fichas;
create policy cye_fichas_todo on public.cye_fichas for all to authenticated
  using (public.puede_fichas_cye())
  with check (public.puede_fichas_cye());

drop policy if exists cye_envios_lee on public.cye_envios;
create policy cye_envios_lee on public.cye_envios for select to authenticated
  using (public.puede_fichas_cye());

drop policy if exists cye_bucket_lee on storage.objects;
create policy cye_bucket_lee on storage.objects for select to authenticated
  using (bucket_id = 'cye' and public.puede_fichas_cye());
