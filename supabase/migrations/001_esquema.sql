-- 001_esquema.sql — Tablas principales para reportes ciudadanos y cuotas atómicas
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
