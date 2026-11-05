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
  await page.route(`**/api/v1/comercios/${commerceId}/medios-pago`, route => route.fulfill({ json: { items: [{ id: 'efectivo', nombre: 'Efectivo', clase: 'efectivo', activo: true, version: 1 }, { id: 'debito', nombre: 'Débito', clase: 'otro', activo: true, version: 1 }, { id: 'credito', nombre: 'Crédito', clase: 'otro', activo: true, version: 1 }, { id: 'transferencia', nombre: 'Transferencia', clase: 'otro', activo: true, version: 1 }, { id: 'billetera', nombre: 'Billetera', clase: 'otro', activo: true, version: 1 }], total: 5, page: 1, page_size: 20 } }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/clientes**`, route => route.fulfill({ json: { items: [], siguiente_cursor: null } }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/eventos*`, route => route.fulfill({ json: { eventos: [], cursor: '1', recargar: false, hay_mas: false } }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/caja/cajas`, route => route.fulfill({ json: { cajas: [{ id: 'register1', nombre: 'Principal', activo: true }] } }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/caja/sesiones*`, route => route.fulfill({ json: { items: [], total: 0, page: 1, page_size: 20 } }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/sectores-cocina`, route => route.fulfill({ json: { sectores: [] } }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/caja/actual`, route => route.fulfill({ json: null }))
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
  const diners = page.getByLabel('Comensales')
  await expect(diners).toBeVisible()
  await diners.fill('3')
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

test('selecciona modificadores antes de agregar y conserva el adicional en el borrador', async ({ page }) => {
  await setup(page)
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/catalogo`, route => route.fulfill({ json: { ...catalog, grupos_modificadores: [
    { id: 'cook-group', producto_id: 'prod1', nombre: 'Punto', orden: 1, min_selecciones: 1, max_selecciones: 1, version: 1, opciones: [{ id: 'a-punto', nombre: 'A punto', adicional: '0.0000', activo: true, orden: 1 }] },
    { id: 'extra-group', producto_id: 'prod1', nombre: 'Extras', orden: 2, min_selecciones: 0, max_selecciones: 2, version: 1, opciones: [{ id: 'cheddar', nombre: 'Cheddar', adicional: '150.0000', activo: true, orden: 1 }] },
  ] } }))
  let current = { ...emptyOrder }
  let draftBody: Record<string, unknown> | undefined
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos`, async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: current.version > 1 ? [current] : [] })
    current = { ...emptyOrder, cuentas: [], version: 2 }; return route.fulfill({ status: 201, json: current })
  })
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos/order1`, route => route.fulfill({ json: current }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos/order1/borrador`, async route => {
    draftBody = route.request().postDataJSON() as Record<string, unknown>
    const item = { id: 'draft-item', variante_id: 'var1', descripcion_snapshot: 'Empanada · Unidad', cantidad: '1', importe: '1350.00', estado: 'activo', estado_cocina: 'sin_enviar', modificadores: [{ opcion_id: 'a-punto', nombre_snapshot: 'A punto', adicional: '0.0000' }, { opcion_id: 'cheddar', nombre_snapshot: 'Cheddar', adicional: '150.0000' }] }
    const round = { id: 'draft-round', estado: 'borrador', version: 3, creado_en: '2026-10-30T16:00:00Z', confirmado_en: null, subtotal: '1350.00', items: [item] }
    current = { ...current, version: 3, total: '1350.00', rondas: [round] }
    return route.fulfill({ json: current })
  })
  await page.getByRole('link', { name: /Mesa 4, Libre/ }).click()
  await page.getByLabel('Comensales').fill('2')
  await page.getByRole('button', { name: 'Abrir mesa' }).click()
  await page.getByRole('button', { name: /Empanada/ }).click()
  await expect(page.getByRole('dialog').last()).toBeVisible()
  await page.getByLabel('A punto').check()
  await page.getByLabel('Cheddar').check()
  await page.getByRole('button', { name: 'Agregar al consumo' }).click()
  await expect(page.getByText('Guardado', { exact: true })).toBeVisible()
  expect(draftBody).toMatchObject({ items: [{ variante_id: 'var1', cantidad: '1', modificadores: [{ opcion_id: 'a-punto', cantidad: 1 }, { opcion_id: 'cheddar', cantidad: 1 }] }] })
  await expect(page.getByText(/A punto · Cheddar/)).toBeVisible()
  await expect(page.getByText('ARS 1350.00', { exact: true }).first()).toBeVisible()
})

test('separa consumo entre cuentas sin duplicar y un pago parcial conserva la atención abierta', async ({ page }) => {
  await setup(page)
  const item = { id: 'item-confirmed', variante_id: 'var1', nombre: 'Empanada', descripcion_snapshot: 'Empanada · Unidad', cantidad: '2.000000', precio_unitario: '600.0000', importe: '1200.00', observaciones: null, estado: 'activo', estado_cocina: 'pendiente', asignaciones: [] as Array<{ cuenta_id: string; cantidad: string; importe: string }> }
  const round = { id: 'round1', estado: 'confirmada', version: 2, creado_en: '2026-10-30T15:00:00Z', confirmado_en: '2026-10-30T15:01:00Z', subtotal: '1200.00', items: [item] }
  let current: any = { ...emptyOrder }
  let nextAccount = 1
  let lastPayment: Record<string, unknown> | undefined
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/caja/actual`, route => route.fulfill({ json: { id: 'session1', sesion_id: 'session1', caja_id: 'register1', nombre: 'Principal', abierta_en: '2026-10-30T15:00:00Z', saldo_inicial: '0.00', efectivo_esperado: '0.00', version: 1 } }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos`, async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: current.version > 1 ? [current] : [] })
    current = { ...emptyOrder, version: 2, total: '1200.00', total_confirmado: '1200.00', total_sin_asignar: '1200.00', items: [item], rondas: [round], cuentas: [] }
    return route.fulfill({ status: 201, json: current })
  })
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos/order1`, route => route.fulfill({ json: current }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos/order1/cuentas`, async route => {
    const body = route.request().postDataJSON() as Record<string, unknown>
    expect(body.version_esperada_pedido).toBe(current.version)
    const account = { id: `account${nextAccount}`, numero: nextAccount, etiqueta: String(body.etiqueta ?? ''), comensal_nro: body.comensal_nro ?? null, estado: 'abierta', total: '0.00', abonado: '0.00', propina_pagada: '0.00', saldo: '0.00', version: 1 }
    nextAccount++; current = { ...current, version: current.version + 1, cuentas: [...current.cuentas, account] }
    return route.fulfill({ json: { cuenta_id: account.id, numero: account.numero, version: account.version } })
  })
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos/order1/cuentas/*/asignaciones`, async route => {
    const accountId = new URL(route.request().url()).pathname.split('/').at(-2)!
    const account = current.cuentas.find((value: any) => value.id === accountId)
    const body = route.request().postDataJSON() as { items: Array<{ item_id: string; cantidad: string }> }
    const amount = Number(body.items[0]?.cantidad ?? 0)
    current.items = [{ ...current.items[0], asignaciones: [...current.items[0].asignaciones.filter((assignment: any) => assignment.cuenta_id !== accountId), ...(amount ? [{ cuenta_id: accountId, cantidad: String(amount), importe: (amount * 600).toFixed(2) }] : [])] }]
    current.cuentas = current.cuentas.map((value: any) => value.id === accountId ? { ...value, total: (amount * 600).toFixed(2), saldo: (amount * 600).toFixed(2), version: value.version + 1 } : value)
    current.total_sin_asignar = (1200 - current.items[0].asignaciones.reduce((sum: number, assignment: any) => sum + Number(assignment.importe), 0)).toFixed(2)
    return route.fulfill({ json: { total_sin_asignar: current.total_sin_asignar } })
  })
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos/order1/cuentas/*/confirmar`, async route => {
    const accountId = new URL(route.request().url()).pathname.split('/').at(-2)!
    current.cuentas = current.cuentas.map((value: any) => value.id === accountId ? { ...value, estado: 'confirmada', version: value.version + 1 } : value)
    const account = current.cuentas.find((value: any) => value.id === accountId)
    return route.fulfill({ json: { pedido: current, cuenta: account } })
  })
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos/order1/cuentas/*/pagos`, async route => {
    lastPayment = route.request().postDataJSON() as Record<string, unknown>
    const accountId = new URL(route.request().url()).pathname.split('/').at(-2)!
    const body = lastPayment as { pagos: Array<{ medio_id: string; importe: string; propina?: string }> }
    current.cuentas = current.cuentas.map((value: any) => value.id === accountId ? { ...value, abonado: '300.00', propina_pagada: '25.00', saldo: '300.00', version: value.version + 1 } : value)
    const account = current.cuentas.find((value: any) => value.id === accountId)
    return route.fulfill({ json: { pedido: current, cuenta: account, pagos: body.pagos } })
  })
  await page.getByRole('link', { name: /Mesa 4, Libre/ }).click()
  await page.getByLabel('Comensales').fill('2')
  await page.getByRole('button', { name: 'Abrir mesa' }).click()
  await expect(page.getByRole('button', { name: 'Crear cuenta', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Dividir cuenta', exact: true }).click()
  await page.getByLabel('Etiqueta').fill('Cuenta A')
  await page.getByRole('button', { name: 'Crear cuenta' }).click()
  await expect(page.getByText('Cuenta A', { exact: true })).toBeVisible()
  await page.getByLabel('Cantidad para Cuenta A de Empanada').fill('1')
  await page.getByRole('button', { name: 'Guardar asignación' }).click()
  await expect(page.locator('.account-card').first().getByText('ARS 600.00').first()).toBeVisible()
  await page.getByLabel('Etiqueta').fill('Cuenta B')
  await page.getByRole('button', { name: 'Crear cuenta' }).click()
  await page.getByLabel('Cantidad para Cuenta B de Empanada').fill('1')
  await page.getByRole('button', { name: 'Guardar asignación' }).last().click()
  await expect(page.locator('.accounts-workspace').getByText('Consumo sin asignar:').locator('..')).toContainText('ARS 0.00')
  await page.getByRole('button', { name: 'Confirmar cuenta para cobro' }).first().click()
  await expect(page.getByRole('heading', { name: 'Cobrar esta cuenta' })).toBeVisible()
  await page.getByLabel('Importe').fill('300.00')
  await page.getByLabel('Propina').fill('25.00')
  await page.getByRole('button', { name: 'Registrar pago parcial' }).click()
  await expect(page.locator('.account-card').first().getByText('ARS 300.00').first()).toBeVisible()
  expect(lastPayment).toMatchObject({ cerrar: false, pagos: [{ medio_id: 'efectivo', importe: '300.00', propina: '25.00' }] })
  await page.reload()
  await expect(page.locator('.account-card').getByText('Cuenta B', { exact: true })).toBeVisible()
  await expect(page.getByText('abierta').last()).toBeVisible()
  await expect(page.locator('.account-card').getByText(/confirmada/).first()).toBeVisible()
})

test('el traslado autorizado vincula cuenta, cantidad, atenciones y motivo', async ({ page }) => {
  await setup(page)
  const sourceAccount = { id: 'source-account', numero: 1, etiqueta: 'Origen', comensal_nro: null, estado: 'abierta', total: '1200.00', abonado: '0.00', propina_pagada: '0.00', saldo: '1200.00', version: 2 }
  const destinationAccount = { id: 'destination-account', numero: 1, etiqueta: 'Destino', comensal_nro: null, estado: 'abierta', total: '0.00', abonado: '0.00', propina_pagada: '0.00', saldo: '0.00', version: 1 }
  const sourceItem = { id: 'source-item', variante_id: 'var1', nombre: 'Empanada', descripcion_snapshot: 'Empanada · Unidad', cantidad: '2.000000', precio_unitario: '600.0000', importe: '1200.00', observaciones: null, estado: 'activo', estado_cocina: 'pendiente', asignaciones: [{ cuenta_id: sourceAccount.id, cantidad: '2.000000', importe: '1200.00' }] }
  const source: any = { ...emptyOrder, id: 'source-order', numero: 51, version: 5, total: '1200.00', total_confirmado: '1200.00', total_sin_asignar: '0.00', items: [sourceItem], cuentas: [sourceAccount] }
  const destination: any = { ...emptyOrder, id: 'destination-order', numero: 52, version: 3, canal: 'mostrador', mesa_id: null, total: '0.00', cuentas: [destinationAccount] }
  let transferBody: Record<string, unknown> | undefined
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos`, route => route.fulfill({ json: [source, destination] }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos/source-order`, route => route.fulfill({ json: source }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos/destination-order`, route => route.fulfill({ json: destination }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos/source-order/traslados`, async route => { transferBody = route.request().postDataJSON() as Record<string, unknown>; source.traslados_salientes = [{ id: 'transfer1', pedido_destino_id: destination.id, pedido_destino_numero: destination.numero, motivo: 'Mesa solicita mover un producto', registrado_en: '2026-10-30T15:00:00Z', items: [{ item_id: 'source-item', cantidad: '1.000000', importe: '600.00', cuenta_origen_id: sourceAccount.id, cuenta_destino_id: destinationAccount.id }] }]; source.version += 1; source.items = [{ ...source.items[0], asignaciones: [{ ...source.items[0].asignaciones[0], cantidad: '1.000000', importe: '600.00' }] }]; source.cuentas = [{ ...source.cuentas[0], total: '600.00', saldo: '600.00', version: 3 }]; return route.fulfill({ json: { traslado_id: 'transfer1', origen: source, destino: destination, porciones: [] } }) })
  await page.goto(`${base}/mesas/table1`)
  await page.getByRole('button', { name: 'Trasladar consumo' }).click()
  await expect(page.getByRole('heading', { name: 'Trasladar consumo a otra atención' })).toBeVisible()
  await page.getByLabel('Atención de destino').selectOption(destination.id)
  await expect(page.getByLabel('Cuenta de destino')).toBeVisible()
  await page.getByLabel('Cantidad a trasladar').fill('1')
  await page.getByLabel('Motivo').fill('Mesa solicita mover un producto')
  await page.getByRole('button', { name: 'Confirmar traslado' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Consumo trasladado a la atención 52' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Consumo trasladado a otras atenciones' })).toContainText('Atención 52')
  await expect(page.getByRole('region', { name: 'Consumo trasladado a otras atenciones' })).toContainText('Mesa solicita mover un producto')
  expect(transferBody).toMatchObject({ version_esperada_origen: 5, version_esperada_destino: 3, pedido_destino_id: destination.id, motivo: 'Mesa solicita mover un producto', items: [{ item_id: 'source-item', cuenta_origen_id: sourceAccount.id, cantidad: '1', cuenta_destino_id: destinationAccount.id }] })
})

test('selecciona caja real y registra movimiento manual sin crear venta', async ({ page }) => {
  await setup(page)
  let cash: any = null
  let openingBody: Record<string, unknown> | undefined
  let movementBody: Record<string, unknown> | undefined
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/caja/cajas`, route => route.fulfill({ json: { cajas: [{ id: 'register1', nombre: 'Salón', activo: true }, { id: 'register2', nombre: 'Mostrador', activo: true }] } }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/caja/actual`, route => route.fulfill({ json: cash }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/caja/abrir`, async route => { openingBody = route.request().postDataJSON() as Record<string, unknown>; cash = { id: 'session1', sesion_id: 'session1', caja_id: 'register2', nombre: 'Mostrador', abierta_en: '2026-10-30T15:00:00Z', saldo_inicial: '100.00', efectivo_esperado: '100.00', version: 1 }; return route.fulfill({ json: cash }) })
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/caja/sesiones*`, route => route.fulfill({ json: { items: [], total: 0, page: 1, page_size: 20 } }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/caja/movimientos`, async route => { movementBody = route.request().postDataJSON() as Record<string, unknown>; return route.fulfill({ json: { movimiento: { id: 'movement1' }, esperado: '150.00', version: 2 } }) })
  await page.goto(`${base}/caja`)
  await page.getByLabel('Caja').selectOption('register2')
  await page.getByLabel('Saldo inicial').fill('100.00')
  await page.getByRole('button', { name: 'Abrir caja' }).click()
  await expect(page.getByText('SESIÓN ABIERTA', { exact: true })).toBeVisible()
  expect(openingBody).toEqual({ saldo_inicial: '100.00', caja_id: 'register2' })
  await page.getByLabel('Movimiento').selectOption('ingreso')
  await page.getByLabel('Medio').selectOption('efectivo')
  await page.getByLabel('Importe (ARS)').fill('50.00')
  await page.getByLabel('Motivo').fill('Cambio inicial de caja')
  await page.getByLabel('Referencia').fill('Vale 15')
  await page.getByRole('button', { name: 'Registrar ingreso' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Movimiento de caja registrado' })).toBeVisible()
  expect(movementBody).toEqual({ sesion_id: 'session1', version_esperada: 1, tipo: 'ingreso', medio_id: 'efectivo', importe: '50.00', motivo: 'Cambio inicial de caja', referencia: 'Vale 15' })
  expect(movementBody).not.toHaveProperty('pedido_id')
  expect(movementBody).not.toHaveProperty('pago_id')
})

test('cocina filtra por sector y muestra el tiempo transcurrido', async ({ page }) => {
  await setup(page)
  const ticket = { id: 'ticket1', numero: 8, pedido_id: 'order1', pedido_numero: 42, mesa_id: 'table1', salon_id: 'salon1', mesa_numero: 4, canal: 'salon', creada_en: new Date(Date.now() - 12 * 60_000).toISOString(), version_pedido: 4, items: [{ id: 'item1', variante_id: 'var1', nombre: 'Empanada', descripcion_snapshot: 'Empanada · Unidad', cantidad: '1', importe: '1200.00', observaciones: null, estado: 'activo', estado_cocina: 'pendiente', sector_id: 'bar1', sector_nombre_snapshot: 'Barra', modificadores: [{ nombre_snapshot: 'A punto', adicional: '0.0000' }] }] }
  let filteredBy = ''
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/sectores-cocina`, route => route.fulfill({ json: { sectores: [{ id: 'bar1', nombre: 'Barra', activo: true, version: 1 }, { id: 'kitchen1', nombre: 'Cocina', activo: true, version: 1 }] } }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/comandas**`, route => {
    const url = new URL(route.request().url()); filteredBy = url.searchParams.get('sector_id') ?? ''
    return route.fulfill({ json: filteredBy ? { items: [ticket], total: 1, page: 1, page_size: 100 } : [ticket] })
  })
  await page.goto(`${base}/cocina`)
  await expect(page.getByText('A punto')).toBeVisible()
  await page.getByLabel('Sector').selectOption('bar1')
  await expect.poll(() => filteredBy).toBe('bar1')
  await expect(page.getByText(/hace 12 min/)).toBeVisible()
})

test('administra sectores y guarda el mapeo real de producto a sector', async ({ page }) => {
  await setup(page)
  let sector = { id: 'bar1', nombre: 'Barra', activo: true, version: 2 }
  let currentCatalog = { ...catalog, productos: catalog.productos.map(product => ({ ...product, sector_id: sector.id, sector_nombre: sector.nombre, sector_version: 4 })) }
  let assignmentBody: Record<string, unknown> | undefined
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/sectores-cocina`, async route => route.fulfill({ json: { sectores: [sector, { id: 'kitchen1', nombre: 'Cocina', activo: true, version: 1 }] } }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/catalogo`, route => route.fulfill({ json: currentCatalog }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/sectores-cocina/new`, route => route.fulfill({ status: 201, json: { id: 'kitchen1', nombre: 'Cocina', activo: true, version: 1 } }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/sectores-cocina/${sector.id}`, async route => {
    const body = route.request().postDataJSON() as { nombre: string; activo: boolean; version_esperada: number }
    expect(body.version_esperada).toBe(2)
    sector = { ...sector, nombre: body.nombre, activo: body.activo, version: sector.version + 1 }
    return route.fulfill({ json: sector })
  })
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/productos/prod1/sector-cocina`, async route => {
    assignmentBody = route.request().postDataJSON() as Record<string, unknown>
    currentCatalog = { ...currentCatalog, productos: currentCatalog.productos.map(product => ({ ...product, sector_id: 'kitchen1', sector_nombre: 'Cocina', sector_version: 5 })) }
    return route.fulfill({ json: { producto_id: 'prod1', sector: { id: 'kitchen1', nombre: 'Cocina' }, version: 5 } })
  })
  await page.goto(`${base}?vista=cocina`)
  await expect(page.getByRole('heading', { name: 'Sectores de preparación' })).toBeVisible()
  await page.getByLabel('Sector de Empanada').selectOption('kitchen1')
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Sector de Empanada actualizado' })).toBeVisible()
  expect(assignmentBody).toEqual({ sector_id: 'kitchen1', version_esperada: 4 })
})

test('la precuenta muestra consumo confirmado e inicia impresión del navegador', async ({ page }) => {
  await setup(page)
  const item = { id: 'item1', variante_id: 'var1', nombre: 'Empanada', descripcion_snapshot: 'Empanada · Unidad', cantidad: '2', importe: '2400.00', observaciones: null, estado: 'activo', estado_cocina: 'entregado', asignaciones: [{ cuenta_id: 'account1', cuenta_numero: 1, cuenta_etiqueta: 'Cuenta A', cantidad: '1', importe: '1200.00' }, { cuenta_id: 'account2', cuenta_numero: 2, cuenta_etiqueta: 'Cuenta B', cantidad: '1', importe: '1200.00', pedido_origen_numero: 39 }], pedido_origen_numero: 39, comanda_origen_numero: 7 }
  const accounts = [{ id: 'account1', numero: 1, etiqueta: 'Cuenta A', comensal_nro: 1, estado: 'confirmada', total: '1200.00', abonado: '0.00', propina_pagada: '0.00', saldo: '1200.00', version: 1 }, { id: 'account2', numero: 2, etiqueta: 'Cuenta B', comensal_nro: null, estado: 'abierta', total: '1200.00', abonado: '0.00', propina_pagada: '0.00', saldo: '1200.00', version: 1 }]
  const current = { ...emptyOrder, estado: 'abierto', total: '2400.00', total_confirmado: '2400.00', total_sin_asignar: '0.00', items: [item], cuentas: accounts }
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos`, route => route.fulfill({ json: [current] }))
  await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/pedidos/order1`, route => route.fulfill({ json: current }))
  await page.goto(`${base}/mesas/table1`)
  await expect(page.getByRole('button', { name: 'Imprimir precuenta' })).toBeVisible()
  await expect(page.locator('.printable-bill')).toContainText('Mesa 4')
  await expect(page.locator('.printable-bill')).toContainText('ARS 2400.00')
  await expect(page.locator('.printable-bill')).toContainText('Cuenta A')
  await expect(page.locator('.printable-bill')).toContainText('Recibido de atención 39')
  await expect(page.locator('.printable-bill')).toContainText('Comanda 7')
  await page.evaluate(() => { (window as Window & { printCalls?: number }).print = () => { (window as Window & { printCalls?: number }).printCalls = ((window as Window & { printCalls?: number }).printCalls ?? 0) + 1 } })
  await page.getByRole('button', { name: 'Imprimir precuenta' }).click()
  expect(await page.evaluate(() => (window as Window & { printCalls?: number }).printCalls)).toBe(1)
})
