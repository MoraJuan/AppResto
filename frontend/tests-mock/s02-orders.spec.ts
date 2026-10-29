import { test, expect, type Page } from '@playwright/test'

const commerceId = 'commerce-s02'
const branchId = 'branch-s02'
const base = `/comercios/${commerceId}/sucursales/${branchId}`
const session = (role = 'propietario') => ({ csrf_token: 'csrf', usuario: { id: 'u1', nombre: 'Ana', email: 'ana@example.test' }, comercios: [{ id: commerceId, nombre: 'Resto', slug: 'resto', razon_social: null, cuit: null, moneda: 'ARS', estado: 'activo', rol: role }] })
const branch = { id: branchId, comercio_id: commerceId, nombre: 'Principal', direccion: null, zona_horaria: 'America/Argentina/Buenos_Aires', corte_dia_operativo: '00:00', activo: true }
const catalog = { sucursal: branch, categorias: [{ id: 'cat1', nombre: 'Platos', orden: 1, activo: true }], productos: [{ id: 'prod1', categoria_id: 'cat1', nombre: 'Empanada', descripcion: null, tipo: 'elaborado', activo: true, variantes: [{ id: 'var1', producto_id: 'prod1', nombre: 'Unidad', sku: null, unidad: 'unidad', activo: true, controla_stock: false }] }], ofertas: [{ id: 'offer1', variante_id: 'var1', precio: '1200.00', disponible: true, disponibilidad_efectiva: true }] }
const emptyOrder = { id: 'order1', numero: 42, canal: 'salon', estado: 'abierto', mesa_id: 'table1', version: 1, total: '0.0000', items: [], nombre_contacto: null, telefono_contacto: null, observaciones: null }
const table = { id: 'table1', numero: 4, capacidad: 4, estado_servicio: 'habilitada', activo: true, ocupacion: null }

async function setup(page: Page, role = 'propietario') {
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: session(role) }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/catalogo`, route => route.fulfill({ json: catalog }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/mesas`, route => route.fulfill({ json: [table] }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/eventos*`, route => route.fulfill({ json: { eventos: [], cursor: '1', recargar: false, hay_mas: false } }))
  await page.goto(`${base}?vista=categorias&filtro=activo`)
  await expect(page.getByRole('heading', { name: 'Catálogo de la sucursal' })).toBeVisible()
}

test('layout de sucursal conserva query y flujo pedido mantiene idempotencia, versión y borrador ante 409', async ({ page }) => {
  await setup(page)
  await expect(page).toHaveURL(/vista=categorias&filtro=activo/)
  let creates = 0
  const createAttempts: Array<{ key: string; body: string | null }> = []
  let orderReads = 0
  let patchBody: Record<string, unknown> | undefined
  let itemBody: Record<string, unknown> | undefined
  let currentOrder = emptyOrder
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos/order1`, async route => {
    if (route.request().method() === 'GET') { orderReads++; return route.fulfill({ json: { ...currentOrder, version: 2 } }) }
    patchBody = route.request().postDataJSON()
    return route.fulfill({ status: 409, json: { error: 'El pedido cambió.' } })
  })
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos`, async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: [currentOrder] })
    creates++
    createAttempts.push({ key: route.request().headers()['idempotency-key'], body: route.request().postData() })
    if (creates === 1) return route.abort()
    currentOrder = emptyOrder
    return route.fulfill({ status: 201, json: currentOrder })
  })
  await page.getByRole('link', { name: 'Mesas', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`${branchId}/mesas\\?vista=categorias&filtro=activo`))
  await expect(page.getByRole('heading', { name: '4', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Pedidos', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`${branchId}/pedidos\\?vista=categorias&filtro=activo`))

  await page.getByRole('button', { name: 'Nuevo pedido' }).click()
  await page.getByLabel('Mesa').selectOption('table1')
  await page.getByLabel('Nombre de contacto').fill('Mesa cuatro')
  await page.getByRole('button', { name: 'Crear pedido vacío' }).click()
  await expect(page.getByRole('alert')).toContainText('No pudimos conectar')
  await page.getByRole('button', { name: 'Reintentar creación' }).click()
  await expect(page.getByRole('heading', { name: 'Salón · Salón' })).toBeVisible()
  expect(createAttempts).toHaveLength(2)
  expect(createAttempts[0].key).toBeTruthy()
  expect(createAttempts[1]).toEqual(createAttempts[0])
  expect(JSON.parse(createAttempts[0].body!)).toEqual({ canal: 'salon', mesa_id: 'table1', nombre_contacto: 'Mesa cuatro', telefono_contacto: null, observaciones: null })

  await page.getByLabel('Nombre de contacto').fill('Borrador conservado')
  await page.getByRole('button', { name: 'Guardar datos del pedido' }).click()
  await expect(page.getByRole('button', { name: 'Recargar datos del servidor' })).toBeVisible()
  expect(patchBody).toEqual({ nombre_contacto: 'Borrador conservado', telefono_contacto: null, observaciones: null, version_esperada: 2 })
  await page.getByRole('button', { name: 'Recargar datos del servidor' }).click()
  await expect(page.getByLabel('Nombre de contacto')).toHaveValue('Borrador conservado')

  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos/order1/items`, async route => {
    itemBody = route.request().postDataJSON()
    currentOrder = { ...currentOrder, version: 3, nombre_contacto: 'Servidor', total: '2400.0000', items: [{ id: 'item1', variante_id: 'var1', nombre: 'Empanada · Unidad', cantidad: '2.123456', precio_unitario: '1200', importe: '2400.0000', observaciones: null, estado: 'activo' }] }
    return route.fulfill({ status: 201, json: currentOrder })
  })
  await page.getByLabel('Producto y presentación').selectOption('var1')
  await page.getByLabel('Cantidad', { exact: true }).fill('2.123456')
  await page.getByRole('button', { name: 'Agregar ítem' }).click()
  await expect(page.getByText('ARS 2400.0000').first()).toBeVisible()
  expect(itemBody).toEqual({ variante_id: 'var1', cantidad: '2.123456', observaciones: null, version_esperada: 2 })
  expect(patchBody).not.toHaveProperty('canal')
  expect(patchBody).not.toHaveProperty('mesa_id')
})

test('cocina puede consultar pedidos pero no crear, editar mesas ni modificar ítems', async ({ page }) => {
  await setup(page, 'cocina')
  await page.getByRole('link', { name: 'Mesas', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Nueva mesa' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Pedidos', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Nuevo pedido' })).toHaveCount(0)
})

test('propietario administra mesas, conserva ocupación como bloqueo y envía clave de idempotencia', async ({ page }) => {
  await setup(page)
  const occupiedTable = { id: 'table2', numero: 5, capacidad: 2, estado_servicio: 'habilitada', activo: true, ocupacion: { pedido_id: 'order-open', numero: 43 } }
  let rows = [table, occupiedTable]
  let createHeaders: Record<string, string> | undefined
  let createBody: Record<string, unknown> | undefined
  let patchHeaders: Record<string, string> | undefined
  let patchBody: Record<string, unknown> | undefined
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/mesas`, async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: rows })
    createHeaders = route.request().headers(); createBody = route.request().postDataJSON()
    const created = { id: 'table3', ...createBody }
    rows = [...rows, created as typeof table]
    return route.fulfill({ status: 201, json: created })
  })
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/mesas/table1`, async route => {
    patchHeaders = route.request().headers(); patchBody = route.request().postDataJSON()
    return route.fulfill({ json: { ...table, ...patchBody } })
  })
  await page.getByRole('link', { name: 'Mesas', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Mesa ocupada' })).toBeDisabled()
  await page.getByRole('button', { name: 'Nueva mesa' }).click()
  await page.getByLabel('Número').fill('8')
  await page.getByLabel('Capacidad').fill('3')
  await page.getByRole('button', { name: 'Crear mesa' }).click()
  await expect(page.getByRole('heading', { name: '8', exact: true })).toBeVisible()
  expect(createHeaders?.['idempotency-key']).toBeTruthy()
  expect(createBody).toEqual({ numero: 8, capacidad: 3, estado_servicio: 'habilitada', activo: true })
  const original = page.getByRole('article').filter({ has: page.getByRole('heading', { name: '4', exact: true }) })
  await original.getByRole('button', { name: 'Editar mesa' }).click()
  await page.getByLabel('Capacidad').fill('6')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  expect(patchHeaders?.['idempotency-key']).toBeTruthy()
  expect(patchBody).toEqual({ numero: 4, capacidad: 6, estado_servicio: 'habilitada', activo: true })
})

test('pedido de retiro no solicita mesa y su cancelación requiere un motivo y versión', async ({ page }) => {
  await setup(page, 'encargado')
  let createdBody: Record<string, unknown> | undefined
  let cancelBody: Record<string, unknown> | undefined
  let current = { ...emptyOrder, canal: 'retiro' as const, mesa_id: null, version: 4 }
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos`, async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: [current] })
    createdBody = route.request().postDataJSON()
    current = { ...current, id: 'order1' }
    return route.fulfill({ status: 201, json: current })
  })
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos/order1`, route => route.fulfill({ json: current }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos/order1/cancelar`, async route => {
    cancelBody = route.request().postDataJSON()
    current = { ...current, estado: 'cancelado' }
    return route.fulfill({ json: current })
  })
  await page.getByRole('link', { name: 'Pedidos', exact: true }).click()
  await page.getByRole('button', { name: 'Nuevo pedido' }).click()
  await page.getByRole('dialog').getByLabel('Canal').selectOption('retiro')
  await expect(page.getByLabel('Mesa')).toHaveCount(0)
  await page.getByLabel('Nombre de contacto').fill('Retira Juan')
  await page.getByRole('button', { name: 'Crear pedido vacío' }).click()
  await expect(page.getByRole('heading', { name: 'Retiro' })).toBeVisible()
  expect(createdBody).toEqual({ canal: 'retiro', mesa_id: null, nombre_contacto: 'Retira Juan', telefono_contacto: null, observaciones: null })
  await page.getByRole('button', { name: 'Cancelar pedido' }).click()
  await page.getByLabel('Motivo de cancelación').fill('El cliente desistió')
  await page.getByRole('button', { name: 'Cancelar pedido', exact: true }).last().click()
  await expect(page.getByText('Pedido cancelado.', { exact: true })).toBeVisible()
  expect(cancelBody).toEqual({ motivo: 'El cliente desistió', version_esperada: 4 })
  await expect(page.getByRole('button', { name: 'Cancelar pedido' })).toHaveCount(0)
})

test('el listado filtra pedidos por estado y canal con controles etiquetados', async ({ page }) => {
  await setup(page, 'cocina')
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos`, route => route.fulfill({ json: [
    { ...emptyOrder, id: 'open-salon', numero: 42 },
    { ...emptyOrder, id: 'cancel-counter', numero: 43, canal: 'mostrador', mesa_id: null, estado: 'cancelado' },
    { ...emptyOrder, id: 'closed-pickup', numero: 44, canal: 'retiro', mesa_id: null, estado: 'cerrado' },
  ] }))
  await page.getByRole('link', { name: 'Pedidos', exact: true }).click()
  await expect(page.getByRole('link', { name: /PEDIDO 42/ })).toBeVisible()
  await page.getByLabel('Canal').selectOption('mostrador')
  await expect(page.getByRole('link', { name: /PEDIDO 43/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /PEDIDO 42/ })).toHaveCount(0)
  await page.getByLabel('Estado').selectOption('abierto')
  await expect(page.getByRole('heading', { name: 'No hay pedidos con esos filtros' })).toBeVisible()
  await page.getByLabel('Estado').selectOption('cancelado')
  await expect(page.getByRole('link', { name: /PEDIDO 43/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /PEDIDO 44/ })).toHaveCount(0)
})
