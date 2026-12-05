begin;

-- Identidad compartida para el historial de operaciones sin sesión.
-- La fila de Auth no tiene correo, contraseña ni identidades de inicio de sesión.
insert into auth.users(id) values ('a0092386-8b01-41fe-adaa-f276ae468671');
insert into public.profiles(id,name,role,can_collect)
  values ('a0092386-8b01-41fe-adaa-f276ae468671','Acceso público','admin',true);

alter table public.profiles add constraint gymvibe_public_profile_active
  check (id <> 'a0092386-8b01-41fe-adaa-f276ae468671' or (role = 'admin' and active));

-- El actor se pasa explícitamente a las operaciones que escriben en el historial.
create function public.gv_role_as(actor_id uuid) returns text language sql stable set search_path = '' as $$
  select role from public.profiles where id = actor_id and active
$$;

create function public.gv_move_as(actor_id uuid, pid uuid, delta int, movement text, memo text, ref uuid, entry_cost numeric default null)
returns void language plpgsql set search_path = '' as $$
declare p public.products%rowtype;
begin
  select * into p from public.products where id = pid for update;
  if not found or (not p.active and movement not in ('return','void')) then
    raise exception 'Producto no disponible.' using errcode = 'P0001';
  end if;
  if p.stock::bigint + delta not between 0 and 999999 then
    raise exception 'Stock insuficiente o fuera del límite para %.', p.name using errcode = 'P0001';
  end if;
  update public.products set stock = p.stock + delta, updated_at = now(), active = active or delta > 0 where id = pid;
  insert into public.inventory_movements(product_id,product_name,kind,quantity,before_stock,after_stock,actor,note,reference_id,unit_cost)
    values(pid,p.name,movement,delta,p.stock,p.stock+delta,actor_id,coalesce(memo,''),ref,entry_cost);
end $$;

create function public.gv_product_as(actor_id uuid, data jsonb) returns uuid language plpgsql set search_path = '' as $$
declare rid uuid := (data->>'id')::uuid; cat uuid; supplier uuid; new_stock int := coalesce((data->>'stock')::int,0);
begin
  insert into public.categories(name) values(trim(data->>'category')) on conflict(name) do update set name = excluded.name returning id into cat;
  if nullif(trim(data->>'supplier'),'') is not null then
    insert into public.suppliers(name) values(trim(data->>'supplier')) on conflict(name) do update set name = excluded.name returning id into supplier;
  end if;
  if rid is null then
    insert into public.products(name,sku,category_id,supplier_id,cost,price,minimum,description,brand,barcode,image)
      values(trim(data->>'name'),upper(trim(data->>'sku')),cat,supplier,(data->>'cost')::numeric,(data->>'price')::numeric,
      coalesce((data->>'minimum')::int,3),coalesce(data->>'description',''),coalesce(data->>'brand',''),nullif(data->>'barcode',''),nullif(data->>'image',''))
      returning id into rid;
    perform public.gv_move_as(actor_id, rid,new_stock,'initial','Alta de producto',rid,(data->>'cost')::numeric);
  else
    update public.products set name=trim(data->>'name'),sku=upper(trim(data->>'sku')),category_id=cat,supplier_id=supplier,
      cost=(data->>'cost')::numeric,price=(data->>'price')::numeric,minimum=coalesce((data->>'minimum')::int,3),
      description=coalesce(data->>'description',''),brand=coalesce(data->>'brand',''),barcode=nullif(data->>'barcode',''),image=nullif(data->>'image',''),
      updated_at=now() where id=rid;
    if not found then raise exception 'Producto no encontrado.'; end if;
  end if;
  return rid;
end $$;

create function public.gv_sale_as(actor_id uuid, data jsonb) returns uuid language plpgsql set search_path = '' as $$
declare
  rid uuid := gen_random_uuid(); person uuid; promo public.promotions%rowtype; product public.products%rowtype;
  chosen uuid := (data->>'promotion')::uuid; item jsonb; parts jsonb := coalesce(data->'payments','[]');
  sale_items jsonb := '[]'; qty int; unit_price numeric(12,2); unit_cost numeric(12,2); gift boolean;
  subtotal numeric(16,2) := 0; cost_total numeric(16,2) := 0; applicable numeric(16,2) := 0; counted bigint := 0;
  discount numeric(16,2) := coalesce((data->>'discount')::numeric,0); paid numeric(16,2) := 0; total numeric(16,2);
  party text := coalesce(trim(data->>'party'),''); customer_contact text := coalesce(trim(data->>'contact'),''); method text := data->>'method';
  eligible int := 0; times int; combo_price numeric(16,2); shipping numeric(12,2); sale_label text := nullif(trim(data->>'label'),'');
begin
  if coalesce(jsonb_array_length(data->'lines'),0) not between 1 and 100 then raise exception 'Selecciona al menos un producto.'; end if;
  if chosen is not null then
    select * into promo from public.promotions where id=chosen and active and starts_on <= public.gv_today()
      and (ends_on is null or ends_on >= public.gv_today());
    if not found then raise exception 'La promoción no está vigente.'; end if;
    select count(*) into eligible from public.promotion_items where promotion_id=chosen;
  end if;
  for item in select value from jsonb_array_elements(data->'lines') loop
    qty := (item->>'quantity')::int;
    if qty is null or qty not between 1 and 999999 then raise exception 'Cantidad inválida.'; end if;
    gift := coalesce((item->>'gift')::boolean,false);
    select * into product from public.products where id=(item->>'product_id')::uuid and active;
    if product.id is null then
      if not gift or item->>'product_id' is not null or nullif(trim(item->>'name'),'') is null or item->>'cost' is null
        then raise exception 'Selecciona un producto disponible.'; end if;
      unit_cost := (item->>'cost')::numeric;
      unit_price := 0;
    else
      perform public.gv_move_as(actor_id, product.id,-qty,'sale',case when gift then 'Regalo de venta' else data->>'note' end,rid);
      unit_cost := product.cost;
      unit_price := case when gift then 0 when public.gv_role_as(actor_id)='admin' then coalesce((item->>'price')::numeric,product.price) else product.price end;
      if unit_price is null then raise exception 'Define el precio de venta de %.', product.name; end if;
      if not gift and (eligible=0 or exists(select 1 from public.promotion_items where promotion_id=chosen and product_id=product.id)) then
        applicable := applicable + unit_price * qty;
        counted := counted + qty;
      end if;
    end if;
    if unit_cost < 0 or unit_price < 0 then raise exception 'Importe inválido.'; end if;
    subtotal := subtotal + unit_price * qty;
    cost_total := cost_total + unit_cost * qty;
    sale_items := sale_items || jsonb_build_array(jsonb_build_object('product_id',product.id,'name',coalesce(product.name,item->>'name'),
      'sku',product.sku,'category',(select name from public.categories where id=product.category_id),'qty',qty,'price',unit_price,'cost',unit_cost,'gift',gift));
  end loop;
  if not exists(select 1 from jsonb_array_elements(sale_items) t where not (t->>'gift')::boolean) then raise exception 'La venta requiere un producto sin marcar como regalo.'; end if;
  if chosen is not null then
    if promo.kind='combo' then
      select min(coalesce(cart.qty,0)/pi.quantity), coalesce(sum(coalesce(cart.amount,0) / nullif(cart.qty,0) * pi.quantity),0)
      into times,combo_price
      from public.promotion_items pi left join (
        select (t->>'product_id')::uuid pid,sum((t->>'qty')::int) qty,sum((t->>'qty')::numeric*(t->>'price')::numeric) amount
        from jsonb_array_elements(sale_items) t where not (t->>'gift')::boolean group by 1
      ) cart on cart.pid=pi.product_id where pi.promotion_id=chosen;
      if coalesce(times,0) < 1 then raise exception 'El carrito no completa los productos del combo.'; end if;
      discount := discount + greatest(0,round(times*(combo_price-promo.amount),2));
    else
      if counted < (case when promo.kind='quantity' then promo.min_qty else 1 end) or applicable <= 0 then raise exception 'El carrito no cumple los requisitos de la promoción.'; end if;
      discount := discount + case when promo.kind='fixed' then least(applicable,promo.amount) else round(applicable*promo.amount/100,2) end;
    end if;
  end if;
  if (discount < 0 or discount > subtotal) then raise exception 'Los descuentos exceden el subtotal.'; end if;
  total := subtotal-discount;
  if method in ('cash','card','transfer') then
    parts := case when total>0 then jsonb_build_array(jsonb_build_object('method',method,'amount',total)) else '[]'::jsonb end;
  elsif method = 'credit' then
    parts := '[]';
    if total <= 0 then raise exception 'Una venta fiada requiere un total mayor a cero.'; end if;
  elsif method <> 'mixed' or method is null then
    raise exception 'Selecciona una forma de pago.';
  elsif jsonb_array_length(parts) < 1 then
    raise exception 'Agrega al menos un pago para la venta mixta.';
  end if;
  select coalesce(sum((t->>'amount')::numeric(16,2)),0) into paid from jsonb_array_elements(parts) t;
  if paid > total or (method='mixed' and paid=total and (select count(distinct t->>'method') from jsonb_array_elements(parts) t) < 2)
    then raise exception 'Los pagos mixtos requieren dos métodos o un saldo fiado. Revisa los importes.'; end if;
  if paid<total and party='' then raise exception 'Ingresa el cliente para el saldo fiado.'; end if;
  if party <> '' then
    insert into public.customers(name,contact) values(party,customer_contact) on conflict(name,contact) do update set name=excluded.name returning id into person;
  end if;
  shipping := coalesce(case when public.gv_role_as(actor_id)='admin' then (data->>'shipping_cost')::numeric end,promo.shipping_cost,0);
  insert into public.sales(id,label,customer_id,promotion_id,subtotal,discount,cost,shipping_cost,method,note,actor)
    values(rid,coalesce(sale_label,promo.name,sale_items->0->>'name'),person,chosen,subtotal,discount,cost_total+shipping,shipping,method,coalesce(data->>'note',''),actor_id);
  insert into public.sale_items(sale_id,product_id,name,sku,category,quantity,price,cost,gift)
    select rid,(t->>'product_id')::uuid,t->>'name',t->>'sku',t->>'category',(t->>'qty')::int,(t->>'price')::numeric,(t->>'cost')::numeric,(t->>'gift')::boolean
    from jsonb_array_elements(sale_items) t;
  insert into public.payments(sale_id,method,amount)
    select rid,t->>'method',(t->>'amount')::numeric from jsonb_array_elements(parts) t;
  if paid<total then
    insert into public.debts(sale_id,direction,party,contact,label,due,note,amount)
      values(rid,'receivable',party,customer_contact,coalesce(sale_label,promo.name,sale_items->0->>'name'),(data->>'due')::date,coalesce(data->>'note',''),total-paid);
  end if;
  return rid;
end $$;

create function public.gv_write_base_as(actor_id uuid, operation uuid, action text, data jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  who uuid := actor_id; access text := public.gv_role_as(actor_id); rid uuid; debt public.debts%rowtype; sale public.sales%rowtype;
  p public.products%rowtype; old public.operations%rowtype; item jsonb; amt numeric(16,2); quantity int; kind text;
  result jsonb; output_ids jsonb := '[]'; require_name text;
begin
  if access is null or operation is null or data is null or action is null then raise exception 'Acceso denegado.' using errcode='42501'; end if;
  if access <> 'admin' and action not in ('sale','profile') and not (action='collect' and
    (select can_collect from public.profiles where id=who)) then raise exception 'Acceso denegado.' using errcode='42501'; end if;
  if access <> 'admin' and action='sale' and (coalesce((data->>'discount')::numeric,0) <> 0 or exists (
    select 1 from jsonb_array_elements(data->'lines') t where coalesce((t->>'gift')::boolean,false)
  )) then raise exception 'El vendedor puede aplicar promociones vigentes. Los descuentos manuales y regalos requieren un administrador.' using errcode='42501'; end if;
  -- Una cola de escrituras ordena los ajustes, las ventas y las devoluciones en esta tienda.
  perform pg_advisory_xact_lock(765204013);
  if public.gv_role_as(actor_id) is distinct from access then raise exception 'Tu acceso cambió. Vuelve a iniciar sesión.' using errcode='42501'; end if;
  select * into old from public.operations where id=operation;
  if found then
    if old.actor<>who or old.action<>action or old.payload<>data then raise exception 'La operación ya se usó con otros datos.'; end if;
    return old.result;
  end if;
  case action
    when 'product' then rid := public.gv_product_as(actor_id, data);
    when 'import' then
      if coalesce(jsonb_array_length(data->'rows'),0) not between 1 and 300 then raise exception 'Carga entre 1 y 300 productos.'; end if;
      for item in select value from jsonb_array_elements(data->'rows') loop
        rid := public.gv_product_as(actor_id, item - 'id');
        output_ids := output_ids || to_jsonb(rid);
      end loop;
    when 'catalog' then
      if coalesce(jsonb_array_length(data->'rows'),0) not between 1 and 300 then raise exception 'Carga entre 1 y 300 fichas.'; end if;
      insert into public.supplier_catalog(sku,name,category,supplier,cost)
        select upper(trim(t->>'sku')),trim(t->>'name'),trim(t->>'category'),coalesce(nullif(trim(t->>'supplier'),''),'KeepFit'),(t->>'cost')::numeric
        from jsonb_array_elements(data->'rows') t
        on conflict(sku) do update set name=excluded.name,category=excluded.category,supplier=excluded.supplier,cost=excluded.cost;
    when 'archive' then
      rid := (data->>'id')::uuid;
      update public.products set active=not (data->>'archived')::boolean,updated_at=now() where id=rid and (not (data->>'archived')::boolean or stock=0);
      if not found then raise exception 'El producto debe existir y tener stock cero para archivarlo.'; end if;
    when 'movement' then
      rid := (data->>'id')::uuid; kind := data->>'kind'; quantity := (data->>'quantity')::int;
      if kind not in ('in','out','adjust','loss','damage','return') or quantity=0 or (kind in ('in','return') and quantity<0)
        or (kind in ('out','loss','damage') and quantity>0) then raise exception 'Movimiento inválido.'; end if;
      perform public.gv_move_as(actor_id, rid,quantity,kind,data->>'note',operation,(data->>'cost')::numeric);
    when 'sale' then rid := public.gv_sale_as(actor_id, data);
    when 'reverse' then
      rid := (data->>'id')::uuid; kind := data->>'kind';
      select * into sale from public.sales where id=rid for update;
      if not found or sale.status<>'confirmed' or kind not in ('return','void') or nullif(trim(data->>'note'),'') is null then
        raise exception 'La venta ya fue revertida o falta el motivo.';
      end if;
      select * into debt from public.debts where sale_id=rid;
      amt := coalesce((select sum(amount) from public.payments where sale_id=rid),0)+coalesce(debt.paid,0);
      if amt>0 and not coalesce((data->>'refund_confirmed')::boolean,false) then
        raise exception 'Confirma que devolviste al cliente el dinero recibido.';
      end if;
      for item in select to_jsonb(s) from public.sale_items s where sale_id=rid and product_id is not null loop
        perform public.gv_move_as(actor_id, (item->>'product_id')::uuid,(item->>'quantity')::int,kind,data->>'note',rid);
      end loop;
      update public.sales set status=case kind when 'return' then 'returned' else 'void' end,
        canceled_at=now(), canceled_reason=data->>'note' where id=rid;
      update public.debts set canceled=true where sale_id=rid;
    when 'promotion' then
      rid := coalesce((data->>'id')::uuid,gen_random_uuid()); kind := data->>'kind';
      if kind='combo' and coalesce(jsonb_array_length(data->'items'),0)<1 then raise exception 'Selecciona los productos del combo.'; end if;
      insert into public.promotions(id,name,description,kind,amount,min_qty,starts_on,ends_on,active,image,shipping_cost)
        values(rid,trim(data->>'name'),coalesce(data->>'description',''),kind,(data->>'amount')::numeric,
        coalesce((data->>'min_qty')::int,1),(data->>'starts_on')::date,(data->>'ends_on')::date,coalesce((data->>'active')::boolean,true),nullif(data->>'image',''),coalesce((data->>'shipping_cost')::numeric,0))
        on conflict(id) do update set name=excluded.name,description=excluded.description,kind=excluded.kind,amount=excluded.amount,
        min_qty=excluded.min_qty,starts_on=excluded.starts_on,ends_on=excluded.ends_on,active=excluded.active,image=excluded.image,shipping_cost=excluded.shipping_cost;
      delete from public.promotion_items where promotion_id=rid;
      insert into public.promotion_items(promotion_id,product_id,quantity)
        select rid,(t->>'product_id')::uuid,(t->>'quantity')::int from jsonb_array_elements(data->'items') t;
    when 'debt' then
      insert into public.debts(direction,party,contact,label,due,note,amount)
        values(data->>'direction',trim(data->>'party'),coalesce(data->>'contact',''),trim(data->>'label'),
        (data->>'due')::date,coalesce(data->>'note',''),(data->>'amount')::numeric) returning id into rid;
    when 'purchase' then
      if coalesce(jsonb_array_length(data->'lines'),0) not between 1 and 100 then raise exception 'Agrega los productos comprados.'; end if;
      amt := 0; rid := gen_random_uuid();
      for item in select value from jsonb_array_elements(data->'lines') loop
        quantity := (item->>'quantity')::int;
        if quantity is null or quantity<=0 or not ((item->>'cost')::numeric > 0) then raise exception 'Revisa cantidades y costos.'; end if;
        select * into p from public.products where id=(item->>'product_id')::uuid;
        if not found then raise exception 'Producto no encontrado.'; end if;
        perform public.gv_move_as(actor_id, p.id,quantity,'in','Compra fiada: ' || (data->>'party'),rid,(item->>'cost')::numeric);
        update public.products set cost=round((p.stock*p.cost+quantity*(item->>'cost')::numeric)/(p.stock+quantity),2) where id=p.id;
        amt := amt + quantity*(item->>'cost')::numeric;
      end loop;
      insert into public.debts(id,direction,party,contact,label,due,note,amount)
        values(rid,'payable',trim(data->>'party'),coalesce(data->>'contact',''),coalesce(nullif(trim(data->>'label'),''),'Compra fiada'),
        (data->>'due')::date,coalesce(data->>'note',''),amt);
    when 'collect' then
      select * into debt from public.debts where id=(data->>'id')::uuid for update;
      amt := (data->>'amount')::numeric(16,2);
      if not found or debt.canceled or amt<=0 or amt>debt.amount-debt.paid then raise exception 'El abono debe ser mayor a cero y no puede superar el saldo.'; end if;
      if access <> 'admin' and (debt.direction<>'receivable' or not (select can_collect from public.profiles where id=who)) then
        raise exception 'Acceso denegado.' using errcode='42501';
      end if;
      insert into public.debt_payments(debt_id,actor,method,amount,note) values(debt.id,who,data->>'method',amt,coalesce(data->>'note','')) returning id into rid;
      update public.debts set paid=paid+amt where id=debt.id;
    when 'expense' then
      insert into public.expenses(label,amount,incurred_on,note,actor)
      values(trim(data->>'label'),(data->>'amount')::numeric,(data->>'incurred_on')::date,coalesce(data->>'note',''),who) returning id into rid;
    when 'profile' then
      rid := who; require_name := nullif(trim(data->>'name'),'');
      if require_name is null or length(require_name)>100 then raise exception 'Ingresa un nombre válido.'; end if;
      update public.profiles set name=require_name where id=who;
    when 'user' then
      rid := (data->>'id')::uuid;
      if rid=who and (data->>'role'<>'admin' or not (data->>'active')::boolean) then raise exception 'No puedes quitar tus propios permisos de administrador.'; end if;
      insert into public.profiles(id,name,role,active,can_collect)
        values(rid,trim(data->>'name'),data->>'role',(data->>'active')::boolean,(data->>'can_collect')::boolean)
        on conflict(id) do update set name=excluded.name,role=excluded.role,active=excluded.active,can_collect=excluded.can_collect;
    when 'settings' then
      update public.settings set store_name=trim(data->>'store_name') where id;
    else raise exception 'Operación desconocida.';
  end case;
  result := jsonb_build_object('id',rid,'ids',output_ids);
  insert into public.operations values(operation,who,action,data,result);
  insert into public.audit_logs(actor,action,target,details) values(who,action,rid,jsonb_build_object('operation',operation));
  return result;
end $$;

create function public.gv_write_as(actor_id uuid, operation uuid, action text, data jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  who uuid := actor_id; access text := public.gv_role_as(actor_id);
  previous public.operations%rowtype; item public.supplier_catalog%rowtype;
  debt public.debts%rowtype; sale public.sales%rowtype; line public.sale_items%rowtype;
  rid uuid; amount numeric(16,2); payment_method text := data->>'method'; result jsonb;
begin
  if action not in ('settle','archive_debt','reserve','deliver_reservation','cancel_reservation')
    and not (action = 'product' and data->>'catalog_sku' is not null) then
    return public.gv_write_base_as(actor_id, operation,action,data);
  end if;
  if access is null or operation is null or data is null or action is null then
    raise exception 'Acceso denegado.' using errcode='42501';
  end if;
  if access <> 'admin' and action not in ('reserve','deliver_reservation','settle') then
    raise exception 'Acceso denegado.' using errcode='42501';
  end if;

  perform pg_advisory_xact_lock(765204013);
  if public.gv_role_as(actor_id) is distinct from access then raise exception 'Tu acceso cambió. Vuelve a iniciar sesión.' using errcode='42501'; end if;
  select * into previous from public.operations where id=operation;
  if found then
    if previous.actor<>who or previous.action<>action or previous.payload<>data then
      raise exception 'La operación ya se usó con otros datos.';
    end if;
    return previous.result;
  end if;

  case action
    when 'product' then
      select * into item from public.supplier_catalog where sku=data->>'catalog_sku' for update;
      if not found then raise exception 'La ficha del catálogo no existe.'; end if;
      if data->>'id' is not null then raise exception 'El catálogo se usa para agregar fichas nuevas.'; end if;
      if item.product_id is not null or exists (
        select 1 from public.products p where p.sku=item.sku or
        public.gv_product_name_key(p.name)=public.gv_product_name_key(item.name)
      ) then raise exception 'Este producto ya está registrado. Usa Editar en el inventario.'; end if;
      rid := public.gv_product_as(actor_id, data || jsonb_build_object('stock',0,'name',item.name,'brand',coalesce(item.brand,data->>'brand','')));
      update public.supplier_catalog set product_id=rid where sku=item.sku;
    when 'settle' then
      select * into debt from public.debts where id=(data->>'id')::uuid for update;
      if not found or debt.canceled or debt.archived_at is not null or debt.paid=debt.amount then
        raise exception 'La deuda ya está pagada, archivada o cancelada.';
      end if;
      if access <> 'admin' and (debt.direction<>'receivable' or not (select can_collect from public.profiles where id=who)) then
        raise exception 'Acceso denegado.' using errcode='42501';
      end if;
      insert into public.debt_payments(debt_id,actor,method,amount,note)
      values(debt.id,who,payment_method,debt.amount-debt.paid,coalesce(data->>'note','Saldo liquidado')) returning id into rid;
      update public.debts d set paid=d.amount where d.id=debt.id;
    when 'archive_debt' then
      rid := (data->>'id')::uuid;
      update public.debts set archived_at=coalesce(archived_at,now())
      where id=rid and not canceled and paid=debts.amount
        and not exists (select 1 from public.sales s where s.id=debts.sale_id and s.status='reserved');
      if not found then raise exception 'Solo se pueden archivar deudas pagadas.'; end if;
    when 'reserve' then
      rid := public.gv_sale_as(actor_id, jsonb_build_object(
        'method','credit','party',data->>'party','contact',data->>'contact','due',data->>'due',
        'label',data->>'label','note',data->>'note',
        'lines',(select jsonb_agg(jsonb_build_object('product_id',i->>'product_id','quantity',i->>'quantity'))
          from jsonb_array_elements(data->'lines') i)
      ));
      update public.sales set status='reserved',reserved_at=created_at where id=rid;
      update public.inventory_movements set kind='reserve' where reference_id=rid and kind='sale';
    when 'deliver_reservation', 'cancel_reservation' then
      rid := (data->>'id')::uuid;
      select * into sale from public.sales where id=rid and status='reserved' for update;
      if not found then raise exception 'La separación ya fue cancelada o entregada.'; end if;
      if access <> 'admin' and sale.actor<>who then raise exception 'Acceso denegado.' using errcode='42501'; end if;
      select * into debt from public.debts where sale_id=rid and not canceled for update;
      if not found then raise exception 'No se encontró el saldo de la separación.'; end if;
      if action='deliver_reservation' then
        if debt.paid<>debt.amount then raise exception 'Liquida el saldo antes de confirmar la entrega.'; end if;
        update public.sales set status='confirmed',created_at=now() where id=rid;
      else
        amount := debt.paid;
        if amount>0 and (
          not coalesce((data->>'refund_confirmed')::boolean,false)
          or payment_method is null or payment_method not in ('cash','transfer','card')
        ) then raise exception 'Registra la devolución del abono antes de cancelar.'; end if;

        for line in select * from public.sale_items where sale_id=rid loop
          -- Una separación puede dejar stock cero y el producto puede estar archivado.
          update public.products set active=true where id=line.product_id and not active;
          perform public.gv_move_as(actor_id, line.product_id,line.quantity,'release','Separación cancelada',rid);
        end loop;
        update public.sales set status='reservation_canceled',canceled_at=now(),
          canceled_reason=coalesce(nullif(trim(data->>'note'),''),'Separación cancelada'),
          refund_amount=nullif(amount,0),refund_method=case when amount>0 then payment_method end
        where id=rid;
        update public.debts set canceled=true where id=debt.id;
      end if;
    else raise exception 'Operación desconocida.';
  end case;

  result := jsonb_build_object('id',rid,'ids','[]'::jsonb);
  insert into public.operations values(operation,who,action,data,result);
  insert into public.audit_logs(actor,action,target,details)
  values(who,action,rid,jsonb_build_object('operation',operation));
  return result;
end $$;

create function public.gv_read_as(actor_id uuid) returns jsonb language plpgsql stable set search_path = '' as $$
declare who uuid := actor_id; profile public.profiles%rowtype; admin boolean; can_collect boolean;
begin
  select * into profile from public.profiles p where p.id=who and p.active;
  if not found then raise exception 'Tu cuenta no tiene acceso a la tienda.' using errcode='42501'; end if;
  admin := profile.role='admin'; can_collect := admin or profile.can_collect;
  return jsonb_build_object(
    'profile',to_jsonb(profile),
    'settings',(select to_jsonb(s) from public.settings s),
    'products',coalesce((select jsonb_agg(case when admin then to_jsonb(p) else to_jsonb(p)-array['cost','supplier','supplier_id'] end order by p.name)
      from public.gv_products p where admin or p.active),'[]'),
    'catalog',coalesce((select jsonb_agg(c order by c.name) from public.supplier_catalog c where admin),'[]'),
    'promotions',coalesce((select jsonb_agg((case when admin then to_jsonb(p) else to_jsonb(p)-'shipping_cost' end) || jsonb_build_object('items',coalesce(
      (select jsonb_agg(i) from public.promotion_items i where i.promotion_id=p.id),'[]')) order by p.starts_on desc)
      from public.promotions p where admin or (p.active and p.starts_on<=public.gv_today() and (p.ends_on is null or p.ends_on>=public.gv_today()))),'[]'),
    'sales',coalesce((select jsonb_agg((case when admin then to_jsonb(s) else to_jsonb(s)-array['cost','shipping_cost'] end) ||
      jsonb_build_object('party',c.name,'contact',c.contact,'debt_id',d.id,'balance',case when d.canceled then 0 else coalesce(d.amount-d.paid,0) end,
        'payments',coalesce((select jsonb_agg(p order by p.created_at) from public.payments p where p.sale_id=s.id),'[]'),
        'items',coalesce((select jsonb_agg(case when admin then to_jsonb(i) else to_jsonb(i)-'cost' end) from public.sale_items i where i.sale_id=s.id),'[]'))
      order by s.created_at desc) from public.sales s left join public.customers c on c.id=s.customer_id left join public.debts d on d.sale_id=s.id
      where admin or s.actor=who),'[]'),
    'debts',coalesce((select jsonb_agg(to_jsonb(d) || jsonb_build_object('payments',coalesce((
      select jsonb_agg(dp order by dp.created_at desc) from public.debt_payments dp where dp.debt_id=d.id),'[]')) order by d.created_at desc)
      from public.debts d where admin or (can_collect and d.direction='receivable')),'[]'),
    'expenses',coalesce((select jsonb_agg(e order by e.incurred_on desc) from public.expenses e where admin),'[]'),
    'movements',coalesce((select jsonb_agg(to_jsonb(m) || jsonb_build_object('responsible',p.name) order by m.created_at desc)
      from public.inventory_movements m left join public.profiles p on p.id=m.actor where admin),'[]'),
    'users',coalesce((select jsonb_agg(to_jsonb(p)||jsonb_build_object('email',u.email) order by p.name)
      from public.profiles p join auth.users u on u.id=p.id where admin),'[]'),
    'audit',coalesce((select jsonb_agg(m order by m.created_at desc) from (
      select a.*,p.name responsible from public.audit_logs a left join public.profiles p on p.id=a.actor
      where admin order by a.created_at desc limit 100) m),'[]')
  );
end $$;

-- Las funciones con un actor explícito solo se usan dentro de los puntos de entrada.
revoke execute on function public.gv_role_as(uuid), public.gv_move_as(uuid,uuid,int,text,text,uuid,numeric),
  public.gv_product_as(uuid,jsonb), public.gv_sale_as(uuid,jsonb), public.gv_write_base_as(uuid,uuid,text,jsonb),
  public.gv_write_as(uuid,uuid,text,jsonb), public.gv_read_as(uuid) from public, anon, authenticated;

create or replace function public.gv_role() returns text
language sql stable security definer set search_path = '' as $$
  select public.gv_role_as(auth.uid())
$$;

create or replace function public.gv_read() returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.gv_read_as(auth.uid())
$$;

create or replace function public.gv_write(operation uuid, action text, data jsonb) returns jsonb
language sql security definer set search_path = '' as $$
  select public.gv_write_as(auth.uid(), operation, action, data)
$$;

create function public.gv_public_read() returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.gv_read_as('a0092386-8b01-41fe-adaa-f276ae468671')
$$;

create function public.gv_public_write(operation uuid, action text, data jsonb) returns jsonb
language sql security definer set search_path = '' as $$
  select public.gv_write_as('a0092386-8b01-41fe-adaa-f276ae468671', operation, action, data)
$$;

revoke all on function public.gv_public_read(), public.gv_public_write(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.gv_public_read(), public.gv_public_write(uuid,text,jsonb) to anon;

drop function public.gv_write_base(uuid,text,jsonb), public.gv_product(jsonb), public.gv_sale(jsonb),
  public.gv_move(uuid,int,text,text,uuid,numeric);

create policy gymvibe_media_read_public on storage.objects for select to anon
  using (bucket_id = 'gymvibe-media');
create policy gymvibe_media_insert_public on storage.objects for insert to anon
  with check (bucket_id = 'gymvibe-media' and
    name ~ '^a0092386-8b01-41fe-adaa-f276ae468671/[0-9a-f-]{36}\.(png|jpg|webp)$');

commit;
