import { createClient } from '@supabase/supabase-js';

const env = import.meta.env;
export const supabase = env.VITE_SUPABASE_URL && env.VITE_SUPABASE_PUBLISHABLE_KEY
  ? createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY) : null;

export * from './model';

export async function request<T>(token: string, route: string, body?: unknown, operation?: string): Promise<T> {
  const response = await fetch((env.VITE_API_URL || '').replace(/\/$/, '') + '/api/' + route, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + token, ...(body === undefined ? {} : { 'Content-Type': 'application/json', 'Idempotency-Key': operation ?? crypto.randomUUID() }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await response.json().catch(() => null);
  if (!response.ok || !json) throw new Error(json?.error || 'No se pudo conectar con GymVibe Stock.');
  return json;
}

export async function uploadImage(file: File) {
  if (!supabase) throw new Error('Configura Supabase.');
  const extensions: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
  if (!extensions[file.type] || file.size > 5 * 1024 * 1024) throw new Error('Usa una imagen PNG, JPG o WebP de hasta 5 MB.');
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Inicia sesión de nuevo.');
  const path = user.id + '/' + crypto.randomUUID() + '.' + extensions[file.type];
  const { error } = await supabase.storage.from('gymvibe-media').upload(path, file, { contentType: file.type });
  if (error) throw new Error('No se pudo guardar la imagen.');
  return path;
}
