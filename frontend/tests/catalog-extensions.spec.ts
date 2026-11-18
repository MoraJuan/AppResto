import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { catalogExtensionsOwnerEmail, password } from './fixtures'

function catalogFixture() {
  return (JSON.parse(readFileSync('test-results/fixtures.json', 'utf8')) as { catalogExtensions: { comercio_id: string; sucursal_id: string } }).catalogExtensions
}

async function save(page: Page) {
  await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

test('S11 subcategorias y combos conservan composicion visible y snapshot despues de confirmar', async ({ page }) => {
  const catalog = catalogFixture()
  const branch = `/comercios/${catalog.comercio_id}/sucursales/${catalog.sucursal_id}`
  await page.goto('/comercios')
  await page.getByLabel('Correo electrónico', { exact: true }).fill(catalogExtensionsOwnerEmail)
  await page.getByLabel('Contraseña', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Tus comercios', exact: true })).toBeVisible()
  await page.getByRole('link').filter({ hasText: 'resto-extensiones-e2e' }).click()
  await page.getByRole('article').first().getByRole('link', { name: 'Abrir software' }).click()

  await page.getByRole('button', { name: 'Categorías', exact: true }).click()
  await page.getByRole('button', { name: 'Nueva categoría', exact: true }).click()
  await page.getByLabel('Nombre de la categoría').fill('S11 Principal')
  await page.getByLabel('Orden de la categoría').fill('10')
  await save(page)
  await page.getByRole('button', { name: 'Nueva categoría', exact: true }).click()
  await page.getByLabel('Nombre de la categoría').fill('S11 Combos')
  await page.getByLabel('Orden de la categoría').fill('11')
  await page.locator('#category-parent').selectOption({ label: 'S11 Principal' })
  await save(page)
  await expect(page.getByText('Subcategoría de S11 Principal')).toBeVisible()

  await page.getByRole('button', { name: 'Productos', exact: true }).click()
  await page.getByRole('button', { name: 'Nuevo producto', exact: true }).click()
  await page.getByLabel('Nombre del producto').fill('S11 Limonada')
  await page.locator('#product-category').selectOption({ label: '↳ S11 Combos' })
  await save(page)
  const component = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'S11 Limonada', exact: true }) })
  await expect(component).toContainText('Estándar')

  await page.getByRole('button', { name: 'Nuevo producto', exact: true }).click()
  await page.getByLabel('Nombre del producto').fill('S11 Dúo')
  await page.locator('#product-category').selectOption({ label: '↳ S11 Combos' })
  await page.getByLabel('Tipo de producto').selectOption('combo')
  await save(page)
  const combo = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'S11 Dúo', exact: true }) })
  await combo.getByRole('button', { name: 'Agregar componente', exact: true }).click()
  await combo.getByLabel('Componente 1', { exact: true }).selectOption({ label: 'S11 Limonada · Estándar' })
  await combo.getByLabel('Cantidad componente 1').fill('1')
  await combo.getByRole('button', { name: 'Guardar componentes', exact: true }).click()
  await expect(combo).toContainText('1 × S11 Limonada')
  await combo.getByRole('button', { name: /Precio y disponibilidad de S11 Dúo Estándar/ }).click()
  await page.getByLabel('Precio final').fill('2200')
  await save(page)
  await expect(combo).toContainText('ARS 2200.0000')

  await page.getByRole('link', { name: 'Salones y mesas', exact: true }).click()
  await page.getByRole('button', { name: 'Agregar mesa', exact: true }).click()
  await page.getByLabel('Número de mesa').fill('93')
  await page.getByLabel('Capacidad').fill('2')
  await page.getByRole('button', { name: 'Crear mesa', exact: true }).click()
  await page.getByRole('link', { name: 'Mesas', exact: true }).click()
  await page.getByRole('link', { name: /Mesa 93.*Libre/ }).click()
  await page.getByLabel('Comensales').fill('2')
  await page.getByRole('button', { name: 'Abrir mesa', exact: true }).click()
  const comboButton = page.getByRole('button', { name: /S11 Dúo/ })
  await expect(comboButton).toContainText('Incluye: 1 × S11 Limonada')
  await expect(comboButton).toContainText('ARS 2200.0000')
  await comboButton.click()
  await expect(page.getByRole('article').filter({ hasText: 'S11 Dúo' })).toContainText('ARS 2200.00')
  await page.getByRole('button', { name: /Confirmar pedido/ }).click()
  await expect(page.locator('.round-history')).toContainText('Incluye: 1 × S11 Limonada')

  await page.getByRole('link', { name: 'Catálogo', exact: true }).click()
  const confirmedCombo = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'S11 Dúo', exact: true }) })
  await confirmedCombo.getByLabel('Cantidad componente 1').fill('2')
  await confirmedCombo.getByRole('button', { name: 'Guardar componentes', exact: true }).click()
  await expect(confirmedCombo).toContainText('2 × S11 Limonada')
  await page.getByRole('link', { name: 'Mesas', exact: true }).click()
  await page.getByRole('link', { name: /Mesa 93.*Ocupada/ }).click()
  await expect(page.locator('.round-history')).toContainText('Incluye: 1 × S11 Limonada')
  await page.screenshot({ path: 'test-results/s11-combo-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 820, height: 1180 })
  await page.screenshot({ path: 'test-results/s11-combo-tablet.png', fullPage: true })
  expect(new URL(page.url()).pathname).toContain(branch)
})
