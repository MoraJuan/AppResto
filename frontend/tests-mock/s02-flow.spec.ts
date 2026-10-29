import { test, expect, type Page } from '@playwright/test'

const commerceId = 'commerce-flow'
const branchId = 'branch-flow'
const base = `/comercios/${commerceId}/sucursales/${branchId}`
const session = { csrf_token: 'csrf', usuario: { id: 'u1', nombre: 'Ana', email: 'ana@example.test' }, comercios: [{ id: commerceId, nombre: 'Resto', slug: 'resto', razon_social: null, cuit: null, moneda: 'ARS', estado: 'activo', rol: 'propietario' }] }
const branch = { id: branchId, comercio_id: commerceId, nombre: 'Principal', direccion: null, zona_horaria: 'America/Argentina/Buenos_Aires', corte_dia_operativo: '00:00', activo: true }
const catalog = { sucursal: branch, categorias: [{ id: 'cat1', nombre: 'Platos', orden: 1, activo: true }], productos: [{ id: 'prod1', categoria_id: 'cat1', nombre: 'Empanada', descripcion: null, tipo: 'elaborado', activo: true, variantes: [{ id: 'var1', producto_id: 'prod1', nombre: 'Unidad', sku: 'EMP-01', unidad: 'unidad', activo: true, controla_stock: false }] }], ofertas: [{ id: 'offer1', variante_id: 'var1', precio: '1200.00', disponible: true, disponibilidad_efectiva: true }] }
const table = { id: 'table1', numero: 4, capacidad: 4, estado_servicio: 'habilitada', activo: true, salon_id: 'salon1', nombre: null, x: 0, y: 0, ocupada: false, pedido_abierto_id: null }
const salon = { id: 'salon1', nombre: 'Principal', orden: 1, activo: true, version_plano: 1, mesas: [table] }
const emptyOrder = { id: 'order1', numero: 42, canal: 'salon', estado: 'abierto', mesa_id: table.id, salon_id: salon.id, comensales: 3, camarero_id: null, abierto_en: '2026-10-29T16:00:00-03:00', cuenta_solicitada_en: null, cuenta_estado: 'abierta', total_confirmado: '0.00', pagado: '0.00', saldo: '0.00', version: 1, total: '0.00', items: [], rondas: [], nombre_contacto: null, telefono_contacto: null, observaciones: null }

test('caja sin sesión muestra apertura y registra el saldo inicial', async ({ page }) => {
  await setup(page)
  let cash: Record<string, unknown> | null = null
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/caja/actual`, route => route.fulfill({ json: cash }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/caja/abrir`, async route => {
    expect(route.request().postDataJSON()).toEqual({ saldo_inicial: '500.00' })
    expect(route.request().headers()['idempotency-key']).toBeTruthy()
    cash = { id: 'cash1', sesion_id: 'cash1', caja_id: 'register1', nombre: 'Principal', abierta_en: '2026-10-29T16:00:00Z', saldo_inicial: '500.00', efectivo_esperado: '500.00', version: 1 }
    await route.fulfill({ json: cash })
  })
  await page.goto(`${base}/caja`)
  await page.getByLabel('Saldo inicial').fill('500.00')
  await page.getByRole('button', { name: 'Abrir caja', exact: true }).click()
  await expect(page.getByText('SESIÓN ABIERTA', { exact: true })).toBeVisible()
})

async function setup(page: Page) {
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: session }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/catalogo`, route => route.fulfill({ json: catalog }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/salones`, route => route.fulfill({ json: [salon] }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/mesas`, route => route.fulfill({ json: [table] }))
  await page.route(`**/api/v1/comercios/${commerceId}/miembros`, route => route.fulfill({ json: [] }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/eventos*`, route => route.fulfill({ json: { eventos: [], cursor: '1', recargar: false, hay_mas: false } }))
  await page.goto(`${base}/mesas`)
}

test('abre mesa y conserva dos rondas distintas antes de mandarlas a cocina', async ({ page }) => {
  await setup(page)
  let current = { ...emptyOrder }
  let openedBody: Record<string, unknown> | undefined
  const draftWrites: Array<{ body: Record<string, unknown>; key?: string }> = []
  const confirmations: Record<string, unknown>[] = []
  const kitchenWrites: Record<string, unknown>[] = []
  let kitchenState = 'pendiente'
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos`, async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: current.version > 1 ? [current] : [] })
    openedBody = route.request().postDataJSON(); return route.fulfill({ status: 201, json: current })
  })
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos/order1`, async route => route.fulfill({ json: current }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos/order1/borrador`, async route => {
    const body = route.request().postDataJSON() as Record<string, unknown>; draftWrites.push({ body, key: route.request().headers()['idempotency-key'] })
    const items = (body.items as Array<{ variante_id: string; cantidad: string; observaciones?: string }>).map((item, index) => ({ id: `draft-item-${index}`, ...item, descripcion_snapshot: 'Empanada · Unidad', precio_unitario: '1200.00', importe: '1200.00', estado: 'activo', estado_cocina: 'sin_enviar' }))
    const round = { id: 'draft-round', estado: 'borrador', version: current.version, creado_en: '2026-10-29T16:01:00-03:00', confirmado_en: null, subtotal: String(items.length * 1200) + '.00', items }
    current = { ...current, version: current.version + 1, rondas: [...(current.rondas?.filter(round => round.estado !== 'borrador') ?? []), round], total: round.subtotal }
    return route.fulfill({ json: current })
  })
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos/order1/confirmar`, async route => {
    confirmations.push(route.request().postDataJSON())
    const draft = current.rondas?.find(round => round.estado === 'borrador')
    const confirmed = { ...draft, id: `round-${confirmations.length}`, estado: 'confirmada', confirmado_en: '2026-10-29T16:02:00-03:00', items: draft.items.map(item => ({ ...item, id: `item-${confirmations.length}`, estado_cocina: 'pendiente' })) }
    current = { ...current, version: current.version + 1, rondas: [...(current.rondas?.filter(round => round.estado !== 'borrador') ?? []), confirmed, { id: 'draft-round', estado: 'borrador', version: current.version + 1, creado_en: '2026-10-29T16:02:00-03:00', confirmado_en: null, subtotal: '0.00', items: [] }], total_confirmado: `${confirmations.length * 1200}.00`, total: `${confirmations.length * 1200}.00` }
    return route.fulfill({ json: current })
  })
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/comandas`, route => route.fulfill({ json: (current.rondas ?? []).filter(round => round.estado === 'confirmada').map((round, index) => ({ id: `ticket-${index + 1}`, numero: index + 1, pedido_id: current.id, pedido_numero: current.numero, mesa_id: current.mesa_id, salon_id: current.salon_id, mesa_numero: 4, canal: 'salon', creada_en: round.confirmado_en, version_pedido: current.version, items: round.items.map(item => item.id === 'item-1' ? { ...item, estado_cocina: kitchenState } : item) })) }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/comandas/ticket-1/items/item-1`, async route => {
    const body = route.request().postDataJSON() as Record<string, unknown>; kitchenWrites.push(body); kitchenState = String(body.estado_cocina)
    return route.fulfill({ json: { id: 'ticket-1', numero: 1, pedido_id: current.id, pedido_numero: current.numero, mesa_id: current.mesa_id, salon_id: current.salon_id, mesa_numero: 4, canal: 'salon', creada_en: '2026-10-29T16:02:00-03:00', version_pedido: current.version, items: [{ id: 'item-1', variante_id: 'var1', descripcion_snapshot: 'Empanada · Unidad', cantidad: '1', precio_unitario: '1200.00', importe: '1200.00', observaciones: null, estado: 'activo', estado_cocina: 'en_preparacion' }] } })
  })
  await page.getByRole('link', { name: /Mesa 4, Libre/ }).click()
  await page.getByLabel('Comensales').fill('3')
  await page.getByRole('button', { name: 'Abrir mesa' }).click()
  await expect(page.getByRole('heading', { name: 'Nueva ronda' })).toBeVisible()
  expect(openedBody).toEqual({ canal: 'salon', mesa_id: 'table1', comensales: 3, camarero_id: null, nombre_contacto: null, telefono_contacto: null, observaciones: null })
  for (let round = 0; round < 2; round++) {
    await page.getByRole('button', { name: /Empanada/ }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible()
    await page.getByRole('button', { name: /Confirmar pedido/ }).click()
    await expect(page.getByText(`Ronda round-${round + 1}`)).toBeVisible()
  }
  expect(confirmations).toHaveLength(2)
  expect(draftWrites).toHaveLength(2)
  expect(draftWrites.every(write => Boolean(write.key))).toBe(true)
  await page.getByRole('button', { name: 'Cerrar formulario' }).click()
  await page.goto(`${base}/cocina`)
  await expect(page.getByRole('heading', { name: 'Cocina', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Iniciar preparación' }).first().click()
  await expect(page.getByRole('button', { name: 'Marcar listo' }).first()).toBeVisible()
  expect(kitchenWrites[0]).toHaveProperty('estado_cocina', 'en_preparacion')
  expect(kitchenWrites[0]).toHaveProperty('version_esperada')
})
