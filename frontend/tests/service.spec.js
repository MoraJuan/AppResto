import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { password } from './fixtures';
function fixture() { const data = JSON.parse(readFileSync('test-results/fixtures.json', 'utf8')); return { a: data.service }; }
async function login(page) {
    await page.goto('/comercios');
    await page.getByLabel('Correo electrónico', { exact: true }).fill('service-web@example.test');
    await page.getByLabel('Contraseña', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Tus comercios' })).toBeVisible();
}
test('S02 real: mesa, pedido vacío, rondas con versión, anulación y liberación por motivo', async ({ page }) => {
    const { a } = fixture();
    const serviceWrites = [];
    page.on('request', request => {
        const url = new URL(request.url());
        if (url.pathname.includes(`/comercios/${a.comercio_id}/sucursales/${a.sucursal_id}/mesas`) || url.pathname.includes(`/comercios/${a.comercio_id}/sucursales/${a.sucursal_id}/pedidos`)) {
            if (request.method() !== 'GET')
                serviceWrites.push({ method: request.method(), url: url.pathname, key: request.headers()['idempotency-key'], body: request.postDataJSON() });
        }
    });
    await login(page);
    await page.getByRole('link').filter({ hasText: 'resto-servicio' }).click();
    await expect(page.getByRole('heading', { name: 'Sucursales', exact: true })).toBeVisible();
    await page.getByRole('article').first().getByRole('link', { name: 'Abrir software' }).click();
    await expect(page.getByRole('heading', { name: 'Catálogo de la sucursal' })).toBeVisible();
    await page.getByRole('button', { name: 'Categorías', exact: true }).click();
    await page.getByRole('button', { name: 'Nueva categoría' }).click();
    await page.getByLabel('Nombre de la categoría').fill('S02 prueba');
    await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Productos', exact: true }).click();
    await page.getByRole('button', { name: 'Nuevo producto' }).click();
    await page.getByLabel('Nombre del producto').fill('Producto S02');
    await page.getByLabel('Categoría del producto').selectOption({ label: 'S02 prueba' });
    await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click();
    const product = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Producto S02', exact: true }) });
    await product.getByRole('button', { name: 'Precio y disponibilidad de Producto S02 Estándar' }).click();
    await page.getByLabel('Precio final').fill('1250.50');
    await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('link', { name: 'Salones y mesas', exact: true }).click();
    await page.getByRole('button', { name: 'Agregar mesa' }).click();
    await page.getByLabel('Número de mesa').fill('77');
    await page.getByLabel('Capacidad').fill('4');
    await page.getByRole('button', { name: 'Crear mesa' }).click();
    await expect(page.getByRole('button', { name: 'Editar mesa 77' })).toBeVisible();
    await page.getByRole('link', { name: 'Pedidos', exact: true }).click();
    await page.getByRole('button', { name: 'Nuevo pedido' }).click();
    await page.getByLabel('Mesa').selectOption({ label: 'Mesa 77 · 4 personas' });
    await page.getByLabel('Nombre de contacto').fill('Cliente S02');
    await page.getByRole('button', { name: 'Crear pedido vacío' }).click();
    await expect(page.getByRole('heading', { name: 'Salón · Salón' })).toBeVisible();
    await expect(page.getByText('ARS 0.00', { exact: true })).toBeVisible();
    await page.getByLabel('Producto y presentación').selectOption({ label: 'Producto S02 · Estándar' });
    await page.getByLabel('Cantidad', { exact: true }).fill('1.123456');
    await page.getByRole('button', { name: 'Agregar ítem' }).click();
    await expect(page.getByRole('heading', { name: 'Producto S02 - Estándar', exact: true })).toBeVisible();
    const itemQuantity = page.getByLabel('Cantidad', { exact: true }).last();
    await itemQuantity.fill('2.123456');
    await page.getByLabel('Observaciones', { exact: true }).last().fill('Sin sal');
    await page.getByRole('button', { name: 'Guardar ítem' }).click();
    await expect(page.getByLabel('Observaciones', { exact: true }).last()).toHaveValue('Sin sal');
    await page.getByRole('button', { name: 'Anular ítem' }).click();
    await page.getByLabel('Motivo de anulación').fill('Se pidió una corrección');
    await page.getByRole('button', { name: 'Anular ítem', exact: true }).last().click();
    await expect(page.getByText('Ítem anulado.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar pedido' }).click();
    await page.getByLabel('Motivo de cancelación').fill('El cliente se retiró');
    await page.getByRole('button', { name: 'Cancelar pedido', exact: true }).last().click();
    await expect(page.getByText('Pedido cancelado.', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Mesas', exact: true }).click();
    const mesa = page.getByRole('link', { name: /Mesa 77.*Libre/ });
    await expect(mesa).toContainText('Libre');
    expect(serviceWrites.length).toBeGreaterThanOrEqual(6);
    expect(serviceWrites.every(write => Boolean(write.key))).toBe(true);
    const addRound = serviceWrites.find(write => write.url.endsWith('/items') && write.method === 'POST');
    expect(addRound?.body).toMatchObject({ variante_id: expect.any(String), cantidad: '1.123456', version_esperada: expect.any(Number) });
    const itemChange = serviceWrites.find(write => /\/items\/[^/]+$/.test(write.url) && write.method === 'PATCH');
    expect(itemChange?.body).toMatchObject({ cantidad: '2.123456', observaciones: 'Sin sal', version_esperada: expect.any(Number) });
    expect(serviceWrites.some(write => write.url.endsWith('/cancelar') && write.body.motivo === 'El cliente se retiró')).toBe(true);
    expect(serviceWrites.some(write => write.url.endsWith('/anular') && write.body.motivo === 'Se pidió una corrección')).toBe(true);
});
