import { test, expect, type Page } from '@playwright/test'

const commerceId = 'commerce-refunds'
const branchId = 'branch-refunds'
const base = `/comercios/${commerceId}/sucursales/${branchId}`
const session = (rol: string) => ({ csrf_token: 'csrf-refunds', usuario: { id: 'owner1', nombre: 'Ana', email: 'ana@example.test' }, comercios: [{ id: commerceId, nombre: 'Resto', slug: 'resto', razon_social: null, cuit: null, moneda: 'ARS', estado: 'activo', rol }] })
const payment = { id: 'pay1', pedido_id: 'sale1', cuenta_id: 'account1', fecha: '2026-10-30T12:15:00-03:00', medio: 'efectivo', medio_id: 'efectivo', medio_nombre_snapshot: 'Efectivo', medio_clase_snapshot: 'efectivo', importe: '600.00', registrado_por_id: 'owner1', responsable_nombre: 'Ana', caja_id: 'cash-register', sesion_caja_id: 'session1', caja_nombre: 'Principal', tipo: 'cobro', estado: 'cobrado', pedido_numero: 91, nombre_contacto: 'Cliente', efectivo_recibido: '700.00', vuelto: '100.00', reembolsado: '0.00', reembolsable: '600.00', reembolsos: [] as unknown[] }

test('reembolsa parcial y total un pago con motivo, medio e idempotencia', async ({ page }) => {
  await setup(page, 'propietario')
  let current = structuredClone(payment)
  const posts: Array<{ body: Record<string, string>; key: string | undefined; csrf: string | undefined }> = []
  await page.route(`**/api/v1${base}/pagos/pay1**`, async route => {
    const request = route.request()
    if (request.method() === 'GET') return route.fulfill({ json: current })
    const body = request.postDataJSON() as Record<string, string>
    posts.push({ body, key: request.headers()['idempotency-key'], csrf: request.headers()['x-csrf-token'] })
    const remaining = Number(current.reembolsable)
    if (Number(body.importe) > remaining) return route.fulfill({ status: 409, json: { error: `El reembolso supera lo que queda del pago (${remaining.toFixed(2)})` } })
    const refund = { id: `refund${posts.length}`, fecha: '2026-10-30T13:00:00-03:00', importe: body.importe, motivo: body.motivo, medio_id: body.medio_id, medio_nombre_snapshot: body.medio_id === 'efectivo' ? 'Efectivo' : 'Transferencia', medio_clase_snapshot: body.medio_id === 'efectivo' ? 'efectivo' : 'otro', registrado_por_id: 'owner1' }
    const refunded = Number(current.reembolsado) + Number(body.importe)
    current = { ...current, reembolsado: refunded.toFixed(2), reembolsable: (600 - refunded).toFixed(2), reembolsos: [...current.reembolsos, refund] }
    return route.fulfill({ status: 201, json: { reembolso: { ...payment, ...refund, tipo: 'reembolso', estado: 'reembolso', pago_original_id: 'pay1' }, pago: current } })
  })

  await page.goto(`${base}/pagos/pay1`)
  await expect(page.getByRole('heading', { name: 'Pago', exact: true })).toBeVisible()
  await expect(page.getByText('Disponible para reembolsar')).toBeVisible()
  await page.getByRole('button', { name: 'Reembolsar' }).click()
  const dialog = page.getByRole('dialog', { name: 'Reembolsar pago' })
  await expect(dialog.getByLabel('Importe a reembolsar')).toHaveValue('600.00')
  await expect(dialog.getByLabel('Medio')).toHaveValue('efectivo')
  // More than what remains is blocked before reaching the server; the reason is mandatory.
  await dialog.getByLabel('Importe a reembolsar').fill('600.01')
  await expect(dialog.getByText('El reembolso no puede superar ARS 600.00.')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Confirmar reembolso' })).toBeDisabled()
  await dialog.getByLabel('Importe a reembolsar').fill('250,004')
  await expect(dialog.getByRole('button', { name: 'Confirmar reembolso' })).toBeDisabled()
  await dialog.getByLabel('Motivo').fill('Plato frío')
  await dialog.getByRole('button', { name: 'Confirmar reembolso' }).click()
  await expect(page.getByText('Reembolso registrado.')).toBeVisible()
  expect(posts[0]).toEqual({ body: { importe: '250.00', motivo: 'Plato frío', medio_id: 'efectivo' }, key: expect.any(String), csrf: 'csrf-refunds' })
  await expect(page.getByRole('cell', { name: 'Plato frío' })).toBeVisible()
  await expect(page.locator('.financial-facts').getByText('ARS 350.00')).toBeVisible()

  // The rest through another medium: a total refund hides the action.
  await page.getByRole('button', { name: 'Reembolsar' }).click()
  await expect(dialog.getByLabel('Importe a reembolsar')).toHaveValue('350.00')
  await dialog.getByLabel('Medio').selectOption('transferencia')
  await dialog.getByLabel('Motivo').fill('Cliente se retira')
  await dialog.getByRole('button', { name: 'Confirmar reembolso' }).click()
  await expect(page.getByText('Reembolso registrado.')).toBeVisible()
  expect(posts[1].body).toEqual({ importe: '350.00', motivo: 'Cliente se retira', medio_id: 'transferencia' })
  expect(posts[1].key).not.toBe(posts[0].key)
  await expect(page.getByRole('cell', { name: 'Cliente se retira' })).toBeVisible()
  await expect(page.locator('.financial-facts').getByText('ARS 0.00')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reembolsar' })).toHaveCount(0)
})

test('muestra el conflicto cuando otro reembolso dejó menos disponible', async ({ page }) => {
  await setup(page, 'encargado')
  await page.route(`**/api/v1${base}/pagos/pay1**`, route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: payment })
    return route.fulfill({ status: 409, json: { error: 'El reembolso supera lo que queda del pago' } })
  })
  await page.goto(`${base}/pagos/pay1`)
  await page.getByRole('button', { name: 'Reembolsar' }).click()
  const dialog = page.getByRole('dialog', { name: 'Reembolsar pago' })
  await dialog.getByLabel('Motivo').fill('Plato frío')
  await dialog.getByRole('button', { name: 'Confirmar reembolso' }).click()
  await expect(dialog.getByRole('alert')).toContainText('El reembolso supera lo que queda del pago')
  await expect(dialog).toBeVisible()
})

test('un cajero no ve la acción de reembolsar', async ({ page }) => {
  await setup(page, 'cajero')
  await page.route(`**/api/v1${base}/pagos/pay1**`, route => route.fulfill({ json: payment }))
  await page.goto(`${base}/pagos/pay1`)
  await expect(page.getByText('Disponible para reembolsar')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reembolsar' })).toHaveCount(0)
})

async function setup(page: Page, rol: string) {
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: session(rol) }))
  await page.route(`**/api/v1/comercios/${commerceId}/medios-pago`, route => route.fulfill({ json: { items: [{ id: 'efectivo', nombre: 'Efectivo', clase: 'efectivo', activo: true, version: 1 }, { id: 'debito', nombre: 'Débito', clase: 'otro', activo: true, version: 1 }, { id: 'transferencia', nombre: 'Transferencia', clase: 'otro', activo: true, version: 1 }], total: 3, page: 1, page_size: 20 } }))
  await page.route(`**/api/v1${base}/catalogo`, route => route.fulfill({ json: { sucursal: { id: branchId, comercio_id: commerceId, nombre: 'Principal', direccion: null, zona_horaria: 'America/Argentina/Buenos_Aires', corte_dia_operativo: '00:00', activo: true }, categorias: [], productos: [], ofertas: [] } }))
  await page.route(`**/api/v1${base}/eventos*`, route => route.fulfill({ json: { eventos: [], cursor: '1', recargar: false, hay_mas: false } }))
  await page.route(`**/api/v1${base}/caja/cajas`, route => route.fulfill({ json: { cajas: [{ id: 'cash-register', nombre: 'Principal', activo: true }] } }))
  await page.route(`**/api/v1${base}/caja/actual`, route => route.fulfill({ json: null }))
}
