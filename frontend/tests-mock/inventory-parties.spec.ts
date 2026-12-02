import { expect, test, type Page } from '@playwright/test'

const commerce = 'commerce-inv'
const branch = 'branch-inv'
const base = `/api/v1/comercios/${commerce}/sucursales/${branch}`

async function apiModules(page: Page) {
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: { csrf_token: 'csrf-mock', usuario: { id: 'user-test', nombre: 'Test', email: 'test@example.test' }, comercios: [] } }))
  await page.goto('/')
  await page.evaluate(async () => {
    const client = await import('/src/shared/api/client.ts')
    client.setCsrfToken('csrf-mock')
  })
}

async function mountFeature(page: Page, modulePath: string, exportName: string, entry: 'stock' | 'partes' | 'selector', role = 'propietario') {
  await apiModules(page)
  await page.evaluate(async ({ modulePath, exportName, entry, role, commerceId, branchId }) => {
    const harness = await import('/src/testing/mountFeature.tsx')
    await harness.mountFeature(modulePath, exportName, entry, role, commerceId, branchId)
  }, { modulePath, exportName, entry, role, commerceId: commerce, branchId: branch })
  return
  await page.evaluate(async ({ modulePath, exportName, entry, role, commerceId, branchId }) => {
    const ReactModule = await import('/node_modules/.vite/deps/react.js')
    const React = ReactModule.default
    const ReactDOM = await import('/node_modules/.vite/deps/react-dom_client.js')
    const { createRoot } = ReactDOM.default
    const { createMemoryRouter, RouterProvider, Outlet } = await import('/node_modules/.vite/deps/react-router-dom.js')
    const feature = await import(modulePath)
    const component = React.createElement(feature[exportName], entry === 'selector' ? { commerceId, branchId, orderId: 'order-1', customerId: null, onAssigned: () => undefined } : undefined)
    const context = { id: commerceId, nombre: 'Resto de prueba', slug: 'resto', razon_social: null, cuit: null, moneda: 'ARS', estado: 'activo', rol: role }
    function ContextLayout() { return React.createElement(Outlet, { context }) }
    const router = createMemoryRouter([{ path: '/comercios/:commerceId/sucursales/:branchId', element: React.createElement(ContextLayout), children: [{ path: entry, element: component }] }], { initialEntries: [`/comercios/${commerceId}/sucursales/${branchId}/${entry}`] })
    const host = document.createElement('div')
    host.dataset.testHarness = entry
    document.body.appendChild(host)
    createRoot(host).render(React.createElement(RouterProvider, { router }))
  }, { modulePath, exportName, entry, role, commerceId: commerce, branchId: branch })
}

test('stock muestra saldo del libro, reintenta movimiento con la misma clave y recibe compra sin pago', async ({ page }) => {
  const requests: Array<{ path: string; method: string; key: string | undefined; body: unknown }> = []
  let movementAttempts = 0
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname + new URL(request.url()).search
    const body = request.postDataJSON?.() ?? null
    requests.push({ path, method: request.method(), key: request.headers()['idempotency-key'], body })
    if (path.startsWith(`${base}/stock/movimientos`) && request.method() === 'POST' && ++movementAttempts === 1) return route.abort('connectionreset')
    if (path.startsWith(`${base}/stock?`)) return route.fulfill({ json: { items: [{ id: 'stock-1', variante_id: 'variant-1', insumo_id: null, nombre: 'Café · 250 g', tipo: 'reventa', unidad: 'paquete', controla_stock: true, saldo: '8.000000' }], siguiente_cursor: null } })
    if (path === `${base}/stock/movimientos` && request.method() === 'POST') return route.fulfill({ status: 201, json: { id: 'movement-1', item_stock_id: 'stock-1', tipo: 'entrada', cantidad: '6', motivo: 'Recepción física' } })
    if (path === `${base}/compras` && request.method() === 'POST') return route.fulfill({ status: 201, json: { id: 'purchase-1', proveedor_id: 'supplier-1', proveedor_nombre_snapshot: 'Distribuidora Norte', estado: 'recibido', total: '7500.0000', lineas: [] } })
    return route.fulfill({ json: { items: [], siguiente_cursor: null } })
  })
  await apiModules(page)
  requests.length = 0
  const flow = await page.evaluate(async ({ commerceId, branchId }) => {
    const { inventoryApi, partiesApi } = await import('/src/features/inventory/api.ts')
    const balances = await inventoryApi.stock(commerceId, branchId, {}, new AbortController().signal)
    const movement = { variante_id: 'variant-1', tipo: 'entrada' as const, cantidad: '6', motivo: 'Recepción física' }
    let failed = false
    try { await inventoryApi.move(commerceId, branchId, movement) } catch { failed = true }
    const moved = await inventoryApi.move(commerceId, branchId, movement)
    const receipt = { proveedor_id: 'supplier-1', numero_documento: 'FC B 0002-0000081', lineas: [{ variante_id: 'variant-1', cantidad: '3', costo_unitario: '2500.00' }, { insumo_id: 'ingredient-1', cantidad: '1.5', costo_unitario: '120.00' }], observaciones: null }
    const purchase = await partiesApi.receive(commerceId, branchId, receipt)
    return { balances, failed, moved, receipt, purchase }
  }, { commerceId: commerce, branchId: branch })
  const { balances } = flow
  expect(balances.items[0]).toMatchObject({ nombre: 'Café · 250 g', saldo: '8.000000' })
  const movement = { variante_id: 'variant-1', tipo: 'entrada' as const, cantidad: '6', motivo: 'Recepción física' }
  expect(flow.failed).toBe(true)
  const attempts = requests.filter(r => r.path === `${base}/stock/movimientos` && r.method === 'POST')
  expect(attempts).toHaveLength(2)
  expect(attempts[0].key).toBeTruthy()
  expect(attempts[1]).toEqual(attempts[0])
  expect(attempts[0].body).toEqual(movement)

  const receipt = flow.receipt
  expect(flow.purchase).toMatchObject({ estado: 'recibido', total: '7500.0000' })
  const purchase = requests.find(r => r.path === `${base}/compras` && r.method === 'POST')!
  expect(purchase.body).toEqual(receipt)
  expect(purchase.key).toBeTruthy()
  expect(purchase.key).not.toBe(attempts[1].key)
  expect(JSON.stringify(purchase.body)).not.toMatch(/pago|caja|deuda/i)
})

test('ficha e historial de cliente usan rutas y nombres de campo del contrato', async ({ page }) => {
  const requests: Array<{ path: string; method: string; key: string | undefined; body: unknown }> = []
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname + new URL(request.url()).search
    requests.push({ path, method: request.method(), key: request.headers()['idempotency-key'], body: request.postDataJSON?.() ?? null })
    if (path === `${base}/clientes/customer-1` && request.method() === 'GET') return route.fulfill({ json: { id: 'customer-1', nombre: 'Marta Ruiz', telefono: '2645550123', email: 'marta@example.test', notas: 'Retira por mostrador', activo: true } })
    if (path.startsWith(`${base}/clientes/customer-1/ventas?`)) return route.fulfill({ json: { items: [{ id: 'sale-1', numero: 52, estado: 'cerrado', dia_operativo: '2026-10-30', creado_en: '2026-10-30T16:00:00Z', cerrado_en: null, cliente_nombre_snapshot: 'Marta Ruiz', cliente_telefono_snapshot: '2645550123', total: '3200.0000' }], siguiente_cursor: null } })
    if (request.method() === 'PATCH' && path === `${base}/clientes/customer-1`) return route.fulfill({ json: { id: 'customer-1', nombre: 'Marta R.', telefono: '2645550123', email: 'marta@example.test', notas: null, activo: true } })
    if (request.method() === 'POST' && path === `${base}/pedidos/order-1/cliente`) return route.fulfill({ json: { pedido_id: 'order-1', cliente_id: 'customer-1', cliente_nombre_snapshot: 'Marta R.', cliente_telefono_snapshot: '2645550123', version: 4 } })
    return route.fulfill({ json: { items: [], siguiente_cursor: null } })
  })
  await apiModules(page)
  requests.length = 0
  const result = await page.evaluate(async ({ commerceId, branchId }) => {
    const { partiesApi } = await import('/src/features/inventory/api.ts')
    const signal = new AbortController().signal
    const customer = await partiesApi.customer(commerceId, branchId, 'customer-1', signal)
    const sales = await partiesApi.customerSales(commerceId, branchId, customer.id, undefined, signal)
    const updated = await partiesApi.updateCustomer(commerceId, branchId, customer.id, { nombre: 'Marta R.', notas: null })
    const assignment = await partiesApi.linkOrderCustomer(commerceId, branchId, 'order-1', customer.id)
    return { customer, sales, updated, assignment }
  }, { commerceId: commerce, branchId: branch })
  const { customer, sales, updated, assignment } = result
  expect(customer.nombre).toBe('Marta Ruiz')
  expect(sales.items[0]).toMatchObject({ numero: 52, cliente_nombre_snapshot: 'Marta Ruiz', total: '3200.0000' })
  expect(updated.nombre).toBe('Marta R.')
  expect(assignment).toMatchObject({ pedido_id: 'order-1', cliente_id: 'customer-1', version: 4 })
  expect(requests.map(r => r.path)).toEqual([
    `${base}/clientes/customer-1`,
    `${base}/clientes/customer-1/ventas?limite=100`,
    `${base}/clientes/customer-1`,
    `${base}/pedidos/order-1/cliente`,
  ])
  const patch = requests[2]
  expect(patch.method).toBe('PATCH')
  expect(patch.body).toEqual({ nombre: 'Marta R.', notas: null })
  expect(patch.key).toBeTruthy()
  expect(requests[3]).toMatchObject({ method: 'POST', key: expect.any(String), body: { cliente_id: 'customer-1' } })
})

test('pantalla de stock renderiza saldos y registra una entrada con motivo e idempotencia', async ({ page }) => {
  const writes: Array<{ body: unknown; key: string | undefined }> = []
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname.endsWith('/auth/session')) return route.fulfill({ json: { csrf_token: 'csrf-mock', usuario: { id: 'user-test', nombre: 'Test', email: 'test@example.test' }, comercios: [] } })
    if (url.pathname === `${base}/stock/movimientos` && request.method() === 'POST') { writes.push({ body: request.postDataJSON(), key: request.headers()['idempotency-key'] }); return route.fulfill({ status: 201, json: { id: 'movement-2', tipo: 'entrada', cantidad: '4', motivo: 'Recepción verificada' } }) }
    if (url.pathname === `${base}/stock/movimientos`) return route.fulfill({ json: { items: [], siguiente_cursor: null } })
    if (url.pathname === `${base}/stock`) return route.fulfill({ json: { items: [{ id: 'stock-1', variante_id: 'variant-1', insumo_id: null, nombre: 'Café · Paquete', tipo: 'reventa', unidad: 'paquete', controla_stock: true, stock_minimo: '2', saldo: '1' }], siguiente_cursor: null } })
    if (url.pathname === `${base}/insumos`) return route.fulfill({ json: { items: [], siguiente_cursor: null } })
    if (url.pathname === `${base}/catalogo`) return route.fulfill({ json: { categorias: [], productos: [], ofertas: [] } })
    if (url.pathname === `${base}/recetas`) return route.fulfill({ json: [] })
    return route.fulfill({ json: { items: [], siguiente_cursor: null } })
  })
  await mountFeature(page, '/src/features/inventory/InventoryPage.tsx', 'InventoryPage', 'stock', 'encargado')
  await expect(page.getByRole('heading', { name: 'Stock e insumos' })).toBeVisible()
  await expect(page.getByText('Bajo mínimo', { exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Café · Paquete' })).toBeVisible()
  await page.getByRole('button', { name: 'Registrar movimiento' }).click()
  await page.getByLabel('Artículo de stock').selectOption('stock-1')
  await page.getByLabel('Cantidad').fill('4')
  await page.getByLabel('Motivo').fill('Recepción verificada')
  await page.getByRole('button', { name: 'Registrar movimiento' }).last().click()
  await expect(page.getByText('Movimiento registrado en el libro.')).toBeVisible()
  expect(writes).toEqual([{ body: { variante_id: 'variant-1', tipo: 'entrada', cantidad: '4', motivo: 'Recepción verificada' }, key: expect.any(String) }])
})

test('CustomerSelector monta en el contexto del pedido y asigna el cliente por la ruta contratada', async ({ page }) => {
  let assigned: { body: unknown; key: string | undefined } | undefined
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname.endsWith('/auth/session')) return route.fulfill({ json: { csrf_token: 'csrf-mock', usuario: { id: 'user-test', nombre: 'Test', email: 'test@example.test' }, comercios: [] } })
    if (url.pathname === `${base}/clientes`) return route.fulfill({ json: { items: [{ id: 'customer-1', nombre: 'Marta Ruiz', telefono: '2645550123', email: null, activo: true }], siguiente_cursor: null } })
    if (url.pathname === `${base}/pedidos/order-1/cliente` && request.method() === 'POST') { assigned = { body: request.postDataJSON(), key: request.headers()['idempotency-key'] }; return route.fulfill({ json: { pedido_id: 'order-1', cliente_id: 'customer-1', cliente_nombre_snapshot: 'Marta Ruiz', cliente_telefono_snapshot: '2645550123', version: 2 } }) }
    return route.fulfill({ json: { items: [], siguiente_cursor: null } })
  })
  await mountFeature(page, '/src/features/parties/CustomerSelector.tsx', 'CustomerSelector', 'selector', 'mozo')
  await page.getByRole('combobox', { name: 'Seleccionar cliente' }).selectOption('customer-1')
  await page.getByRole('button', { name: 'Guardar cliente' }).click()
  expect(assigned).toEqual({ body: { cliente_id: 'customer-1' }, key: expect.any(String) })
})

test('recetas usa productos e insumos reales y crea una versión inmutable con el contrato exacto', async ({ page }) => {
  const writes: Array<{ body: unknown; key: string | undefined }> = []
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname.endsWith('/auth/session')) return route.fulfill({ json: { csrf_token: 'csrf-mock', usuario: { id: 'user-test', nombre: 'Test', email: 'test@example.test' }, comercios: [] } })
    if (url.pathname === `${base}/catalogo`) return route.fulfill({ json: { sucursal: {}, categorias: [], ofertas: [], productos: [{ id: 'product-1', categoria_id: 'category-1', nombre: 'Tostado completo', tipo: 'elaborado', activo: true, variantes: [{ id: 'variant-1', producto_id: 'product-1', nombre: 'Unidad', sku: null, unidad: 'unidad', activo: true, controla_stock: false }] }] } })
    if (url.pathname === `${base}/insumos`) return route.fulfill({ json: { items: [{ id: 'ingredient-1', nombre: 'Queso', unidad_base: 'kg', stock_minimo: '0.5', activo: true }], siguiente_cursor: null } })
    if (url.pathname === `${base}/recetas` && request.method() === 'GET') return route.fulfill({ json: [] })
    if (url.pathname === `${base}/recetas` && request.method() === 'POST') { writes.push({ body: request.postDataJSON(), key: request.headers()['idempotency-key'] }); return route.fulfill({ status: 201, json: { id: 'recipe-1', variante_id: 'variant-1', numero_version: 1, activa: true, componentes: [] } }) }
    return route.fulfill({ json: { items: [], siguiente_cursor: null } })
  })
  await mountFeature(page, '/src/features/inventory/InventoryPage.tsx', 'InventoryPage', 'stock')
  await page.getByRole('button', { name: 'Recetas' }).click()
  await page.getByLabel('Producto y variante').selectOption('variant-1')
  await page.getByLabel('Ingrediente').selectOption('ingredient-1')
  await page.getByLabel('Cantidad por unidad').fill('0.125')
  await page.getByRole('button', { name: 'Agregar componente' }).click()
  await page.getByRole('button', { name: 'Guardar nueva versión' }).click()
  await expect(page.getByText('Nueva versión de receta creada.')).toBeVisible()
  expect(writes).toEqual([{ body: { variante_id: 'variant-1', componentes: [{ insumo_id: 'ingredient-1', cantidad: '0.125' }] }, key: expect.any(String) }])
})

test('fichas y recepción conectan clientes, proveedores y stock sin registrar pagos', async ({ page }) => {
  const writes: Array<{ path: string; method: string; body: unknown; key: string | undefined }> = []
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    if (path.endsWith('/auth/session')) return route.fulfill({ json: { csrf_token: 'csrf-mock', usuario: { id: 'user-test', nombre: 'Test', email: 'test@example.test' }, comercios: [] } })
    if (request.method() !== 'GET') writes.push({ path, method: request.method(), body: request.postDataJSON?.() ?? null, key: request.headers()['idempotency-key'] })
    if (path === `${base}/clientes`) return route.fulfill({ json: { items: [{ id: 'customer-1', nombre: 'Marta Ruiz', telefono: '2645550123', email: null, activo: true }], siguiente_cursor: null } })
    if (path === `${base}/clientes/customer-1`) return route.fulfill({ json: { id: 'customer-1', nombre: 'Marta Ruiz', telefono: '2645550123', email: null, notas: null, activo: true } })
    if (path === `${base}/clientes/customer-1/ventas`) return route.fulfill({ json: { items: [{ id: 'sale-1', numero: 52, estado: 'cerrado', dia_operativo: '2026-11-01', creado_en: '2026-11-01T18:00:00Z', cerrado_en: null, cliente_nombre_snapshot: 'Marta Ruiz', cliente_telefono_snapshot: '2645550123', total: '3200.0000' }], siguiente_cursor: null } })
    if (path === `${base}/proveedores`) return route.fulfill({ json: { items: [{ id: 'supplier-1', nombre: 'Distribuidora Norte', telefono: null, email: null, identificacion_fiscal: null, activo: true }], siguiente_cursor: null } })
    if (path === `${base}/proveedores/supplier-1`) return route.fulfill({ json: { id: 'supplier-1', nombre: 'Distribuidora Norte', telefono: null, email: null, identificacion_fiscal: null, notas: null, activo: true } })
    if (path === `${base}/proveedores/supplier-1/compras`) return route.fulfill({ json: { items: [], siguiente_cursor: null } })
    if (path === `${base}/stock`) return route.fulfill({ json: { items: [{ id: 'stock-1', variante_id: 'variant-1', insumo_id: null, nombre: 'Café · Tostado 250 g', tipo: 'reventa', unidad: 'paquete', controla_stock: true, stock_minimo: '0', saldo: '3' }], siguiente_cursor: null } })
    if (path === `${base}/insumos`) return route.fulfill({ json: { items: [{ id: 'ingredient-1', nombre: 'Harina', unidad_base: 'kg', stock_minimo: '1', activo: true }], siguiente_cursor: null } })
    if (path === `${base}/catalogo`) return route.fulfill({ json: { sucursal: {}, categorias: [], ofertas: [], productos: [{ id: 'product-1', categoria_id: 'category-1', nombre: 'Café', tipo: 'reventa', activo: true, variantes: [{ id: 'variant-1', producto_id: 'product-1', nombre: 'Tostado 250 g', sku: null, unidad: 'paquete', activo: true, controla_stock: false }] }] } })
    if (path === `${base}/compras` && request.method() === 'POST') return route.fulfill({ status: 201, json: { id: 'purchase-1', proveedor_id: 'supplier-1', proveedor_nombre_snapshot: 'Distribuidora Norte', numero_documento: 'FC B 2', estado: 'recibido', recibido_en: '2026-11-03T11:00:00Z', dia_operativo: '2026-11-03', total: '2700.0000', lineas: [] } })
    return route.fulfill({ json: { items: [], siguiente_cursor: null } })
  })
  await mountFeature(page, '/src/features/parties/PartiesPage.tsx', 'PartiesPage', 'partes', 'encargado')
  await page.getByRole('button', { name: 'Marta Ruiz' }).click()
  // Scope to the detail form: `.last()` can bind to the hidden "Agregar cliente" input before the detail loads.
  await page.locator('form.party-edit').getByLabel('Nombre', { exact: true }).fill('Marta R.')
  await page.getByRole('button', { name: 'Guardar ficha' }).click()
  await expect(page.getByText('Ficha de cliente actualizada.')).toBeVisible()
  await expect(page.getByText('Venta 52')).toBeVisible()

  await page.getByRole('button', { name: 'Compras' }).click()
  await page.getByRole('button', { name: 'Nueva recepción' }).last().click()
  await page.getByLabel('Proveedor').last().selectOption('supplier-1')
  await page.getByLabel('Número de documento').fill('FC B 2')
  await page.getByLabel('Producto o ingrediente').selectOption('variante:variant-1')
  await page.getByRole('button', { name: 'Agregar línea' }).click()
  await page.getByLabel('Producto o ingrediente').selectOption('insumo:ingredient-1')
  await page.getByRole('button', { name: 'Agregar línea' }).click()
  await page.getByLabel('Cantidad').nth(0).fill('2')
  await page.getByLabel('Costo unitario').nth(0).fill('1200')
  await page.getByLabel('Cantidad').nth(1).fill('0.5')
  await page.getByLabel('Costo unitario').nth(1).fill('600')
  await page.getByRole('button', { name: 'Confirmar recepción' }).click()
  await expect(page.getByText('Recepción registrada y stock actualizado.')).toBeVisible()
  const purchase = writes.find(write => write.path === `${base}/compras` && write.method === 'POST')!
  expect(purchase.body).toEqual({ proveedor_id: 'supplier-1', numero_documento: 'FC B 2', lineas: [{ variante_id: 'variant-1', cantidad: '2', costo_unitario: '1200' }, { insumo_id: 'ingredient-1', cantidad: '0.5', costo_unitario: '600' }], observaciones: null })
  expect(purchase.key).toBeTruthy()
  expect(JSON.stringify(purchase.body)).not.toMatch(/pago|caja|deuda/i)
})
