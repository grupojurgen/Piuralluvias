-- 005_cuencas.sql — Catálogo inicial de las 15 cuencas prioritarias de Piura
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
