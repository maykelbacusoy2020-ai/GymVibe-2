# Despliegue de GymVibe Stock

## Supabase

1. Crea un proyecto en tu cuenta, copia la URL y la clave **Publishable** desde Connect o API Keys. Configura el primer administrador como se describe en [README.md](README.md).
2. Usa `supabase login`, `supabase link --project-ref TU_REFERENCIA`, `supabase db push --dry-run` y `supabase db push` desde la raíz. También puedes aplicar la migración SQL inicial en un proyecto vacío desde SQL Editor.
3. En **Authentication → Sign In / Providers**, desactiva registros públicos. Crea o invita cuentas desde Auth y después vincúlalas desde **Perfil y configuración → Usuarios y permisos**.
4. Configura **Authentication → URL Configuration** con la URL HTTPS definitiva del frontend como Site URL y admite exactamente `https://TU_FRONTEND/restablecer`. Configura el servicio de correo de Auth para que los usuarios autorizados reciban recuperación e invitaciones.
5. El bucket `gymvibe-media` es privado. La aplicación crea enlaces firmados temporales a los usuarios de la tienda. Usa imágenes JPG, PNG o WebP de hasta 5 MB.

## GitHub y Render

1. Vincula tu repositorio a Render y elige **New → Blueprint**. Selecciona `main` y conserva los dos servicios de `render.yaml`. Revisa la selección del plan Free antes de aplicar el Blueprint.
2. La API requiere `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` y `FRONTEND_ORIGINS`. Escribe orígenes exactos separados por comas, por ejemplo `https://TU_FRONTEND.onrender.com,https://stock.tudominio.example`. Render asigna `PORT`. El Blueprint configura la confianza en un salto del proxy administrado de Render.
3. El sitio estático recibe `VITE_API_URL` (URL HTTPS del backend, sin `/api`), `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`. Son valores públicos incluidos al compilar. Si todavía no conoces las URL de Render, actualiza las variables en cada servicio una vez asignadas y realiza un nuevo despliegue.
4. Confirma que `https://TU_API.onrender.com/health` devuelve `{"status":"ok"}`. Abre la URL del frontend, inicia sesión, verifica el inventario y crea una venta controlada en un entorno de pruebas. Comprueba que un vendedor no puede entrar a los reportes ni registrar productos.
5. Los dos servicios usan `autoDeployTrigger: checksPass`. Verifica la primera ejecución de Actions y habilita la comprobación obligatoria en GitHub. Las migraciones se aplican manualmente y deben ser compatibles con el frontend y backend aún activos.

Si debes revertir una aplicación, selecciona el último despliegue saludable en Render o revierte el commit de `main`. Revisa compatibilidad con la base de datos antes de revertir. Registra hash, fecha, versión SQL, comprobación `/health`, recorrido y resultado. Los logs de Render y Supabase permiten revisar errores. La API registra códigos internos sin guardar tokens ni cuerpos de solicitud.

## Dominio y Cloudflare

Puedes operar con los subdominios `onrender.com`. Cuando tengas un dominio, añade `stock.tudominio.example` al sitio estático y, si usas otro dominio para la API, añade `api-stock.tudominio.example` al servicio Node. En Cloudflare, crea cada CNAME a su hostname `onrender.com`, siguiendo el destino exacto que muestra Render. Empieza con **DNS only** para verificar propiedad y emisión de certificados. Activa el proxy cuando el certificado HTTPS del origen sea válido.

Configura **Full (strict)** y **Always Use HTTPS** en Cloudflare. Actualiza las URL de Auth, `FRONTEND_ORIGINS` y `VITE_API_URL` con los dominios definitivos. En **Cache Rules**, aplica **Bypass cache** al host de API y a cualquier ruta `/api/*`. Puedes conservar la caché de los activos estáticos con nombres versionados. Usa las opciones de protección disponibles en tu plan de Cloudflare y revisa que los controles aplicados a la API permitan el preflight CORS y las llamadas legítimas.

Referencias oficiales de [Render](https://render.com/docs/blueprint-spec), [dominios en Render](https://render.com/docs/custom-domains), [Cloudflare Full (strict)](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/), [reglas de caché](https://developers.cloudflare.com/cache/how-to/cache-rules/) y [redirecciones Supabase Auth](https://supabase.com/docs/guides/auth/redirect-urls).

## Copias, costos y mantenimiento

- Mantén la URL de conexión administrativa únicamente en tu entorno seguro. Sigue la [guía de copias y restauración de Supabase](https://supabase.com/docs/guides/platform/backups) para respaldar los esquemas, datos y roles que correspondan. Respalda los binarios de Storage por separado y practica la restauración en un proyecto aislado antes de intervenir producción. Conserva registros de prueba de restauración.
- El plan gratuito de Render puede suspender la API por inactividad y consume cuotas de compilación y transferencia. Supabase Free tiene cuotas de base de datos y almacenamiento y puede pausar proyectos inactivos. Los dominios registrados y algunos servicios de correo pueden tener su propio costo. Consulta [Render Free](https://render.com/docs/free) y [facturación de Supabase](https://supabase.com/docs/guides/platform/billing-on-supabase) antes de usar el sistema como único punto de venta.
- Un error **401** indica una sesión inválida o vencida. Un **403** indica que falta vincular el perfil o conceder el permiso. Si falla CORS, revisa los orígenes exactos de frontend y el proxy. Para errores de recuperación revisa la lista de redirecciones, el proveedor SMTP y el estado de la cuenta.
