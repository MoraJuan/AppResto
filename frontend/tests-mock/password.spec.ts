import { expect, test, type Page } from '@playwright/test'

const commerce = { id: 'commerce-password', nombre: 'Resto Clave', slug: 'resto-clave', razon_social: null, cuit: null, moneda: 'ARS', estado: 'activo', rol: 'propietario' }
type Sent = { path: string; method: string; body: unknown; csrf: string | undefined; key: string | undefined }

async function mockApi(page: Page, options: { forced: boolean }) {
  const state = { forced: options.forced }
  const sent: Sent[] = []
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path.endsWith('/auth/session')) return route.fulfill({ json: { csrf_token: 'csrf-password', usuario: { id: 'user-1', nombre: 'Ana', email: 'ana@example.test', estado: 'activo', debe_cambiar_password: state.forced }, comercios: [commerce] } })
    if (path.endsWith('/eventos')) return route.fulfill({ json: { eventos: [], cursor: '1', recargar: false, hay_mas: false } })
    if (request.method() !== 'GET') sent.push({ path, method: request.method(), body: request.postDataJSON(), csrf: request.headers()['x-csrf-token'], key: request.headers()['idempotency-key'] })
    if (path.endsWith('/auth/password')) {
      const body = request.postDataJSON() as { password_actual: string }
      if (body.password_actual === 'wrong-password') return route.fulfill({ status: 400, json: { error: 'La contraseña actual no es correcta' } })
      state.forced = false
      return route.fulfill({ status: 204 })
    }
    if (path.endsWith('/miembros') && request.method() === 'GET') return route.fulfill({ json: [
      { id: 'member-owner', comercio_id: commerce.id, usuario_id: 'user-1', nombre: 'Ana', email: 'ana@example.test', rol: 'propietario', activo: true },
      { id: 'member-2', comercio_id: commerce.id, usuario_id: 'user-2', nombre: 'Bruno', email: 'bruno@example.test', rol: 'mozo', activo: true },
    ] })
    if (path.endsWith('/miembros/member-2/password')) return route.fulfill({ json: { id: 'member-2', comercio_id: commerce.id, usuario_id: 'user-2', rol: 'mozo', activo: true } })
    if (path.endsWith('/sucursales')) return route.fulfill({ json: [] })
    return route.fulfill({ json: [] })
  })
  return sent
}

test('un restablecimiento obliga a cambiar la contraseña antes de entrar', async ({ page }) => {
  const sent = await mockApi(page, { forced: true })
  await page.goto('/comercios')
  await expect(page.getByRole('heading', { name: 'Cambiá tu contraseña' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Tus comercios' })).toHaveCount(0)

  await page.getByLabel('Contraseña temporal').fill('temporary-password-1')
  await page.getByLabel('Contraseña nueva', { exact: true }).fill('my-own-password-123')
  await page.getByLabel('Repetí la contraseña nueva').fill('different-password-1')
  await page.getByRole('button', { name: 'Cambiar contraseña', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('La confirmación no coincide')
  expect(sent).toEqual([])

  await page.getByLabel('Repetí la contraseña nueva').fill('my-own-password-123')
  await page.getByRole('button', { name: 'Cambiar contraseña', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Tus comercios' })).toBeVisible()
  expect(sent).toEqual([{ path: '/api/v1/auth/password', method: 'POST', body: { password_actual: 'temporary-password-1', password_nueva: 'my-own-password-123' }, csrf: 'csrf-password', key: undefined }])
})

test('un usuario con sesión cambia su contraseña desde su cuenta', async ({ page }) => {
  const sent = await mockApi(page, { forced: false })
  await page.goto('/comercios')
  await page.getByRole('link', { name: 'Cambiar contraseña' }).click()
  await expect(page.getByRole('heading', { name: 'Cambiar contraseña' })).toBeVisible()

  await page.getByLabel('Contraseña actual').fill('current-password-1')
  await page.getByLabel('Contraseña nueva', { exact: true }).fill('short')
  await page.getByLabel('Repetí la contraseña nueva').fill('short')
  await page.getByRole('button', { name: 'Cambiar contraseña', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('al menos 12 caracteres')
  expect(sent).toEqual([])

  await page.getByLabel('Contraseña actual').fill('wrong-password')
  await page.getByLabel('Contraseña nueva', { exact: true }).fill('a-brand-new-password')
  await page.getByLabel('Repetí la contraseña nueva').fill('a-brand-new-password')
  await page.getByRole('button', { name: 'Cambiar contraseña', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('La contraseña actual no es correcta')

  await page.getByLabel('Contraseña actual').fill('current-password-1')
  await page.getByRole('button', { name: 'Cambiar contraseña', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Contraseña actualizada' })).toBeVisible()
  await expect(page.getByLabel('Contraseña actual')).toHaveValue('')
  expect(sent.map(item => item.body)).toEqual([
    { password_actual: 'wrong-password', password_nueva: 'a-brand-new-password' },
    { password_actual: 'current-password-1', password_nueva: 'a-brand-new-password' },
  ])
})

test('el propietario restablece la contraseña de un empleado', async ({ page }) => {
  const sent = await mockApi(page, { forced: false })
  await page.goto(`/comercios/${commerce.id}/empleados`)
  await expect(page.getByRole('button', { name: 'Restablecer contraseña de Ana' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Restablecer contraseña de Bruno' }).click()
  const dialog = page.getByRole('dialog', { name: 'Restablecer contraseña' })
  await dialog.getByLabel('Contraseña temporal').fill('short')
  await dialog.getByRole('button', { name: 'Restablecer contraseña', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('al menos 12 caracteres')
  expect(sent).toEqual([])

  await dialog.getByLabel('Contraseña temporal').fill('temporary-password-1')
  await dialog.getByRole('button', { name: 'Restablecer contraseña', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Bruno tendrá que cambiarla' })).toBeVisible()
  expect(sent).toEqual([{ path: `/api/v1/comercios/${commerce.id}/miembros/member-2/password`, method: 'POST', body: { password: 'temporary-password-1' }, csrf: 'csrf-password', key: undefined }])
})
