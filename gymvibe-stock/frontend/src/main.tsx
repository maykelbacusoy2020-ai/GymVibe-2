import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Activity, Box, ChartNoAxesCombined, LayoutGrid, LogIn, LogOut, Plus, Receipt, Settings as SettingsIcon, Tag, Wallet, Zap } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { type Session } from '@supabase/supabase-js';
import '@fontsource-variable/inter/wght.css';
import './styles.css';
import { longDate, request, supabase, type Snapshot } from './data';
import { OperationForm, type Modal } from './forms';
import { Dashboard, Debts, Inventory, Movements, Promotions, Reports, Sales, Settings } from './pages';
import { Button } from './ui';

const sections = [
  { path:'/', title:'Resumen', description:'Revisa tu stock, las ventas del día y las últimas novedades de tu tienda.', page:Dashboard, icon:LayoutGrid, admin:true },
  { path:'/inventario', title:'Inventario', description:'Consulta existencias, precios y alertas de reposición.', page:Inventory, icon:Box },
  { path:'/promociones', title:'Promociones', description:'Compara el precio de cada oferta con sus costos y obsequios.', page:Promotions, icon:Tag },
  { path:'/ventas', title:'Ventas', description:'Consulta las ventas pagadas, los saldos por cobrar y la utilidad por venta.', page:Sales, icon:Receipt },
  { path:'/deudas', title:'Deudas y fiados', description:'Controla lo que te deben, lo que debes y los abonos de cada deuda.', page:Debts, icon:Wallet, collection:true },
  { path:'/movimientos', title:'Movimientos', description:'Revisa las altas de productos y cada entrada o salida de stock.', page:Movements, icon:Activity, admin:true },
  { path:'/reportes', title:'Reportes', description:'Filtra y exporta los registros de tu tienda.', page:Reports, icon:ChartNoAxesCombined, admin:true },
  { path:'/perfil', title:'Perfil y configuración', description:'Administra tu perfil y la configuración según tus permisos.', page:Settings, icon:SettingsIcon },
];

function AuthView({ mode, ready }: { mode:'login' | 'recover' | 'reset'; ready: boolean }) {
  const navigate=useNavigate();
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const schema = z.object({
    email: mode==='reset' ? z.string().optional() : z.email('Escribe un correo válido'),
    password: mode==='recover' ? z.string().optional() : z.string().min(mode==='reset'?8:1,mode==='reset'?'Usa al menos 8 caracteres':'Escribe tu contraseña'),
  });
  const { register, handleSubmit, formState:{ errors,isSubmitting } }=useForm<z.infer<typeof schema>>({ resolver:zodResolver(schema) });
  const submit=handleSubmit(async values=>{
    setError(''); setMessage('');
    if(!supabase) return;
    try {
      if(mode==='recover') {
        const {error}=await supabase.auth.resetPasswordForEmail(values.email ?? '',{redirectTo:window.location.origin+'/restablecer'});
        if(error) throw error;
        setMessage('Si la cuenta existe, recibirás un enlace para recuperar tu contraseña.');
      } else if(mode==='reset') {
        const {error}=await supabase.auth.updateUser({password:values.password ?? ''});
        if(error) throw error;
        await supabase.auth.signOut();
        navigate('/cuenta',{ replace:true });
      } else {
        const {error}=await supabase.auth.signInWithPassword({email:values.email ?? '',password:values.password ?? ''});
        if(error) throw error;
      }
    } catch {
      setError(mode==='login'?'No se pudo iniciar sesión. Revisa tu correo y contraseña.':mode==='recover'?'No se pudo enviar el enlace. Intenta de nuevo.':'El enlace caducó o la contraseña no se pudo guardar.');
    }
  });
  return <div className="centered"><section className="panel login"><img className="login-brand" src="/gymvibe.webp" alt="GymVibe" />
    <header className="modal-head"><h1>{mode==='login'?'Iniciar sesión':mode==='recover'?'Recuperar contraseña':'Crear nueva contraseña'}</h1></header>
    {!supabase ? <div className="fields"><p className="error wide">Configura la URL y la clave pública de Supabase para iniciar sesión. Consulta el README.</p></div> :
      mode==='reset' && !ready ? <div className="fields"><p className="error wide">Abre el enlace de recuperación que llegó a tu correo.</p></div> :
        <form onSubmit={submit}><div className="fields">
          {mode!=='reset' && <label className="wide">Correo<input type="email" autoComplete="username" required {...register('email')} />{errors.email && <span className="hint">{errors.email.message}</span>}</label>}
          {mode!=='recover' && <label className="wide">{mode==='reset'?'Nueva contraseña':'Contraseña'}<input type="password" autoComplete={mode==='reset'?'new-password':'current-password'} required {...register('password')} />
            {errors.password && <span className="hint">{errors.password.message}</span>}</label>}
          {message && <p role="status" className="form-info">{message}</p>}{error && <p role="alert" className="error wide">{error}</p>}
          <Button primary type="submit" className="wide" disabled={isSubmitting}>{isSubmitting?'Procesando…':mode==='login'?'Entrar':mode==='recover'?'Enviar enlace':'Guardar contraseña'}</Button>
        </div></form>}
    <footer className="actions">
      <NavLink className="text-button" to={mode==='login'?'/recuperar':'/cuenta'}>{mode==='login'?'Olvidé mi contraseña':'Volver a iniciar sesión'}</NavLink>
      <NavLink className="text-button" to="/">Entrar sin cuenta</NavLink>
    </footer>
    </section></div>;
}

function Workspace({ session }: { session:Session | null }) {
  const [data,setData]=useState<Snapshot>();
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const [modal,setModal]=useState<Modal>();
  const [toast,setToast]=useState('');
  const location=useLocation();
  const navigate=useNavigate();
  const token=session?.access_token;
  const snapshot=useCallback(async (signal?:AbortSignal)=>{
    const next=await request<Snapshot>(token,'snapshot');
    if(!signal?.aborted) { setData(next); setError(''); }
  },[token]);
  useEffect(()=>{
    const abort=new AbortController();
    void snapshot(abort.signal).catch(failure=>{ if(!abort.signal.aborted) setError(failure.message); }).finally(()=>{ if(!abort.signal.aborted) setLoading(false); });
    return ()=>abort.abort();
  },[snapshot]);
  useEffect(()=>{
    if(!toast)return;
    const timer=window.setTimeout(()=>setToast(''),4500);
    return ()=>window.clearTimeout(timer);
  },[toast]);
  const signOut=()=> void supabase?.auth.signOut().then(({error})=>{
    if(error)setToast('No se pudo cerrar sesión. Intenta otra vez.');
    else navigate('/',{replace:true});
  });
  const accountButton=session
    ? <Button icon={LogOut} onClick={signOut}>Cerrar sesión</Button>
    : <Button icon={LogIn} onClick={()=>navigate('/cuenta')}>Iniciar sesión</Button>;
  const refresh=async()=>{try{await snapshot();}catch(failure){setError(failure instanceof Error ? failure.message : 'No se pudo actualizar.');}};
  const save=async(endpoint:string,payload:unknown,operation:string)=>{
    await request(token,endpoint,payload,operation);
    setModal(undefined);
    setToast('Registro guardado.');
    await refresh();
  };
  if(!data) return <div className="centered"><section className="panel login"><div className="fields">
    <p className={error?'error wide':'loading wide'} role={error?'alert':'status'}>{error || (loading?'Cargando inventario…':'No hay inventario disponible.')}</p>
    {error && <Button onClick={()=>void refresh()}>Reintentar</Button>}{accountButton}</div></section></div>;
  const admin=data.profile.role==='admin';
  const allowed=sections.filter(section=>(!section.admin || admin) && (!section.collection || admin || data.profile.can_collect));
  const section=allowed.find(section=>section.path===location.pathname);
  if(!section)return <Navigate to={admin?'/':'/inventario'} replace />;
  const canSell=assetsAvailable(data);
  const offerSale=()=>canSell?setModal({type:'sale'}):setToast('Registra un producto con stock antes de vender.');
  return <>
    <a className="sr-only focus:not-sr-only" href="#contenido">Ir al contenido</a>
    <aside className="sidebar"><div className="brand"><span className="brand-mark"><Zap aria-hidden="true" /></span><div>GYMVIBE<span>Control de inventario</span></div></div>
      <nav aria-label="Navegación">{allowed.map(({path,title,icon:Icon})=><NavLink key={path} end to={path}><Icon aria-hidden="true" />{title}</NavLink>)}</nav>
      <NavLink to="/perfil" className="sidebar-foot"><span className="avatar">{data.profile.name.slice(0,1).toUpperCase()}</span><div>{data.profile.name}<small>Gestión de tienda</small></div></NavLink>
    </aside>
    <main id="contenido"><header className="topbar"><span id="crumb">{section.title}</span><div className="actions"><span id="today">{longDate()}</span>{accountButton}</div></header>
      <div className="content"><header className="page-head"><div><h1>{section.title}</h1><p>{section.description}</p></div>
        <div className="actions">
          {admin && ['/', '/ventas','/movimientos'].includes(section.path) && <Button icon={Plus} onClick={()=>setModal({type:'product'})}>Agregar producto</Button>}
          {['/','/inventario','/ventas','/movimientos'].includes(section.path) && <Button primary icon={Receipt} onClick={offerSale}>Registrar venta</Button>}
          {admin && section.path==='/promociones' && <Button primary icon={Plus} onClick={()=>setModal({type:'promotion'})}>Crear promoción</Button>}
          {admin && section.path==='/deudas' && <><Button icon={Plus} onClick={()=>setModal({type:'debt'})}>Registrar deuda</Button><Button primary icon={Receipt} onClick={()=>setModal({type:'purchase'})}>Registrar compra fiada</Button></>}
        </div></header>
        {error && <p className="error" role="alert">{error} <Button onClick={()=>void refresh()}>Reintentar</Button></p>}
        <section.page key={section.path} data={data} open={setModal} notify={setToast} />
      </div>
    </main>
    {modal && <OperationForm modal={modal} data={data} close={()=>setModal(undefined)} save={save} />}
    {toast && <div id="toast" role="status">{toast}</div>}
  </>;
}
const assetsAvailable = (state:Snapshot) => state.products.some(product=>product.active && product.stock>0 && (state.profile.role==='admin' || product.price!==null));

function App() {
  const [session,setSession]=useState<Session|null>();
  const [recovery,setRecovery]=useState(false);
  useEffect(()=>{
    if(!supabase){setSession(null);return;}
    const observed=supabase.auth.onAuthStateChange((event,value)=>{
      if(event==='PASSWORD_RECOVERY')setRecovery(true);
      if(event==='SIGNED_OUT')setRecovery(false);
      setSession(value);
    });
    return ()=>observed.data.subscription.unsubscribe();
  },[]);
  if(session===undefined)return <div className="centered" role="status">Cargando sesión…</div>;
  return <Routes>
    <Route path="/restablecer" element={<AuthView key="reset" mode="reset" ready={Boolean(recovery && session)} />} />
    <Route path="/recuperar" element={session?<Navigate to="/" replace />:<AuthView key="recover" mode="recover" ready />} />
    <Route path="/ingresar" element={<Navigate to="/" replace />} />
    <Route path="/cuenta" element={session?<Navigate to="/" replace />:<AuthView key="login" mode="login" ready />} />
    <Route path="*" element={<Workspace key={session?.user.id ?? 'public'} session={session} />} />
  </Routes>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>);
