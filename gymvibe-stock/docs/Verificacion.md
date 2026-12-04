# Comparación visual y verificación

La revisión se realizó el 4 de diciembre de 2026. Se usaron el HTML, CSS y JavaScript públicos del sitio original y el logotipo adjunto. Se identificaron el menú de seis secciones, el fondo verde oscuro, el acento lima, las tarjetas del tablero, las tablas, los filtros, los formularios modales y el menú compacto para pantallas pequeñas. El diseño conserva esa distribución. Añade acceso privado, reportes y administración de usuarios.

Las carpetas de capturas documentan las seis secciones en 1440 y 390 píxeles. Las capturas de referencia usan una respuesta de inventario vacía y el logo ocupando las ilustraciones de promociones protegidas. La sesión del sitio original solicitó autenticación para cargar registros y las URL de las ilustraciones devolvieron HTTP 401. Las capturas de la nueva aplicación muestran una base de pruebas desechable.

| Prueba | Resultado local |
| --- | --- |
| ESLint y TypeScript | Correctos |
| Compilación del frontend y el backend | Correcta |
| Ocho pruebas con validación y PostgreSQL | Correctas |
| Tres recorridos Playwright con Chromium | Correctos |
| Registro y edición, sobreventa, crédito, cobro y exportaciones | Verificados con API y PostgreSQL de prueba |
| Permisos de rutas y anchos de 1440 y 390 píxeles | Verificados |
| Supabase Auth y Storage en un proyecto de producción | Pendientes de conectar y verificar |
| Ejecución del workflow en GitHub y publicación en Render | Pendientes de vincular el repositorio y los servicios |

La revisión móvil se ejecutó en Chromium con un viewport de 390 píxeles. El paquete incluye la configuración para comprobar Supabase local en GitHub Actions. El historial de ventas, saldos y archivos del sitio original requiere acceso a los registros originales. El flujo de importación incluido admite el inventario y los catálogos de proveedor.
