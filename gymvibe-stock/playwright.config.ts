import { loadEnvFile } from 'node:process';
import { defineConfig } from '@playwright/test';

const actual=process.env.E2E_SUPABASE==='true';
if(actual)loadEnvFile('.env.e2e');
const url=process.env.E2E_URL || 'http://127.0.0.1:54329';
const key=process.env.E2E_KEY || 'supabase-fixture-public-key';
const baseURL='http://localhost:5173';
export default defineConfig({
  testDir:'./tests', testMatch:'**/*.spec.ts', workers:1, timeout:45_000,
  reporter:[['list'],['html',{open:'never'}]],
  use:{baseURL,trace:'retain-on-failure',launchOptions:{
    ...(process.env.CHROMIUM_EXECUTABLE ? {executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-setuid-sandbox']} : {}),
  }},
  webServer:[
    ...(!actual?[{command:'node --import tsx tests/supabase-fixture.ts',url:'http://127.0.0.1:54329/health'}]:[]),
    {command:'node --import tsx backend/src/index.ts',url:'http://localhost:4000/health',env:{PORT:'4000',SUPABASE_URL:url,SUPABASE_PUBLISHABLE_KEY:key,FRONTEND_ORIGINS:baseURL}},
    {command:'npm run dev -w frontend',url:baseURL,env:{VITE_SUPABASE_URL:url,VITE_SUPABASE_PUBLISHABLE_KEY:key,VITE_API_URL:''}},
  ],
});
