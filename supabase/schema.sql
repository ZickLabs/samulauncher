-- Zick Launcher - catálogo público de skins
-- Execute este arquivo inteiro no SQL Editor do Supabase.
--
-- Modelo:
--   - leitura pública (qualquer um vê o catálogo);
--   - escrita somente pelo dono autenticado via RPC publish_skin;
--   - textura no bucket "skins", pasta com o UUID do dono;
--   - username é único e normalizado em minúsculas.

-- ------------------------------------------------------------
-- 1. Tabela principal
-- ------------------------------------------------------------
create table if not exists public.skins (
  username      text primary key,
  display_name  text not null,
  owner_id      uuid not null references auth.users(id) on delete cascade,
  texture_path  text not null,
  model         text not null default 'classic',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint skins_username_format
    check (username ~ '^[a-z0-9_]{1,16}$'),
  constraint skins_display_name_length
    check (char_length(display_name) between 1 and 16),
  constraint skins_texture_path_format
    check (texture_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+\.png$'),
  constraint skins_model_valid
    check (model in ('classic', 'slim'))
);

create index if not exists skins_updated_at_idx
  on public.skins (updated_at desc);

-- ------------------------------------------------------------
-- 2. RLS: leitura pública, escrita apenas pela RPC
-- ------------------------------------------------------------
alter table public.skins enable row level security;

drop policy if exists skins_public_read on public.skins;
create policy skins_public_read
  on public.skins
  for select
  using (true);

-- O cliente não acessa owner_id nem escreve direto na tabela.
revoke all on public.skins from anon, authenticated;
grant select (username, display_name, texture_path, model, updated_at)
  on public.skins to anon, authenticated;

-- ------------------------------------------------------------
-- 3. updated_at automático
-- ------------------------------------------------------------
create or replace function public.touch_skins_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists skins_touch_updated_at on public.skins;
create trigger skins_touch_updated_at
before update on public.skins
for each row execute function public.touch_skins_updated_at();

-- ------------------------------------------------------------
-- 4. RPC de publicação
--    Primeiro que publica um username vira dono.
--    Só o dono consegue atualizar depois.
-- ------------------------------------------------------------
create or replace function public.publish_skin(
  p_username      text,
  p_display_name  text,
  p_texture_path  text,
  p_model         text
)
returns public.skins
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid      uuid := auth.uid();
  v_username text := lower(btrim(p_username));
  v_display  text := btrim(p_display_name);
  v_model    text := lower(btrim(p_model));
  v_row      public.skins;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if v_username !~ '^[a-z0-9_]{1,16}$' then
    raise exception 'invalid_username' using errcode = '22023';
  end if;

  if char_length(v_display) < 1 or char_length(v_display) > 16 then
    raise exception 'invalid_display_name' using errcode = '22023';
  end if;

  if v_model not in ('classic', 'slim') then
    raise exception 'invalid_model' using errcode = '22023';
  end if;

  if p_texture_path is null
     or p_texture_path not like v_uid::text || '/%'
     or p_texture_path not like '%.png' then
    raise exception 'invalid_texture_path' using errcode = '22023';
  end if;

  insert into public.skins as s
    (username, display_name, owner_id, texture_path, model)
  values
    (v_username, v_display, v_uid, p_texture_path, v_model)
  on conflict (username) do update
    set display_name = excluded.display_name,
        texture_path = excluded.texture_path,
        model        = excluded.model
    where s.owner_id = v_uid
  returning * into v_row;

  if v_row.username is null then
    raise exception 'username_taken' using errcode = '23505';
  end if;

  return v_row;
end;
$$;

revoke all on function public.publish_skin(text, text, text, text) from public;
revoke all on function public.publish_skin(text, text, text, text) from anon;
grant execute on function public.publish_skin(text, text, text, text) to authenticated;

-- ------------------------------------------------------------
-- 5. Bucket de texturas
--    Público para leitura; cada usuário escreve só na própria pasta.
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('skins', 'skins', true)
on conflict (id) do update set public = true;

drop policy if exists skins_storage_public_read on storage.objects;
create policy skins_storage_public_read
  on storage.objects
  for select
  using (bucket_id = 'skins');

drop policy if exists skins_storage_owner_insert on storage.objects;
create policy skins_storage_owner_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'skins'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists skins_storage_owner_update on storage.objects;
create policy skins_storage_owner_update
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'skins'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'skins'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists skins_storage_owner_delete on storage.objects;
create policy skins_storage_owner_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'skins'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
