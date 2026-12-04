import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

async function login(page:Page,email='admin@example.test') {
  await page.goto('/');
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
});

test('rutas privadas, rol vendedor y uso en pantalla móvil',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/reportes');
  await expect(page).toHaveURL(/ingresar/);
  await login(page,'vendedor@example.test');
  await expect(page).toHaveURL(/inventario/);
  await expect(page.getByRole('navigation').getByRole('link',{name:'Reportes'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Agregar producto',exact:true})).toHaveCount(0);
  await page.goto('/reportes');
  await expect(page).toHaveURL(/inventario/);
  const fits=await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
  expect(fits).toBe(true);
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
  await expect(page).toHaveURL(/ingresar/);
});
