import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Plus, X } from 'lucide-react';
import { useFieldArray, useForm, type FieldPath } from 'react-hook-form';
import { z } from 'zod';
import { schemas } from '../../backend/src/validation';
import { dateKey, methods, money, moves, promoKinds, promoState, productNameKey, profitAtPrices, searchText, sum, uploadImage, openDebt, type CatalogItem, type Snapshot, type Product, type Debt, type Promotion, type Sale, type Profile } from './data';
import { Button } from './ui';

export type Modal = { type: 'product' | 'movement' | 'sale' | 'purchase' | 'debt' | 'collect' | 'promotion' | 'reverse' | 'archive' | 'expense' | 'profile' | 'user' | 'settings' | 'import' | 'catalog' | 'settle' | 'archive_debt' | 'reserve' | 'deliver_reservation' | 'cancel_reservation'; product?: Product; debt?: Debt; promotion?: Promotion; sale?: Sale; user?: Profile; remove?: boolean; returnSale?: boolean; specialCombo?: boolean };
type Entry = { product_id?: string; quantity?: number; gift?: boolean; loose?: boolean; price?: number | string; name?: string; cost?: number | string };
type PayEntry = { method?: string; amount?: number };
type Fields = { lines: Entry[]; payments: PayEntry[] };
const paymentOptions = Object.entries(methods);
const paidOptions = paymentOptions.slice(0, 3);
const priceTiers = [
  ['cost_200_499','USD 200–499'], ['cost_500_999','USD 500–999'], ['cost_1000_4999','USD 1.000–4.999'],
] as const;
const titles = { product: 'Agregar producto', movement: 'Ajustar stock', sale: 'Registrar venta', purchase: 'Registrar compra fiada', debt: 'Registrar deuda',
  collect: 'Registrar abono', promotion: 'Crear promoción', reverse: 'Anular venta', archive: 'Archivar producto', expense: 'Registrar gasto', profile: 'Editar perfil',
  user: 'Administrar usuario', settings: 'Configuración de la tienda', import: 'Importar inventario', catalog: 'Importar catálogo de proveedores',
  settle: 'Marcar como pagado', archive_debt: 'Eliminar deuda de la lista', reserve: 'Separar productos',
  deliver_reservation: 'Confirmar entrega', cancel_reservation: 'Cancelar separación' };
const endpoint = { product: 'products', movement: 'movements', sale: 'sales', purchase: 'purchases', debt: 'debts', collect: 'debts/payments',
  promotion: 'promotions', reverse: 'sales/reversals', archive: 'products/archive', expense: 'expenses', profile: 'profile', user: 'users', settings: 'settings', import: 'products/import', catalog: 'products/catalog', settle: 'debts/settle', archive_debt: 'debts/archive',
  reserve: 'reservations', deliver_reservation: 'reservations/deliver', cancel_reservation: 'reservations/cancel' };

function parseCsv(raw: string): string[][] {
  const value = raw.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (char === '"') {
      if (quoted && value[index + 1] === '"') { cell += '"'; index += 1; }
      else quoted = !quoted;
    } else if (!quoted && (char === ',' || char === '\n' || char === '\r')) {
      row.push(cell); cell = '';
      if (char !== ',') {
        if (char === '\r' && value[index + 1] === '\n') index += 1;
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else cell += char;
  }
  if (quoted) throw new Error('El CSV contiene comillas sin cerrar.');
  if (row.length || cell) rows.push([...row, cell]);
  return rows;
}

function importRows(data: string, name: string, catalog: boolean): unknown {
  if (name.toLowerCase().endsWith('.json')) return JSON.parse(data);
  const [headers, ...rows] = parseCsv(data);
  if (!headers) throw new Error('El CSV está vacío.');
  const aliases: Record<string, string> = { producto: 'name', nombre: 'name', name: 'name', codigo: 'sku', sku: 'sku', categoria: 'category', category: 'category',
    'costo usd': 'cost', costo: 'cost', cost: 'cost', 'precio usd': 'price', precio: 'price', price: 'price', stock: 'stock', minimo: 'minimum', minimum: 'minimum',
    proveedor: 'supplier', supplier: 'supplier', marca: 'brand', brand: 'brand', descripcion: 'description', description: 'description', barcode: 'barcode' };
  const names = headers.map(header => aliases[header.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')]);
  const required = catalog ? ['name','sku','category','cost'] : ['name','sku','category','cost','price','stock','minimum'];
  if (!required.every(key => names.includes(key))) throw new Error(catalog ? 'Incluye Producto, Código, Categoría y Costo USD.' : 'Incluye las columnas Producto, Código, Categoría, Costo USD, Precio USD, Stock y Mínimo.');
  return rows.map(row => Object.fromEntries(names.flatMap((key, index) => {
    if (!key) return [];
    const value = row[index]?.trim() ?? '';
    return [[key, key === 'price' && value === '' ? null : ['price', 'cost', 'stock', 'minimum'].includes(key) && value !== '' ? Number(value) : value]];
  })));
}

export function OperationForm({ modal, data, save, close }: { modal: Modal; data: Snapshot; save: (endpoint: string, payload: unknown, operation: string) => Promise<void>; close: () => void }) {
  const { type, product, promotion, debt, sale, user, specialCombo } = modal;
  const admin = data.profile.role === 'admin';
  const available = data.products.filter(p => p.active);
  const selling = type === 'sale' || type === 'reserve';
  const saleable = available.filter(p => p.stock > 0 && (p.price !== null || (type === 'sale' && admin)));
  const defaultProduct = (selling ? saleable[0] : available[0])?.id ?? '';
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState('');
  const [file, setFile] = useState<File>();
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogItem, setCatalogItem] = useState<CatalogItem>();
  const [catalogTier, setCatalogTier] = useState<string>(priceTiers[0][0]);
  const uploaded = useRef<{ file: File; path: string } | undefined>(undefined);
  const attempt = useRef<{ payload: string; key: string } | undefined>(undefined);
  const { register, handleSubmit, watch, control, setValue, formState: { isSubmitting } } = useForm<Fields>({
    defaultValues: {
      ...product, ...promotion, ...user, id: product?.id ?? debt?.id ?? sale?.id ?? promotion?.id ?? user?.id,
      name: type === 'profile' ? data.profile.name : product?.name ?? promotion?.name ?? user?.name ?? '',
      active: promotion?.active ?? user?.active ?? true, minimum: product?.minimum ?? 3, stock: product?.stock ?? 0,
      store_name: data.settings.store_name, role: user?.role ?? 'seller', amount: type === 'collect' && debt ? Math.round((debt.amount-debt.paid)*100)/100 : promotion?.amount,
      kind: type === 'movement' ? (modal.remove ? 'out' : 'in') : type === 'reverse' ? (modal.returnSale ? 'return' : 'void') : promotion?.kind ?? (specialCombo ? 'combo' : 'percent'),
      starts_on: promotion?.starts_on ?? dateKey(), incurred_on: dateKey(), min_qty: promotion?.min_qty ?? 1,
      method: 'cash', direction: 'receivable', quantity: 1, discount: 0,
      product: product?.id ?? defaultProduct,
      lines: promotion?.items.map(item => ({ ...item })) ?? (type === 'promotion' ? [] : [{ product_id: defaultProduct, quantity: 1 }]),
      payments: [{ method: 'cash', amount: 0 }],
    } as Fields,
  });
  const lines = useFieldArray({ control, name: 'lines' });
  const payments = useFieldArray({ control, name: 'payments' });
  const state = watch() as Fields & Record<string, unknown>;
  const selectedCost = state.cost;
  const selectedPrice = state.price;
  const profit = selectedCost !== '' && selectedCost != null && selectedPrice !== '' && selectedPrice != null
    ? profitAtPrices(Number(selectedCost),Number(selectedPrice)) : undefined;

  const chooseCatalogItem = (item: CatalogItem) => {
    setCatalogItem(item);
    setCatalogTier(priceTiers[0][0]);
    const values = { name: item.name, sku: item.sku, category: item.category, supplier: item.supplier,
      brand: item.brand ?? '', cost: item.cost_200_499 ?? item.cost, price: item.retail_price ?? '', stock: 0 };
    for (const [name, value] of Object.entries(values)) setValue(name as FieldPath<Fields>,value as never);
  };

  useEffect(() => { dialog.current?.showModal(); }, []);
  const field = (caption: string, name: string, config: { type?: string; required?: boolean; wide?: boolean; step?: string; min?: number; placeholder?: string } = {}) => (
    <label className={config.wide ? 'wide' : undefined}>{caption}<input {...register(name as FieldPath<Fields>)} type={config.type ?? 'text'} required={config.required}
      step={config.step} min={config.min} placeholder={config.placeholder} /></label>
  );
  const decimal = (caption: string, name: string, required = true) => field(caption, name, { type: 'number', min: 0, step: '0.01', required });
  const integer = (caption: string, name: string, min = 1) => field(caption, name, { type: 'number', min, step: '1', required: true });
  const dayField = (caption: string, name: string, required?: boolean) => field(caption, name, { type: 'date', required });
  const select = (caption: string, name: string, options: [string, string][], wide = false, required = true) => <label className={wide ? 'wide' : undefined}>{caption}<select {...register(name as FieldPath<Fields>)} required={required}>{options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>;
  const check = (caption: string, name: string) => <label className="order-check wide"><input type="checkbox" {...register(name as FieldPath<Fields>)} />{caption}</label>;
  const note = (caption = 'Observaciones', name = 'note') => <label className="wide">{caption}<textarea {...register(name as FieldPath<Fields>)} rows={2} maxLength={1000} /></label>;
  const customer = (supplier?: boolean, required?: boolean) => <>{field(supplier ? 'Nombre del proveedor' : 'Nombre del cliente o proveedor', 'party', { required })}{field('Contacto', 'contact')}{dayField('Vencimiento', 'due')}</>;
  const image = () => <label className="wide">Imagen<input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => setFile(event.target.files?.[0])} /></label>;
  const productOptions: [string, string][] = [['', 'Selecciona un producto'], ...(selling ? saleable : available).map((p): [string, string] => [p.id, p.name + ' · ' + p.sku])];
  const price = (row: Entry) => row.gift || !row.product_id ? 0 : row.price !== undefined && row.price !== '' ? Number(row.price) : Number(available.find(p => p.id === row.product_id)?.price ?? 0);
  const estimate = sum(state.lines, row => price(row) * Number(row.quantity || 0));
  const chosenPromo = data.promotions.find(promotion => promotion.id === state.promotion);
  const promoEstimate = (() => {
    if (!chosenPromo) return 0;
    const eligible = state.lines.filter(row => !row.gift && (!chosenPromo.items.length || chosenPromo.items.some(item => item.product_id === row.product_id)));
    const value = sum(eligible, row => price(row) * Number(row.quantity || 0));
    const quantity = eligible.reduce((total, row) => total + Number(row.quantity || 0), 0);
    if (chosenPromo.kind === 'fixed') return Math.min(value, chosenPromo.amount);
    if (chosenPromo.kind === 'quantity' && quantity < chosenPromo.min_qty) return 0;
    if (chosenPromo.kind !== 'combo') return Math.round(value * chosenPromo.amount) / 100;
    const groups = chosenPromo.items.map(item => {
      const rows = eligible.filter(row => row.product_id === item.product_id);
      const count = rows.reduce((total, row) => total + Number(row.quantity || 0), 0);
      return { repeats: Math.floor(count / item.quantity), value: count ? sum(rows, row => price(row) * Number(row.quantity || 0)) / count * item.quantity : 0 };
    });
    const repeats = groups.length ? Math.min(...groups.map(group => group.repeats)) : 0;
    return Math.max(0, Math.round(repeats * (groups.reduce((total, group) => total + group.value, 0) - chosenPromo.amount) * 100) / 100);
  })();
  const costPreview = sum(state.lines, row => Number(row.quantity || 0) * Number(row.loose ? row.cost || 0 : available.find(p => p.id === row.product_id)?.cost ?? 0));
  const order = <fieldset className="wide order-lines"><legend>{type === 'promotion' ? 'Productos de la promoción' : 'Productos de la operación'}</legend>
    {lines.fields.map((line, index) => {
      const row = state.lines[index] || {};
      const picked = available.find(p => p.id === row.product_id);
      const prefix = 'lines.' + index + '.';
      return <div className="order-line" key={line.id} data-gift={Boolean(row.gift)}>
        {row.loose ? field('Nombre del regalo suelto', prefix + 'name', { required: true }) : select(row.gift ? 'Regalo del inventario' : 'Producto', prefix + 'product_id', productOptions)}
        {integer('Cantidad', prefix + 'quantity')}
        <button type="button" className="icon-button" aria-label={'Quitar línea ' + (index + 1)} onClick={() => lines.remove(index)}><X /></button>
        {(type === 'purchase' || Boolean(row.loose)) && decimal('Costo unitario (USD)', prefix + 'cost')}
        {type === 'sale' && admin && !row.gift && decimal('Precio especial (USD)', prefix + 'price', false)}
        {picked && <p className="hint line-stock">Stock actual {picked.stock} ud.{selling && picked.price !== null ? ' · Precio ' + money(picked.price) : ''}</p>}
      </div>;
    })}
    <div className="actions">
      <Button icon={Plus} onClick={() => lines.append({ product_id: defaultProduct, quantity: 1 })}>Añadir producto</Button>
      {type === 'sale' && admin && <><Button icon={Plus} onClick={() => lines.append({ product_id: defaultProduct, quantity: 1, gift: true })}>Regalo del inventario</Button>
        <Button icon={Plus} onClick={() => lines.append({ quantity: 1, gift: true, loose: true })}>Regalo suelto</Button></>}
    </div>
  </fieldset>;
  let title = titles[type];
  if (type === 'product' && product) title = 'Editar producto';
  if (type === 'promotion' && specialCombo) title = 'Crear combo especial';
  if (type === 'promotion' && promotion) title = promotion.kind === 'combo' ? 'Editar combo' : 'Editar promoción';
  if (type === 'reverse' && modal.returnSale) title = 'Registrar devolución';
  if (type === 'archive' && product && !product.active) title = 'Reactivar producto';

  const submit = async (form: Fields) => {
    const values = form as Fields & Record<string, unknown>;
    setError('');
    const optionalNumber = (value: unknown) => value === undefined || value === '' || value === null ? undefined : Number(value);
    const payload: Record<string, unknown> = { ...values };
    for (const key of ['stock','minimum','cost','discount','amount','min_qty','quantity']) {
      if (payload[key] !== undefined) payload[key] = Number(payload[key]);
    }
    for (const key of ['due','ends_on','promotion']) {
      if (!payload[key]) payload[key] = null;
    }
    payload.shipping_cost = optionalNumber(values.shipping_cost);
    if (type === 'product') {
      payload.price = optionalNumber(values.price) ?? null;
      if (catalogItem) {
        payload.catalog_sku = catalogItem.sku;
        payload.stock = 0;
      }
      for (const key of ['supplier','brand','barcode','description']) payload[key] = values[key] ?? '';
    }
    if (type === 'movement') {
      payload.id = values.product;
      if (['out','loss','damage'].includes(String(values.kind))) payload.quantity = -Math.abs(Number(values.quantity));
    }
    if (type === 'archive') payload.archived = product?.active;
    if (type === 'reverse' || type === 'cancel_reservation') payload.refund_confirmed = Boolean(values.refund_confirmed);
    if (type === 'promotion' || selling || type === 'purchase') {
      payload.lines = values.lines.map(row => ({ ...row, product_id: row.loose ? null : row.product_id, quantity: Number(row.quantity), cost: optionalNumber(row.cost), price: optionalNumber(row.price) }));
      if (type === 'promotion') payload.items = payload.lines;
    }
    if (type === 'sale') payload.payments = values.method === 'mixed' ? values.payments.map(payment => ({ ...payment, amount: Number(payment.amount) })) : [];
    try {
      if (type === 'import' || type === 'catalog') {
        if (!file || file.size > 400 * 1024) throw new Error('Selecciona un CSV o JSON de hasta 400 KB.');
        payload.rows = importRows(await file.text(), file.name, type === 'catalog');
      }
      if ((type === 'product' || type === 'promotion') && values.remove_image) payload.image = null;
      if (file && (type === 'product' || type === 'promotion')) {
        if (uploaded.current?.file !== file) uploaded.current = { file, path: await uploadImage(file, data.profile.id) };
        payload.image = uploaded.current.path;
      }
      const parsed = schemas[type].parse(payload);
      const fingerprint = JSON.stringify(parsed);
      if (attempt.current?.payload !== fingerprint) attempt.current = { payload: fingerprint, key: crypto.randomUUID() };
      await save(endpoint[type], parsed, attempt.current.key);
    } catch (failure) {
      const message = failure instanceof z.ZodError ? failure.issues.map(issue => [issue.path.join('.'), issue.message].filter(Boolean).join(' · ')).join(' / ') :
        failure instanceof Error ? failure.message : 'No se pudo guardar.';
      setError(message);
    }
  };
  let body: ReactNode;
  switch (type) {
    case 'product': body = <>{!product && <details className="supplier-catalog wide"><summary>Catálogo de proveedores</summary>
      <div className="supplier-content"><label>Buscar en el catálogo<input type="search" value={catalogSearch} onChange={event=>setCatalogSearch(event.target.value)} /></label>
      {!data.catalog.length && <p className="hint">Importa un catálogo desde Inventario para rellenar la ficha de un producto.</p>}
      <ul>{data.catalog.filter(item=>searchText([item.name,item.brand,item.sku,item.category,item.supplier].join(' ')).includes(searchText(catalogSearch.trim()))).map(item=>{
        const exists = Boolean(item.product_id) || data.products.some(p=>p.sku===item.sku || productNameKey(p.name)===productNameKey(item.name));
        return <li key={item.sku}><button type="button" disabled={exists} onClick={()=>chooseCatalogItem(item)}>
          <span><strong>{item.name}</strong><small>{[item.supplier,item.brand || item.category,exists ? 'Ya registrado' : item.sku].filter(Boolean).join(' · ')}</small></span>
          {item.retail_price == null ? money(item.cost) : 'PVP ' + money(item.retail_price)}
        </button></li>;
      })}</ul></div></details>}
      {catalogItem?.cost_200_499 != null && <div className="wide credit-fields">
        <p className="hint wide">{catalogItem.name} · PVP sugerido {catalogItem.retail_price == null ? '—' : money(catalogItem.retail_price)}. Precios con IVA incluido.</p>
        <label className="wide">Tramo mayorista<select value={catalogTier} onChange={event=>{
          const tier = priceTiers.find(([key])=>key===event.target.value);
          setCatalogTier(event.target.value);
          if (tier) setValue('cost' as FieldPath<Fields>,catalogItem[tier[0]] as never);
        }}>
          {priceTiers.map(([key,label])=><option key={key} value={key} disabled={catalogItem[key]==null}>{label} · {catalogItem[key]==null?'—':money(catalogItem[key])}</option>)}
          <option value="quote">USD 5.000 o más · Consultar</option>
        </select></label>
        {catalogTier==='quote' && <p className="hint wide">Ingresa en Costo unitario el precio que te cotice KeepFit.</p>}
      </div>}
      {field('Nombre del producto','name',{ required:true,wide:true })}{field('Código / SKU','sku',{ required:true })}{field('Categoría','category',{ required:true })}
      {decimal('Costo unitario (USD)','cost')}{decimal('Precio de venta (USD)','price',false)}
      {profit && <p className="total wide" role="status">Ganancia por unidad {money(profit.profit)} · Margen {profit.margin}</p>}
      {!product && (catalogItem ? <p className="hint wide">Stock inicial: 0. Registra las unidades al recibir una compra.</p> : integer('Stock inicial','stock',0))}
      {integer('Stock mínimo','minimum',0)}{field('Marca','brand')}{field('Código de barras','barcode')}{field('Proveedor','supplier')}{note('Descripción','description')}{image()}{product?.image && check('Quitar imagen actual','remove_image')}</>; break;
    case 'movement': body = <>{select('Producto','product',productOptions,true)}{select('Tipo de ajuste','kind',Object.entries(moves).filter(([key]) => ['in','out','adjust','return','loss','damage'].includes(key)))}
      {state.kind === 'adjust' ? field('Cantidad con signo','quantity',{ type:'number',step:'1',required:true }) : integer('Cantidad','quantity')}
      <p className="total wide">Stock actual {available.find(p => p.id === state.product)?.stock ?? 0} ud.</p>{note('Motivo')}</>; break;
    case 'sale': body = <>{order}{field('Nombre de la venta o combo','label',{ wide: true })}
      {select('Forma de pago','method',paymentOptions)}{admin && <>{decimal('Descuento manual (USD)','discount')}{decimal('Envío que paga la tienda (USD)','shipping_cost',false)}</>}
      {select('Promoción','promotion',[['','Sin promoción'], ...data.promotions.filter(p => promoState(p) === 'Activa').map((p): [string,string] => [p.id,p.name])],true,false)}
      {state.method === 'mixed' && <fieldset className="order-lines wide"><legend>Pagos recibidos</legend>{payments.fields.map((part,index) =>
        <div className="order-line" key={part.id}>{select('Método','payments.'+index+'.method',paidOptions)}{decimal('Importe','payments.'+index+'.amount')}
        <button type="button" className="icon-button" aria-label={'Quitar pago '+(index+1)} onClick={() => payments.remove(index)}><X /></button></div>)}
        <Button icon={Plus} onClick={() => payments.append({ method: 'transfer', amount: 0 })}>Añadir método de pago</Button><p className="hint">El saldo sin cubrir se registra como fiado.</p></fieldset>}
      {customer(false, state.method === 'credit')}{note()}
      <p className="total wide" role="status">Total estimado {money(estimate - Number(state.discount || 0) - promoEstimate)}{admin && ' · Costo estimado ' + money(costPreview + Number(state.shipping_cost === '' || state.shipping_cost === undefined ? chosenPromo?.shipping_cost ?? 0 : state.shipping_cost))}</p></>; break;
    case 'reserve': body = <>{order}{customer(false,true)}{note()}<p className="total wide" role="status">Total de la separación {money(estimate)}. Las unidades quedan reservadas.</p></>; break;
    case 'deliver_reservation': body = <p className="hint wide">Confirma la entrega de {sale?.label} al cliente. La separación pagada quedará registrada como venta.</p>; break;
    case 'cancel_reservation': body = <>
      <p className="hint wide">Confirma la cancelación de {sale?.label}. Las unidades reservadas volverán al inventario y el saldo pendiente se anulará.</p>
      {sale && sale.total>sale.balance && <>
        <p className="total wide">Abono a devolver {money(sale.total-sale.balance)}</p>
        {select('Método de devolución','method',paidOptions)}
        {check('Confirmo que devolví el abono al cliente','refund_confirmed')}
      </>}
      {note('Motivo de la cancelación')}
    </>; break;
    case 'settle': body = <><p className="total wide">{debt?.party} · Saldo por liquidar {money(debt ? openDebt(debt) : 0)}</p>{select('Forma de pago','method',paidOptions)}{note()}</>; break;
    case 'archive_debt': body = <p className="hint wide">¿Quieres quitar la deuda pagada de {debt?.party} de la lista? Los abonos y el registro se conservarán en Archivadas.</p>; break;
    case 'purchase': body = <>{order}{customer(true,true)}{field('Concepto','label',{ wide:true })}{note()}<p className="total wide">Total estimado {money(sum(state.lines,row => Number(row.cost || 0)*Number(row.quantity || 0)))}</p></>; break;
    case 'debt': body = <>{select('Tipo de deuda','direction',[['receivable','Por cobrar'],['payable','Por pagar']])}{decimal('Monto (USD)','amount')}{customer(state.direction === 'payable',true)}{field('Concepto','label',{ required:true,wide:true })}{note()}</>; break;
    case 'collect': body = <><p className="total wide">{debt?.party} · Saldo {money((debt?.amount ?? 0)-(debt?.paid ?? 0))}</p>{decimal('Monto del abono (USD)','amount')}{select('Forma de pago','method',paidOptions)}{note()}</>; break;
    case 'promotion': body = <>{field('Nombre','name',{ required:true,wide:true })}{note('Descripción','description')}
      {!specialCombo && select('Tipo de promoción','kind',Object.entries(promoKinds))}{decimal(state.kind === 'combo' ? 'Precio del combo (USD)' : state.kind === 'fixed' ? 'Descuento (USD)' : 'Descuento (%)','amount')}
      {state.kind === 'quantity' && integer('Cantidad mínima','min_qty')}{dayField('Inicio','starts_on',true)}{dayField('Fin','ends_on')}
      {order}{decimal('Envío que paga la tienda (USD)','shipping_cost',false)}{image()}{promotion?.image && check('Quitar imagen actual','remove_image')}{check('Promoción habilitada','active')}</>; break;
    case 'reverse': body = <><p className="total wide">{sale?.label} · {money(sale?.total ?? 0)}. Se devolverán al inventario todas las unidades de la venta.</p>
      {field('Motivo','note',{ required:true,wide:true })}{((sale?.total ?? 0) > (sale?.balance ?? 0)) && check('Confirmo que devolví al cliente el importe cobrado','refund_confirmed')}</>; break;
    case 'archive': body = <p className="hint wide">{product?.active ? 'El producto debe tener stock cero. Se conservarán sus ventas y movimientos.' : 'El producto volverá a aparecer en el inventario activo.'}</p>; break;
    case 'expense': body = <>{field('Concepto','label',{ required:true,wide:true })}{decimal('Importe (USD)','amount')}{dayField('Fecha','incurred_on',true)}{note()}</>; break;
    case 'profile': body = field('Nombre','name',{ required:true,wide:true }); break;
    case 'user': body = <>{!user && <p className="hint wide">Crea la cuenta en Supabase Auth y pega aquí el identificador que aparece junto al usuario.</p>}
      {!user && field('UUID del usuario de Supabase','id',{ required:true,wide:true })}
      {field('Nombre','name',{ required:true })}{select('Rol','role',[['seller','Vendedor'],['admin','Administrador']])}
      {check('Puede registrar abonos de clientes','can_collect')}{check('Cuenta activa','active')}</>; break;
    case 'settings': body = field('Nombre de la tienda','store_name',{ required:true,wide:true }); break;
    case 'catalog': body = <><p className="hint wide">Admite hasta 300 fichas por archivo. Usa Producto, Código, Categoría, Costo USD y Proveedor opcional. El catálogo no agrega existencias.</p>
      <label className="wide">Archivo de catálogo<input type="file" accept=".csv,.json" required onChange={event => setFile(event.target.files?.[0])} /></label></>; break;
    case 'import': body = <><p className="hint wide">Admite hasta 300 productos por archivo. Usa el CSV de Inventario original o un JSON con los campos del manual. Un SKU repetido cancela la carga completa.</p>
      <label className="wide">Archivo de inventario<input type="file" accept=".csv,.json" required onChange={event => setFile(event.target.files?.[0])} /></label></>; break;
  }
  return <dialog ref={dialog} aria-labelledby="form-title" onCancel={event => { event.preventDefault(); if (!isSubmitting) close(); }}>
    <form onSubmit={handleSubmit(submit)}>
      <header className="modal-head"><h2 id="form-title">{title}</h2><button type="button" className="icon-button" aria-label="Cerrar" disabled={isSubmitting} onClick={close}><X /></button></header>
      <div className="fields">{body}</div>{error && <p className="form-error" role="alert">{error}</p>}
      <footer className="modal-foot"><Button onClick={close} disabled={isSubmitting}>Cancelar</Button><Button primary type="submit" disabled={isSubmitting}>{isSubmitting ? 'Guardando…' : type==='archive_debt' ? 'Confirmar eliminación' : type==='cancel_reservation' ? 'Confirmar cancelación' : 'Guardar'}</Button></footer>
    </form>
  </dialog>;
}
