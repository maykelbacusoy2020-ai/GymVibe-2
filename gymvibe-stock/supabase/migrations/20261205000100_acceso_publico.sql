begin;

-- Identidad compartida para el historial de operaciones sin sesión.
-- La fila de Auth no tiene correo, contraseña ni identidades de inicio de sesión.
insert into auth.users(id) values ('a0092386-8b01-41fe-adaa-f276ae468671');
insert into public.profiles(id,name,role,can_collect)
  values ('a0092386-8b01-41fe-adaa-f276ae468671','Acceso público','admin',true);

alter table public.profiles add constraint gymvibe_public_profile_active
  check (id <> 'a0092386-8b01-41fe-adaa-f276ae468671' or (role = 'admin' and active));

-- Resuelve el actor de GymVibe sin modificar la identidad que Supabase autenticó.
create function public.gv_actor() returns uuid language sql stable
set search_path = '' as $$
  select coalesce(auth.uid(), case when current_setting('role', true) = 'anon'
    and current_setting('gymvibe.public_access', true) = 'on'
    then 'a0092386-8b01-41fe-adaa-f276ae468671'::uuid end)
$$;
revoke execute on function public.gv_actor() from public, anon, authenticated;

-- Conserva las reglas de inventario, cobro, permisos y auditoría de cada operación.
do $$
declare routine regprocedure; definition text;
begin
  foreach routine in array array[
    'public.gv_role()'::regprocedure,
    'public.gv_move(uuid,integer,text,text,uuid,numeric)'::regprocedure,
    'public.gv_sale(jsonb)'::regprocedure,
    'public.gv_write_base(uuid,text,jsonb)'::regprocedure,
    'public.gv_write(uuid,text,jsonb)'::regprocedure,
    'public.gv_read()'::regprocedure
  ] loop
    definition := pg_get_functiondef(routine);
    if position('auth.uid()' in definition) = 0 then
      raise exception 'No se encontró el actor original en %.', routine;
    end if;
    execute replace(definition, 'auth.uid()', 'public.gv_actor()');
  end loop;
end $$;

-- El modo público se restaura al regresar de cada una de estas funciones.
create function public.gv_public_read() returns jsonb
language sql stable security definer
set search_path = ''
set gymvibe.public_access = 'on'
as $$ select public.gv_read() $$;

create function public.gv_public_write(operation uuid, action text, data jsonb) returns jsonb
language sql security definer
set search_path = ''
set gymvibe.public_access = 'on'
as $$ select public.gv_write(operation, action, data) $$;

revoke all on function public.gv_public_read(), public.gv_public_write(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.gv_public_read(), public.gv_public_write(uuid,text,jsonb) to anon;

create policy gymvibe_media_read_public on storage.objects for select to anon
  using (bucket_id = 'gymvibe-media');
create policy gymvibe_media_insert_public on storage.objects for insert to anon
  with check (bucket_id = 'gymvibe-media' and
    name ~ '^a0092386-8b01-41fe-adaa-f276ae468671/[0-9a-f-]{36}\.(png|jpg|webp)$');

commit;
