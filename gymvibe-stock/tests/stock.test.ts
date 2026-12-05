import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { schemas } from '../backend/src/validation';
import { dateKey, openDebt, type Snapshot } from '../frontend/src/model';
import { ADMIN, SELLER, UNLINKED, asUser, postgres, read, write } from './database';

let db:PGlite;
let dir:string;
before(async ()=>{
  dir=await mkdtemp(join(tmpdir(),'gymvibe-postgres-'));
  db=await postgres(dir);
});
after(async ()=>{
  if(db)await db.close();
  if(dir)await rm(dir,{recursive:true,force:true});
});
const product=(name:string,sku:string,stock=5)=>({name,sku,stock,category:'Suplementos',price:20,cost:11.20,minimum:2});
const sale=(id:string,quantity:number,method='cash')=>({lines:[{product_id:id,quantity}],method,party:'Cliente de prueba'});
const state=()=>read<Snapshot>(db,ADMIN);

test('valida importes, cantidades y métodos de pago',()=>{
  assert.equal(schemas.product.safeParse({...product('Barra','B'),cost:2.333}).success,false);
  assert.equal(schemas.sale.safeParse(sale(ADMIN,0)).success,false);
  assert.equal(schemas.collect.safeParse({id:ADMIN,method:'credit',amount:1}).success,false);
  assert.equal(schemas.product.safeParse(product('Barra','B')).success,true);
});
test('perfiles, RLS y separación de costos del vendedor',async ()=>{
  await assert.rejects(read(db,UNLINKED),/no tiene acceso/);
  await assert.rejects(write(db,SELLER,'product',product('Barra','PROHIBIDO')),/Acceso denegado/);
  await assert.rejects(asUser(db,SELLER,'select * from public.products'),/permission denied/);
  await db.transaction(async tx=>{
    await tx.exec('set local role anon');
    await assert.rejects(tx.query('select public.gv_read()'),/permission denied/);
  });
  const created=await write(db,ADMIN,'product',product('Barra','RLS'));
  const seller=await read<Snapshot>(db,SELLER);
  assert.equal(seller.products.find(p=>p.id===created.id)?.cost,undefined);
});
test('el acceso público usa operaciones auditadas y conserva las restricciones de las tablas',async ()=>{
  const guest=await read<Snapshot>(db,null);
  assert.equal(guest.profile.role,'admin');
  assert.equal(guest.profile.name,'Acceso público');
  const operation=crypto.randomUUID();
  const entry=product('Producto público','PUBLICO',2);
  const created=await write(db,null,'product',entry,operation);
  assert.deepEqual(await write(db,null,'product',entry,operation),created);
  assert.equal((await state()).products.find(p=>p.id===created.id)?.stock,2);
  const debt=await write(db,null,'debt',{direction:'receivable',party:'Cliente público QA',label:'Saldo de prueba',amount:12});
  await write(db,null,'settle',{id:debt.id,method:'cash'});
  const snapshot=await read<Snapshot>(db,null);
  assert.equal(snapshot.debts.find(row=>row.id===debt.id)?.paid,12);
  assert.ok(snapshot.audit.some(row=>row.actor===guest.profile.id && row.action==='settle'));
  await assert.rejects(asUser(db,null,'select * from public.products'),/permission denied/);
  await assert.rejects(asUser(db,null,'select public.gv_write(gen_random_uuid(), \'settings\', \'{}\')'),/permission denied/);
  await assert.rejects(asUser(db,null,'select public.gv_read_as($1)',[ADMIN]),/permission denied/);
  await assert.rejects(asUser(db,SELLER,'select public.gv_read_as($1)',[ADMIN]),/permission denied/);
  await db.transaction(async tx=>{
    await tx.exec('set local role anon');
    await tx.query('select public.gv_public_read()');
    const claim=await tx.query<{actor: string | null}>("select nullif(current_setting('request.jwt.claim.sub',true),'') actor");
    assert.equal(claim.rows[0]?.actor,null);
  });
});
test('edición, movimientos y visibilidad de inventario tras reabrir PostgreSQL',async ()=>{
  const created=await write(db,ADMIN,'product',product('Creatina','CRE',4));
  await write(db,ADMIN,'product',{...product('Creatina nueva','CRE',9000),id:created.id});
  await write(db,ADMIN,'movement',{id:created.id,kind:'in',quantity:3,note:'Recepción de bodega'});
  await write(db,ADMIN,'movement',{id:created.id,kind:'damage',quantity:-1,note:'Empaque roto'});
  await db.close();
  db=new PGlite(dir);
  const saved=await state();
  assert.equal(saved.products.find(p=>p.id===created.id)?.name,'Creatina nueva');
  assert.equal(saved.products.find(p=>p.id===created.id)?.stock,6);
  assert.equal(saved.movements.filter(m=>m.product_id===created.id).length,3);
});
test('venta atómica, idempotencia y costo histórico',async ()=>{
  const created=await write(db,ADMIN,'product',product('Proteína','PRO',5));
  const operation=crypto.randomUUID();
  const first=await write(db,SELLER,'sale',sale(created.id,3),operation);
  assert.deepEqual(await write(db,SELLER,'sale',sale(created.id,3),operation),first);
  await assert.rejects(write(db,SELLER,'sale',sale(created.id,1),operation),/otros datos/);
  await assert.rejects(write(db,SELLER,'sale',{...sale(created.id,1),discount:10}),/requieren un administrador/);
  await assert.rejects(write(db,SELLER,'sale',{...sale(created.id,2),lines:[{product_id:created.id,quantity:2},{product_id:created.id,quantity:1}]}),/Stock insuficiente/);
  await write(db,ADMIN,'product',{...product('Proteína','PRO'),id:created.id,cost:15});
  const saved=await state();
  assert.equal(saved.products.find(p=>p.id===created.id)?.stock,2);
  assert.equal(saved.sales.find(s=>s.id===first.id)?.cost,33.6);
  assert.equal(saved.sales.find(s=>s.id===first.id)?.total,60);
});
test('promoción de cantidad, crédito, permisos de cobro, abonos y devolución',async ()=>{
  const p=await write(db,ADMIN,'product',product('Botella','BOT',5));
  const promo=await write(db,ADMIN,'promotion',{name:'Dos unidades',kind:'quantity',amount:10,min_qty:2,starts_on:'2025-01-01',active:true,items:[{product_id:p.id,quantity:1}]});
  await assert.rejects(write(db,ADMIN,'sale',{...sale(p.id,1),promotion:promo.id}),/requisitos/);
  const s=await write(db,SELLER,'sale',{...sale(p.id,2,'mixed'),promotion:promo.id,payments:[{method:'cash',amount:10}]});
  const d=(await state()).debts.find(debt=>debt.sale_id===s.id)!;
  assert.equal(d.amount,26);
  await assert.rejects(write(db,SELLER,'collect',{id:d.id,amount:4,method:'transfer'}),/Acceso denegado/);
  await write(db,ADMIN,'user',{id:SELLER,name:'Vendedor',role:'seller',active:true,can_collect:true});
  const key=crypto.randomUUID();
  const payment={id:d.id,amount:4,method:'transfer'};
  assert.deepEqual(await write(db,SELLER,'collect',payment,key),await write(db,SELLER,'collect',payment,key));
  await assert.rejects(write(db,ADMIN,'collect',{id:d.id,amount:30,method:'cash'}),/superar el saldo/);
  assert.equal(openDebt((await state()).debts.find(debt=>debt.id===d.id)!),22);
  const reverse={id:s.id,kind:'return',note:'Devolución de todas las unidades'};
  await assert.rejects(write(db,ADMIN,'reverse',{...reverse,refund_confirmed:false}),/devolviste/);
  await write(db,ADMIN,'reverse',{...reverse,refund_confirmed:true});
  const saved=await state();
  assert.equal(saved.products.find(product=>product.id===p.id)?.stock,5);
  assert.equal(saved.sales.find(sale=>sale.id===s.id)?.status,'returned');
  assert.equal(openDebt(saved.debts.find(debt=>debt.id===d.id)!),0);
});
test('combo, gastos, compras fiadas, movimiento y anulación de crédito',async ()=>{
  const a=await write(db,ADMIN,'product',product('Vaso','VSO'));
  const b=await write(db,ADMIN,'product',product('Shaker','SHK',2));
  const promo=await write(db,ADMIN,'promotion',{name:'Kit',kind:'combo',amount:28,min_qty:1,starts_on:'2025-01-01',active:true,items:[{product_id:a.id,quantity:1},{product_id:b.id,quantity:1}]});
  const rows=[{product_id:a.id,quantity:2},{product_id:b.id,quantity:1}];
  const s=await write(db,ADMIN,'sale',{...sale(a.id,1,'credit'),lines:rows,promotion:promo.id});
  assert.equal((await state()).sales.find(sale=>sale.id===s.id)?.total,48);
  await write(db,ADMIN,'reverse',{id:s.id,kind:'void',note:'Error de registro',refund_confirmed:false});
  await write(db,ADMIN,'purchase',{party:'Proveedor QA',lines:[{product_id:b.id,quantity:2,cost:13.2}]});
  await write(db,ADMIN,'expense',{label:'Transporte QA',amount:2.45,incurred_on:dateKey()});
  const saved=await state();
  const expense=saved.expenses[0];
  assert.equal(expense.amount,2.45);
  assert.equal(saved.sales.find(sale=>sale.id===s.id)?.status,'void');
  assert.equal(saved.products.find(p=>p.id===b.id)?.cost,12.2);
  assert.equal(saved.debts.find(debt=>debt.party==='Proveedor QA')?.amount,26.4);
});
test('importar en lote conserva el inventario si se repite un SKU',async()=>{
  const a=product('Barra uno','IMPORT-1');
  const b=product('Barra dos','IMPORT-2');
  await assert.rejects(write(db,ADMIN,'import',{rows:[a,b,b]}),/duplicate key/);
  assert.equal((await state()).products.some(p=>p.sku==='IMPORT-1'),false);
  const imported=await write(db,ADMIN,'import',{rows:[a,b]});
  assert.equal(imported.ids.length,2);
});

test('el catálogo es privado y el envío de una promoción queda en el costo histórico',async()=>{
  await write(db,ADMIN,'catalog',{rows:[{name:'Proteína de catálogo',sku:'KEE-01',category:'Proteína',cost:14.25}]});
  assert.equal((await state()).catalog[0]?.supplier,'KeepFit');
  assert.equal((await read<Snapshot>(db,SELLER)).catalog.length,0);
  const p=await write(db,ADMIN,'product',product('Proteína de catálogo','KEE-01'));
  const promo=await write(db,ADMIN,'promotion',{name:'Con entrega',kind:'fixed',amount:2,min_qty:1,starts_on:'2025-01-01',active:true,shipping_cost:3.5,items:[]});
  const s=await write(db,SELLER,'sale',{...sale(p.id,1),promotion:promo.id});
  const saved=(await state()).sales.find(sale=>sale.id===s.id);
  assert.equal(saved?.total,18);
  assert.equal(saved?.shipping_cost,3.5);
  assert.equal(saved?.cost,14.7);
  assert.equal((await read<Snapshot>(db,SELLER)).sales.find(sale=>sale.id===s.id)?.shipping_cost,undefined);
});

test('una ficha de catálogo conserva la presentación y entra con cero unidades',async ()=>{
  await write(db,ADMIN,'catalog',{rows:[{name:'Creatina 450 g',sku:'KFIT-C450',category:'Creatina',cost:12.50}]});
  await db.exec("update public.supplier_catalog set brand='KeepFit Fixture',retail_price=19.99,cost_200_499=12.5,cost_500_999=11.5,cost_1000_4999=10.5 where sku='KFIT-C450'");
  const added=await write(db,ADMIN,'product',{...product('Creatina 450 g','CREA-QA',19),catalog_sku:'KFIT-C450',price:18.99,cost:11.5});
  const saved=await state();
  assert.equal(saved.products.find(p=>p.id===added.id)?.stock,0);
  assert.equal(saved.products.find(p=>p.id===added.id)?.brand,'KeepFit Fixture');
  assert.equal(saved.products.find(p=>p.id===added.id)?.price,18.99);
  assert.equal(saved.catalog.find(p=>p.sku==='KFIT-C450')?.product_id,added.id);
  await assert.rejects(write(db,ADMIN,'product',{...product('Creatina 450 g','OTRO-SKU'),catalog_sku:'KFIT-C450'}),/ya está registrado/);
});

test('liquidar y archivar conserva abonos sin cobrar dos veces',async ()=>{
  const p=await write(db,ADMIN,'product',product('Liquidación','LIQ'));
  const s=await write(db,ADMIN,'sale',sale(p.id,2,'credit'));
  const d=(await state()).debts.find(debt=>debt.sale_id===s.id)!;
  await assert.rejects(write(db,ADMIN,'archive_debt',{id:d.id}),/deudas pagadas/);
  await write(db,ADMIN,'collect',{id:d.id,amount:13.5,method:'cash'});
  const key=crypto.randomUUID();
  const finalPayment={id:d.id,method:'transfer'};
  assert.deepEqual(await write(db,ADMIN,'settle',finalPayment,key),await write(db,ADMIN,'settle',finalPayment,key));
  await assert.rejects(write(db,ADMIN,'settle',finalPayment),/ya está pagada/);
  await write(db,ADMIN,'archive_debt',{id:d.id});
  const saved=(await state()).debts.find(debt=>debt.id===d.id)!;
  assert.ok(saved.archived_at);
  assert.equal(saved.paid,40);
  assert.equal(openDebt(saved),0);
  assert.deepEqual(saved.payments.map(payment=>payment.amount).sort((a,b)=>a-b),[13.5,26.5]);
});

test('cancelar una separación exige devolver el abono y repone stock una sola vez',async ()=>{
  const p=await write(db,ADMIN,'product',product('Separación','SEP',3));
  const args={party:'Cliente separado',lines:[{product_id:p.id,quantity:2}]};
  const s=await write(db,SELLER,'reserve',args);
  await assert.rejects(write(db,ADMIN,'reserve',args),/Stock insuficiente/);
  const initial=await state();
  assert.equal(initial.sales.find(sale=>sale.id===s.id)?.status,'reserved');
  assert.equal(initial.products.find(product=>product.id===p.id)?.stock,1);
  const d=initial.debts.find(debt=>debt.sale_id===s.id)!;
  await write(db,ADMIN,'collect',{id:d.id,amount:5.25,method:'transfer'});
  await assert.rejects(write(db,ADMIN,'cancel_reservation',{id:s.id,refund_confirmed:false}),/devolución del abono/);
  assert.equal((await state()).products.find(product=>product.id===p.id)?.stock,1);
  const operation=crypto.randomUUID();
  const cancel={id:s.id,method:'transfer',refund_confirmed:true};
  assert.deepEqual(await write(db,ADMIN,'cancel_reservation',cancel,operation),await write(db,ADMIN,'cancel_reservation',cancel,operation));
  await assert.rejects(write(db,ADMIN,'cancel_reservation',cancel),/ya fue cancelada/);
  const saved=await state();
  assert.equal(saved.products.find(product=>product.id===p.id)?.stock,3);
  const canceled=saved.sales.find(sale=>sale.id===s.id)!;
  assert.equal(canceled.status,'reservation_canceled');
  assert.equal(canceled.refund_amount,5.25);
  assert.equal(canceled.refund_method,'transfer');
  assert.equal(saved.movements.filter(m=>m.reference_id===s.id&&m.kind==='release').length,1);
  const closed=saved.debts.find(debt=>debt.id===d.id)!;
  assert.equal(openDebt(closed),0);
  assert.equal(closed.payments[0]?.amount,5.25);
});

test('entregar requiere el saldo liquidado y no vuelve a descontar productos',async ()=>{
  const p=await write(db,ADMIN,'product',product('Entrega','ENT',2));
  const s=await write(db,ADMIN,'reserve',{party:'Entrega acordada',lines:[{product_id:p.id,quantity:1}]});
  const d=(await state()).debts.find(debt=>debt.sale_id===s.id)!;
  try {
    await assert.rejects(write(db,ADMIN,'deliver_reservation',{id:s.id}),/Liquida el saldo/);
    await write(db,ADMIN,'settle',{id:d.id,method:'card'});
    await assert.rejects(write(db,ADMIN,'archive_debt',{id:d.id}),/deudas pagadas/);
    await write(db,ADMIN,'deliver_reservation',{id:s.id});
    const after=await state();
    assert.equal(after.sales.find(sale=>sale.id===s.id)?.status,'confirmed');
    assert.equal(after.products.find(product=>product.id===p.id)?.stock,1);
  } finally {
    const current=await state();
    assert.equal(current.movements.filter(m=>m.reference_id===s.id&&m.quantity<0).length,1);
  }
});
