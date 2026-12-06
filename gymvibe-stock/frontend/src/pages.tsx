import { useState } from 'react';
import { Activity, Box, ChartNoAxesCombined, LayoutGrid, Minus, Plus, Receipt, Tag, TriangleAlert, Wallet } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { dateKey, dateShift, debtState, low, methods, money, moment, moves, number, openDebt, promoKinds, promoState, profitAtPrices, saleProfit, saleState, sum, weekStart, type Debt, type Method, type Product, type Sale, type Snapshot } from './data';
import { type Modal } from './forms';
import { Badge, Button, Cell, Empty, Exports, Input, Media, Panel, Select, Stat, Table } from './ui';
import { exportTable, type ExportTable } from './export';
import { Link } from 'react-router-dom';

export interface PageProps { data: Snapshot; open: (modal: Modal) => void; notify: (message: string) => void }
const all = (label: string): [string, string] => ['', label];
const dateRange = (day: string, start: string, end: string) => (!start || day >= start) && (!end || day <= end);
const confirmed = (sales: Sale[]) => sales.filter(s => s.status === 'confirmed');
const assets = (data: Snapshot) => data.products.filter(p => p.active);
const inStock = (list: Product[]) => sum(list,p => p.stock * (p.cost ?? 0));
const dayTotal = (sales: Sale[], from: string, to: string) => sum(sales.filter(s => dateRange(dateKey(s.created_at),from,to)),s => s.total);
const availability = (p: Product) => !p.active ? 'Archivado' : p.stock === 0 ? 'Agotado' : low(p) ? 'Stock bajo' : 'Disponible';

function bestSellers(sales: Sale[]) {
  const grouped = new Map<string, { name: string; qty: number; gross: number }>();
  for (const sale of confirmed(sales)) for (const item of sale.items) {
    if (!item.product_id || item.gift) continue;
    const record = grouped.get(item.product_id) ?? { name: item.name, qty: 0, gross: 0 };
    record.qty += item.quantity;
    record.gross += Math.round(item.price * 100) * item.quantity;
    grouped.set(item.product_id,record);
  }
  return [...grouped.values()].sort((a,b) => b.qty-a.qty);
}

export function Dashboard({ data, open }: PageProps) {
  const products = assets(data);
  const sales = confirmed(data.sales);
  const today = dateKey();
  const recent = data.movements.slice(0,5);
  const alerts = products.filter(low).sort((a,b) => a.stock-b.stock);
  const todays = sales.filter(s => dateKey(s.created_at) === today);
  const total = sum(sales,s => s.total);
  const reserved = new Set(data.sales.filter(s=>s.status==='reserved').map(s=>s.id));
  const paid = sum(sales.flatMap(s => s.payments),p => p.amount) + sum(data.debts.filter(d =>
    d.direction === 'receivable' && !d.canceled && (!d.sale_id || !reserved.has(d.sale_id))).flatMap(d => d.payments),p => p.amount);
  const gross = sum(sales,s => saleProfit(s) ?? 0);
  const points = Array.from({ length: 14 }, (_,index) => {
    const day = dateShift(today,index-13);
    const records = sales.filter(s => dateKey(s.created_at) === day);
    return { day: day.slice(5), Ventas: sum(records,s => s.total), Ganancia: sum(records,s => saleProfit(s) ?? 0) - sum(data.expenses.filter(e => e.incurred_on === day),e => e.amount) };
  });
  return <>
    <div className="stats overview-stats">
      <Stat title="Ventas de hoy" value={money(sum(todays,s => s.total))} note={'Cobrado ' + money(sum(todays,s => s.total-s.balance)) + ' · Pendiente ' + money(sum(todays,s => s.balance))} icon={Receipt} featured />
      <Stat title="Utilidad bruta de hoy" value={todays.length ? money(sum(todays,s => saleProfit(s) ?? 0)) : '—'} note="Ventas del día menos costo" icon={Wallet} />
      <Stat title="Productos" value={number(products.length)} note="Referencias registradas" icon={LayoutGrid} />
      <Stat title="Unidades en stock" value={number(sum(products,p => p.stock))} note="Unidades disponibles" icon={Box} />
      <Stat title="Stock bajo" value={number(alerts.length)} note="Al mínimo o agotados" icon={TriangleAlert} />
      <Stat title="Costo del inventario" value={money(inStock(products))} note="Capital en existencias" icon={Box} />
    </div>
    <div className="panels">
      <Panel title="Actividad reciente" description="Últimos cambios de inventario" actions={<Link className="button secondary" to="/movimientos">Ver historial</Link>}>
        {recent.length ? <ul className="rows">{recent.map(m => <li key={m.id}><span className="row-icon"><Activity /></span><div><strong>{m.product_name}</strong><small>{moves[m.kind]} · {moment(m.created_at)}</small></div><span className="row-end">{m.quantity > 0 ? '+' : ''}{m.quantity} ud.</span></li>)}</ul> :
          <Empty icon={Activity} title="Aún no hay movimientos" description="Agrega tu primer producto para empezar a registrar actividad." action={<Button onClick={() => open({ type:'product' })}>Agregar producto</Button>} />}
      </Panel>
      <Panel title="Por reponer" description="Productos al mínimo o agotados" actions={<Link className="button secondary" to="/inventario">Ver inventario</Link>}>
        {alerts.length ? <ul className="rows">{alerts.slice(0,5).map(p => <li key={p.id}><span className="row-icon"><TriangleAlert /></span><div><strong>{p.name}</strong><small>{p.sku} · Mínimo {p.minimum}</small></div><span className="row-end"><Badge type={p.stock ? 'low' : 'zero'}>{p.stock} ud.</Badge></span></li>)}</ul> :
          <Empty title={products.length ? 'Stock al día' : 'Sin alertas de stock'} description="Aquí aparecerán los productos que necesiten reposición." />}
      </Panel>
    </div>
    <div className="stats overview-stats mt">
      <Stat title="Ventas de la semana" value={money(dayTotal(sales,weekStart(today),today))} icon={Receipt} />
      <Stat title="Ventas del mes" value={money(dayTotal(sales,today.slice(0,7)+'-01',today))} icon={Receipt} />
      <Stat title="Dinero recibido" value={money(paid)} note={'Ventas acumuladas ' + money(total)} icon={Wallet} />
      <Stat title="Ganancia neta" value={money(gross-sum(data.expenses,e => e.amount))} note="Utilidad bruta menos gastos" icon={ChartNoAxesCombined} />
      <Stat title="Pendiente de cobro" value={money(sum(data.debts.filter(d=>d.direction==='receivable'),openDebt))} icon={Wallet} />
      <Stat title="Productos agotados" value={number(products.filter(p=>p.stock===0).length)} icon={TriangleAlert} />
    </div>
    <div className="panels">
      <Panel title="Ventas y ganancias" description="Últimos 14 días en Ecuador">
        <div className="chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={points}>
          <CartesianGrid stroke="#39443d" strokeDasharray="3 3" /><XAxis dataKey="day" tick={{fill:'#adb8ae',fontSize:11}} /><YAxis tick={{fill:'#adb8ae',fontSize:11}} />
          <Tooltip formatter={value => money(Number(value))} contentStyle={{ background:'#1b211d',border:'1px solid #39443d' }} />
          <Line type="monotone" dataKey="Ventas" stroke="#c5f465" strokeWidth={2} dot={false} /><Line type="monotone" dataKey="Ganancia" stroke="#7abfb3" strokeWidth={2} dot={false} />
        </LineChart></ResponsiveContainer></div>
      </Panel>
      <Panel title="Productos más vendidos" description="Unidades de ventas vigentes"><Table headers={['Producto','Unidades']} rows={bestSellers(sales).slice(0,5).map(r=>({id:r.name,cells:[r.name,r.qty]}))} /></Panel>
    </div>
  </>;
}

export function Inventory({ data, open }: PageProps) {
  const [search,setSearch] = useState('');
  const [category,setCategory] = useState('');
  const [stock,setStock] = useState('');
  const [sort,setSort] = useState('stock');
  const admin = data.profile.role === 'admin';
  const filtered = data.products.filter(p => [p.name,p.category,p.sku,p.brand,p.barcode ?? ''].some(text => text.toLowerCase().includes(search.trim().toLowerCase())) &&
    (!category || p.category === category) && (stock === 'inactive' ? !p.active : p.active && (!stock || (stock==='low' ? low(p) : stock==='zero' ? p.stock===0 : p.stock>p.minimum))))
    .sort((a,b) => sort === 'name' ? a.name.localeCompare(b.name,'es') : sort === 'price' ? (a.price ?? 0)-(b.price ?? 0) : (Number(a.stock===0)*2+Number(low(a)))-(Number(b.stock===0)*2+Number(low(b))) || a.name.localeCompare(b.name,'es'));
  const tools = <div className="filters">
    {admin && <Button primary icon={Plus} onClick={()=>open({ type:'product' })}>Agregar producto</Button>}
    <Input label="Buscar producto o código" type="search" value={search} onChange={setSearch} />
    <Select label="Categoría" value={category} onChange={setCategory} options={[all('Todas las categorías'),...Array.from(new Set(data.products.map(p=>p.category))).sort().map((c):[string,string]=>[c,c])]} />
    <Select label="Estado del stock" value={stock} onChange={setStock} options={[all('Todo el stock'),['available','Disponible'],['low','Stock bajo o agotado'],['zero','Agotado'],...(admin ? [['inactive','Archivados'] satisfies [string,string]] : [])]} />
    <Select label="Ordenar" value={sort} onChange={setSort} options={ [['stock','Estado de stock'],['name','Nombre'],['price','Precio']] } />
    {admin && <><Button icon={Plus} onClick={()=>open({ type:'movement' })}>Agregar unidades</Button><Button icon={Minus} onClick={()=>open({ type:'movement',remove:true })}>Quitar unidades</Button><Button onClick={()=>open({ type:'import' })}>Importar inventario</Button><Button onClick={()=>open({type:'catalog'})}>Importar catálogo</Button>
      <Exports getData={()=>({title:'Inventario GymVibe',headers:['Producto','Código','Categoría','Costo USD','Precio USD','Stock','Mínimo'],
        rows:filtered.map(p=>[p.name,p.sku,p.category,p.cost ?? '',p.price ?? '',p.stock,p.minimum])})} /></>}
  </div>;
  return <Panel title="Inventario" description={admin ? 'Costo total del inventario ' + money(inStock(assets(data))) : 'Consulta precios y existencias'} actions={tools}>
    <Table headers={['Producto','Categoría',...(admin?['Costo']:[]),'Precio',...(admin?['Utilidad por unidad']:[]),'Stock','Estado',...(admin?['Acciones']:[])]}
      empty={<Empty title={data.products.length?'Sin coincidencias':'Agrega tu primer producto'} description={data.products.length?'Cambia la búsqueda o el filtro.':'Los productos registrados aparecerán aquí.'} />}
      rows={filtered.map(p=>({id:p.id,cells:[<div className="product-cell"><Media className="product-photo" path={p.image} alt="" /><div><Cell main={p.name} sub={p.sku} />{p.description && <span className="cell-sub">{p.description}</span>}</div></div>,
        p.category,...(admin?[money(p.cost ?? 0)]:[]),p.price===null?'Sin definir':money(p.price),...(admin?[p.price===null?'—':<Cell main={money(profitAtPrices(p.cost ?? 0,p.price).profit)} sub={profitAtPrices(p.cost ?? 0,p.price).margin} />]:[]),
        <Cell main={p.stock} sub={'Mín. '+p.minimum} />,<Badge type={p.stock===0?'zero':low(p)?'low':''}>{availability(p)}</Badge>,
        ...(admin?[<div className="actions"><Button onClick={()=>open({type:'product',product:p})}>Editar</Button>{p.active && <Button onClick={()=>open({type:'movement',product:p})}>Ajustar stock</Button>}
          <Button onClick={()=>open({type:'archive',product:p})}>{p.active?'Archivar':'Reactivar'}</Button></div>]:[])]}))} />
  </Panel>;
}

function saleExport(list: Sale[]): ExportTable {
  return {title:'Ventas GymVibe',headers:['Fecha','Producto o combo','Estado','Total USD','Costo USD','Utilidad bruta USD','Método','Cliente','Saldo USD'],
    rows:list.filter(s=>s.status!=='reserved' && s.status!=='reservation_canceled')
      .map(s=>[moment(s.created_at),s.label,saleState(s),s.total,s.cost ?? '',saleProfit(s) ?? '',methods[s.method],s.party ?? '',s.balance])};
}
function receipt(s: Sale, store: string): ExportTable {
  return { title: store + ' - Comprobante de venta ' + s.id.slice(0,8), headers:['Concepto','Detalle','USD'],
    rows:[['Referencia',s.id,''],['Fecha',moment(s.created_at),''],['Estado',saleState(s),''],['Cliente',s.party ?? 'Consumidor final',''],
      ...s.items.map(i=>[i.gift?'Regalo':'Producto',i.quantity+' × '+i.name,i.quantity*i.price]),['Subtotal','',s.subtotal],['Descuento','',s.discount],
      ['Total',methods[s.method],s.total],['Saldo pendiente','',s.balance],['Observaciones',s.note,''],['Comprobante interno','Documento sin validez tributaria','']] };
}

export function Sales({ data, open, notify }: PageProps) {
  const [month,setMonth] = useState(dateKey().slice(0,7));
  const [day,setDay] = useState('');
  const [status,setStatus] = useState('Pagada');
  const admin = data.profile.role === 'admin';
  const monthly = data.sales.filter(s => !month || dateKey(s.created_at).startsWith(month));
  const stats = confirmed(monthly);
  const records = monthly.filter(s => (!day || dateKey(s.created_at)===day) && (!status || saleState(s)===status));
  const canReserve = data.products.some(p=>p.active && p.stock>0 && p.price!==null && p.price>0);
  const saleDebts = new Map(data.debts.map(d=>[d.id,d]));
  return <><div className="stats sales-month-stats">
    <Stat title="Ventas del mes" value={money(sum(stats,s=>s.total))} note={stats.length+' ventas vigentes'} icon={Receipt} featured />
    <Stat title="Cobrado del mes" value={money(sum(stats,s=>s.total-s.balance))} note="De las ventas registradas en el mes" icon={Wallet} />
    <Stat title="Pendiente de cobro" value={money(sum(monthly.filter(s=>s.status==='confirmed'||s.status==='reserved'),s=>s.balance))} icon={TriangleAlert} />
    {admin && <Stat title="Costo de lo vendido" value={money(sum(stats,s=>s.cost ?? 0))} note="Incluye regalos y envío registrado" icon={Box} />}
  </div><Panel title="Ventas" description="Registros de la tienda" actions={<div className="filters"><div className="sale-status-controls" aria-label="Estado de cobro">
    {[['Pagada','Pagadas'],['Pendiente','Pendientes de cobro'],['Separada','Separados'],['','Todas']].map(([key,label])=><Button key={key} className="sale-status" aria-pressed={status===key} onClick={()=>{setStatus(key);if(key==='Separada'){setMonth('');setDay('');}}}>{label}</Button>)}</div>
    <Button icon={Plus} onClick={()=>canReserve?open({type:'reserve'}):notify('Necesitas un producto con precio y unidades disponibles para separar.')}>Separar productos</Button>
    <Input label="Mes de ventas" type="month" value={month} onChange={value=>{setMonth(value);setDay('');}} />
    <Input label="Filtrar por fecha" type="date" value={day} onChange={value=>{setDay(value);if(value)setMonth(value.slice(0,7));}} />
    {admin && <Exports getData={()=>saleExport(records)} />}</div>}>
      <Table headers={['Fecha','Producto o combo','Total','Saldo',...(admin?['Costo','Utilidad bruta']:[]),'Pago','Acciones']} rows={records.map(s=>{
        const debt = s.debt_id ? saleDebts.get(s.debt_id) : undefined;
        return {id:s.id,cells:[
          moment(s.created_at),<Cell main={s.label} sub={s.items.map(i=>(i.gift?'Regalo · ':'')+i.quantity+' × '+i.name).join(' / ')} />,money(s.total),money(s.balance),
          ...(admin?[money(s.cost ?? 0),s.status==='reserved'||s.status==='reservation_canceled'?'—':money(saleProfit(s) ?? 0)]:[]),
          <Cell main={s.status==='reserved'||s.status==='reservation_canceled'?'Separación':methods[s.method]}
            sub={[s.party,saleState(s),s.canceled_reason,s.refund_amount && 'Devuelto '+money(s.refund_amount)].filter(Boolean).join(' · ')} />,
          <div className="actions">
            {s.status!=='reserved' && s.status!=='reservation_canceled' &&
              <Button onClick={()=>void exportTable(receipt(s,data.settings.store_name),'pdf').catch(()=>notify('No se pudo generar el comprobante.'))}>Comprobante</Button>}
            {debt && s.balance>0 && <>
              <Button onClick={()=>open({type:'collect',debt})}>Registrar abono</Button>
              <Button onClick={()=>open({type:'settle',debt})}>Marcar como pagado</Button>
            </>}
            {admin && debt && !debt.canceled && !debt.archived_at && s.status==='confirmed' && !openDebt(debt) &&
              <Button onClick={()=>open({type:'archive_debt',debt})}>Eliminar</Button>}
            {s.status==='reserved' && <>
              {s.balance===0 && <Button onClick={()=>open({type:'deliver_reservation',sale:s})}>Confirmar entrega</Button>}
              {admin && <Button onClick={()=>open({type:'cancel_reservation',sale:s})}>Cancelar separación</Button>}
            </>}
            {admin && s.status==='confirmed' && <><Button onClick={()=>open({type:'reverse',sale:s})}>Anular</Button><Button onClick={()=>open({type:'reverse',sale:s,returnSale:true})}>Devolver</Button></>}
          </div>,
        ]};
      })} />
    </Panel></>;
}

function debtsExport(list: Debt[]): ExportTable {
  return {title:'Deudas y fiados GymVibe',headers:['Fecha','Persona o proveedor','Tipo','Concepto','Monto USD','Abonado USD','Saldo USD','Vencimiento','Estado'],
    rows:list.map(d=>[moment(d.created_at),d.party,d.direction==='payable'?'Por pagar':'Por cobrar',d.label,d.amount,d.paid,openDebt(d),d.due ?? '',debtState(d)])};
}

export function Debts({ data, open, notify }: PageProps) {
  const [search,setSearch] = useState('');
  const [direction,setDirection] = useState('');
  const [status,setStatus] = useState('');
  const reserved = new Set(data.sales.filter(s=>s.status==='reserved').map(s=>s.id));
  const list = data.debts.filter(d=>(!direction || d.direction===direction) &&
    (status==='Archivadas' ? Boolean(d.archived_at) : !d.archived_at && (!status || debtState(d)===status)) &&
    [d.party,d.contact,d.label].some(v=>v.toLowerCase().includes(search.trim().toLowerCase())));
  const admin = data.profile.role==='admin';
  return <><div className="stats debt-stats"><Stat title="Por cobrar" value={money(sum(data.debts.filter(d=>d.direction==='receivable'),openDebt))} note="Saldo pendiente de clientes" icon={Wallet} featured />
    {admin && <Stat title="Por pagar" value={money(sum(data.debts.filter(d=>d.direction==='payable'),openDebt))} note="Saldo pendiente a proveedores y otros" icon={Receipt} />}</div>
    <Panel title="Registro de deudas" description="Consulta los saldos y el historial de abonos." actions={<div className="filters">
      <Input type="search" label="Buscar cliente o proveedor" value={search} onChange={setSearch} />
      {admin && <Select label="Tipo de deuda" value={direction} onChange={setDirection} options={[all('Todos los tipos'),['receivable','Por cobrar'],['payable','Por pagar']]} />}
      <Select label="Estado" value={status} onChange={setStatus} options={[all('Todos los estados'),...['Pendiente','Pago parcial','Pagado','Vencido','Anulada','Archivadas'].map((v):[string,string]=>[v,v])]} />
      {admin && <Exports getData={()=>debtsExport(list)} />}</div>}>
      <Table headers={['Persona o proveedor','Tipo','Monto original','Abonado','Saldo','Vence','Acciones']} rows={list.map(d=>({id:d.id,cells:[
        <Cell main={d.party} sub={[d.label,d.contact].filter(Boolean).join(' · ')} />,<Cell main={<Badge type="neutral">{d.direction==='payable'?'Por pagar':'Por cobrar'}</Badge>} sub={moment(d.created_at)} />,
        money(d.amount),d.payments.length ? <details className="payment-log"><summary>{money(d.paid)} · {d.payments.length} abonos</summary><ul>{d.payments.map(p=><li key={p.id}>
          {moment(p.created_at)} · {methods[p.method]} · {money(p.amount)} {p.note}
          <button type="button" className="text-button" onClick={()=>void exportTable({title:'Comprobante de abono '+p.id.slice(0,8),headers:['Concepto','Detalle'],rows:[
            ['Referencia',p.id],['Fecha',moment(p.created_at)],['Persona o proveedor',d.party],['Método',methods[p.method]],['Monto USD',p.amount],['Observaciones',p.note ?? '']
          ]},'pdf').catch(()=>notify('No se pudo generar el comprobante.'))}>Comprobante</button></li>)}</ul></details> : money(d.paid),money(openDebt(d)),
        <Cell main={d.due ?? '—'} sub={<Badge type={debtState(d)==='Vencido'?'zero':openDebt(d)?'low':''}>{debtState(d)}</Badge>} />,
        openDebt(d)>0 ? <div className="actions"><Button onClick={()=>open({type:'collect',debt:d})}>Registrar abono</Button>
          {d.direction==='receivable' && <Button onClick={()=>open({type:'settle',debt:d})}>Marcar como pagado</Button>}</div> :
          admin && !d.archived_at && !d.canceled && (!d.sale_id || !reserved.has(d.sale_id))
            ? <Button onClick={()=>open({type:'archive_debt',debt:d})}>Eliminar</Button> : '—',
      ]}))} />
    </Panel></>;
}

export function Promotions({ data, open }: PageProps) {
  const [status,setStatus] = useState('');
  const admin = data.profile.role==='admin';
  const filtered = data.promotions.filter(p=>!status || promoState(p)===status);
  const combos = filtered.filter(p=>p.kind==='combo');
  const offers = filtered.filter(p=>p.kind!=='combo');
  const card = (p: Snapshot['promotions'][number]) => {
    const items=p.items.map(i=>({ ...i, product:data.products.find(product=>product.id===i.product_id) }));
    const cost=sum(items,i=>(i.product?.cost ?? 0)*i.quantity)+(p.shipping_cost ?? 0);
    return <article className="panel promo-card" key={p.id}><div className="promo-art"><Media path={p.image} fallback="/gymvibe.webp" alt="" /></div>
      <div className="promo-content"><header><h2>{p.name}</h2><span className="promo-price">{['percent','quantity'].includes(p.kind)?p.amount+' %':money(p.amount)}</span></header>
        <p className="promo-status"><Badge type={promoState(p)==='Activa'?'':'neutral'}>{promoState(p)}</Badge> · {promoKinds[p.kind]}</p><p className="hint">{p.description}</p>
        <ul className="promo-breakdown">{items.map(i=><li key={i.product_id}>{i.product?.name ?? 'Producto archivado'} <span>{i.quantity} ud.</span></li>)}</ul>
        {admin && Boolean(p.shipping_cost) && <p className="hint">Envío que paga la tienda {money(p.shipping_cost ?? 0)}</p>}
        {admin && p.kind==='combo' && <div className="promo-metrics"><div><small>Costo estimado</small><strong>{money(cost)}</strong></div><div><small>Utilidad estimada</small><strong>{money(p.amount-cost)}</strong></div></div>}
        <p className="hint">{p.starts_on}{p.ends_on?' · '+p.ends_on:''}{p.kind==='quantity'?' · Desde '+p.min_qty+' unidades':''}</p>
        <div className="actions promo-actions">{admin && <Button onClick={()=>open({type:'promotion',promotion:p})}>{p.kind==='combo'?'Editar combo':'Editar promoción'}</Button>}</div>
      </div></article>;
  };
  return <div className="stack"><div className="filters"><Select label="Estado de la promoción" value={status} onChange={setStatus}
    options={[all('Todas las promociones'),...['Activa','Programada','Vencida','Desactivada'].map((v):[string,string]=>[v,v])]} /></div>
    <Panel title="Combos especiales" actions={admin && <Button primary icon={Plus} onClick={()=>open({type:'promotion',specialCombo:true})}>Crear combo especial</Button>}>
      {combos.length ? <div className="promo-grid">{combos.map(card)}</div> : <Empty icon={Tag} title="Sin combos para mostrar" />}
    </Panel>
    {offers.length ? <div className="promo-grid">{offers.map(card)}</div> : <Panel title="Promociones"><Empty icon={Tag} title="Sin promociones para mostrar" description="Las ofertas registradas aparecerán aquí." /></Panel>}
  </div>;
}

export function Movements({ data }: PageProps) {
  const [kind,setKind] = useState('');
  const [day,setDay] = useState('');
  const list = data.movements.filter(m=>(!kind || kind===m.kind)&&(!day || dateKey(m.created_at)===day));
  const headers=['Fecha','Producto','Tipo','Unidades','Stock anterior','Stock posterior','Costo de entrada','Responsable','Referencia','Motivo'];
  return <Panel title="Movimientos" description="Registros de la tienda" actions={<div className="filters">
    <Select label="Tipo de movimiento" value={kind} onChange={setKind} options={[all('Todos los movimientos'),...Object.entries(moves)]} />
    <Input label="Filtrar por fecha" type="date" value={day} onChange={setDay} />
    <Exports getData={()=>({title:'Movimientos GymVibe',headers,rows:list.map(m=>[moment(m.created_at),m.product_name,moves[m.kind],m.quantity,m.before_stock,m.after_stock,m.unit_cost ?? '',m.responsible ?? m.actor,m.reference_id,m.note])})} />
    </div>}><Table headers={headers} rows={list.map(m=>({id:m.id,cells:[moment(m.created_at),m.product_name,<Badge type="neutral">{moves[m.kind]}</Badge>,m.quantity,m.before_stock,m.after_stock,m.unit_cost===null?'—':money(m.unit_cost),m.responsible ?? m.actor,m.reference_id.slice(0,8),m.note]}))} /></Panel>;
}

export function Reports({ data }: PageProps) {
  const today = dateKey();
  const [type,setType] = useState('ventas');
  const [period,setPeriod] = useState('month');
  const [from,setFrom] = useState(today.slice(0,7)+'-01');
  const [to,setTo] = useState(today);
  const [product,setProduct] = useState('');
  const [category,setCategory] = useState('');
  const [customer,setCustomer] = useState('');
  const [payment,setPayment] = useState('');
  const range = (value: string) => dateRange(dateKey(value),from,to);
  const filteredSales = data.sales.filter(s=>range(s.created_at) && (!customer || (s.party ?? '').toLowerCase().includes(customer.toLowerCase())) &&
    (!payment || s.method===payment || s.payments.some(p=>p.method===payment)) &&
    ((!product && !category) || s.items.some(i=>(!product || i.product_id===product) && (!category || i.category===category))));
  const expenses=data.expenses.filter(e=>range(e.incurred_on));
  const debts=data.debts.filter(d=>range(d.created_at) && (!customer || d.party.toLowerCase().includes(customer.toLowerCase())) &&
    ((!product && !category) || filteredSales.some(s=>s.id===d.sale_id)) && (!payment || d.payments.some(p=>p.method===payment) || filteredSales.some(s=>s.id===d.sale_id)));
  const inventory=data.products.filter(p=>(!product || p.id===product)&&(!category || p.category===category));
  const movements=data.movements.filter(m=>range(m.created_at)&&inventory.some(p=>p.id===m.product_id));
  const effective=confirmed(filteredSales);
  const total=sum(effective,s=>s.total);
  const margin=sum(effective,s=>saleProfit(s) ?? 0);
  const received=sum(effective,s=>s.total-s.balance);
  const accrued=sum(expenses,e=>e.amount);
  const switchPeriod = (value:string) => {
    setPeriod(value);
    if(value==='custom')return;
    setFrom(value==='day'?today:value==='week'?weekStart(today):value==='year'?today.slice(0,4)+'-01-01':today.slice(0,7)+'-01');
    setTo(today);
  };
  const reports: Record<string,ExportTable> = {
    ventas:saleExport(filteredSales),
    inventario:{title:'Inventario a la fecha de consulta',headers:['Producto','Categoría','SKU','Stock','Costo unitario USD','Capital USD'],
      rows:inventory.map(p=>[p.name,p.category,p.sku,p.stock,p.cost ?? 0,p.stock*(p.cost ?? 0)])},
    ganancias:{title:'Ganancias GymVibe',headers:['Indicador','Monto USD'],rows:[
      ['Ventas vigentes',total],['Costo de productos y regalos',sum(effective,s=>(s.cost ?? 0)-(s.shipping_cost ?? 0))],['Envío asumido por la tienda',sum(effective,s=>s.shipping_cost ?? 0)],['Utilidad bruta',margin],['Gastos',accrued],['Ganancia neta',margin-accrued],
      ['Cobrado de las ventas seleccionadas',received],['Saldo de las ventas seleccionadas',sum(effective,s=>s.balance)],
      ['Descuentos aplicados',sum(effective,s=>s.discount)],['Capital de las existencias seleccionadas',inStock(inventory.filter(p=>p.active))],
    ]},
    deudas:debtsExport(debts),
    gastos:{title:'Gastos GymVibe',headers:['Fecha','Concepto','Importe USD','Nota'],rows:expenses.map(e=>[e.incurred_on,e.label,e.amount,e.note])},
    movimientos:{title:'Movimientos GymVibe',headers:['Fecha','Producto','Tipo','Unidades','Responsable'],rows:movements.map(m=>[moment(m.created_at),m.product_name,moves[m.kind],m.quantity,m.responsible ?? m.actor])},
    ranking:{title:'Productos más vendidos',headers:['Producto','Unidades','Importe antes de descuentos USD'],rows:bestSellers(effective.map(s=>({ ...s,items:s.items.filter(i=>(!product || i.product_id===product)&&(!category || i.category===category)) }))).map(i=>[i.name,i.qty,i.gross/100])},
  };
  const report=reports[type];
  const dates=type!=='inventario';
  const salesFilter=['ventas','ganancias','deudas','ranking'].includes(type);
  const productFilter=type!=='gastos';
  const valid=!dates || !from || !to || from<=to;
  return <Panel title={report.title} description={type==='inventario'?'Existencias actuales valorizadas al costo.':type==='ganancias'?'Los filtros de producto y categoría seleccionan ventas completas. Los gastos corresponden al período.':undefined}
    actions={<div className="filters"><Select label="Reporte" value={type} onChange={setType} options={Object.entries(reports).map(([key,r])=>[key,r.title])} />
      {dates && <><Select label="Período" value={period} onChange={switchPeriod} options={ [['day','Día'],['week','Semana'],['month','Mes'],['year','Año'],['custom','Personalizado']] } />
        <Input label="Desde" type="date" value={from} onChange={value=>{setPeriod('custom');setFrom(value);}} /><Input label="Hasta" type="date" value={to} onChange={value=>{setPeriod('custom');setTo(value);}} /></>}
      {productFilter && <><Select label="Producto" value={product} onChange={setProduct} options={[all('Todos los productos'),...data.products.map((p):[string,string]=>[p.id,p.name])]} />
        <Select label="Categoría" value={category} onChange={setCategory} options={[all('Todas las categorías'),...Array.from(new Set(data.products.map(p=>p.category))).map((v):[string,string]=>[v,v])]} /></>}
      {salesFilter && <><Input label="Cliente" type="search" value={customer} onChange={setCustomer} />
        <Select label="Método de pago" value={payment} onChange={setPayment} options={[all('Todos los métodos'),...Object.entries(methods) as [Method,string][]]} /></>}
      {valid && <Exports getData={()=>report} />}</div>}>
      {valid ? <Table headers={report.headers} rows={report.rows.map((cells,index)=>({id:String(index),cells}))} /> : <Empty title="Revisa el rango de fechas" />}
    </Panel>;
}

export function Settings({ data,open }: PageProps) {
  return <div className="stack"><Panel title="Perfil" description={data.profile.role==='admin'?'Administrador':'Vendedor'} actions={<Button onClick={()=>open({type:'profile'})}>Editar perfil</Button>}><ul className="rows"><li>{data.profile.name}</li></ul></Panel>
    {data.profile.role==='admin' && <><Panel title="Configuración de la tienda" actions={<Button onClick={()=>open({type:'settings'})}>Editar tienda</Button>}><ul className="rows"><li>{data.settings.store_name} · USD · America/Guayaquil</li></ul></Panel>
    <Panel title="Usuarios y permisos" description="Vincula las cuentas creadas desde Supabase Auth." actions={<Button icon={Plus} onClick={()=>open({type:'user'})}>Vincular usuario</Button>}>
      <Table headers={['Nombre','Correo','Rol','Estado','Permiso de cobro','Acciones']} rows={data.users.map(u=>({id:u.id,cells:[u.name,u.email,u.role==='admin'?'Administrador':'Vendedor',u.active?'Activo':'Inactivo',
        u.role==='admin'||u.can_collect?'Sí':'No',<Button onClick={()=>open({type:'user',user:u})}>Administrar</Button>]}))} />
    </Panel>
    <Panel title="Gastos operativos" actions={<Button icon={Plus} onClick={()=>open({type:'expense'})}>Registrar gasto</Button>}><Table headers={['Fecha','Concepto','Monto','Nota']} rows={data.expenses.map(e=>({id:e.id,cells:[e.incurred_on,e.label,money(e.amount),e.note]}))} /></Panel>
    <Panel title="Historial de actividad" description="Últimas 100 operaciones registradas."><Table headers={['Fecha','Usuario','Operación','Referencia']} rows={data.audit.map(a=>({id:a.id,cells:[moment(a.created_at),a.responsible ?? a.actor,
      ({ product:'Guardar producto', sale:'Registrar venta', reverse:'Revertir venta', collect:'Registrar abono', settle:'Marcar como pagado', archive_debt:'Archivar deuda pagada', reserve:'Separar productos', deliver_reservation:'Entregar separación', cancel_reservation:'Cancelar separación', movement:'Ajustar stock', promotion:'Guardar promoción', purchase:'Registrar compra fiada', debt:'Registrar deuda', user:'Cambiar permisos', profile:'Editar perfil', settings:'Cambiar configuración', import:'Importar productos', catalog:'Actualizar catálogo', archive:'Cambiar estado de producto', expense:'Registrar gasto' } as Record<string,string>)[a.action] ?? a.action,a.target?.slice(0,8) ?? '—']}))} /></Panel></>}
    </div>;
}
