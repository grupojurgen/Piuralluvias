-- 004_limpieza.sql — Purga periódica vía pg_cron
create extension if not exists pg_cron;

select cron.schedule(
  'purga_reportes',
  '*/10 * * * *',
  $$delete from public.reportes_ciudadanos where expira_en < now()$$
);

select cron.schedule(
  'purga_cuotas',
  '15 * * * *',
  $$delete from public.cuotas where ventana < now() - interval '1 day'$$
);
