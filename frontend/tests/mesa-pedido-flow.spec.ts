import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'
import { password } from './fixtures'

function fixtures() {
  const data = JSON.parse(readFileSync('test-results/fixtures.json', 'utf8')) as { service: { comercio_id: string; sucursal_id: string } }
  return data.service
}

async function login(page: Page) {
  await page.goto('/comercios')
  await page.getByLabel('Correo electrónico', { exact: true }).fill('service-web@example.test')
  await page.getByLabel('Contraseña', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Tus comercios', exact: true })).toBeVisible()
}

test('mesas: dos rondas, preparación, pagos mixtos parciales y cierre dejan libre la mesa', async ({ page }) => {
  const branch = fixtures()
  await login(page)
  await page.getByRole('link').filter({ hasText: 'resto-servicio' }).click()
  await page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Principal', exact: true }) }).getByRole('link', { name: 'Abrir software' }).click()

  await page.getByRole('button', { name: 'Categorías', exact: true }).click()
  await page.getByRole('button', { name: 'Nueva categoría', exact: true }).click()
  await page.getByLabel('Nombre de la categoría').fill('Flujo mesas')
  await page.getByLabel('Orden de la categoría').fill('1')
  await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Productos', exact: true }).click()
  await page.getByRole('button', { name: 'Nuevo producto', exact: true }).click()
  await page.getByLabel('Nombre del producto').fill('Plato flujo')
  await page.getByLabel('Categoría del producto').selectOption({ label: 'Flujo mesas' })
  await page.getByLabel('Tipo de producto').selectOption('elaborado')
  await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click()
  const product = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Plato flujo', exact: true }) })
  await product.getByRole('button', { name: /Precio y disponibilidad de Plato flujo/ }).click()
  await page.getByLabel('Precio final').fill('1200')
  await page.getByLabel('Disponible en esta sucursal').check()
  await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click()

  await page.getByRole('link', { name: 'Salones y mesas', exact: true }).click()
  await page.getByRole('button', { name: 'Nuevo salón', exact: true }).click()
  await page.getByLabel('Nombre del salón').fill('Terraza')
  await page.getByRole('button', { name: 'Crear salón', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Terraza' })).toBeVisible()
  await page.getByRole('button', { name: 'Agregar mesa', exact: true }).click()
  await page.getByLabel('Número de mesa').fill('31')
  await page.getByLabel('Nombre (opcional)').fill('Ventana')
  await page.getByLabel('Capacidad').fill('4')
  await page.getByRole('button', { name: 'Crear mesa', exact: true }).click()
  await page.getByRole('group', { name: 'Mesa 31, posición 1, 1' }).focus()
  await page.keyboard.press('ArrowRight')
  await page.getByRole('button', { name: 'Guardar distribución', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Distribución guardada.' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Mesa 31, posición 2, 1' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('group', { name: 'Mesa 31, posición 2, 1' })).toBeVisible()

  await page.getByRole('link', { name: 'Mesas', exact: true }).click()
  await page.getByRole('link', { name: /Mesa 31.*Libre/ }).click()
  await page.getByLabel('Comensales').fill('3')
  await page.getByLabel('Contacto (opcional)').fill('Reserva de prueba')
  await page.getByRole('button', { name: 'Abrir mesa', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Nueva ronda', exact: true })).toBeVisible()
  await page.screenshot({ path: 'test-results/mesas-panel-operativo.png', fullPage: true })
  for (let round = 0; round < 2; round++) {
    await page.getByRole('button', { name: /Plato flujo/ }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible()
    await page.getByRole('button', { name: /Confirmar pedido/ }).click()
    await expect(page.locator('.round-history-card')).toHaveCount(round + 1)
  }

  await page.getByRole('button', { name: 'Cerrar formulario', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('link', { name: 'Cocina', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Cocina', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Iniciar preparación' }).first().click()
  await page.getByRole('button', { name: 'Marcar listo' }).first().click()
  await page.getByRole('button', { name: 'Marcar entregado' }).first().click()

  await page.getByRole('link', { name: 'Caja', exact: true }).click()
  await page.getByLabel('Saldo inicial').fill('1000')
  await page.getByRole('button', { name: 'Abrir caja', exact: true }).click()
  await expect(page.getByText('SESIÓN ABIERTA')).toBeVisible()
  await page.getByRole('link', { name: 'Cobros', exact: true }).click()
  await page.getByRole('link', { name: 'Abrir cobro' }).click()
  await page.getByRole('button', { name: 'Cobrar', exact: true }).click()
  await page.getByRole('button', { name: 'Confirmar cuenta y continuar', exact: true }).click()

  await page.locator('#payment-amount-0').fill('500')
  await page.locator('#payment-cash-0').fill('500')
  await page.getByRole('button', { name: 'Agregar otro medio', exact: true }).click()
  await page.locator('#payment-amount-1').fill('500')
  await page.getByRole('button', { name: 'Registrar pago parcial', exact: true }).click()
  await expect(page.getByText('Saldo', { exact: true })).toBeVisible()
  await expect(page.getByText('ARS 1400.00', { exact: true })).toBeVisible()
  await page.locator('#payment-amount-0').fill('0')
  await page.locator('#payment-amount-1').fill('0')
  await page.getByRole('button', { name: 'Agregar otro medio', exact: true }).click()
  await page.locator('#payment-method-2').selectOption('debito')
  await page.locator('#payment-amount-2').fill('1400')
  await page.getByRole('button', { name: 'Cobrar y cerrar mesa', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`${branch.sucursal_id}/mesas`))
  await expect(page.getByRole('link', { name: /Mesa 31.*Libre/ })).toBeVisible()
})
