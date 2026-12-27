-- 003_rls.sql — Row Level Security y mínimo privilegio
alter table public.cuencas                enable row level security;
alter table public.reportes_ciudadanos    enable row level security;
alter table public.confirmaciones_reporte enable row level security;
alter table public.cuotas                 enable row level security;

revoke all on public.cuencas, public.reportes_ciudadanos,
  public.confirmaciones_reporte, public.cuotas from anon, authenticated;

grant select on public.cuencas to anon;
drop policy if exists cuencas_lectura on public.cuencas;
create policy cuencas_lectura on public.cuencas
  for select to anon using (true);

grant select (id, categoria, lat, lon, cuenca_id, nota,
              confirmaciones, creado_en, expira_en, estado)
  on public.reportes_ciudadanos to anon;

drop policy if exists reportes_lectura_vigentes on public.reportes_ciudadanos;
create policy reportes_lectura_vigentes on public.reportes_ciudadanos
  for select to anon
  using (estado = 'visible' and expira_en > now());

revoke execute on function
  public.consumir_cuota(text, int, int),
  public.crear_reporte(public.categoria_reporte, numeric, numeric, text, text, text),
  public.confirmar_reporte(uuid, text)
  from public, anon, authenticated;

grant execute on function
  public.crear_reporte(public.categoria_reporte, numeric, numeric, text, text, text),
  public.confirmar_reporte(uuid, text)
  to service_role;
