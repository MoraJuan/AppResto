import { test, expect } from '@playwright/test'

test('captures the existing table workspace at desktop, tablet and mobile widths', async ({ page }) => {
  const commerce = { id: 'ui-commerce', nombre: 'Resto de prueba', slug: 'resto', razon_social: null, cuit: null, moneda: 'ARS', estado: 'activo', rol: 'propietario' }
  const branch = { id: 'ui-branch', comercio_id: commerce.id, nombre: 'Sucursal centro', direccion: null, zona_horaria: 'America/Argentina/Buenos_Aires', corte_dia_operativo: '00:00', activo: true }
  const table = { id: 'ui-table', numero: 4, capacidad: 4, estado_servicio: 'habilitada', activo: true, salon_id: 'ui-salon', nombre: null, x: 0, y: 0, ocupada: false, pedido_abierto_id: null }
  const product = { id: 'ui-product', categoria_id: 'ui-category', nombre: 'Empanada', descripcion: null, tipo: 'elaborado', activo: true, variantes: [{ id: 'ui-variant', producto_id: 'ui-product', nombre: 'Unidad', sku: 'EMP-01', unidad: 'unidad', activo: true, controla_stock: false }] }
  const order = { id: 'ui-order', numero: 1, canal: 'salon', estado: 'abierto', mesa_id: table.id, salon_id: 'ui-salon', comensales: 2, camarero_id: null, abierto_en: '2026-11-03T16:00:00-03:00', cuenta_solicitada_en: null, cuenta_estado: 'abierta', total_confirmado: '0.00', pagado: '0.00', saldo: '0.00', version: 1, total: '0.00', items: [], rondas: [], nombre_contacto: null, telefono_contacto: null, observaciones: null }
  let orderCreated = false
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: { csrf_token: 'ui', usuario: { id: 'ui-user', nombre: 'Ana', email: 'ana@example.test' }, comercios: [commerce] } }))
  await page.route(`**/api/v1/comercios/${commerce.id}/sucursales/${branch.id}/catalogo`, route => route.fulfill({ json: { sucursal: branch, categorias: [{ id: 'ui-category', nombre: 'Platos', orden: 1, activo: true }], productos: [product], ofertas: [{ id: 'ui-offer', variante_id: 'ui-variant', precio: '1200.00', disponible: true, disponibilidad_efectiva: true }], grupos_modificadores: [{ id: 'ui-group', producto_id: product.id, nombre: 'Punto', orden: 1, min_selecciones: 1, max_selecciones: 1, version: 1, opciones: [{ id: 'ui-option', nombre: 'A punto', adicional: '0.0000', activo: true, orden: 1 }] }] } }))
  await page.route(`**/api/v1/comercios/${commerce.id}/sucursales/${branch.id}/mesas`, route => route.fulfill({ json: [table] }))
  await page.route(`**/api/v1/comercios/${commerce.id}/sucursales/${branch.id}/salones`, route => route.fulfill({ json: [{ id: 'ui-salon', nombre: 'Principal', orden: 1, activo: true, version_plano: 1, mesas: [table] }] }))
  await page.route(`**/api/v1/comercios/${commerce.id}/sucursales/${branch.id}/pedidos`, route => route.request().method() === 'POST' ? (orderCreated = true, route.fulfill({ status: 201, json: order })) : route.fulfill({ json: orderCreated ? [order] : [] }))
  await page.route(`**/api/v1/comercios/${commerce.id}/sucursales/${branch.id}/pedidos/${order.id}`, route => route.fulfill({ json: order }))
  await page.route(`**/api/v1/comercios/${commerce.id}/miembros`, route => route.fulfill({ json: [] }))
  await page.route(`**/api/v1/comercios/${commerce.id}/medios-pago`, route => route.fulfill({ json: { items: [] } }))
  await page.route(`**/api/v1/comercios/${commerce.id}/sucursales/${branch.id}/clientes**`, route => route.fulfill({ json: { items: [], siguiente_cursor: null } }))
  await page.route(`**/api/v1/comercios/${commerce.id}/sucursales/${branch.id}/caja/cajas`, route => route.fulfill({ json: { cajas: [] } }))
  await page.route(`**/api/v1/comercios/${commerce.id}/sucursales/${branch.id}/eventos*`, route => route.fulfill({ json: { eventos: [], cursor: '1', recargar: false, hay_mas: false } }))
  await page.route(`**/api/v1/comercios/${commerce.id}/sucursales/${branch.id}/caja/actual`, route => route.fulfill({ json: null }))
  await page.goto(`/comercios/${commerce.id}/sucursales/${branch.id}/mesas`)
  await expect(page.getByRole('heading', { name: 'Mesas' })).toBeVisible()

  for (const [width, height, label] of [[1440, 1000, 'desktop'], [768, 1024, 'tablet'], [375, 812, 'mobile']] as const) {
    await page.setViewportSize({ width, height })
    if (width !== 1440) await page.reload()
    const menu = page.getByRole('button', { name: 'Menú' })
    if (width >= 1200) await expect(menu).toBeHidden()
    else await expect(menu).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineWidth)).toBe('3px')
    await page.screenshot({ path: `ui-review/${width}-${label}.png`, fullPage: true })
  }

  await page.getByRole('link', { name: /Mesa 4, Libre/ }).click()
  const diners = page.getByLabel('Comensales')
  await expect(diners).toBeVisible()
  await diners.focus()
  expect(await diners.evaluate(element => getComputedStyle(element).outlineWidth)).toBe('3px')
  await diners.fill('2')
  await page.getByRole('button', { name: 'Abrir mesa' }).click()
  await expect(page.getByRole('heading', { name: 'Nueva ronda' })).toBeVisible()
  await page.getByRole('button', { name: /Empanada/ }).click()
  await expect(page.getByRole('region', { name: 'Elegir opciones' })).toBeVisible()
  expect(await page.locator('dialog[open]').count()).toBe(1)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('region', { name: 'Elegir opciones' })).toHaveCount(0)
  expect(await page.locator('dialog[open]').count()).toBe(1)
  await page.locator('dialog[open]').evaluate(element => { element.scrollTop = 0 })
  await page.screenshot({ path: 'ui-review/375-order-drawer.png', fullPage: true })
  const confirm = page.getByRole('button', { name: /Confirmar pedido/ })
  await confirm.scrollIntoViewIfNeeded()
  await expect(confirm).toBeInViewport()
  await page.screenshot({ path: 'ui-review/375-order-actions.png', fullPage: true })
})
