import express from 'express';
import cors from 'cors';
import { ADMIN, SELLER, postgres, read, write } from './database';

const db=await postgres();
const client=express();
client.use(cors());
client.use(express.json());
const accounts=[{id:ADMIN,email:'admin@example.test'},{id:SELLER,email:'vendedor@example.test'}];
const password='SoloPruebas-Stock-2026';
const encode=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString('base64url');
const authorize=(email:string)=>{
  const account=accounts.find(entry=>entry.email===email);
  if(!account)return;
  const user={...account,aud:'authenticated',role:'authenticated',created_at:new Date().toISOString(),user_metadata:{},app_metadata:{}};
  const exp=Math.floor(Date.now()/1000)+3600;
  const access_token=encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:account.id,exp,role:'authenticated'})+'.fixture';
  return { access_token, refresh_token:account.id, token_type:'bearer', expires_in:3600, expires_at:exp, user };
};
const sessions=accounts.map(account=>authorize(account.email)!);
const sessionFor=(authorization?:string)=>sessions.find(session=>'Bearer '+session.access_token===authorization);
client.get('/health',(_req,res)=>{res.json({ok:true});});
client.post('/auth/v1/token',(req,res)=>{
  const session=req.query.grant_type==='refresh_token' ? sessions.find(entry=>entry.refresh_token===req.body.refresh_token) :
    req.body.password===password ? sessions.find(entry=>entry.user.email===req.body.email) : undefined;
  if(!session){res.status(400).json({message:'Credenciales de prueba inválidas'});return;}
  res.json(session);
});
client.get('/auth/v1/user',(req,res)=>{
  const session=sessionFor(req.get('authorization'));
  if(!session){res.status(401).json({message:'Sesión inválida'});return;}
  res.json(session.user);
});
client.post('/auth/v1/logout',(_req,res)=>{res.status(204).end();});
client.post('/auth/v1/recover',(_req,res)=>{res.json({});});
client.post('/rest/v1/rpc/:procedure',async(req,res)=>{
  const session=sessionFor(req.get('authorization'));
  const publicRpc=req.get('authorization')==='Bearer supabase-fixture-public-key' &&
    ['gv_public_read','gv_public_write'].includes(req.params.procedure);
  if(!session && !publicRpc){res.status(401).json({code:'42501',message:'Sesión inválida'});return;}
  try {
    const actor=session?.user.id ?? null;
    if(['gv_read','gv_public_read'].includes(req.params.procedure)){res.json(await read(db,actor));return;}
    if(!['gv_write','gv_public_write'].includes(req.params.procedure)){res.status(404).end();return;}
    const {action,data,operation}=req.body;
    res.json(await write(db,actor,action,data,operation));
  } catch(failure) {
    const error=failure as Error & {code?:string};
    res.status(error.code==='42501'?403:400).json({code:error.code,message:error.message});
  }
});
client.listen(54329,'127.0.0.1');
