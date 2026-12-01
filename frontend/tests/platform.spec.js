import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { password, nginxOrigin } from './fixtures';
async function accessible(page) {
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
}
test('plataforma: alta, identidad existente, suspension y sesiones independientes', async ({ page }) => {
    await page.goto('/plataforma');
    await expect(page.getByRole('heading', { name: 'Ingresá a la plataforma' })).toBeVisible();
    await accessible(page);
    await page.getByLabel('Correo electrónico', { exact: true }).fill('platform-web@example.test');
    await page.getByLabel('Contraseña', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Comercios', exact: true })).toBeVisible();
    await accessible(page);
    await page.getByRole('link', { name: 'Nuevo comercio', exact: true }).click();
    await accessible(page);
    await page.getByLabel('Nombre del comercio').fill('Comercio plataforma web');
    await page.getByLabel('Slug', { exact: true }).fill('platform-browser');
    await page.getByLabel('Correo del propietario').fill('platform-browser-owner@example.test');
    await page.getByLabel('Nombre del propietario').fill('Browser owner');
    await page.getByLabel('Contraseña inicial').fill(password);
    await page.getByRole('button', { name: 'Crear comercio', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Comercio plataforma web', exact: true })).toBeVisible();
    await accessible(page);
    const trade = page.url().split('/').at(-1);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Comercio plataforma web', exact: true })).toBeVisible();
    const regular = await page.request.post('/api/v1/auth/login', {
        headers: { Origin: 'http://127.0.0.1:5174' },
        data: { email: 'platform-browser-owner@example.test', password },
    });
    expect(regular.status()).toBe(200);
    await page.getByRole('button', { name: 'Suspender comercio', exact: true }).click();
    await accessible(page);
    await page.getByLabel('Motivo').fill('Pausa manual');
    await page.getByRole('button', { name: 'Confirmar cambio', exact: true }).click();
    await expect(page.getByText('Este comercio está suspendido.', { exact: false })).toBeVisible();
    expect((await page.request.get(`/api/v1/comercios/${trade}`)).status()).toBe(403);
    await page.getByRole('button', { name: 'Reactivar comercio', exact: true }).click();
    await page.getByLabel('Motivo').fill('Acceso habilitado');
    await page.getByRole('button', { name: 'Confirmar cambio', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Suspender comercio', exact: true })).toBeVisible();
    expect((await page.request.get(`/api/v1/comercios/${trade}`)).status()).toBe(200);
    await page.getByRole('link', { name: 'Alta de comercio', exact: true }).click();
    await page.getByLabel('Nombre del comercio').fill('Segundo comercio plataforma');
    await page.getByLabel('Slug', { exact: true }).fill('platform-browser-second');
    await page.getByLabel('Tipo de cuenta').selectOption('existente');
    await expect(page.getByLabel('Contraseña inicial')).toHaveCount(0);
    await page.getByLabel('Correo del propietario').fill('platform-browser-owner@example.test');
    await page.getByRole('button', { name: 'Crear comercio', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Segundo comercio plataforma', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Volver a comercios', exact: false }).click();
    await page.getByLabel('Nombre o slug').fill('platform-browser');
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('2 comercios encontrados');
    await page.screenshot({ path: 'test-results/plataforma-desktop.png', fullPage: true });
    await page.setViewportSize({ width: 375, height: 812 });
    await accessible(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: 'test-results/plataforma-mobile.png', fullPage: true });
    await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Ingresá a la plataforma' })).toBeVisible();
    expect((await page.request.get('/api/v1/auth/session')).status()).toBe(200);
    expect((await page.request.get('/api/v1/plataforma/auth/session')).status()).toBe(401);
});
test('plataforma: ingreso y detalle en Nginx de produccion', async ({ page }) => {
    await page.goto(`${nginxOrigin}/plataforma`);
    await page.getByLabel('Correo electrónico', { exact: true }).fill('platform-web@example.test');
    await page.getByLabel('Contraseña', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Comercios', exact: true })).toBeVisible();
    await page.getByRole('link').filter({ hasText: 'platform-browser-second' }).click();
    await expect(page.getByRole('heading', { name: 'Segundo comercio plataforma', exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Segundo comercio plataforma', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
});
