import { test, expect, type Page } from '@playwright/test'

const commerceId = 'commerce-expenses'
const branchId = 'branch-expenses'
const base = `/comercios/${commerceId}/sucursales/${branchId}`
const session = { csrf_token: 'csrf-expenses', usuario: { id: 'cashier1', nombre: 'Caro', email: 'caro@example.test' }, comercios: [{ id: commerceId, nombre: 'Resto', slug: 'resto', razon_social: null, cuit: null, moneda: 'ARS', estado: 'activo', rol: 'cajero' }] }
const categories = [{ codigo: 'insumos', nombre: 'Insumos y mercadería' }, { codigo: 'servicios', nombre: 'Servicios' }, { codigo: 'otros', nombre: 'Otros' }]
const openedAt = '2026-12-01T12:00:00Z'

type Expense = Record<string, unknown> & { id: string; categoria: string; importe: string; estado: string }
const expense = (id: string, concepto: string, categoria: string, importe: string, medio: 'efectivo' | 'debito'): Expense => ({
  id, concepto, categoria, importe, medio_id: medio, medio_nombre_snapshot: medio === 'efectivo' ? 'Efectivo' : 'Débito', medio_clase_snapshot: medio === 'efectivo' ? 'efectivo' : 'otro',
  registrado_por_id: 'cashier1', responsable_nombre: 'Caro', fecha: '2026-12-01T13:00:00.000000Z', dia_operativo: '2026-12-01', sesion_caja_id: 'session1', movimiento_id: `move-${id}`, estado: 'vigente', reversion: null,
})

test('registra un gasto en la caja, lo lista con totales por categoría y lo revierte con motivo desde el detalle', async ({ page }) => {
  let expected = '1100.00'
  let version = 2
  const expenses: Expense[] = [expense('exp-old', 'Internet', 'servicios', '200.00', 'debito')]
  const listQueries: URLSearchParams[] = []
  const registered: Array<{ body: unknown; key?: string; csrf?: string }> = []
  const reverted: Array<{ path: string; body: unknown; key?: string }> = []
  await setup(page)
  await page.route(`**/api/v1${base}/caja/actual`, route => route.fulfill({ json: { id: 'session1', sesion_id: 'session1', caja_id: 'register1', nombre: 'Principal', abierta_en: openedAt, saldo_inicial: '1000.00', efectivo_esperado: expected, version } }))
  await page.route(`**/api/v1${base}/gastos**`, async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname.endsWith('/gastos/categorias')) return route.fulfill({ json: { items: categories } })
    if (url.pathname.endsWith('/gastos') && request.method() === 'GET') {
      listQueries.push(url.searchParams)
      const category = url.searchParams.get('categoria')
      const rows = expenses.filter(row => !category || row.categoria === category)
      const live = rows.filter(row => row.estado === 'vigente')
      const totals = { total: sum(live.map(row => row.importe)), cantidad: live.length, por_categoria: [...new Set(live.map(row => row.categoria))].sort().map(code => ({ categoria: code, total: sum(live.filter(row => row.categoria === code).map(row => row.importe)), cantidad: live.filter(row => row.categoria === code).length })) }
      // Two-row pages so "Cargar más" exercises the cursor.
      const start = url.searchParams.get('cursor') === 'cursor-2' ? 1 : 0
      const pageRows = url.searchParams.get('sesion_id') ? rows.slice(start, start + 1) : rows
      const next = url.searchParams.get('sesion_id') && start === 0 && rows.length > 1 ? 'cursor-2' : null
      return route.fulfill({ json: { items: pageRows, siguiente_cursor: next, totales: totals } })
    }
    if (url.pathname.endsWith('/gastos') && request.method() === 'POST') {
      const body = request.postDataJSON() as Record<string, string>
      registered.push({ body, key: request.headers()['idempotency-key'], csrf: request.headers()['x-csrf-token'] })
      const created = expense('exp-new', body.concepto, body.categoria, body.importe, 'efectivo')
      expenses.unshift(created)
      expected = '949.50'
      version = 3
      return route.fulfill({ status: 201, json: { ...created, version_sesion: 3 } })
    }
    if (url.pathname.endsWith('/revertir') && request.method() === 'POST') {
      const body = request.postDataJSON() as { motivo: string }
      reverted.push({ path: url.pathname, body, key: request.headers()['idempotency-key'] })
      const target = expenses.find(row => url.pathname.includes(`/gastos/${row.id}/`))!
      target.estado = 'revertido'
      target.reversion = { movimiento_id: 'move-revert', fecha: '2026-12-01T14:00:00Z', motivo: body.motivo, registrado_por_id: 'cashier1', sesion_caja_id: 'session1' }
      expected = '1100.00'
      return route.fulfill({ json: { ...target, version_sesion: 4 } })
    }
    return route.fulfill({ status: 404, json: { error: 'no mock' } })
  })
  await page.route(`**/api/v1${base}/caja/sesiones**`, route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/caja/sesiones/session1')) return route.fulfill({ json: { sesion: { id: 'session1', caja_id: 'register1', caja_nombre: 'Principal', abierta_por_id: 'cashier1', cerrada_por_id: null, abierta_en: openedAt, cerrada_en: null, saldo_inicial: '1000.00', efectivo_declarado: null, dia_operativo: '2026-12-01', version }, esperado: expected, declarado: null, diferencia: null, medios: {}, medios_detalle: [{ medio_id: 'efectivo', nombre: 'Efectivo', clase: 'efectivo', total: '-50.50' }], movimientos: [{ id: 'move-exp-new', origen: 'gasto', fecha: '2026-12-01T13:00:00Z', medio: 'efectivo', medio_nombre_snapshot: 'Efectivo', importe: '-150.50', registrado_por_id: 'cashier1', motivo: 'Verdulería' }], movimientos_total: 1, page: 1, page_size: 20 } })
    return route.fulfill({ json: { items: [], total: 0, page: 1, page_size: 20 } })
  })

  await page.goto(`${base}/caja`)
  await expect(page.getByText('Sesión abierta', { exact: true })).toBeVisible()
  const list = page.getByRole('region', { name: 'Gastos', exact: true })
  await expect(list.getByRole('cell', { name: 'Internet' })).toBeVisible()

  await page.getByLabel('Concepto').fill('  Verdulería ')
  await page.getByLabel('Categoría', { exact: true }).selectOption('insumos')
  await page.getByLabel('Pagado con').selectOption('efectivo')
  await page.getByLabel('Monto del gasto (ARS)').fill('150,50')
  await page.getByRole('button', { name: 'Registrar gasto' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Gasto registrado: Verdulería.' })).toBeVisible()
  expect(registered).toEqual([{ body: { sesion_id: 'session1', version_esperada: 2, concepto: 'Verdulería', categoria: 'insumos', medio_id: 'efectivo', importe: '150.50' }, key: expect.any(String), csrf: 'csrf-expenses' }])
  // The cash session reloads with the expected cash lowered by the cash expense.
  await expect(page.locator('.cash-session-card').getByText('ARS 949.50')).toBeVisible()
  await expect(list.getByRole('cell', { name: /Verdulería/ })).toBeVisible()
  const totals = list.locator('table.expense-totals')
  await expect(totals.getByRole('row', { name: /Insumos y mercadería 1 ARS 150.50/ })).toBeVisible()
  await expect(totals.getByRole('row', { name: /Servicios 1 ARS 200.00/ })).toBeVisible()
  await expect(list.locator('.badge')).toHaveText('ARS 350.50')

  await page.getByLabel('Filtrar categoría').selectOption('servicios')
  await page.getByLabel('Día inicial').fill('2026-12-01')
  await page.getByLabel('Día final').fill('2026-12-01')
  await expect.poll(() => listQueries.at(-1)?.toString()).toBe('categoria=servicios&desde=2026-12-01&hasta=2026-12-01&limite=20')
  await expect(list.getByRole('cell', { name: /Verdulería/ })).toHaveCount(0)

  await page.goto(`${base}/caja/sesiones/session1`)
  await expect(page.getByRole('cell', { name: 'Gasto', exact: true })).toBeVisible()
  const sessionList = page.getByRole('region', { name: 'Gastos de la sesión' })
  await expect(sessionList.getByRole('cell', { name: /Verdulería/ })).toBeVisible()
  expect(listQueries.at(-1)?.get('sesion_id')).toBe('session1')
  await sessionList.getByRole('button', { name: 'Cargar más gastos' }).click()
  await expect(sessionList.getByRole('cell', { name: /Internet/ })).toBeVisible()
  expect(listQueries.at(-1)?.get('cursor')).toBe('cursor-2')

  await sessionList.getByRole('row', { name: /Verdulería/ }).getByRole('button', { name: 'Revertir' }).click()
  const confirm = sessionList.getByRole('button', { name: 'Confirmar reversión' })
  await expect(confirm).toBeDisabled()
  await sessionList.getByLabel('Motivo de la reversión').fill('Cargado dos veces')
  await confirm.click()
  await expect(sessionList.getByRole('status').filter({ hasText: 'Gasto revertido.' })).toBeVisible()
  expect(reverted).toEqual([{ path: `/api/v1${base}/gastos/exp-new/revertir`, body: { motivo: 'Cargado dos veces' }, key: expect.any(String) }])
  await expect(sessionList.getByRole('cell', { name: /Revertido · Cargado dos veces/ })).toBeVisible()
  await expect(sessionList.getByRole('row', { name: /Verdulería/ }).getByRole('button', { name: 'Revertir' })).toHaveCount(0)
})

function sum(values: string[]) {
  const cents = values.reduce((total, value) => total + BigInt(value.replace('.', '')), 0n)
  const text = cents.toString().padStart(3, '0')
  return `${text.slice(0, -2)}.${text.slice(-2)}`
}

async function setup(page: Page) {
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: session }))
  await page.route(`**/api/v1/comercios/${commerceId}/medios-pago`, route => route.fulfill({ json: { items: [{ id: 'efectivo', nombre: 'Efectivo', clase: 'efectivo', activo: true, version: 1 }, { id: 'debito', nombre: 'Débito', clase: 'otro', activo: true, version: 1 }], total: 2, page: 1, page_size: 20 } }))
  await page.route(`**/api/v1${base}/catalogo`, route => route.fulfill({ json: { sucursal: { id: branchId, comercio_id: commerceId, nombre: 'Principal', direccion: null, zona_horaria: 'America/Argentina/Buenos_Aires', corte_dia_operativo: '00:00', activo: true }, categorias: [], productos: [], ofertas: [] } }))
  await page.route(`**/api/v1${base}/eventos*`, route => route.fulfill({ json: { eventos: [], cursor: '1', recargar: false, hay_mas: false } }))
  await page.route(`**/api/v1${base}/caja/cajas`, route => route.fulfill({ json: { cajas: [{ id: 'register1', nombre: 'Principal', activo: true }] } }))
}
