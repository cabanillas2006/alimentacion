-- =====================================================================
--  NutriRación Pro — Base de datos en Supabase (PostgreSQL)
-- =====================================================================
--  Cómo ejecutarlo (elige uno):
--    a) Supabase → SQL Editor → pega todo este archivo → Run.
--    b) Con la CLI:  npx supabase link --project-ref <tu-ref>
--                    npx supabase db push
--
--  Qué crea:
--    Catálogos (lectura pública, nadie los modifica desde la app):
--      nutrientes, perfiles_especie, requerimientos,
--      ingredientes_base, mezcla_base
--    Datos de cada usuario (protegidos con RLS, cada uno ve solo lo suyo):
--      ingredientes, raciones
--    Funciones: clonar_ingredientes_base(), restaurar_ingredientes_base()
--
--  Se puede volver a ejecutar: las tablas usan IF NOT EXISTS y los
--  catálogos se actualizan con ON CONFLICT ... DO UPDATE.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. CATÁLOGOS
-- ---------------------------------------------------------------------

-- Nutrientes que maneja el formulador (la clave coincide con las columnas
-- de nutrientes de las tablas de ingredientes).
create table if not exists public.nutrientes (
  clave        text primary key check (clave ~ '^[a-z_]+$'),
  nombre       text not null,
  unidad       text not null,
  decimales    smallint not null default 2 check (decimales between 0 and 4),
  max_defecto  numeric(8,3) not null default 100,
  orden        smallint not null default 0
);
comment on table public.nutrientes is 'Catálogo de nutrientes evaluados en la ración.';

-- Especie + etapa productiva (ej. vaca alta producción, pollo inicio).
create table if not exists public.perfiles_especie (
  id            text primary key,
  especie       text not null,
  etapa         text not null,
  grupo         text not null check (grupo in ('ruminant', 'monogastric')),
  base_defecto  text not null default 'bs' check (base_defecto in ('bs', 'tc')),
  consumo_kg    numeric(9,3) not null check (consumo_kg > 0),
  notas         text,
  orden         smallint not null default 0
);
comment on table public.perfiles_especie is 'Especies y etapas productivas con su consumo esperado (kg MS o TC por animal/día según base_defecto).';

-- Requerimiento mínimo / máximo de cada nutriente para cada perfil.
create table if not exists public.requerimientos (
  perfil_id  text not null references public.perfiles_especie (id) on delete cascade,
  nutriente  text not null references public.nutrientes (clave) on delete cascade,
  minimo     numeric(9,3) not null default 0 check (minimo >= 0),
  maximo     numeric(9,3) not null,
  primary key (perfil_id, nutriente),
  check (maximo >= minimo)
);
comment on table public.requerimientos is 'Rango nutricional objetivo por perfil (en la base de cálculo del perfil).';

-- Ingredientes de referencia. Nutrientes en % de materia seca (EM en Mcal/kg MS).
create table if not exists public.ingredientes_base (
  codigo          text primary key check (codigo ~ '^[a-z0-9_]+$'),
  nombre          text not null,
  categoria       text not null check (categoria in ('Forraje', 'Energético', 'Proteico', 'Mineral / Aditivo')),
  solo_rumiantes  boolean not null default false,
  precio_kg_tc    numeric(12,4) not null default 0 check (precio_kg_tc >= 0),
  ms              numeric(5,2) not null check (ms between 1 and 100),
  min_pct         numeric(5,2) not null default 0 check (min_pct between 0 and 100),
  max_pct         numeric(5,2) not null default 100 check (max_pct between 0 and 100),
  activo          boolean not null default true,
  pc   numeric(8,3) not null default 0 check (pc  >= 0),
  em   numeric(8,3) not null default 0 check (em  >= 0),
  tnd  numeric(8,3) not null default 0 check (tnd >= 0),
  fdn  numeric(8,3) not null default 0 check (fdn >= 0),
  fc   numeric(8,3) not null default 0 check (fc  >= 0),
  ee   numeric(8,3) not null default 0 check (ee  >= 0),
  ca   numeric(8,3) not null default 0 check (ca  >= 0),
  p    numeric(8,3) not null default 0 check (p   >= 0),
  lis  numeric(8,3) not null default 0 check (lis >= 0),
  orden smallint not null default 0,
  check (max_pct >= min_pct)
);
comment on table public.ingredientes_base is 'Banco de ingredientes de referencia. Se copia a cada usuario la primera vez que inicia sesión.';

-- Fórmula orientativa de cada perfil (botón "Fórmula base").
create table if not exists public.mezcla_base (
  perfil_id   text not null references public.perfiles_especie (id) on delete cascade,
  ingrediente text not null references public.ingredientes_base (codigo) on delete cascade,
  porcentaje  numeric(6,3) not null check (porcentaje > 0 and porcentaje <= 100),
  primary key (perfil_id, ingrediente)
);
comment on table public.mezcla_base is 'Mezcla de referencia por perfil, en % de la base de cálculo del perfil.';


-- ---------------------------------------------------------------------
-- 2. DATOS DE CADA USUARIO
-- ---------------------------------------------------------------------

-- Banco de ingredientes propio (precios y valores editables).
create table if not exists public.ingredientes (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  codigo          text not null check (codigo ~ '^[a-z0-9_]+$'),
  nombre          text not null check (char_length(nombre) between 1 and 120),
  categoria       text not null check (categoria in ('Forraje', 'Energético', 'Proteico', 'Mineral / Aditivo')),
  solo_rumiantes  boolean not null default false,
  precio_kg_tc    numeric(12,4) not null default 0 check (precio_kg_tc >= 0),
  ms              numeric(5,2) not null check (ms between 1 and 100),
  min_pct         numeric(5,2) not null default 0 check (min_pct between 0 and 100),
  max_pct         numeric(5,2) not null default 100 check (max_pct between 0 and 100),
  activo          boolean not null default true,
  pc   numeric(8,3) not null default 0 check (pc  >= 0),
  em   numeric(8,3) not null default 0 check (em  >= 0),
  tnd  numeric(8,3) not null default 0 check (tnd >= 0),
  fdn  numeric(8,3) not null default 0 check (fdn >= 0),
  fc   numeric(8,3) not null default 0 check (fc  >= 0),
  ee   numeric(8,3) not null default 0 check (ee  >= 0),
  ca   numeric(8,3) not null default 0 check (ca  >= 0),
  p    numeric(8,3) not null default 0 check (p   >= 0),
  lis  numeric(8,3) not null default 0 check (lis >= 0),
  orden       smallint not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, codigo)
);
comment on table public.ingredientes is 'Ingredientes de cada usuario. codigo es el identificador usado por la app.';

-- Fórmulas guardadas. "mezcla" y "requerimientos" guardan una foto de la
-- fórmula en el momento de guardarla: { "<codigo>": porcentaje, ... }.
create table if not exists public.raciones (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  nombre            text not null check (char_length(nombre) between 1 and 120),
  perfil_id         text references public.perfiles_especie (id) on delete set null,
  etiqueta_especie  text,
  base              text not null check (base in ('bs', 'tc')),
  mezcla            jsonb not null default '{}'::jsonb check (jsonb_typeof(mezcla) = 'object'),
  requerimientos    jsonb not null default '{}'::jsonb check (jsonb_typeof(requerimientos) = 'object'),
  num_animales      integer check (num_animales > 0),
  consumo_animal    numeric(10,3) check (consumo_animal > 0),
  moneda            text,
  costo_kg_tc       numeric(12,4),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
comment on table public.raciones is 'Fórmulas guardadas por cada usuario.';

create index if not exists raciones_user_fecha_idx on public.raciones (user_id, created_at desc);


-- ---------------------------------------------------------------------
-- 3. TRIGGERS: updated_at automático
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists ingredientes_updated_at on public.ingredientes;
create trigger ingredientes_updated_at
  before update on public.ingredientes
  for each row execute function public.set_updated_at();

drop trigger if exists raciones_updated_at on public.raciones;
create trigger raciones_updated_at
  before update on public.raciones
  for each row execute function public.set_updated_at();


-- ---------------------------------------------------------------------
-- 4. SEGURIDAD: Row Level Security
-- ---------------------------------------------------------------------
alter table public.nutrientes        enable row level security;
alter table public.perfiles_especie  enable row level security;
alter table public.requerimientos    enable row level security;
alter table public.ingredientes_base enable row level security;
alter table public.mezcla_base       enable row level security;
alter table public.ingredientes      enable row level security;
alter table public.raciones          enable row level security;

-- Catálogos: cualquiera puede leer, nadie escribe desde la API.
drop policy if exists "catalogo_lectura" on public.nutrientes;
create policy "catalogo_lectura" on public.nutrientes        for select to anon, authenticated using (true);
drop policy if exists "catalogo_lectura" on public.perfiles_especie;
create policy "catalogo_lectura" on public.perfiles_especie  for select to anon, authenticated using (true);
drop policy if exists "catalogo_lectura" on public.requerimientos;
create policy "catalogo_lectura" on public.requerimientos    for select to anon, authenticated using (true);
drop policy if exists "catalogo_lectura" on public.ingredientes_base;
create policy "catalogo_lectura" on public.ingredientes_base for select to anon, authenticated using (true);
drop policy if exists "catalogo_lectura" on public.mezcla_base;
create policy "catalogo_lectura" on public.mezcla_base       for select to anon, authenticated using (true);

-- Ingredientes: cada usuario gestiona solo los suyos.
drop policy if exists "ingredientes_select" on public.ingredientes;
create policy "ingredientes_select" on public.ingredientes for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "ingredientes_insert" on public.ingredientes;
create policy "ingredientes_insert" on public.ingredientes for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists "ingredientes_update" on public.ingredientes;
create policy "ingredientes_update" on public.ingredientes for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "ingredientes_delete" on public.ingredientes;
create policy "ingredientes_delete" on public.ingredientes for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Raciones: cada usuario gestiona solo las suyas.
drop policy if exists "raciones_select" on public.raciones;
create policy "raciones_select" on public.raciones for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "raciones_insert" on public.raciones;
create policy "raciones_insert" on public.raciones for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists "raciones_update" on public.raciones;
create policy "raciones_update" on public.raciones for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "raciones_delete" on public.raciones;
create policy "raciones_delete" on public.raciones for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Permisos explícitos (necesarios si el proyecto no expone tablas nuevas automáticamente).
grant usage on schema public to anon, authenticated;
grant select on public.nutrientes, public.perfiles_especie, public.requerimientos,
                public.ingredientes_base, public.mezcla_base
  to anon, authenticated;
grant select, insert, update, delete on public.ingredientes, public.raciones to authenticated;


-- ---------------------------------------------------------------------
-- 5. FUNCIONES (RPC) usadas por la app
-- ---------------------------------------------------------------------

-- Copia el banco de referencia al usuario actual (no duplica lo que ya tiene).
create or replace function public.clonar_ingredientes_base()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_total integer;
begin
  if v_uid is null then
    raise exception 'Debes iniciar sesión para copiar el banco de ingredientes';
  end if;

  insert into public.ingredientes (
    user_id, codigo, nombre, categoria, solo_rumiantes, precio_kg_tc, ms,
    min_pct, max_pct, activo, pc, em, tnd, fdn, fc, ee, ca, p, lis, orden
  )
  select v_uid, b.codigo, b.nombre, b.categoria, b.solo_rumiantes, b.precio_kg_tc, b.ms,
         b.min_pct, b.max_pct, b.activo, b.pc, b.em, b.tnd, b.fdn, b.fc, b.ee, b.ca, b.p, b.lis, b.orden
  from public.ingredientes_base b
  on conflict (user_id, codigo) do nothing;

  get diagnostics v_total = row_count;
  return v_total;
end;
$$;

-- Borra el banco del usuario (incluidos sus ingredientes propios) y lo vuelve a copiar.
create or replace function public.restaurar_ingredientes_base()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para restaurar el banco de ingredientes';
  end if;
  delete from public.ingredientes where user_id = auth.uid();
  return public.clonar_ingredientes_base();
end;
$$;

revoke execute on function public.clonar_ingredientes_base()    from public, anon;
revoke execute on function public.restaurar_ingredientes_base() from public, anon;
grant  execute on function public.clonar_ingredientes_base()    to authenticated;
grant  execute on function public.restaurar_ingredientes_base() to authenticated;


-- ---------------------------------------------------------------------
-- 6. DATOS DE CATÁLOGO (valores orientativos NRC / FEDNA)
-- ---------------------------------------------------------------------

insert into public.nutrientes (clave, nombre, unidad, decimales, max_defecto, orden) values
  ('pc', 'Proteína Cruda (PC)', '%', 2, 100, 1),
  ('em', 'Energía Metabolizable (EM)', 'Mcal/kg', 2, 5, 2),
  ('tnd', 'TDN / NDT', '%', 1, 100, 3),
  ('fdn', 'Fibra Detergente Neutro (FDN)', '%', 1, 100, 4),
  ('fc', 'Fibra Cruda (FC)', '%', 1, 100, 5),
  ('ee', 'Grasa / Extracto Etéreo (EE)', '%', 2, 20, 6),
  ('ca', 'Calcio (Ca)', '%', 2, 10, 7),
  ('p', 'Fósforo (P)', '%', 2, 5, 8),
  ('lis', 'Lisina', '%', 2, 5, 9)
on conflict (clave) do update set nombre = excluded.nombre, unidad = excluded.unidad,
  decimales = excluded.decimales, max_defecto = excluded.max_defecto, orden = excluded.orden;

insert into public.perfiles_especie (id, especie, etapa, grupo, base_defecto, consumo_kg, notas, orden) values
  ('bovino_leche_alta', 'Bovinos de Leche', 'Vaca Alta Producción (35 L/día)', 'ruminant', 'bs', 22.5,
   'Requiere buen balance energía-proteína y al menos 28% FDN para mantener salud ruminal.', 1),
  ('bovino_leche_media', 'Bovinos de Leche', 'Vaca Producción Media (22 L/día)', 'ruminant', 'bs', 18,
   'Mayor proporción de forraje posible manteniendo proteína entre 14.5% y 16.5%.', 2),
  ('bovino_carne_finalizacion', 'Bovinos de Carne', 'Novillo Finalización / Corral (400-520 kg)', 'ruminant', 'bs', 10.5,
   'Dieta de alta densidad energética para ganancia diaria de 1.4-1.6 kg/día. Mantener FDN mínimo 16% para evitar acidosis.', 3),
  ('bovino_carne_recria', 'Bovinos de Carne', 'Recría / Desarrollo (200-350 kg)', 'ruminant', 'bs', 7.2,
   'Enfoque en desarrollo óseo y muscular con buen aporte proteico y forrajes de calidad.', 4),
  ('porcino_crecimiento', 'Porcinos', 'Cerdo en Crecimiento (25-60 kg)', 'monogastric', 'tc', 1.9,
   'Monogástrico: vigilar Lisina digestibilidad/total y mantener fibra baja (< 6% FC).', 5),
  ('porcino_finalizacion', 'Porcinos', 'Cerdo Finalización (60-110 kg)', 'monogastric', 'tc', 2.9,
   'Menor requerimiento proteico que crecimiento; controlar relación energía/lisina para evitar engrasamiento excesivo.', 6),
  ('aves_engorde_inicio', 'Aves', 'Pollo de Engorde Inicio (0-21 días)', 'monogastric', 'tc', 0.075,
   'Alta exigencia proteica, energética y de aminoácidos esenciales (Lisina >= 1.25%).', 7),
  ('aves_ponedora', 'Aves', 'Gallina Ponedora (Postura Pico)', 'monogastric', 'tc', 0.112,
   'Alto requerimiento de Calcio (3.6% - 4.2%) para formación de cáscara de huevo.', 8),
  ('ovino_engorde', 'Ovinos / Caprinos', 'Cordero / Cabrito Engorde', 'ruminant', 'bs', 1.35,
   'Cuidado con exceso de Fósforo respecto a Calcio (mantener Ca:P >= 2:1) para prevenir urolitiasis.', 9)
on conflict (id) do update set especie = excluded.especie, etapa = excluded.etapa, grupo = excluded.grupo,
  base_defecto = excluded.base_defecto, consumo_kg = excluded.consumo_kg, notas = excluded.notas, orden = excluded.orden;

insert into public.requerimientos (perfil_id, nutriente, minimo, maximo) values
  ('bovino_leche_alta', 'pc', 17, 19),
  ('bovino_leche_alta', 'em', 2.65, 2.95),
  ('bovino_leche_alta', 'tnd', 72, 80),
  ('bovino_leche_alta', 'fdn', 28, 36),
  ('bovino_leche_alta', 'fc', 15, 22),
  ('bovino_leche_alta', 'ee', 3, 6),
  ('bovino_leche_alta', 'ca', 0.7, 1),
  ('bovino_leche_alta', 'p', 0.4, 0.55),
  ('bovino_leche_alta', 'lis', 0, 5),
  ('bovino_leche_media', 'pc', 14.5, 16.5),
  ('bovino_leche_media', 'em', 2.4, 2.75),
  ('bovino_leche_media', 'tnd', 66, 75),
  ('bovino_leche_media', 'fdn', 32, 42),
  ('bovino_leche_media', 'fc', 17, 25),
  ('bovino_leche_media', 'ee', 2.5, 5.5),
  ('bovino_leche_media', 'ca', 0.6, 0.9),
  ('bovino_leche_media', 'p', 0.35, 0.5),
  ('bovino_leche_media', 'lis', 0, 5),
  ('bovino_carne_finalizacion', 'pc', 12.5, 14.5),
  ('bovino_carne_finalizacion', 'em', 2.75, 3.1),
  ('bovino_carne_finalizacion', 'tnd', 75, 84),
  ('bovino_carne_finalizacion', 'fdn', 16, 28),
  ('bovino_carne_finalizacion', 'fc', 8, 16),
  ('bovino_carne_finalizacion', 'ee', 2.5, 6),
  ('bovino_carne_finalizacion', 'ca', 0.55, 0.85),
  ('bovino_carne_finalizacion', 'p', 0.3, 0.45),
  ('bovino_carne_finalizacion', 'lis', 0, 5),
  ('bovino_carne_recria', 'pc', 13.5, 15.5),
  ('bovino_carne_recria', 'em', 2.45, 2.75),
  ('bovino_carne_recria', 'tnd', 67, 75),
  ('bovino_carne_recria', 'fdn', 28, 42),
  ('bovino_carne_recria', 'fc', 14, 24),
  ('bovino_carne_recria', 'ee', 2, 5),
  ('bovino_carne_recria', 'ca', 0.55, 0.85),
  ('bovino_carne_recria', 'p', 0.32, 0.45),
  ('bovino_carne_recria', 'lis', 0, 5),
  ('porcino_crecimiento', 'pc', 17.5, 19.5),
  ('porcino_crecimiento', 'em', 2.95, 3.25),
  ('porcino_crecimiento', 'tnd', 74, 86),
  ('porcino_crecimiento', 'fdn', 0, 15),
  ('porcino_crecimiento', 'fc', 0, 5.5),
  ('porcino_crecimiento', 'ee', 3, 6.5),
  ('porcino_crecimiento', 'ca', 0.65, 0.85),
  ('porcino_crecimiento', 'p', 0.5, 0.65),
  ('porcino_crecimiento', 'lis', 0.98, 1.25),
  ('porcino_finalizacion', 'pc', 14.5, 16.5),
  ('porcino_finalizacion', 'em', 2.95, 3.25),
  ('porcino_finalizacion', 'tnd', 74, 86),
  ('porcino_finalizacion', 'fdn', 0, 16),
  ('porcino_finalizacion', 'fc', 0, 6),
  ('porcino_finalizacion', 'ee', 2.5, 6.5),
  ('porcino_finalizacion', 'ca', 0.55, 0.75),
  ('porcino_finalizacion', 'p', 0.42, 0.58),
  ('porcino_finalizacion', 'lis', 0.78, 1),
  ('aves_engorde_inicio', 'pc', 21.5, 23.5),
  ('aves_engorde_inicio', 'em', 2.95, 3.15),
  ('aves_engorde_inicio', 'tnd', 74, 85),
  ('aves_engorde_inicio', 'fdn', 0, 12),
  ('aves_engorde_inicio', 'fc', 0, 4.5),
  ('aves_engorde_inicio', 'ee', 3.5, 7),
  ('aves_engorde_inicio', 'ca', 0.9, 1.08),
  ('aves_engorde_inicio', 'p', 0.6, 0.75),
  ('aves_engorde_inicio', 'lis', 1.25, 1.48),
  ('aves_ponedora', 'pc', 16.5, 18.5),
  ('aves_ponedora', 'em', 2.75, 2.92),
  ('aves_ponedora', 'tnd', 70, 80),
  ('aves_ponedora', 'fdn', 0, 14),
  ('aves_ponedora', 'fc', 0, 5.5),
  ('aves_ponedora', 'ee', 3, 6.5),
  ('aves_ponedora', 'ca', 3.6, 4.2),
  ('aves_ponedora', 'p', 0.5, 0.68),
  ('aves_ponedora', 'lis', 0.8, 1),
  ('ovino_engorde', 'pc', 14.5, 16.8),
  ('ovino_engorde', 'em', 2.6, 2.9),
  ('ovino_engorde', 'tnd', 70, 79),
  ('ovino_engorde', 'fdn', 22, 35),
  ('ovino_engorde', 'fc', 12, 20),
  ('ovino_engorde', 'ee', 2, 5),
  ('ovino_engorde', 'ca', 0.6, 0.9),
  ('ovino_engorde', 'p', 0.28, 0.42),
  ('ovino_engorde', 'lis', 0, 5)
on conflict (perfil_id, nutriente) do update set minimo = excluded.minimo, maximo = excluded.maximo;

insert into public.ingredientes_base (codigo, nombre, categoria, solo_rumiantes, precio_kg_tc, ms, min_pct, max_pct, activo,
  pc, em, tnd, fdn, fc, ee, ca, p, lis, orden) values
  ('silaje_maiz', 'Silaje de Maíz Planta Entera', 'Forraje', true, 0.065, 33, 0, 65, true,
   8.2, 2.48, 68.5, 45, 22.5, 3.1, 0.26, 0.22, 0.22, 1),
  ('heno_alfalfa', 'Heno de Alfalfa (Buena calidad)', 'Forraje', true, 0.24, 89, 0, 50, true,
   18.5, 2.24, 61, 42, 26, 2.4, 1.45, 0.25, 0.85, 2),
  ('heno_avena', 'Heno de Avena / Gramínea', 'Forraje', true, 0.16, 88, 0, 50, true,
   9.2, 2.02, 56, 58, 31, 2.1, 0.35, 0.24, 0.32, 3),
  ('paja_trigo', 'Rastrojo / Paja de Trigo', 'Forraje', true, 0.08, 90, 0, 25, false,
   4, 1.55, 44, 76, 40, 1.5, 0.21, 0.07, 0.12, 4),
  ('maiz_molido', 'Maíz Amarillo Molido', 'Energético', false, 0.26, 87.5, 0, 78, true,
   8.9, 3.38, 88, 9.5, 2.3, 4.1, 0.03, 0.29, 0.27, 5),
  ('sorgo_molido', 'Sorgo Molido', 'Energético', false, 0.23, 88, 0, 65, true,
   10.2, 3.22, 83, 11.5, 2.7, 3.1, 0.04, 0.31, 0.24, 6),
  ('salvado_trigo', 'Salvado / Afrecho de Trigo', 'Energético', false, 0.19, 88.5, 0, 25, true,
   16.5, 2.48, 70, 42, 10.5, 4.2, 0.14, 1.15, 0.64, 7),
  ('melaza_cana', 'Melaza de Caña', 'Energético', false, 0.17, 74, 0, 8, true,
   4.5, 2.85, 75, 0.5, 0, 0.2, 0.9, 0.09, 0.02, 8),
  ('aceite_vegetal', 'Aceite Vegetal (Soya/Palma)', 'Energético', false, 1.15, 99.5, 0, 5, true,
   0, 8.2, 185, 0, 0, 99.5, 0, 0, 0, 9),
  ('harina_soya_48', 'Harina / Torta de Soya (48% PC)', 'Proteico', false, 0.48, 89, 0, 45, true,
   53.5, 3.18, 84, 10.5, 4.2, 1.8, 0.32, 0.7, 3.25, 10),
  ('ddgs_maiz', 'Granos de Destilería Secos (DDGS)', 'Proteico', false, 0.31, 89.5, 0, 25, true,
   29.5, 3.15, 84, 33, 8.5, 9.2, 0.08, 0.85, 0.88, 11),
  ('harina_canola', 'Harina de Canola / Colza', 'Proteico', false, 0.36, 90, 0, 20, false,
   39.5, 2.7, 73, 27.5, 12, 3.5, 0.72, 1.15, 2.15, 12),
  ('harina_pescado', 'Harina de Pescado (62%)', 'Proteico', false, 1.45, 92, 0, 6, true,
   67.5, 3.12, 80, 0, 0.8, 9.5, 4.6, 2.85, 5.1, 13),
  ('urea', 'Urea Agrícola / Pecuaria (46% N)', 'Proteico', true, 0.58, 99, 0, 1, true,
   281, 0, 0, 0, 0, 0, 0, 0, 0, 14),
  ('carbonato_ca', 'Carbonato de Calcio (Caliza)', 'Mineral / Aditivo', false, 0.09, 99, 0, 10, true,
   0, 0, 0, 0, 0, 0, 38, 0, 0, 15),
  ('fosfato_dicalcico', 'Fosfato Dicálcico', 'Mineral / Aditivo', false, 0.82, 98, 0, 3.5, true,
   0, 0, 0, 0, 0, 0, 22, 18.5, 0, 16),
  ('sal_comun', 'Sal Común (Cloruro de Sodio)', 'Mineral / Aditivo', false, 0.12, 99, 0.35, 0.7, true,
   0, 0, 0, 0, 0, 0, 0, 0, 0, 17),
  ('l_lisina', 'L-Lisina HCl (78.8%)', 'Mineral / Aditivo', false, 2.35, 99, 0, 0.6, true,
   94, 3.4, 80, 0, 0, 0, 0, 0, 78.8, 18),
  ('premezcla_rumiante', 'Premezcla Vit.-Mineral Rumiantes', 'Mineral / Aditivo', true, 2.1, 98, 0.4, 1, true,
   0, 0, 0, 0, 0, 0, 14, 6, 0, 19),
  ('premezcla_monogastrico', 'Premezcla Vit.-Mineral Cerdos/Aves', 'Mineral / Aditivo', false, 2.6, 98, 0.3, 0.8, true,
   0, 0, 0, 0, 0, 0, 18, 4, 0, 20)
on conflict (codigo) do update set nombre = excluded.nombre, categoria = excluded.categoria,
  solo_rumiantes = excluded.solo_rumiantes, precio_kg_tc = excluded.precio_kg_tc, ms = excluded.ms,
  min_pct = excluded.min_pct, max_pct = excluded.max_pct, activo = excluded.activo,
  pc = excluded.pc, em = excluded.em, tnd = excluded.tnd, fdn = excluded.fdn, fc = excluded.fc, ee = excluded.ee, ca = excluded.ca, p = excluded.p, lis = excluded.lis, orden = excluded.orden;

insert into public.mezcla_base (perfil_id, ingrediente, porcentaje) values
  ('bovino_leche_alta', 'silaje_maiz', 34),
  ('bovino_leche_alta', 'heno_alfalfa', 16),
  ('bovino_leche_alta', 'maiz_molido', 26),
  ('bovino_leche_alta', 'harina_soya_48', 16),
  ('bovino_leche_alta', 'salvado_trigo', 5),
  ('bovino_leche_alta', 'carbonato_ca', 1),
  ('bovino_leche_alta', 'fosfato_dicalcico', 0.8),
  ('bovino_leche_alta', 'sal_comun', 0.5),
  ('bovino_leche_alta', 'premezcla_rumiante', 0.7),
  ('bovino_leche_media', 'silaje_maiz', 40),
  ('bovino_leche_media', 'heno_alfalfa', 18),
  ('bovino_leche_media', 'maiz_molido', 21),
  ('bovino_leche_media', 'harina_soya_48', 11),
  ('bovino_leche_media', 'salvado_trigo', 7.5),
  ('bovino_leche_media', 'carbonato_ca', 0.8),
  ('bovino_leche_media', 'fosfato_dicalcico', 0.7),
  ('bovino_leche_media', 'sal_comun', 0.5),
  ('bovino_leche_media', 'premezcla_rumiante', 0.5),
  ('bovino_carne_finalizacion', 'silaje_maiz', 22),
  ('bovino_carne_finalizacion', 'maiz_molido', 54),
  ('bovino_carne_finalizacion', 'ddgs_maiz', 12),
  ('bovino_carne_finalizacion', 'harina_soya_48', 5),
  ('bovino_carne_finalizacion', 'melaza_cana', 4),
  ('bovino_carne_finalizacion', 'urea', 0.6),
  ('bovino_carne_finalizacion', 'carbonato_ca', 1.2),
  ('bovino_carne_finalizacion', 'sal_comun', 0.5),
  ('bovino_carne_finalizacion', 'premezcla_rumiante', 0.7),
  ('bovino_carne_recria', 'heno_avena', 25),
  ('bovino_carne_recria', 'silaje_maiz', 30),
  ('bovino_carne_recria', 'maiz_molido', 25),
  ('bovino_carne_recria', 'harina_soya_48', 12),
  ('bovino_carne_recria', 'melaza_cana', 5.5),
  ('bovino_carne_recria', 'carbonato_ca', 0.9),
  ('bovino_carne_recria', 'fosfato_dicalcico', 0.6),
  ('bovino_carne_recria', 'sal_comun', 0.5),
  ('bovino_carne_recria', 'premezcla_rumiante', 0.5),
  ('porcino_crecimiento', 'maiz_molido', 64),
  ('porcino_crecimiento', 'harina_soya_48', 26),
  ('porcino_crecimiento', 'salvado_trigo', 4.5),
  ('porcino_crecimiento', 'aceite_vegetal', 2),
  ('porcino_crecimiento', 'carbonato_ca', 1.1),
  ('porcino_crecimiento', 'fosfato_dicalcico', 1.2),
  ('porcino_crecimiento', 'sal_comun', 0.4),
  ('porcino_crecimiento', 'l_lisina', 0.3),
  ('porcino_crecimiento', 'premezcla_monogastrico', 0.5),
  ('porcino_finalizacion', 'maiz_molido', 72),
  ('porcino_finalizacion', 'harina_soya_48', 19),
  ('porcino_finalizacion', 'salvado_trigo', 4.5),
  ('porcino_finalizacion', 'aceite_vegetal', 1.5),
  ('porcino_finalizacion', 'carbonato_ca', 1),
  ('porcino_finalizacion', 'fosfato_dicalcico', 1),
  ('porcino_finalizacion', 'sal_comun', 0.4),
  ('porcino_finalizacion', 'l_lisina', 0.2),
  ('porcino_finalizacion', 'premezcla_monogastrico', 0.4),
  ('aves_engorde_inicio', 'maiz_molido', 54),
  ('aves_engorde_inicio', 'harina_soya_48', 37),
  ('aves_engorde_inicio', 'aceite_vegetal', 3.8),
  ('aves_engorde_inicio', 'harina_pescado', 1.5),
  ('aves_engorde_inicio', 'carbonato_ca', 1.3),
  ('aves_engorde_inicio', 'fosfato_dicalcico', 1.4),
  ('aves_engorde_inicio', 'sal_comun', 0.35),
  ('aves_engorde_inicio', 'l_lisina', 0.25),
  ('aves_engorde_inicio', 'premezcla_monogastrico', 0.4),
  ('aves_ponedora', 'maiz_molido', 58),
  ('aves_ponedora', 'harina_soya_48', 25),
  ('aves_ponedora', 'salvado_trigo', 4.5),
  ('aves_ponedora', 'aceite_vegetal', 1.8),
  ('aves_ponedora', 'carbonato_ca', 8.5),
  ('aves_ponedora', 'fosfato_dicalcico', 1.3),
  ('aves_ponedora', 'sal_comun', 0.35),
  ('aves_ponedora', 'l_lisina', 0.15),
  ('aves_ponedora', 'premezcla_monogastrico', 0.4),
  ('ovino_engorde', 'heno_alfalfa', 32),
  ('ovino_engorde', 'maiz_molido', 46),
  ('ovino_engorde', 'harina_soya_48', 12),
  ('ovino_engorde', 'salvado_trigo', 5),
  ('ovino_engorde', 'melaza_cana', 3),
  ('ovino_engorde', 'carbonato_ca', 1),
  ('ovino_engorde', 'sal_comun', 0.5),
  ('ovino_engorde', 'premezcla_rumiante', 0.5)
on conflict (perfil_id, ingrediente) do update set porcentaje = excluded.porcentaje;

