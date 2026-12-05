import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { schemas } from './validation.js';

const env = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  SUPABASE_URL: z.url(), SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  FRONTEND_ORIGINS: z.string().default('http://localhost:5173'),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
}).parse(process.env);

const allowedOrigins = new Set(env.FRONTEND_ORIGINS.split(',').map(value => new URL(value.trim()).origin));
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', env.TRUST_PROXY_HOPS);
app.use(helmet());
app.use(cors({ origin: (origin, callback) => callback(null, origin === undefined || allowedOrigins.has(origin)) }));
app.use(express.json({ limit: '512kb' }));
app.get('/health', (_req, res) => { res.json({ status: 'ok' }); });

const authOptions = { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false };
const auth = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, { auth: authOptions });
const connectDatabase: RequestHandler = async (req, res, next) => {
  const authorization = req.get('Authorization');
  if (authorization === undefined) {
    res.locals.db = auth;
    res.locals.publicAccess = true;
    next();
    return;
  }
  const token = authorization.match(/^Bearer ([^ ]+)$/i)?.[1];
  if (!token) { res.status(401).json({ error: 'No se pudo verificar tu sesión.' }); return; }
  const { error } = await auth.auth.getUser(token);
  if (error) {
    res.status(error.status && error.status >= 500 ? 503 : 401).json({ error: 'No se pudo verificar tu sesión.' });
    return;
  }
  res.locals.db = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    auth: authOptions, global: { headers: { Authorization: 'Bearer ' + token } },
  });
  next();
};

app.use('/api', rateLimit({ windowMs: 60_000, limit: 150, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes. Intenta de nuevo en un minuto.' } }), (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
}, connectDatabase);

class DatabaseError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

app.get('/api/snapshot', async (_req, res) => {
  const db: SupabaseClient = res.locals.db;
  const { data, error } = await db.rpc(res.locals.publicAccess ? 'gv_public_read' : 'gv_read');
  if (error) throw new DatabaseError(error.code, error.message);
  res.json(data);
});

type Action = keyof typeof schemas;
const endpoints: Record<Action, string> = {
  product: 'products', archive: 'products/archive', movement: 'movements', sale: 'sales',
  reverse: 'sales/reversals', promotion: 'promotions', debt: 'debts', purchase: 'purchases',
  collect: 'debts/payments', settle: 'debts/settle', archive_debt: 'debts/archive',
  reserve: 'reservations', deliver_reservation: 'reservations/deliver', cancel_reservation: 'reservations/cancel',
  expense: 'expenses', profile: 'profile', user: 'users',
  settings: 'settings', import: 'products/import', catalog: 'products/catalog',
};
for (const action of Object.keys(endpoints) as Action[]) {
  app.post('/api/' + endpoints[action], async (req, res) => {
    const operation = z.uuid().parse(req.get('Idempotency-Key'));
    const payload = schemas[action].parse(req.body);
    const db: SupabaseClient = res.locals.db;
    const { data, error } = await db.rpc(res.locals.publicAccess ? 'gv_public_write' : 'gv_write', { operation, action, data: payload });
    if (error) throw new DatabaseError(error.code, error.message);
    res.json(data);
  });
}

app.use((_req, res) => { res.status(404).json({ error: 'Ruta no encontrada.' }); });
const handleError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) { next(error); return; }
  if (error instanceof z.ZodError) {
    res.status(400).json({ error: error.issues.map(issue => [issue.path.join('.'), issue.message].filter(Boolean).join(' · ')).join(' / ') });
  } else if (error instanceof DatabaseError && error.code === '42501') {
    res.status(403).json({ error: 'Tu cuenta no tiene permisos para realizar esta operación.' });
  } else if (error instanceof DatabaseError && error.code === 'P0001') {
    res.status(409).json({ error: error.message });
  } else if (error instanceof DatabaseError && ['23505', '23503', '23514', '23502', '22P02', '22003'].includes(error.code)) {
    res.status(409).json({ error: error.code === '23505' ? 'Ya existe un registro con ese código o identificador.' : 'Revisa los valores y las referencias ingresadas.' });
  } else if (error?.type === 'entity.parse.failed' || error?.type === 'entity.too.large') {
    res.status(error.status).json({ error: 'La solicitud tiene un formato o tamaño inválido.' });
  } else {
    console.error('Error de API', error instanceof DatabaseError ? error.code : error?.name);
    res.status(500).json({ error: 'Ocurrió un error al procesar la solicitud.' });
  }
};
app.use(handleError);
app.listen(env.PORT, () => console.log('GymVibe Stock API en el puerto ' + env.PORT));
