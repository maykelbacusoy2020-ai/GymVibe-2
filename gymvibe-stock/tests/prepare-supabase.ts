import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const settings=JSON.parse(execFileSync('supabase',['status','-o','json'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}));
const url=String(settings.API_URL || 'http://127.0.0.1:54321');
const key=String(settings.PUBLISHABLE_KEY || settings.ANON_KEY || '');
const service=String(settings.SERVICE_ROLE_KEY || '');
if(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url) || !key || !service)throw new Error('El preparador requiere Supabase local y sus claves de desarrollo.');
const headers={apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'};
for(const [role,email] of [['admin','admin@example.test'],['seller','vendedor@example.test']]){
  const created=await fetch(url+'/auth/v1/admin/users',{method:'POST',headers,
    body:JSON.stringify({email,password:'SoloPruebas-Stock-2026',email_confirm:true})});
  let user=await created.json();
  if(!created.ok){
    const response=await fetch(url+'/auth/v1/admin/users?per_page=100',{headers});
    user=(await response.json()).users?.find((entry:{email:string})=>entry.email===email);
  }
  if(!user?.id)throw new Error('No se pudo crear la cuenta de pruebas.');
  const profile=await fetch(url+'/rest/v1/profiles',{method:'POST',headers:{...headers,Prefer:'resolution=merge-duplicates'},
    body:JSON.stringify({id:user.id,name:role==='admin'?'Administrador QA':'Vendedor QA',role,active:true,can_collect:false})});
  if(!profile.ok)throw new Error('No se pudo configurar el perfil de pruebas.');
}
writeFileSync('.env.e2e','E2E_URL='+url+'\nE2E_KEY='+key+'\n',{mode:0o600});
