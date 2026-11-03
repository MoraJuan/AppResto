import { expect, test } from '@playwright/test'

const commerce = 'commerce-methods'
const branch = 'branch-methods'
const base = `/api/v1/comercios/${commerce}/sucursales/${branch}`
const customCashId = 'f44b49d0-449f-4956-ad4e-e9062a8f469c'

test('medios de pago custom mantienen clase inmutable, snapshot, propina y payload de caja', async ({ page }) => {
  const requests: Array<{ path: string; method: string; body: unknown; key: string | undefined; csrf: string | undefined }> = []
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path.endsWith('/auth/session')) return route.fulfill({ json: { csrf_token: 'csrf-methods', usuario: { id: 'user-1', nombre: 'Test', email: 'test@example.test' }, comercios: [] } })
    requests.push({ path, method: request.method(), body: request.postDataJSON?.() ?? null, key: request.headers()['idempotency-key'], csrf: request.headers()['x-csrf-token'] })
    if (path.endsWith('/medios-pago') && request.method() === 'GET') return route.fulfill({ json: { items: [{ id: 'efectivo', nombre: 'Efectivo', clase: 'efectivo', activo: true, version: 1 }, { id: customCashId, nombre: 'Efectivo evento', clase: 'efectivo', activo: true, version: 2 }, { id: 'debito', nombre: 'Debito', clase: 'otro', activo: true, version: 1 }], total: 3, page: 1, page_size: 20 } })
    if (path.endsWith('/medios-pago') && request.method() === 'POST') return route.fulfill({ status: 201, json: { id: 'custom-other', nombre: 'QR local', clase: 'otro', activo: true, version: 1 } })
    if (path.endsWith(`/medios-pago/${customCashId}`) && request.method() === 'PUT') return route.fulfill({ json: { id: customCashId, nombre: 'Efectivo evento', clase: 'efectivo', activo: true, version: 3 } })
    if (path.endsWith(`/medios-pago/${customCashId}`) && request.method() === 'DELETE') return route.fulfill({ status: 204 })
    if (path.endsWith('/pedidos/order-1/pagos') && request.method() === 'POST') return route.fulfill({ json: { pedido: {}, cuenta: {}, pagos: [{ id: 'pay-1', medio_id: customCashId, medio_nombre_snapshot: 'Efectivo evento', medio_clase_snapshot: 'efectivo', importe: '1000.00', efectivo_recibido: '1200.00', vuelto: '180.00' }] } })
    if (path.endsWith('/caja/movimientos') && request.method() === 'POST') return route.fulfill({ status: 201, json: { id: 'move-1', medio_id: 'debito', medio_nombre_snapshot: 'Debito', medio_clase_snapshot: 'otro', tipo: 'ingreso' } })
    return route.fulfill({ json: {} })
  })
  await page.goto('/')
  await page.evaluate(async () => (await import('/src/shared/api/client.ts')).setCsrfToken('csrf-methods'))
  const result = await page.evaluate(async ({ commerceId, branchId, customId }) => {
    const { serviceApi } = await import('/src/features/service/api.ts')
    const methods = await serviceApi.paymentMethods(commerceId, new AbortController().signal)
    const created = await serviceApi.createPaymentMethod(commerceId, { nombre: 'QR local', clase: 'otro' })
    const updated = await serviceApi.updatePaymentMethod(commerceId, customId, { version_esperada: 2, nombre: 'Efectivo evento' })
    await serviceApi.deactivatePaymentMethod(commerceId, customId, { version_esperada: 3 })
    const payment = await serviceApi.registerPayments(commerceId, branchId, 'order-1', { version_esperada: 5, pagos: [{ medio_id: customId, importe: '1000.00', efectivo_recibido: '1200.00', propina: '20.00' }], cerrar: false })
    const movement = await serviceApi.cashMovement(commerceId, branchId, { sesion_id: 'session-1', version_esperada: 7, tipo: 'ingreso', medio_id: 'debito', importe: '500.00', motivo: 'Ajuste de cierre' })
    return { methods, created, updated, payment, movement }
  }, { commerceId: commerce, branchId: branch, customId: customCashId })
  expect(result.methods.medios).toHaveLength(3)
  expect(result.created).toMatchObject({ clase: 'otro', nombre: 'QR local' })
  expect(result.updated).toMatchObject({ clase: 'efectivo', activo: true, version: 3 })
  expect(result.payment.pagos[0]).toMatchObject({ medio_nombre_snapshot: 'Efectivo evento', medio_clase_snapshot: 'efectivo', vuelto: '180.00' })
  expect(result.movement).toMatchObject({ medio_nombre_snapshot: 'Debito', medio_clase_snapshot: 'otro' })
  expect(requests).toEqual([
    { path: `/api/v1/comercios/${commerce}/medios-pago`, method: 'GET', body: null, key: undefined, csrf: undefined },
    { path: `/api/v1/comercios/${commerce}/medios-pago`, method: 'POST', body: { nombre: 'QR local', clase: 'otro' }, key: expect.any(String), csrf: 'csrf-methods' },
    { path: `/api/v1/comercios/${commerce}/medios-pago/${customCashId}`, method: 'PUT', body: { version_esperada: 2, nombre: 'Efectivo evento' }, key: expect.any(String), csrf: 'csrf-methods' },
    { path: `/api/v1/comercios/${commerce}/medios-pago/${customCashId}`, method: 'DELETE', body: { version_esperada: 3 }, key: expect.any(String), csrf: 'csrf-methods' },
    { path: `${base}/pedidos/order-1/pagos`, method: 'POST', body: { version_esperada: 5, pagos: [{ medio_id: customCashId, importe: '1000.00', efectivo_recibido: '1200.00', propina: '20.00' }], cerrar: false }, key: expect.any(String), csrf: 'csrf-methods' },
    { path: `${base}/caja/movimientos`, method: 'POST', body: { sesion_id: 'session-1', version_esperada: 7, tipo: 'ingreso', medio_id: 'debito', importe: '500.00', motivo: 'Ajuste de cierre' }, key: expect.any(String), csrf: 'csrf-methods' },
  ])
})
