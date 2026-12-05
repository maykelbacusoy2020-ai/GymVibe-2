begin;

-- Identidad compartida para el historial de operaciones sin sesión.
-- La fila de Auth no tiene correo, contraseña ni identidades de inicio de sesión.
insert into auth.users(id) values ('a0092386-8b01-41fe-adaa-f276ae468671');
insert into public.profiles(id,name,role,can_collect)
  values ('a0092386-8b01-41fe-adaa-f276ae468671','Acceso público','admin',true);

alter table public.profiles add constraint gymvibe_public_profile_active
  check (id <> 'a0092386-8b01-41fe-adaa-f276ae468671' or (role = 'admin' and active));

-- El usuario de la operación se limita a la ejecución de cada función.
create function public.gv_public_read() returns jsonb
language sql stable security definer
set search_path = ''
set "request.jwt.claim.sub" = 'a0092386-8b01-41fe-adaa-f276ae468671'
as $$ select public.gv_read() $$;

create function public.gv_public_write(operation uuid, action text, data jsonb) returns jsonb
language sql security definer
set search_path = ''
set "request.jwt.claim.sub" = 'a0092386-8b01-41fe-adaa-f276ae468671'
as $$ select public.gv_write(operation, action, data) $$;

revoke all on function public.gv_public_read(), public.gv_public_write(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.gv_public_read(), public.gv_public_write(uuid,text,jsonb) to anon;

create policy gymvibe_media_read_public on storage.objects for select to anon
  using (bucket_id = 'gymvibe-media');
create policy gymvibe_media_insert_public on storage.objects for insert to anon
  with check (bucket_id = 'gymvibe-media' and
    name ~ '^a0092386-8b01-41fe-adaa-f276ae468671/[0-9a-f-]{36}\.(png|jpg|webp)$');

commit;
