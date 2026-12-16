-- ============================================================
-- SEREIN · Resumen diario de alarmas de pagos y cobros (2026-12-17)
-- Llama cada mañana a la Edge Function alertas-diarias con la clave de
-- servicio que ya está en la bóveda (respaldo_service_role, migración
-- 2026-10-28). 11:30 UTC = 08:30 Chile en verano / 07:30 en invierno.
-- Si no hay nada que avisar, la función no manda correo. Todo aditivo.
-- ============================================================
do $$
begin
  if exists (select 1 from cron.job where jobname = 'alertas-diarias') then
    perform cron.unschedule('alertas-diarias');
  end if;
end $$;

select cron.schedule(
  'alertas-diarias',
  '30 11 * * *',
  $$
  select net.http_post(
    url := 'https://fyupirswsvojdswpzvjm.supabase.co/functions/v1/alertas-diarias',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'respaldo_service_role' limit 1)
    ),
    body := '{"enviar": true}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);

select jobname, schedule, active from cron.job where jobname in ('alertas-diarias', 'avance-alertas-correo', 'respaldo-diario');
