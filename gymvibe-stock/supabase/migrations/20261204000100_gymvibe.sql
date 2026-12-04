begin;

create table public.roles (id text primary key check (id in ('admin','seller')), label text not null);
insert into public.roles values ('admin','Administrador'), ('seller','Vendedor');
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null, role text not null references public.roles,
  active boolean not null default true, can_collect boolean not null default false
);
create table public.categories (id uuid primary key default gen_random_uuid(), name text unique not null);
create table public.suppliers (id uuid primary key default gen_random_uuid(), name text unique not null);
create table public.supplier_catalog (
  sku text primary key check (sku=upper(trim(sku)) and length(sku) between 1 and 40),
  name text not null, category text not null, supplier text not null default 'KeepFit',
  cost numeric(12,2) not null check (cost >= 0)
);
create table public.customers (id uuid primary key default gen_random_uuid(), name text not null, contact text not null default '', unique(name,contact));
create table public.products (
  id uuid primary key default gen_random_uuid(), name text not null check (length(trim(name)) between 1 and 100),
  sku text unique not null check (sku = upper(trim(sku)) and length(sku) between 1 and 40),
  category_id uuid not null references public.categories, supplier_id uuid references public.suppliers,
  description text not null default '', brand text not null default '', barcode text, image text,
  cost numeric(12,2) not null check (cost >= 0), price numeric(12,2) check (price >= 0),
  stock int not null default 0 check (stock between 0 and 999999),
  minimum int not null default 3 check (minimum between 0 and 999999),
  active boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (active or stock = 0)
);
create unique index products_barcode on public.products(barcode) where barcode is not null;
create table public.promotions (
  id uuid primary key default gen_random_uuid(), name text not null check (length(trim(name)) between 1 and 100),
  description text not null default '', kind text not null check (kind in ('percent','fixed','quantity','combo')),
  amount numeric(12,2) not null check (amount > 0), min_qty int not null default 1 check (min_qty > 0),
  starts_on date not null, ends_on date, image text, active boolean not null default true,
  shipping_cost numeric(12,2) not null default 0 check (shipping_cost>=0),
  check (ends_on is null or ends_on >= starts_on), check (kind not in ('percent','quantity') or amount <= 100)
);
create table public.promotion_items (
  promotion_id uuid references public.promotions on delete cascade, product_id uuid references public.products,
  quantity int not null check (quantity > 0), primary key(promotion_id,product_id)
);
create table public.sales (
  id uuid primary key default gen_random_uuid(), label text not null, customer_id uuid references public.customers,
  promotion_id uuid references public.promotions, subtotal numeric(16,2) not null check (subtotal >= 0),
  discount numeric(16,2) not null check (discount between 0 and subtotal),
  total numeric(16,2) generated always as (subtotal-discount) stored, cost numeric(16,2) not null check (cost >= 0),
  shipping_cost numeric(12,2) not null default 0 check (shipping_cost >= 0 and shipping_cost <= cost),
  method text not null check (method in ('cash','transfer','card','credit','mixed')),
  status text not null default 'confirmed' check (status in ('confirmed','void','returned')),
  note text not null default '', created_at timestamptz not null default now(),
  canceled_at timestamptz, canceled_reason text, actor uuid not null references auth.users
);
create table public.sale_items (
  id uuid primary key default gen_random_uuid(), sale_id uuid not null references public.sales, product_id uuid references public.products,
  name text not null, sku text, category text, quantity int not null check (quantity > 0),
  price numeric(12,2) not null check (price >= 0), cost numeric(12,2) not null check (cost >= 0),
  gift boolean not null default false, check (not gift or price = 0), check (product_id is not null or gift)
);
create table public.payments (
  id uuid primary key default gen_random_uuid(), sale_id uuid not null references public.sales,
  method text not null check (method in ('cash','transfer','card')), amount numeric(16,2) not null check (amount > 0),
  created_at timestamptz not null default now()
);
create table public.debts (
  id uuid primary key default gen_random_uuid(), sale_id uuid unique references public.sales,
  direction text not null check (direction in ('receivable','payable')), party text not null check (length(trim(party)) > 0),
  contact text not null default '', label text not null, due date, note text not null default '',
  amount numeric(16,2) not null check (amount > 0), paid numeric(16,2) not null default 0 check (paid between 0 and amount),
  canceled boolean not null default false, created_at timestamptz not null default now()
);
create table public.debt_payments (
  id uuid primary key default gen_random_uuid(), debt_id uuid not null references public.debts, actor uuid not null references auth.users,
  method text not null check (method in ('cash','transfer','card')), amount numeric(16,2) not null check (amount > 0),
  note text not null default '', created_at timestamptz not null default now()
);
create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(), product_id uuid not null references public.products, product_name text not null,
  kind text not null check (kind in ('initial','in','out','sale','return','adjust','loss','damage','void')),
  quantity int not null, before_stock int not null check (before_stock >= 0), after_stock int not null check (after_stock >= 0),
  actor uuid not null references auth.users, note text not null default '', reference_id uuid,
  unit_cost numeric(12,2), created_at timestamptz not null default now(), check (after_stock - before_stock = quantity)
);
create table public.expenses (
  id uuid primary key default gen_random_uuid(), label text not null, amount numeric(16,2) not null check (amount > 0),
  incurred_on date not null, note text not null default '', actor uuid not null references auth.users, created_at timestamptz not null default now()
);
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(), actor uuid not null references auth.users, action text not null,
  target uuid, details jsonb not null default '{}', created_at timestamptz not null default now()
);
create table public.settings (id boolean primary key default true check (id), store_name text not null default 'GymVibe');
insert into public.settings default values;
create table public.operations (
  id uuid primary key, actor uuid not null references auth.users, action text not null, payload jsonb not null, result jsonb not null
);
create index inventory_movements_product on public.inventory_movements(product_id,created_at desc);
create index inventory_movements_date on public.inventory_movements(created_at desc);
create index sales_date on public.sales(created_at desc);
create index sale_items_sale on public.sale_items(sale_id);
create index sale_items_product on public.sale_items(product_id);
create index payments_sale on public.payments(sale_id);
create index debt_payments_debt on public.debt_payments(debt_id);
create index audit_logs_date on public.audit_logs(created_at desc);

do $$
declare name text;
begin
  foreach name in array array['roles','profiles','categories','suppliers','supplier_catalog','customers','products','sales','sale_items','payments',
    'promotions','promotion_items','debts','debt_payments','inventory_movements','expenses','audit_logs','settings','operations']
  loop
    execute format('alter table public.%I enable row level security', name);
    execute format('revoke all on public.%I from anon, authenticated, public', name);
  end loop;
end $$;

create function public.gv_role() returns text language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid() and active
$$;

create function public.gv_today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'America/Guayaquil')::date
$$;

create function public.gv_move(pid uuid, delta int, movement text, memo text, ref uuid, entry_cost numeric default null)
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
    values(pid,p.name,movement,delta,p.stock,p.stock+delta,auth.uid(),coalesce(memo,''),ref,entry_cost);
end $$;

create function public.gv_product(data jsonb) returns uuid language plpgsql set search_path = '' as $$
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
    perform public.gv_move(rid,new_stock,'initial','Alta de producto',rid,(data->>'cost')::numeric);
  else
    update public.products set name=trim(data->>'name'),sku=upper(trim(data->>'sku')),category_id=cat,supplier_id=supplier,
      cost=(data->>'cost')::numeric,price=(data->>'price')::numeric,minimum=coalesce((data->>'minimum')::int,3),
      description=coalesce(data->>'description',''),brand=coalesce(data->>'brand',''),barcode=nullif(data->>'barcode',''),image=nullif(data->>'image',''),
      updated_at=now() where id=rid;
    if not found then raise exception 'Producto no encontrado.'; end if;
  end if;
  return rid;
end $$;

create function public.gv_sale(data jsonb) returns uuid language plpgsql set search_path = '' as $$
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
      perform public.gv_move(product.id,-qty,'sale',case when gift then 'Regalo de venta' else data->>'note' end,rid);
      unit_cost := product.cost;
      unit_price := case when gift then 0 when public.gv_role()='admin' then coalesce((item->>'price')::numeric,product.price) else product.price end;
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
  shipping := coalesce(case when public.gv_role()='admin' then (data->>'shipping_cost')::numeric end,promo.shipping_cost,0);
  insert into public.sales(id,label,customer_id,promotion_id,subtotal,discount,cost,shipping_cost,method,note,actor)
    values(rid,coalesce(sale_label,promo.name,sale_items->0->>'name'),person,chosen,subtotal,discount,cost_total+shipping,shipping,method,coalesce(data->>'note',''),auth.uid());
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

create function public.gv_write(operation uuid, action text, data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid(); access text := public.gv_role(); rid uuid; debt public.debts%rowtype; sale public.sales%rowtype;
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
  if public.gv_role() is distinct from access then raise exception 'Tu acceso cambió. Vuelve a iniciar sesión.' using errcode='42501'; end if;
  select * into old from public.operations where id=operation;
  if found then
    if old.actor<>who or old.action<>action or old.payload<>data then raise exception 'La operación ya se usó con otros datos.'; end if;
    return old.result;
  end if;
  case action
    when 'product' then rid := public.gv_product(data);
    when 'import' then
      if coalesce(jsonb_array_length(data->'rows'),0) not between 1 and 300 then raise exception 'Carga entre 1 y 300 productos.'; end if;
      for item in select value from jsonb_array_elements(data->'rows') loop
        rid := public.gv_product(item - 'id');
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
      perform public.gv_move(rid,quantity,kind,data->>'note',operation,(data->>'cost')::numeric);
    when 'sale' then rid := public.gv_sale(data);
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
        perform public.gv_move((item->>'product_id')::uuid,(item->>'quantity')::int,kind,data->>'note',rid);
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
        perform public.gv_move(p.id,quantity,'in','Compra fiada: ' || (data->>'party'),rid,(item->>'cost')::numeric);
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

create view public.gv_products with (security_invoker=true) as
  select p.*,c.name category,s.name supplier from public.products p join public.categories c on c.id=p.category_id
  left join public.suppliers s on s.id=p.supplier_id;

create function public.gv_read() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare who uuid := auth.uid(); profile public.profiles%rowtype; admin boolean; can_collect boolean;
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

revoke all on public.gv_products from public, anon, authenticated;
revoke execute on function public.gv_role(), public.gv_today(), public.gv_move(uuid,int,text,text,uuid,numeric),
  public.gv_sale(jsonb), public.gv_product(jsonb), public.gv_write(uuid,text,jsonb), public.gv_read() from public, anon, authenticated;
grant select, insert, update on public.profiles to service_role;
grant execute on function public.gv_read(), public.gv_write(uuid,text,jsonb), public.gv_role() to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
  values('gymvibe-media','gymvibe-media',false,5242880,array['image/png','image/jpeg','image/webp']) on conflict(id) do nothing;
create policy gymvibe_media_read on storage.objects for select to authenticated
  using(bucket_id='gymvibe-media' and public.gv_role() is not null);
create policy gymvibe_media_insert on storage.objects for insert to authenticated
  with check(bucket_id='gymvibe-media' and public.gv_role()='admin' and (storage.foldername(name))[1]=auth.uid()::text);
commit;
