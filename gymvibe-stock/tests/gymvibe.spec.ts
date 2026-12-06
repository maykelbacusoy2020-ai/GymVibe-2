import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

async function login(page:Page,email='admin@example.test') {
  await page.goto('/cuenta');
  await page.getByLabel('Correo',{exact:true}).fill(email);
  await page.getByLabel('Contraseña',{exact:true}).fill('SoloPruebas-Stock-2026');
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await expect(page.getByRole('button',{name:'Cerrar sesión'})).toBeVisible();
}
async function save(page:Page) {
  await page.getByRole('dialog').getByRole('button',{name:'Guardar',exact:true}).click();
}
test('inventario, edición, venta fiada, comprobante y registro de abonos',async({page})=>{
  await login(page);
  const sku='E2E-'+crypto.randomUUID().slice(0,8).toUpperCase();
  const name='Barra de verificación '+sku;
  await page.getByRole('navigation').getByRole('link',{name:'Inventario'}).click();
  await page.getByRole('button',{name:'Agregar producto',exact:true}).first().click();
  await page.getByLabel('Nombre del producto').fill(name);
  await page.getByLabel('Código / SKU').fill(sku);
  await page.getByRole('dialog').getByLabel('Categoría',{exact:true}).fill('Barras');
  await page.getByLabel('Costo unitario (USD)').fill('2.40');
  await page.getByLabel('Precio de venta (USD)').fill('5');
  await page.getByLabel('Stock inicial').fill('3');
  await save(page);
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(page.getByText(name,{exact:true})).toBeVisible();
  await page.getByRole('row').filter({hasText:sku}).getByRole('button',{name:'Editar',exact:true}).click();
  await page.getByLabel('Precio de venta (USD)').fill('6');
  await save(page);
  await expect(page.getByRole('row').filter({hasText:sku})).toContainText('$6.00');
  await page.getByRole('button',{name:'Registrar venta',exact:true}).click();
  await page.getByRole('dialog').getByRole('combobox',{name:'Producto',exact:true}).selectOption({label:name+' · '+sku});
  await page.getByLabel('Cantidad',{exact:true}).fill('4');
  await save(page);
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Stock insuficiente');
  await page.getByLabel('Cantidad',{exact:true}).fill('2');
  await page.getByRole('combobox',{name:'Forma de pago'}).selectOption('credit');
  const party='Cliente de prueba '+sku;
  await page.getByLabel('Nombre del cliente o proveedor').fill(party);
  await save(page);
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.getByRole('navigation').getByRole('link',{name:'Ventas',exact:true}).click();
  await page.getByRole('button',{name:'Pendientes de cobro'}).click();
  const row=page.getByRole('row').filter({hasText:party});
  await expect(row).toContainText('$12.00');
  const download=page.waitForEvent('download');
  await row.getByRole('button',{name:'Comprobante'}).click();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
  await row.getByRole('button',{name:'Registrar abono'}).click();
  await page.getByLabel('Monto del abono (USD)').fill('5');
  await save(page);
  await expect(row).toContainText('$7.00');
  await page.getByRole('navigation').getByRole('link',{name:'Inventario'}).click();
  await page.reload();
  await expect(page.getByRole('row').filter({hasText:sku})).toContainText('Mín. 3');
  await expect(page.getByRole('row').filter({hasText:sku})).toContainText('Stock bajo');
  const csv=page.waitForEvent('download');
  await page.getByRole('button',{name:'Exportar CSV'}).click();
  expect(await readFile(await (await csv).path(),'utf8')).toContain(sku);
  const sheet=page.waitForEvent('download');
  await page.getByRole('button',{name:'Excel',exact:true}).click();
  const excel=await sheet;
  expect(excel.suggestedFilename()).toMatch(/\.xlsx$/);
  expect((await readFile(await excel.path())).subarray(0,2).toString()).toBe('PK');

  await page.getByRole('navigation').getByRole('link',{name:'Deudas y fiados',exact:true}).click();
  const debtRow=page.getByRole('row').filter({hasText:party});
  await debtRow.getByRole('button',{name:'Marcar como pagado'}).click();
  await save(page);
  await expect(debtRow).toContainText('Pagado');
  await debtRow.getByRole('button',{name:'Eliminar',exact:true}).click();
  await expect(page.getByRole('dialog')).toContainText('Los abonos y el registro se conservarán');
  await page.getByRole('button',{name:'Confirmar eliminación',exact:true}).click();
  await expect(debtRow).toHaveCount(0);
  await page.getByRole('combobox',{name:'Estado',exact:true}).selectOption('Archivadas');
  await expect(debtRow).toContainText('2 abonos');
});

test('el rol vendedor se conserva al usar una cuenta y se puede volver al acceso público',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await login(page,'vendedor@example.test');
  await expect(page).toHaveURL(/inventario/);
  await expect(page.getByRole('navigation').getByRole('link',{name:'Reportes'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Agregar producto',exact:true})).toHaveCount(0);
  await page.goto('/reportes');
  await expect(page).toHaveURL(/inventario/);
  const fits=await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
  expect(fits).toBe(true);
  await page.getByRole('button',{name:'Cerrar sesión',exact:true}).click();
  await expect(page.getByRole('navigation').getByRole('link',{name:'Reportes'})).toBeVisible();
});

test('un visitante entra sin cuenta y puede crear, editar y ver el inventario',async({page})=>{
  const sku='PUBLICO-'+crypto.randomUUID().slice(0,8).toUpperCase();
  await page.goto('/ingresar');
  await expect(page.getByRole('heading',{name:'Resumen',exact:true})).toBeVisible();
  await expect(page.getByLabel('Correo',{exact:true})).toHaveCount(0);
  await page.goto('/reportes');
  await expect(page.getByRole('heading',{level:1,name:'Reportes',exact:true})).toBeVisible();
  await page.getByRole('navigation').getByRole('link',{name:'Inventario',exact:true}).click();
  await page.getByRole('button',{name:'Agregar producto',exact:true}).click();
  await expect(page.getByText('Catálogo de proveedores',{exact:true})).toBeVisible();
  await page.getByLabel('Nombre del producto').fill('Producto público de prueba');
  await page.getByLabel('Código / SKU').fill(sku);
  await page.getByRole('dialog').getByLabel('Categoría',{exact:true}).fill('Pruebas');
  await page.getByLabel('Costo unitario (USD)').fill('4');
  await page.getByLabel('Precio de venta (USD)').fill('8');
  if(process.env.E2E_SUPABASE==='true'){
    await page.getByLabel('Imagen',{exact:true}).setInputFiles({name:'producto.png',mimeType:'image/png',
      buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXiQAAAAASUVORK5CYII=','base64')});
  }
  await save(page);
  const row=page.getByRole('row').filter({hasText:sku});
  await expect(row).toBeVisible();
  if(process.env.E2E_SUPABASE==='true')await expect(row.locator('img')).toBeVisible();
  await row.getByRole('button',{name:'Editar',exact:true}).click();
  await page.getByLabel('Precio de venta (USD)').fill('10');
  await save(page);
  await expect(row).toContainText('$10.00');
});

test('las seis secciones de la referencia caben en escritorio y móvil',async({page},info)=>{
  await login(page);
  const views=['Resumen','Inventario','Promociones','Ventas','Deudas y fiados','Movimientos'];
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:width===390?844:900});
    for(const [index,view] of views.entries()){
      await page.getByRole('navigation').getByRole('link',{name:view,exact:true}).click();
      await expect(page.getByRole('heading',{level:1,name:view,exact:true})).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
      if(process.env.GYMVIBE_CAPTURE==='true')await page.screenshot({path:info.outputPath(width+'-'+index+'.png'),fullPage:true});
    }
  }
  await page.getByRole('button',{name:'Cerrar sesión',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Resumen',exact:true})).toBeVisible();
});

test('catálogo, combo especial y cancelación de separación desde los botones',async({page})=>{
  await login(page);
  const sku='KFIT-QA-'+crypto.randomUUID().slice(0,8).toUpperCase();
  const name='Shaker de verificación '+sku;
  await page.getByRole('navigation').getByRole('link',{name:'Inventario'}).click();
  await page.getByRole('button',{name:'Importar catálogo',exact:true}).click();
  await page.getByLabel('Archivo de catálogo').setInputFiles({
    name:'keepfit-qa.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify([{name,sku,category:'Accesorios',cost:9,supplier:'KeepFit'}])),
  });
  await save(page);
  await expect(page.getByRole('dialog')).not.toBeVisible();

  await page.getByRole('button',{name:'Agregar producto',exact:true}).first().click();
  await page.getByText('Catálogo de proveedores',{exact:true}).click();
  await page.getByRole('searchbox',{name:'Buscar en el catálogo'}).fill(sku);
  await page.getByRole('button',{name:new RegExp(name)}).click();
  await expect(page.getByLabel('Nombre del producto')).toHaveValue(name);
  await expect(page.getByLabel('Costo unitario (USD)')).toHaveValue('9');
  await page.getByLabel('Precio de venta (USD)').fill('20');
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText(/Ganancia por unidad \$11\.00.*55/);
  await page.getByLabel('Costo unitario (USD)').fill('10');
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText(/Ganancia por unidad \$10\.00.*50/);
  await save(page);
  await expect(page.getByRole('dialog')).not.toBeVisible();
  const inventoryProduct=page.getByRole('row').filter({hasText:sku});
  await expect(inventoryProduct).toContainText('Agotado');
  await inventoryProduct.getByRole('button',{name:'Ajustar stock'}).click();
  await page.getByRole('dialog').getByLabel('Cantidad',{exact:true}).fill('3');
  await save(page);
  await expect(page.getByRole('dialog')).not.toBeVisible();

  await page.getByRole('navigation').getByRole('link',{name:'Promociones',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Combos especiales',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Crear combo especial',exact:true}).click();
  const combo=page.getByRole('dialog',{name:'Crear combo especial',exact:true});
  const comboName='Combo especial '+sku;
  await combo.getByLabel('Nombre',{exact:true}).fill(comboName);
  await combo.getByLabel('Precio del combo (USD)',{exact:true}).fill('30');
  await combo.getByRole('button',{name:'Añadir producto',exact:true}).click();
  await combo.getByRole('combobox',{name:'Producto',exact:true}).selectOption({label:name+' · '+sku});
  await combo.getByLabel('Cantidad',{exact:true}).fill('2');
  await save(page);
  await expect(page.getByRole('heading',{name:comboName,exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Editar combo',exact:true}).click();
  await expect(page.getByLabel('Precio del combo (USD)')).toHaveValue('30');
  await page.getByRole('dialog').getByRole('button',{name:'Cancelar',exact:true}).click();
  await page.getByRole('navigation').getByRole('link',{name:'Ventas',exact:true}).click();
  await page.getByRole('button',{name:'Registrar venta',exact:true}).click();
  const sale=page.getByRole('dialog',{name:'Registrar venta',exact:true});
  await sale.getByRole('combobox',{name:'Producto',exact:true}).selectOption({label:name+' · '+sku});
  await sale.getByLabel('Cantidad',{exact:true}).fill('2');
  await sale.getByRole('combobox',{name:'Promoción',exact:true}).selectOption({label:comboName});
  await expect(sale.getByRole('status')).toContainText('Total estimado $30.00');
  await sale.getByRole('button',{name:'Cancelar',exact:true}).click();

  await page.getByRole('button',{name:'Separar productos',exact:true}).click();
  await page.getByRole('dialog').getByRole('combobox',{name:'Producto',exact:true}).selectOption({label:name+' · '+sku});
  await page.getByLabel('Cantidad',{exact:true}).fill('2');
  const client='Separación '+sku;
  await page.getByLabel('Nombre del cliente o proveedor').fill(client);
  await save(page);
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.getByRole('button',{name:'Separados',exact:true}).click();
  const reservation=page.getByRole('row').filter({hasText:client});
  await expect(reservation).toContainText('$40.00');
  await reservation.getByRole('button',{name:'Marcar como pagado'}).click();
  await save(page);
  await expect(reservation).toContainText('$0.00');
  await reservation.getByRole('button',{name:'Cancelar separación'}).click();
  await page.getByRole('button',{name:'Confirmar cancelación'}).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Registra la devolución del abono');
  await page.getByLabel('Confirmo que devolví el abono al cliente').check();
  await page.getByRole('button',{name:'Confirmar cancelación'}).click();
  await expect(reservation).toHaveCount(0);
  await page.getByRole('button',{name:'Todas',exact:true}).click();
  await expect(reservation).toContainText('Separación cancelada');
  await expect(reservation).toContainText('Devuelto $40.00');
  await page.getByRole('navigation').getByRole('link',{name:'Inventario'}).click();
  await expect(inventoryProduct).toContainText('3Mín.');
});
