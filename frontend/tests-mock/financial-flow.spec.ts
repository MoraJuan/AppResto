import { test, expect, type Page } from '@playwright/test'

const commerceId = 'commerce-financial'
const branchId = 'branch-financial'
const base = `/comercios/${commerceId}/sucursales/${branchId}`
const session = { csrf_token: 'csrf', usuario: { id: 'owner1', nombre: 'Ana', email: 'ana@example.test' }, comercios: [{ id: commerceId, nombre: 'Resto', slug: 'resto', razon_social: null, cuit: null, moneda: 'ARS', estado: 'activo', rol: 'propietario' }] }
const sale = { id: 'sale1', numero: 91, canal: 'mostrador', estado_atencion: 'cerrada', estado_pedido: 'cerrado', mesa_id: null, salon_id: null, cuenta_id: 'account1', estado_cuenta: 'cerrada', total_confirmado: '1200.00', cobrado: '1200.00', saldo: '0.00', medios_cobrados: ['efectivo', 'transferencia'], abierta_en: '2026-10-30T12:00:00-03:00', cerrada_en: '2026-10-30T12:15:00-03:00', nombre_contacto: 'Cliente', version: 4 }
const payment = { id: 'pay1', pedido_id: 'sale1', cuenta_id: 'account1', fecha: '2026-10-30T12:15:00-03:00', medio: 'efectivo', medio_id: 'efectivo', medio_nombre_snapshot: 'Efectivo', medio_clase_snapshot: 'efectivo', importe: '600.00', registrado_por_id: 'owner1', responsable_nombre: 'Ana', caja_id: 'cash-register', sesion_caja_id: 'session1', caja_nombre: 'Principal', tipo: 'cobro', estado: 'cobrado', pedido_numero: 91, nombre_contacto: 'Cliente', efectivo_recibido: '700.00', vuelto: '100.00' }
const pedido = { id: 'sale1', numero: 91, canal: 'mostrador', estado: 'cerrado', mesa_id: null, salon_id: null, abierto_en: sale.abierta_en, cuenta_solicitada_en: null, cuenta_estado: 'cerrada', total_confirmado: '1200.00', pagado: '1200.00', saldo: '0.00', version: 4, total: '1200.00', items: [{ id: 'item1', variante_id: 'variant1', descripcion_snapshot: 'Empanada', cantidad: '2', precio_unitario: '600.00', importe: '1200.00', observaciones: null, estado: 'activo', estado_cocina: 'entregado' }], rondas: [{ id: 'round1', estado: 'confirmada', version: 3, creado_en: sale.abierta_en, confirmado_en: sale.abierta_en, subtotal: '1200.00', items: [{ id: 'item1', variante_id: 'variant1', descripcion_snapshot: 'Empanada', cantidad: '2', precio_unitario: '600.00', importe: '1200.00', observaciones: null, estado: 'activo', estado_cocina: 'entregado' }] }], nombre_contacto: 'Cliente', telefono_contacto: null, observaciones: null }
const detail = { pedido, cuenta: { id: 'account1', estado: 'cerrada', total: '1200.00', abonado: '1200.00', saldo: '0.00', version: 4, confirmada_en: sale.abierta_en, cerrada_en: sale.cerrada_en }, pagos: [payment, { ...payment, id: 'pay2', medio: 'transferencia', importe: '600.00', efectivo_recibido: undefined, vuelto: undefined }], comandas: [{ id: 'ticket1', numero: 3, ronda_id: 'round1', creada_en: sale.abierta_en, items: [{ id: 'item1', descripcion_snapshot: 'Empanada', cantidad: '2', estado_cocina: 'entregado' }] }], auditoria: [{ id: 'audit1', fecha: sale.cerrada_en, accion: 'cerrar', entidad: 'pedido', entidad_id: 'sale1', actor_id: 'owner1', antes: null, despues: null, motivo: null }] }
const openCash = { id: 'session1', sesion_id: 'session1', caja_id: 'cash-register', nombre: 'Principal', abierta_en: sale.abierta_en, saldo_inicial: '500.00', efectivo_esperado: '1100.00', version: 2 }
const cashSummary = { id: 'session1', caja_id: 'cash-register', caja_nombre: 'Principal', abierta_en: sale.abierta_en, cerrada_en: sale.cerrada_en, saldo_inicial: '500.00', esperado: '1100.00', declarado: '1100.00', diferencia: '0.00', estado: 'cerrada', version: 3 }

test('traza pago mixto desde historial a venta y caja cerrada persistida', async ({ page }) => {
  await setup(page)
  let cashIsOpen = true
  let closeBody: Record<string, unknown> | undefined
  const salesQuery: URLSearchParams[] = []
  const paymentsQuery: URLSearchParams[] = []
  await page.route(`**/api/v1${base}/ventas**`, route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/ventas/sale1')) return route.fulfill({ json: detail })
    salesQuery.push(url.searchParams)
    return route.fulfill({ json: { items: [sale], total: 1, page: 1, page_size: 25 } })
  })
  await page.route(`**/api/v1${base}/pagos**`, route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/pagos/pay1')) return route.fulfill({ json: payment })
    paymentsQuery.push(url.searchParams)
    return route.fulfill({ json: { items: [payment], total: 1, page: 1, page_size: 25 } })
  })
  await page.route(`**/api/v1${base}/caja/actual`, route => route.fulfill({ json: cashIsOpen ? openCash : null }))
  await page.route(`**/api/v1${base}/caja/sesiones**`, route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/caja/sesiones/session1')) return route.fulfill({ json: { sesion: { id: 'session1', caja_id: 'cash-register', caja_nombre: 'Principal', abierta_por_id: 'owner1', cerrada_por_id: 'owner1', abierta_en: sale.abierta_en, cerrada_en: sale.cerrada_en, saldo_inicial: '500.00', efectivo_declarado: '1100.00', dia_operativo: '2026-10-30', version: 3 }, esperado: '1100.00', declarado: '1100.00', diferencia: '0.00', medios: { efectivo: '1100.00', transferencia: '600.00' }, medios_detalle: [{ medio_id: 'efectivo', nombre: 'Efectivo', clase: 'efectivo', total: '1100.00' }, { medio_id: 'transferencia', nombre: 'Transferencia', clase: 'otro', total: '600.00' }], movimientos: [{ id: 'move1', pago_id: 'pay1', pedido_id: 'sale1', origen: 'pago', fecha: sale.cerrada_en, medio: 'efectivo', medio_nombre_snapshot: 'Efectivo', importe: '600.00', registrado_por_id: 'owner1', tipo_pago: 'cobro' }], movimientos_total: 1, page: 1, page_size: 20 } })
    return route.fulfill({ json: { items: cashIsOpen ? [] : [cashSummary], total: cashIsOpen ? 0 : 1, page: 1, page_size: 20 } })
  })
  await page.route(`**/api/v1${base}/caja/cerrar`, async route => {
    closeBody = route.request().postDataJSON() as Record<string, unknown>
    cashIsOpen = false
    return route.fulfill({ json: { ...openCash, version: 3 } })
  })

  await page.goto(`${base}/ventas`)
  await expect(page.getByRole('link', { name: /#91/ })).toBeVisible()
  await page.getByLabel('Canal').selectOption('mostrador')
  await page.getByLabel('Estado').selectOption('cerrado')
  await page.getByLabel('Desde').fill('2026-10-30')
  await expect.poll(() => salesQuery.at(-1)?.get('desde')).toBe('2026-10-30')
  await page.getByRole('link', { name: /#91/ }).click()
  await expect(page.getByRole('heading', { name: 'Venta #91' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Rondas e ítems' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Auditoría' })).toBeVisible()
  await page.getByRole('link', { name: 'pay1' }).click()
  await expect(page.getByRole('heading', { name: 'Pago' })).toBeVisible()
  await page.getByRole('link', { name: 'Abrir venta vinculada' }).click()
  await expect(page.getByRole('heading', { name: 'Venta #91' })).toBeVisible()

  await page.goto(`${base}/cobros?vista=historial`)
  await expect(page.getByRole('tab', { name: 'Historial' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('link', { name: /#91 · Cliente/ })).toBeVisible()
  await page.getByLabel('Canal').selectOption('mostrador')
  await page.getByLabel('Medio de pago').selectOption('transferencia')
  await page.getByLabel('Desde').fill('2026-10-30')
  await page.getByLabel('Hasta').fill('2026-10-30')
  await expect.poll(() => paymentsQuery.at(-1)?.get('canal')).toBe('mostrador')
  await expect.poll(() => paymentsQuery.at(-1)?.get('medio_id')).toBe('transferencia')
  await expect.poll(() => paymentsQuery.at(-1)?.get('desde')).toBe('2026-10-30')
  await expect.poll(() => paymentsQuery.at(-1)?.get('hasta')).toBe('2026-10-30')
  await page.reload()
  await expect(page.getByRole('link', { name: /#91 · Cliente/ })).toBeVisible()

  await page.goto(`${base}/caja`)
  await expect(page.getByText('Sesión abierta', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Cerrar caja y arqueo' }).click()
  await expect(page.getByLabel('Efectivo declarado')).toHaveValue('')
  await page.getByLabel('Efectivo declarado').fill('1100.00')
  await page.getByRole('button', { name: 'Confirmar cierre' }).click()
  await expect.poll(() => closeBody).toMatchObject({ efectivo_declarado: '1100.00', version_esperada: 2, sesion_id: 'session1' })
  await expect(page.getByText('Sesión abierta', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Principal' })).toBeVisible()
  await page.getByRole('link', { name: 'Principal' }).click()
  await expect(page.getByText('Efectivo declarado')).toBeVisible()
  await expect(page.getByRole('cell', { name: 'ARS 1100.00' }).first()).toBeVisible()
  await expect(page.locator('a[href*="/ventas/sale1"]')).toBeVisible()
})

async function setup(page: Page) {
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: session }))
  await page.route(`**/api/v1/comercios/${commerceId}/medios-pago`, route => route.fulfill({ json: { items: [{ id: 'efectivo', nombre: 'Efectivo', clase: 'efectivo', activo: true, version: 1 }, { id: 'debito', nombre: 'Débito', clase: 'otro', activo: true, version: 1 }, { id: 'credito', nombre: 'Crédito', clase: 'otro', activo: true, version: 1 }, { id: 'transferencia', nombre: 'Transferencia', clase: 'otro', activo: true, version: 1 }, { id: 'billetera', nombre: 'Billetera', clase: 'otro', activo: true, version: 1 }], total: 5, page: 1, page_size: 20 } }))
  await page.route(`**/api/v1${base}/catalogo`, route => route.fulfill({ json: { sucursal: { id: branchId, comercio_id: commerceId, nombre: 'Principal', direccion: null, zona_horaria: 'America/Argentina/Buenos_Aires', corte_dia_operativo: '00:00', activo: true }, categorias: [], productos: [], ofertas: [] } }))
  await page.route(`**/api/v1${base}/eventos*`, route => route.fulfill({ json: { eventos: [], cursor: '1', recargar: false, hay_mas: false } }))
  await page.route(`**/api/v1${base}/caja/cajas`, route => route.fulfill({ json: { cajas: [{ id: 'cash-register', nombre: 'Principal', activo: true }] } }))
}
