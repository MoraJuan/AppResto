import * as React from 'react'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router-dom'

export async function mountFeature(modulePath: string, exportName: string, entry: string, role: string, commerceId: string, branchId: string) {
  const feature = await import(/* @vite-ignore */ modulePath) as Record<string, React.ComponentType<any>>
  const Component = feature[exportName]
  if (!Component) throw new Error(`Feature export not found: ${exportName}`)
  const component = React.createElement(Component, entry === 'selector' ? { commerceId, branchId, orderId: 'order-1', customerId: null, onAssigned: () => undefined } : undefined)
  const context = { id: commerceId, nombre: 'Resto de prueba', slug: 'resto', razon_social: null, cuit: null, moneda: 'ARS', estado: 'activo', rol: role }
  function ContextLayout() { return React.createElement(Outlet, { context }) }
  const router = createMemoryRouter([{ path: '/comercios/:commerceId/sucursales/:branchId', element: React.createElement(ContextLayout), children: [{ path: entry, element: component }] }], { initialEntries: [`/comercios/${commerceId}/sucursales/${branchId}/${entry}`] })
  const host = document.createElement('div')
  host.dataset.testHarness = entry
  document.body.appendChild(host)
  createRoot(host).render(React.createElement(RouterProvider, { router }))
}
