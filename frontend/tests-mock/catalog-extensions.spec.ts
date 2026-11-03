import { expect, test } from '@playwright/test'

test('categorías guardan subcategoría y componentes de combo usan ruta versionada', async ({ page }) => {
  const requests: Array<{ path: string; method: string; body: unknown; key: string | undefined; csrf: string | undefined }> = []
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    if (new URL(request.url()).pathname.endsWith('/auth/session')) return route.fulfill({ json: { csrf_token: 'csrf-mock', usuario: { id: 'user-1', nombre: 'Test', email: 'test@example.test' }, comercios: [] } })
    requests.push({ path: new URL(request.url()).pathname, method: request.method(), body: request.postDataJSON?.() ?? null, key: request.headers()['idempotency-key'], csrf: request.headers()['x-csrf-token'] })
    if (request.url().includes('/componentes-combo')) return route.fulfill({ json: { producto_id: 'combo-1', combo_version: 3, componentes: [{ variante_id: 'variant-1', nombre: 'Café - Unidad', cantidad: '2.000000' }] } })
    return route.fulfill({ json: { id: 'category-child', nombre: 'Bebidas frías', categoria_padre_id: 'category-main', orden: 2, activo: true } })
  })
  await page.goto('/')
  await page.evaluate(async () => (await import('/src/shared/api/client.ts')).setCsrfToken('csrf-mock'))
  const result = await page.evaluate(async () => {
    const { catalogApi } = await import('/src/features/catalog/api.ts')
    const category = await catalogApi.save('commerce-1', 'categorias', { nombre: 'Bebidas frías', categoria_padre_id: 'category-main', orden: 2, activo: true }, 'POST', 'category-key', JSON.stringify({ nombre: 'Bebidas frías', categoria_padre_id: 'category-main', orden: 2, activo: true }))
    const combo = await catalogApi.setComboComponents('commerce-1', 'branch-1', 'combo-1', 2, [{ variante_id: 'variant-1', cantidad: '2' }])
    return { category, combo }
  })
  expect(result.category).toMatchObject({ categoria_padre_id: 'category-main' })
  expect(result.combo).toMatchObject({ combo_version: 3, componentes: [{ variante_id: 'variant-1', cantidad: '2.000000' }] })
  expect(requests).toEqual([
    { path: '/api/v1/comercios/commerce-1/categorias', method: 'POST', body: { nombre: 'Bebidas frías', categoria_padre_id: 'category-main', orden: 2, activo: true }, key: 'category-key', csrf: 'csrf-mock' },
    { path: '/api/v1/comercios/commerce-1/sucursales/branch-1/productos/combo-1/componentes-combo', method: 'PUT', body: { version_esperada: 2, componentes: [{ variante_id: 'variant-1', cantidad: '2' }] }, key: expect.any(String), csrf: 'csrf-mock' },
  ])
})
