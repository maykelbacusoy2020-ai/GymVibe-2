# GymVibe Stock

Inventario, ventas, promociones, cobros y reportes para GymVibe. El código es independiente del sitio de referencia. Usa React, Vite, TypeScript, Tailwind, Lucide, React Router, Recharts, React Hook Form y Zod. Express expone la API y Supabase provee Auth, PostgreSQL y almacenamiento privado para imágenes.

## Inicio local en Visual Studio Code

Instala Node.js 22 o posterior y abre esta carpeta. Con Docker y la [CLI de Supabase](https://supabase.com/docs/guides/local-development) puedes arrancar todo localmente.

```bash
npm ci
supabase start
supabase status
```

Copia `.env.example` como `.env`. Pega la URL del proyecto y su clave publicable (o la clave pública `anon` antigua) en los cuatro campos correspondientes. Para una base remota usa su URL HTTPS y omite `supabase start`. Aplica la migración a un proyecto nuevo antes de abrir la aplicación.

En Supabase local abre el enlace de **Studio** que muestra `supabase status`. En **Authentication → Users**, crea el primer usuario con correo confirmado y copia su UUID. Ejecuta en SQL Editor con el UUID de esa cuenta.

```sql
insert into public.profiles(id, name, role, active, can_collect)
values ('UUID_DEL_USUARIO'::uuid, 'Administración GymVibe', 'admin', true, true);
```

```bash
npm run dev
```

Abre [http://localhost:5173](http://localhost:5173). La API escucha en [http://localhost:4000/health](http://localhost:4000/health). Si necesitas probar recuperación en local, consulta el servidor de correo local que muestra `supabase status`.

## Verificaciones

```bash
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

La suite SQL ejecuta la migración sobre PostgreSQL embebido mediante PGlite. Playwright por defecto usa un servicio de autenticación de prueba y una base PostgreSQL desechable, con el frontend y la API reales. La CI también verifica los flujos contra Supabase local con Docker. Para repetir ese modo en un proyecto local de pruebas, inicia Supabase y ejecuta `E2E_SUPABASE=true node --import tsx tests/prepare-supabase.ts` seguido de `E2E_SUPABASE=true npm run test:e2e`. Usa una base de pruebas aislada. El preparador crea cuentas y los recorridos agregan registros.

## Arquitectura

- `frontend/` contiene rutas privadas, pantallas, formularios, gráficos y exportaciones. Supabase Auth emite y renueva la sesión.
- `backend/` valida el JWT con Auth, valida solicitudes con Zod y llama funciones PostgreSQL con la identidad del usuario. Toda escritura lleva una clave de idempotencia.
- `supabase/migrations/` contiene el esquema completo. RLS y permisos bloquean acceso directo a las tablas comerciales. Las funciones autorizan por rol y registran auditoría. La memoria histórica de una venta incluye el costo, el precio, la categoría y el SKU del momento. El saldo de una deuda se actualiza en la misma transacción que el abono.
- `render.yaml` define un frontend estático y una API Node. Los datos persisten en Supabase.
- `tests/` contiene verificaciones automatizadas. Los datos de prueba viven en instancias desechables.

El sistema está diseñado para una sola tienda. Las escrituras comerciales se serializan por transacción para evitar sobreventa. El panel consulta un conjunto de datos completo recortado por rol. Los reportes son adecuados para el volumen de una tienda pequeña. Comprueba latencia y volumen antes de ampliar el uso.

Consulta la [comparación visual](docs/Verificacion.md) y sus capturas de escritorio y móvil.

## GitHub y publicación

1. Crea un repositorio privado en tu cuenta de GitHub. Sube los archivos conservando `.github/workflows/ci.yml`.
2. Trabaja con ramas `feature/<tarea>`, abre PR hacia `main` y revisa cambios entre pares. Configura la protección de `main` para requerir la comprobación **Verificar GymVibe Stock**.
3. Aplica migraciones y configura los servicios mediante [DEPLOYMENT.md](DEPLOYMENT.md). Usa el [manual de usuario](docs/Manual.md) para operar el sistema.

## Migración de la aplicación anterior

Usa **Inventario → Exportar CSV** en la aplicación anterior. En la nueva, abre **Inventario → Importar inventario** y elige ese CSV. Se admiten hasta 300 artículos por lote. Los SKU se normalizan a mayúsculas. Si hay códigos repetidos o un registro inválido, se revierte todo el lote. Revisa cantidades y valor del inventario después de importar.

También se admite un arreglo JSON de productos con `name`, `sku`, `category`, `cost`, `price` (número o `null`), `stock` y `minimum`. Los campos `description`, `brand`, `supplier` y `barcode` son opcionales.

Conserva por separado los CSV históricos de ventas, deudas y movimientos. Los CSV visibles del sitio original son reportes con datos resumidos, sin las relaciones completas de los registros. Para migrar el historial fielmente, se necesita una exportación de origen que conserve identificadores, líneas, costos, saldos y abonos. Valida esa exportación en una instancia de pruebas antes de trasladar las cuentas pendientes. Si necesitas operar antes de recuperar el historial, registra el saldo de apertura de cada deuda como deuda manual con la referencia anterior. Importa el stock actual una sola vez.
