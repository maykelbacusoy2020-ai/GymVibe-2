import { z } from 'zod';
import { es } from 'zod/locales';

z.config(es());

const id = z.uuid();
const label = z.string().trim().min(1).max(100);
const note = z.string().trim().max(1000).optional();
const short = z.string().trim().max(150).optional();
const money = z.number().min(0).max(999999999).refine(value => Math.abs(value * 100 - Math.round(value * 100)) < 0.0002, 'Usa hasta dos decimales');
const positive = money.refine(value => value > 0, 'El importe debe ser positivo');
const units = z.number().int().min(0).max(999999);
const count = units.min(1);
const method = z.enum(['cash', 'card', 'transfer']);
const date = z.iso.date();
const image = z.string().max(120).regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(webp|png|jpg)$/).nullish();

export const product = z.object({
  id: id.optional(), name: label, sku: z.string().trim().min(1).max(40), category: label,
  supplier: short, brand: short, barcode: short, description: note, image,
  price: money.nullable(), cost: money, minimum: units, stock: units.optional(),
  catalog_sku: z.string().trim().min(1).max(40).optional(),
});
const productLine = z.object({ product_id: id, quantity: count });
const customer = { party: short, contact: short, due: date.nullish(), note };

export const schemas = {
  product,
  archive: z.object({ id, archived: z.boolean() }),
  movement: z.object({
    id, quantity: z.number().int().min(-999999).max(999999).refine(value => value !== 0, 'Ingresa una cantidad distinta de cero'),
    kind: z.enum(['in', 'out', 'adjust', 'loss', 'damage', 'return']), note, cost: money.optional(),
  }),
  sale: z.object({
    ...customer, label: short, promotion: id.nullish(), discount: money.default(0), shipping_cost: money.optional(),
    method: z.enum(['cash', 'card', 'transfer', 'credit', 'mixed']),
    payments: z.array(z.object({ method, amount: positive })).max(10).optional(),
    lines: z.array(z.object({ product_id: id.nullish(), quantity: count, price: money.nullish(), gift: z.boolean().optional(), name: short, cost: money.optional() })).min(1).max(100),
  }),
  reverse: z.object({ id, kind: z.enum(['return', 'void']), note: label, refund_confirmed: z.boolean() }),
  promotion: z.object({
    id: id.optional(), name: label, description: note, kind: z.enum(['percent', 'fixed', 'quantity', 'combo']),
    amount: positive, min_qty: count, starts_on: date, ends_on: date.nullish(), active: z.boolean(), image, shipping_cost: money.optional(),
    items: z.array(productLine).max(100),
  }).refine(value => !value.ends_on || value.starts_on <= value.ends_on, 'Revisa la vigencia de la promoción'),
  debt: z.object({ ...customer, party: label, direction: z.enum(['receivable', 'payable']), label, amount: positive }),
  purchase: z.object({ ...customer, party: label, label: short, lines: z.array(productLine.extend({ cost: positive })).min(1).max(100) }),
  collect: z.object({ id, amount: positive, method, note }),
  settle: z.object({ id, method, note }),
  archive_debt: z.object({ id }),
  reserve: z.object({ ...customer, party: label, label: short, lines: z.array(productLine).min(1).max(100) }),
  deliver_reservation: z.object({ id }),
  cancel_reservation: z.object({ id, note, method: method.optional(), refund_confirmed: z.boolean() }),
  expense: z.object({ label, amount: positive, incurred_on: date, note }),
  profile: z.object({ name: label }),
  user: z.object({ id, name: label, role: z.enum(['admin', 'seller']), active: z.boolean(), can_collect: z.boolean() }),
  settings: z.object({ store_name: label }),
  catalog: z.object({ rows: z.array(product.pick({ name: true, sku: true, category: true, supplier: true, cost: true })).min(1).max(300) }),
  import: z.object({ rows: z.array(product.omit({ id: true })).min(1).max(300) }),
};
