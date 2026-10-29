import { idempotentPatch, idempotentRequest, request } from '../../shared/api/client'
import type { Order, OrderInput, Table } from './types'

const path = (commerceId: string, branchId: string) => `/comercios/${encodeURIComponent(commerceId)}/sucursales/${encodeURIComponent(branchId)}`
export const serviceApi = {
  tables: (commerceId: string, branchId: string, signal: AbortSignal) => request<Table[]>(`${path(commerceId, branchId)}/mesas`, { signal }),
  createTable: (commerceId: string, branchId: string, body: Pick<Table, 'numero' | 'capacidad' | 'estado_servicio' | 'activo'>) => idempotentRequest<Table>(`mesa:nueva:${commerceId}:${branchId}`, `${path(commerceId, branchId)}/mesas`, body),
  updateTable: (commerceId: string, branchId: string, tableId: string, body: Pick<Table, 'numero' | 'capacidad' | 'estado_servicio' | 'activo'>) => idempotentPatch<Table>(`mesa:${tableId}`, `${path(commerceId, branchId)}/mesas/${encodeURIComponent(tableId)}`, body),
  orders: (commerceId: string, branchId: string, signal: AbortSignal) => request<Order[]>(`${path(commerceId, branchId)}/pedidos`, { signal }),
  order: (commerceId: string, branchId: string, orderId: string, signal: AbortSignal) => request<Order>(`${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}`, { signal }),
  createOrder: (commerceId: string, branchId: string, body: OrderInput) => idempotentRequest<Order>(`pedido:nuevo:${commerceId}:${branchId}`, `${path(commerceId, branchId)}/pedidos`, body),
  addItem: (commerceId: string, branchId: string, orderId: string, body: { variante_id: string; cantidad: string; observaciones: string | null; version_esperada: number }) => idempotentRequest<Order>(`pedido:${orderId}:item:nuevo`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}/items`, body),
  updateOrder: (commerceId: string, branchId: string, orderId: string, body: Pick<Order, 'nombre_contacto' | 'telefono_contacto' | 'observaciones'> & { version_esperada: number }) => idempotentPatch<Order>(`pedido:${orderId}`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}`, body),
  updateItem: (commerceId: string, branchId: string, orderId: string, itemId: string, body: { cantidad: string; observaciones: string | null; version_esperada: number }) => idempotentPatch<Order>(`pedido:${orderId}:item:${itemId}`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}`, body),
  annulItem: (commerceId: string, branchId: string, orderId: string, itemId: string, body: { motivo: string; version_esperada: number }) => idempotentRequest<Order>(`pedido:${orderId}:item:${itemId}:anular`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/anular`, body),
  cancelOrder: (commerceId: string, branchId: string, orderId: string, body: { motivo: string; version_esperada: number }) => idempotentRequest<Order>(`pedido:${orderId}:cancelar`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}/cancelar`, body),
}
