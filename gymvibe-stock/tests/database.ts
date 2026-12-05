import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

export const ADMIN = 'a0000000-0000-4000-a000-000000000001';
export const SELLER = 'a0000000-0000-4000-a000-000000000002';
export const UNLINKED = 'a0000000-0000-4000-a000-000000000003';
const migrations = new URL('../supabase/migrations/', import.meta.url);

export async function postgres(path?: string) {
  const db = new PGlite(path);
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key,email text unique);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name,'/') $$;
  `);
  for (const filename of (await readdir(migrations)).filter(name=>name.endsWith('.sql')).sort()) {
    await db.exec(await readFile(new URL(filename,migrations),'utf8'));
  }
  await db.query('insert into auth.users values ($1, $2), ($3, $4), ($5, $6)',[ADMIN,'admin@example.test',SELLER,'vendedor@example.test',UNLINKED,'sin-perfil@example.test']);
  await db.query("insert into public.profiles(id,name,role,can_collect) values($1,'Administración','admin',true),($2,'Vendedor','seller',false)",[ADMIN,SELLER]);
  return db;
}

export async function asUser<T>(db: PGlite, actor: string | null, sql: string, values: unknown[] = []) {
  return db.transaction(async tx=>{
    await tx.exec(actor === null ? 'set local role anon' : 'set local role authenticated');
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[actor ?? '']);
    const result = await tx.query<{result:T}>(sql,values);
    return result.rows[0]?.result;
  });
}
export function write(db: PGlite, actor: string | null, action: string, payload: unknown, operation = crypto.randomUUID()) {
  return asUser<{ id: string; ids:string[] }>(db,actor,actor === null ? 'select public.gv_public_write($1,$2,$3) result' : 'select public.gv_write($1,$2,$3) result',[operation,action,JSON.stringify(payload)]);
}
export function read<T>(db:PGlite,actor:string | null) {
  return asUser<T>(db,actor,actor === null ? 'select public.gv_public_read() result' : 'select public.gv_read() result');
}
