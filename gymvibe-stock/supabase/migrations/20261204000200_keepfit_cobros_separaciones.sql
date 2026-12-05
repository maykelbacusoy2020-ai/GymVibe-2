begin;

alter table public.supplier_catalog
  add column brand text,
  add column retail_price numeric(12,2) check (retail_price >= 0),
  add column cost_200_499 numeric(12,2) check (cost_200_499 >= 0),
  add column cost_500_999 numeric(12,2) check (cost_500_999 >= 0),
  add column cost_1000_4999 numeric(12,2) check (cost_1000_4999 >= 0),
  add column product_id uuid unique references public.products;

alter table public.debts
  add column archived_at timestamptz,
  add constraint debts_archive_only_paid check (archived_at is null or paid = amount);

alter table public.sales
  drop constraint sales_status_check,
  add constraint sales_status_check check (status in ('confirmed','void','returned','reserved','reservation_canceled')),
  add column reserved_at timestamptz,
  add column refund_method text check (refund_method in ('cash','transfer','card')),
  add column refund_amount numeric(16,2) check (refund_amount > 0),
  add constraint reservation_refund check (
    (refund_amount is null and refund_method is null) or
    (status = 'reservation_canceled' and refund_amount is not null and refund_method is not null)
  );

alter table public.inventory_movements
  drop constraint inventory_movements_kind_check,
  add constraint inventory_movements_kind_check check (
    kind in ('initial','in','out','sale','return','adjust','loss','damage','void','reserve','release')
  );

create function public.gv_product_name_key(name text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(
    translate(lower(name),'áéíóúüñ','aeiouun'),
    '[^a-z0-9]+','','g'
  )
$$;
revoke execute on function public.gv_product_name_key(text) from public, anon, authenticated;

alter function public.gv_write(uuid,text,jsonb) rename to gv_write_base;
revoke execute on function public.gv_write_base(uuid,text,jsonb) from public, anon, authenticated;

create function public.gv_write(operation uuid, action text, data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid(); access text := public.gv_role();
  previous public.operations%rowtype; item public.supplier_catalog%rowtype;
  debt public.debts%rowtype; sale public.sales%rowtype; line public.sale_items%rowtype;
  rid uuid; amount numeric(16,2); payment_method text := data->>'method'; result jsonb;
begin
  if action not in ('settle','archive_debt','reserve','deliver_reservation','cancel_reservation')
    and not (action = 'product' and data->>'catalog_sku' is not null) then
    return public.gv_write_base(operation,action,data);
  end if;
  if access is null or operation is null or data is null or action is null then
    raise exception 'Acceso denegado.' using errcode='42501';
  end if;
  if access <> 'admin' and action not in ('reserve','deliver_reservation','settle') then
    raise exception 'Acceso denegado.' using errcode='42501';
  end if;

  perform pg_advisory_xact_lock(765204013);
  if public.gv_role() is distinct from access then raise exception 'Tu acceso cambió. Vuelve a iniciar sesión.' using errcode='42501'; end if;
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
      rid := public.gv_product(data || jsonb_build_object('stock',0,'name',item.name,'brand',coalesce(item.brand,data->>'brand','')));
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
      rid := public.gv_sale(jsonb_build_object(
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
          perform public.gv_move(line.product_id,line.quantity,'release','Separación cancelada',rid);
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

revoke execute on function public.gv_write(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.gv_write(uuid,text,jsonb) to authenticated;

commit;
