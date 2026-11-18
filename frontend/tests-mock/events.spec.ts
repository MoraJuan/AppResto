import { test, expect, type Page } from '@playwright/test'

const commerceId = 'commerce-test'
const branchId = 'branch-test'
const workspace = `/comercios/${commerceId}/sucursales/${branchId}`
const session = {
 csrf_token: 'csrf-test',
 usuario: { id: 'user-test', nombre: 'Propietario', email: 'test@example.test' },
 comercios: [{ id: commerceId, nombre: 'Comercio test', slug: 'comercio-test', razon_social: null, cuit: null, moneda: 'ARS', estado: 'activo', rol: 'propietario' }],
}
const branch = { id: branchId, comercio_id: commerceId, nombre: 'Principal', direccion: null, zona_horaria: 'America/Argentina/Buenos_Aires', corte_dia_operativo: '00:00', activo: true }
const catalog = { sucursal: branch, categorias: [], productos: [], ofertas: [] }
const event = { id: 'evt-1', cursor: '11', tipo: 'actualizado', entidad: 'producto', entidad_id: 'p1', sucursal_id: branchId }

async function mockApp(page: Page) {
 await page.route('**/api/v1/auth/session', route => route.fulfill({ json: session }))
 await page.goto(workspace)
 await expect(page.getByRole('heading', { name: 'Catálogo de la sucursal' })).toBeVisible()
}

test('un evento nuevo invalida aunque recargar sea false y no invalida duplicados', async ({ page }) => {
 let catalogReads = 0
 let eventReads = 0
 await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/catalogo`, route => { catalogReads++; return route.fulfill({ json: catalog }) })
 await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/eventos*`, route => {
  const url = new URL(route.request().url()); const cursor = url.searchParams.get('cursor'); eventReads++
  if (!cursor) return route.fulfill({ json: { eventos: [], cursor: '10', recargar: false, hay_mas: false } })
  return route.fulfill({ json: { eventos: [event], cursor: '11', recargar: false, hay_mas: false } })
 })
 await mockApp(page)
 const initialCatalogReads = catalogReads
 await expect.poll(() => eventReads).toBeGreaterThanOrEqual(2)
 await expect.poll(() => catalogReads).toBe(initialCatalogReads + 1)
 const afterEventCatalogReads = catalogReads
 await page.waitForTimeout(3300)
 expect(catalogReads).toBe(afterEventCatalogReads)
})

test('un fallo de red fuerza recarga tras el siguiente polling correcto', async ({ page }) => {
 let catalogReads = 0
 let eventReads = 0
 await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/catalogo`, route => { catalogReads++; return route.fulfill({ json: catalog }) })
 await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/eventos*`, route => {
  eventReads++
  if (eventReads === 1) return route.abort()
  return route.fulfill({ json: { eventos: [], cursor: '12', recargar: false, hay_mas: false } })
 })
 await mockApp(page)
 const initialCatalogReads = catalogReads
 await expect.poll(() => eventReads).toBeGreaterThanOrEqual(2, { timeout: 7000 })
 await expect.poll(() => catalogReads).toBe(initialCatalogReads + 1)
})

test('resume aborta respuesta vieja y vuelve a consultar sin cursor', async ({ page }) => {
 let eventReads = 0
 let catalogReads = 0
 const cursors: (string | null)[] = []
 let releaseFirst!: () => void
 const firstHeld = new Promise<void>(resolve => { releaseFirst = resolve })
 await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/catalogo`, route => { catalogReads++; return route.fulfill({ json: catalog }) })
 await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/eventos*`, async route => {
  eventReads++
  cursors.push(new URL(route.request().url()).searchParams.get('cursor'))
  if (eventReads === 1) {
   await firstHeld
   return route.fulfill({ json: { eventos: [event], cursor: 'stale', recargar: true, hay_mas: false } }).catch(() => {})
  }
  return route.fulfill({ json: { eventos: [], cursor: 'fresh', recargar: false, hay_mas: false } })
 })
 await mockApp(page)
 await expect.poll(() => eventReads).toBe(1)
 const initialCatalogReads = catalogReads
 await page.evaluate(() => window.dispatchEvent(new Event('online')))
 await expect.poll(() => eventReads).toBe(2)
 expect(cursors).toEqual([null, null])
 releaseFirst()
 await page.waitForTimeout(100)
 expect(catalogReads).toBe(initialCatalogReads)
})

test('invalidar recursos conserva el borrador del diálogo abierto', async ({ page }) => {
 let catalogReads = 0; let eventReads = 0
 await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/catalogo`, route => { catalogReads++; return route.fulfill({ json: catalog }) })
 await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/eventos*`, route => {
  eventReads++
  if (eventReads === 1) return route.fulfill({ json: { eventos: [], cursor: '20', recargar: false, hay_mas: false } })
  return route.fulfill({ json: { eventos: [event], cursor: '21', recargar: false, hay_mas: false } })
 })
 await mockApp(page)
 await page.getByRole('button', { name: 'Categorías', exact: true }).click()
 await page.getByRole('button', { name: 'Nueva categoría', exact: true }).click()
 await page.getByLabel('Nombre de la categoría').fill('Borrador sin perder')
 const initialCatalogReads = catalogReads
 await expect.poll(() => eventReads).toBeGreaterThanOrEqual(2, { timeout: 5000 })
 await expect.poll(() => catalogReads).toBeGreaterThan(initialCatalogReads)
 await expect(page.getByRole('dialog')).toBeVisible()
 await expect(page.getByLabel('Nombre de la categoría')).toHaveValue('Borrador sin perder')
})

test('acceso de empleado usa una clave nueva cuando el usuario cambia el payload', async ({ page }) => {
 await page.route('**/eventos?*', route => route.fulfill({ json: { eventos: [], cursor: '0', recargar: false, hay_mas: false } }))
 const attempts: { key: string | undefined; body: string | null }[] = []
 let posts = 0
 await page.route(`**/api/v1/comercios/${commerceId}/sucursales/${branchId}/catalogo`, route => route.fulfill({ json: catalog }))
 await page.route(`**/api/v1/comercios/${commerceId}/miembros`, route => {
  if (route.request().method() === 'GET') return route.fulfill({ json: [] })
  posts++
  attempts.push({ key: route.request().headers()['idempotency-key'], body: route.request().postData() })
  if (posts === 1) return route.abort()
  return route.fulfill({ json: { id: 'member-new', comercio_id: commerceId, usuario_id: 'user-new', nombre: 'Empleado nuevo', email: 'empleado@example.test', rol: 'mozo', activo: true } })
 })
 await mockApp(page)
 await page.goto(`/comercios/${commerceId}/empleados`)
 await page.getByRole('button', { name: 'Dar acceso' }).click()
 await page.getByLabel('Correo electrónico').fill('empleado@example.test')
 await page.getByLabel('Nombre de la persona').fill('Empleado nuevo')
 await page.getByLabel('Contraseña inicial').fill('strong-password-123')
 await page.getByRole('button', { name: 'Crear acceso' }).click()
 await expect(page.getByRole('alert')).toBeVisible()
 await page.getByLabel('Correo electrónico').fill('empleado-editado@example.test')
 await page.getByRole('button', { name: 'Crear acceso' }).click()
 await expect(page.getByRole('dialog')).toHaveCount(0)
 expect(attempts).toHaveLength(2)
 expect(attempts[0].key).toBeTruthy()
 expect(attempts[1].key).not.toBe(attempts[0].key)
 expect(attempts[1].body).not.toBe(attempts[0].body)
})
