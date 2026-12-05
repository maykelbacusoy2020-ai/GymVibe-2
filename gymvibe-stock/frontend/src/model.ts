export type ID = string;
export type Method = 'cash' | 'transfer' | 'card' | 'credit' | 'mixed';
export const methods: Record<Method, string> = { cash: 'Efectivo', transfer: 'Transferencia', card: 'Tarjeta', credit: 'Fiado', mixed: 'Pago mixto' };
export const moves: Record<string, string> = { initial: 'Alta de producto', in: 'Entrada', out: 'Salida', sale: 'Venta', return: 'Devolución', adjust: 'Ajuste de inventario', loss: 'Pérdida', damage: 'Producto dañado', void: 'Anulación de venta', reserve: 'Separación', release: 'Cancelación de separación' };
export const promoKinds = { percent: 'Porcentaje', fixed: 'Descuento fijo', quantity: 'Por cantidad', combo: 'Combo' };
export interface Product {
  id: ID; name: string; sku: string; category: string; supplier?: string; description: string; brand: string;
  barcode: string | null; image: string | null; cost?: number; price: number | null; stock: number;
  minimum: number; active: boolean; created_at: string; updated_at: string;
}
export interface SaleItem { id: ID; product_id: ID | null; name: string; sku: string; category?: string; quantity: number; price: number; cost?: number; gift: boolean }
export interface Payment { id: ID; method: Method; amount: number; created_at: string; note?: string }
export interface CatalogItem {
  sku: string; name: string; category: string; cost: number; supplier: string;
  brand?: string | null; retail_price?: number | null; product_id?: ID | null;
  cost_200_499?: number | null; cost_500_999?: number | null; cost_1000_4999?: number | null;
}
export interface Sale {
  id: ID; label: string; items: SaleItem[]; subtotal: number; discount: number; total: number; cost?: number; shipping_cost?: number;
  method: Method; status: 'confirmed' | 'void' | 'returned' | 'reserved' | 'reservation_canceled'; party?: string; contact?: string; created_at: string; note: string;
  debt_id?: ID; balance: number; payments: Payment[]; canceled_at?: string; canceled_reason?: string; reserved_at?: string | null; refund_amount?: number | null; refund_method?: Method | null;
}
export interface Debt { id: ID; party: string; contact: string; label: string; due: string | null; note: string; amount: number; paid: number; canceled: boolean; archived_at?: string | null; sale_id: ID | null; direction: 'receivable' | 'payable'; payments: Payment[]; created_at: string }
export interface Promotion { id: ID; name: string; description: string; kind: keyof typeof promoKinds; amount: number; min_qty: number; shipping_cost?: number; starts_on: string; ends_on: string | null; active: boolean; image: string | null; items: { product_id: ID; quantity: number }[] }
export interface Movement { id: ID; product_id: ID; product_name: string; kind: string; quantity: number; before_stock: number; after_stock: number; note: string; reference_id: ID; unit_cost: number | null; created_at: string; actor: ID; responsible?: string }
export interface Expense { id: ID; label: string; amount: number; incurred_on: string; note: string }
export interface Profile { id: ID; name: string; role: 'admin' | 'seller'; active: boolean; can_collect: boolean; email?: string }
export interface Audit { id: ID; actor: ID; action: string; target?: ID; responsible?: string; created_at: string }
export interface Snapshot { profile: Profile; settings: { store_name: string }; products: Product[]; catalog: CatalogItem[]; promotions: Promotion[]; sales: Sale[]; debts: Debt[]; expenses: Expense[]; movements: Movement[]; users: Profile[]; audit: Audit[] }

export const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format;
export const number = new Intl.NumberFormat('es-EC').format;
const timezone = 'America/Guayaquil';
const iso = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
export const dateKey = (value: string | Date = new Date()) => {
  if (typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value)) return value;
  const parts = Object.fromEntries(iso.formatToParts(new Date(value)).map(part => [part.type, part.value]));
  return [parts.year, parts.month, parts.day].join('-');
};
export const moment = (value: string) => new Intl.DateTimeFormat('es-EC', { timeZone: timezone, dateStyle: 'short', timeStyle: 'short' }).format(new Date(value));
export const longDate = () => new Intl.DateTimeFormat('es-EC', { timeZone: timezone, dateStyle: 'full' }).format(new Date());
export const sum = <T,>(rows: T[], pick: (row: T) => number) => rows.reduce((total, row) => total + Math.round(pick(row) * 100), 0) / 100;
export const low = (p: Product) => p.stock <= p.minimum;
export const openDebt = (d: Debt) => d.canceled ? 0 : Math.round((d.amount - d.paid) * 100) / 100;
export const debtState = (d: Debt) => d.canceled ? 'Anulada' : openDebt(d) === 0 ? 'Pagado' : d.due && d.due < dateKey() ? 'Vencido' : d.paid > 0 ? 'Pago parcial' : 'Pendiente';
export const promoState = (p: Promotion) => !p.active ? 'Desactivada' : p.starts_on > dateKey() ? 'Programada' : p.ends_on && p.ends_on < dateKey() ? 'Vencida' : 'Activa';
export const saleState = (s: Sale) => s.status === 'reserved' ? 'Separada' : s.status === 'reservation_canceled' ? 'Separación cancelada' : s.status === 'void' ? 'Anulada' : s.status === 'returned' ? 'Devuelta' : s.balance > 0 ? 'Pendiente' : 'Pagada';
export const dateShift = (date: string, days: number) => {
  const value = new Date(date + 'T12:00:00Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};
export const weekStart = (date: string) => dateShift(date, -((new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7));
export const saleProfit = (s: Sale) => s.cost === undefined ? undefined : Math.round((s.total - s.cost) * 100) / 100;
export const searchText = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
export const productNameKey = (text: string) => searchText(text).replace(/[^a-z0-9]/g,'');
export const profitAtPrices = (cost: number, price: number) => {
  const profit = (Math.round(price*100)-Math.round(cost*100))/100;
  const margin = price>0 ? new Intl.NumberFormat('es-EC',{style:'percent',maximumFractionDigits:2}).format(profit/price) : '—';
  return {profit,margin};
};
