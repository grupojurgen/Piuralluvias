-- ============================================================================
-- Piura Lluvias — Esquema completo de Supabase / PostgreSQL con RLS estricto
-- Basado en SPEC.md §3.2 y §4.4 (Principio de mínimo privilegio)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 001. Tipos y Tablas
-- ----------------------------------------------------------------------------
create type public.categoria_reporte as enum (
  'lluvia_fuerte',
  'calle_anegada',
  'transito_lento',
  'via_bloqueada'
);

create table if not exists public.cuencas (
  id text primary key check (id ~ '^CC[0-9]{2}$'),
  nombre text not null check (char_length(nombre) <= 80)
);

create table if not exists public.reportes_ciudadanos (
  id uuid primary key default gen_random_uuid(),
  categoria public.categoria_reporte not null,
  lat numeric(6,3) not null check (lat between -6.2 and -4.0),
  lon numeric(6,3) not null check (lon between -81.5 and -79.2),
  cuenca_id text references public.cuencas(id),
  nota varchar(80) check (
    nota is null or (
      nota ~ '^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9 .,;:()¿?¡!/-]{1,80}$'
      and nota !~* '(http|www\.|\.com|\.pe)'
      and nota !~ '[0-9]{7,}'
    )
  ),
  confirmaciones integer not null default 0 check (confirmaciones >= 0),
  estado text not null default 'visible' check (estado in ('visible', 'oculto')),
  origen_hash text not null check (origen_hash ~ '^[0-9a-f]{64}$'),
  creado_en timestamptz not null default now(),
  expira_en timestamptz not null default (now() + interval '2 hours')
);

create index if not exists reportes_vigentes_idx
  on public.reportes_ciudadanos (expira_en);

create table if not exists public.confirmaciones_reporte (
  reporte_id uuid not null references public.reportes_ciudadanos(id) on delete cascade,
  origen_hash text not null check (origen_hash ~ '^[0-9a-f]{64}$'),
  creado_en timestamptz not null default now(),
  primary key (reporte_id, origen_hash)
);

create table if not exists public.cuotas (
  clave text not null,
  ventana timestamptz not null,
  contador integer not null default 1,
  primary key (clave, ventana)
);

-- ----------------------------------------------------------------------------
-- 002. Funciones atómicas (SECURITY DEFINER + search_path = '')
-- ----------------------------------------------------------------------------
create or replace function public.consumir_cuota(p_clave text, p_max int, p_seg int)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ventana timestamptz;
  v_n int;
begin
  v_ventana := to_timestamp(floor(extract(epoch from now()) / p_seg) * p_seg);
  insert into public.cuotas as c (clave, ventana) values (p_clave, v_ventana)
  on conflict (clave, ventana) do update set contador = c.contador + 1
  returning c.contador into v_n;
  return v_n <= p_max;
end
$$;

create or replace function public.crear_reporte(
  p_categoria public.categoria_reporte,
  p_lat numeric,
  p_lon numeric,
  p_cuenca text,
  p_nota text,
  p_origen text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_lat numeric := round(p_lat, 3);
  v_lon numeric := round(p_lon, 3);
begin
  if not public.consumir_cuota('reporte:' || p_origen, 3, 600) then
    raise exception 'RATE_LIMIT';
  end if;

  if not public.consumir_cuota('celda:' || v_lat::text || ',' || v_lon::text, 6, 3600) then
    raise exception 'RATE_LIMIT_CELDA';
  end if;

  if not public.consumir_cuota('global', 600, 600) then
    raise exception 'RATE_LIMIT_GLOBAL';
  end if;

  insert into public.reportes_ciudadanos
    (categoria, lat, lon, cuenca_id, nota, origen_hash)
  values
    (p_categoria, v_lat, v_lon, p_cuenca, p_nota, p_origen)
  returning id into v_id;

  return v_id;
end
$$;

create or replace function public.confirmar_reporte(p_id uuid, p_origen text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total int;
begin
  if not public.consumir_cuota('confirma:' || p_origen, 10, 600) then
    raise exception 'RATE_LIMIT';
  end if;

  perform 1 from public.reportes_ciudadanos
   where id = p_id
     and estado = 'visible'
     and expira_en > now()
     and origen_hash <> p_origen
   for update;

  if not found then
    raise exception 'NO_CONFIRMABLE';
  end if;

  insert into public.confirmaciones_reporte (reporte_id, origen_hash)
  values (p_id, p_origen)
  on conflict do nothing;

  update public.reportes_ciudadanos
     set confirmaciones = (
       select count(*) from public.confirmaciones_reporte
        where reporte_id = p_id
     )
   where id = p_id
  returning confirmaciones into v_total;

  return v_total;
end
$$;

-- ----------------------------------------------------------------------------
-- 003. Row Level Security (RLS) y privilegios de mínimo alcance
-- ----------------------------------------------------------------------------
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

-- IMPORTANTE: origen_hash queda excluido del grant (select * con anon falla)
grant select (id, categoria, lat, lon, cuenca_id, nota,
              confirmaciones, creado_en, expira_en, estado)
  on public.reportes_ciudadanos to anon;

drop policy if exists reportes_lectura_vigentes on public.reportes_ciudadanos;
create policy reportes_lectura_vigentes on public.reportes_ciudadanos
  for select to anon
  using (estado = 'visible' and expira_en > now());

-- Sin políticas de INSERT/UPDATE/DELETE para anon ni authenticated: quedan denegadas.
revoke execute on function
  public.consumir_cuota(text, int, int),
  public.crear_reporte(public.categoria_reporte, numeric, numeric, text, text, text),
  public.confirmar_reporte(uuid, text)
  from public, anon, authenticated;

grant execute on function
  public.crear_reporte(public.categoria_reporte, numeric, numeric, text, text, text),
  public.confirmar_reporte(uuid, text)
  to service_role;

-- ----------------------------------------------------------------------------
-- 004. Limpieza periódica (requiere extensión pg_cron habilitada en Supabase)
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 005. Catálogo inicial de las 15 cuencas prioritarias de Piura
-- ----------------------------------------------------------------------------
insert into public.cuencas (id, nombre) values
  ('CC01', 'El Chilcal'),
  ('CC02', 'Ignacio Merino'),
  ('CC03', 'Plaza Tres Culturas'),
  ('CC04', 'El Golf'),
  ('CC05', 'Los Rosales'),
  ('CC06', '4 de Octubre'),
  ('CC07', 'La Rinconada'),
  ('CC08', 'Asilo de Ancianos'),
  ('CC09', 'Los Algarrobos'),
  ('CC10', 'Sánchez Cerro / Jr. Tacna'),
  ('CC11', 'La Primavera (CB-19)'),
  ('CC12', 'El Indio / Chiclayito'),
  ('CC13', 'Av. Irazola'),
  ('CC14', '31 de Enero'),
  ('CC15', 'Cinco Esquinas')
on conflict (id) do update set nombre = excluded.nombre;
