# Manual de GymVibe Stock

## Ingreso

Abre el sitio y entra con el correo que habilitó el administrador. Si olvidaste la contraseña, elige **Olvidé mi contraseña**. Tu cuenta debe existir en Supabase y tener un perfil activo de la tienda. Usa **Cerrar sesión** al terminar.

## Inventario

Pulsa **Agregar producto** e indica el SKU, la categoría, el costo, el precio, las existencias iniciales y el mínimo. Puedes adjuntar una foto y registrar proveedor, marca y código de barras. Usa **Ajustar stock** para modificar cantidades y conservar el motivo. Las salidas por pérdida y daño descuentan unidades. Una corrección de inventario usa una cantidad con signo. El archivado requiere existencias en cero. Los movimientos y ventas previos se conservan.

## Venta

Pulsa **Registrar venta**, añade productos y elige las cantidades. Si corresponde, selecciona una promoción vigente. Un vendedor usa el precio vigente y puede aplicar promociones. El administrador puede ajustar el precio, registrar descuentos manuales y agregar regalos. Un regalo de inventario descuenta stock. Un regalo suelto incorpora su costo al margen de la venta. Confirma el método de pago. Una venta fiada requiere cliente y una mixta puede repartir el total entre varios métodos o dejar un saldo fiado. Descarga el comprobante desde **Ventas**.

Para una devolución total o una anulación, abre la venta, registra el motivo y confirma el reintegro si hubo cobro. Se reponen las unidades, se anula el saldo y se conserva la operación histórica. El reintegro al medio de pago se realiza primero fuera de la aplicación. Las devoluciones parciales requieren un procedimiento contable aparte. Los comprobantes internos carecen de validez tributaria.

## Promociones

Desde **Promociones**, añade una oferta con fechas y productos aplicables. Un porcentaje o descuento fijo sin productos aplica a toda la venta. Una promoción por cantidad aplica el porcentaje al alcanzar el mínimo. Un combo usa el precio total indicado para cada conjunto completo de sus productos. Edita una promoción y desmarca **Promoción habilitada** para desactivarla.

## Deudas y compras

Las ventas a crédito aparecen en **Deudas y fiados**. Las compras fiadas registran existencias y crean un saldo por pagar. Para cobrar o pagar, elige **Registrar abono**, indica el importe y método, y revisa el saldo. Despliega el historial para descargar un comprobante. El vencimiento se compara con la fecha de Ecuador. Las deudas pueden ser manuales por cobrar o por pagar. El cobro vinculado a una venta modifica la caja y el saldo de esa venta, sin volver a contar el ingreso devengado.

## Reportes, gastos y auditoría

El administrador puede filtrar y exportar reportes en CSV, Excel y PDF. **Perfil y configuración** permite registrar gastos, administrar permisos de usuarios y revisar las operaciones registradas. El costo de inventario representa capital en existencias. La utilidad bruta resta el costo histórico de las ventas vigentes. La ganancia neta resta también los gastos registrados. Los reportes por período seleccionan ventas por la fecha de venta. El cobro mostrado para esa selección incluye los abonos posteriores. Los reportes de inventario muestran la existencia actual.

## Catálogo de proveedores y envío

En **Inventario → Importar catálogo**, carga precios de proveedor en un CSV con las columnas Producto, Código, Categoría y Costo USD. Proveedor es opcional y su valor predeterminado es KeepFit. El costo debe estar en dólares. Los SKU que ya existan en el catálogo se actualizan con el nuevo archivo. En el formulario de alta puedes buscar una ficha y copiar sus datos sin crear stock automáticamente.

Una promoción puede incluir el costo de envío asumido por la tienda. Al usarla en una venta, ese costo se conserva junto con los costos históricos. El administrador también puede ingresar un costo de envío específico para la venta.
