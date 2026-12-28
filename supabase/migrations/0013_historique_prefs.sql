-- Historique des préférences TVLite (#107)
--
-- `tvlite_prefs` ne garde que la dernière valeur : le 24/12/2026, la collection « Home » a été
-- écrasée par une ancienne copie et rien ne permettait de la retrouver. Chaque valeur remplacée
-- ou supprimée est désormais conservée 90 jours. Un déclencheur, et non du code dans l'Edge
-- Function : il couvre aussi le pipeline mensuel et les corrections faites à la main.
--
-- Les dessins sont exclus : une écriture par geste, donc trop de versions pour un faible intérêt.
--
-- Retrouver une version :
--   select id, remplace_le, value from tvlite_prefs_historique
--   where cle = 'tvlike:collections' order by remplace_le desc;
create table if not exists public.tvlite_prefs_historique (
  id          bigint generated always as identity primary key,
  cle         text not null,
  value       text not null,
  ecrit_le    timestamptz not null,               -- quand cette valeur avait été écrite
  remplace_le timestamptz not null default now()  -- quand elle a été remplacée
);
create index if not exists tvlite_prefs_historique_cle
  on public.tvlite_prefs_historique (cle, remplace_le desc);

-- Aucune politique : illisible avec la clé publique, contrairement à `tvlite_prefs`.
alter table public.tvlite_prefs_historique enable row level security;
revoke all on public.tvlite_prefs_historique from anon, authenticated;

create or replace function public.tvlite_prefs_archiver()
returns trigger language plpgsql security definer set search_path = '' as $function$
begin
  insert into public.tvlite_prefs_historique (cle, value, ecrit_le)
  values (old.id, old.value, old.updated_at);
  delete from public.tvlite_prefs_historique
  where cle = old.id and remplace_le < now() - interval '90 days';
  return null; -- ignoré : déclencheur « after »
end $function$;
revoke all on function public.tvlite_prefs_archiver() from public, anon, authenticated;

drop trigger if exists tvlite_prefs_archive_maj on public.tvlite_prefs;
create trigger tvlite_prefs_archive_maj
  after update on public.tvlite_prefs
  for each row
  when (old.value is distinct from new.value and old.id not like 'tvlike:draw%')
  execute function public.tvlite_prefs_archiver();

drop trigger if exists tvlite_prefs_archive_sup on public.tvlite_prefs;
create trigger tvlite_prefs_archive_sup
  after delete on public.tvlite_prefs
  for each row
  when (old.id not like 'tvlike:draw%')
  execute function public.tvlite_prefs_archiver();
