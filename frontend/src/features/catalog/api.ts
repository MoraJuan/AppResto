import { request } from '../../shared/api/client'
import type { Branch } from '../organization/types'

export type Category = { id: string; nombre: string; orden: number; activo: boolean }
export type Variant = { id: string; producto_id: string; nombre: string; sku: string | null; unidad: string; activo: boolean; controla_stock: false }
export type Product = { id: string; categoria_id: string; nombre: string; descripcion: string | null; tipo: 'elaborado' | 'reventa'; activo: boolean; variantes: Variant[] }
export type Offer = { id: string; variante_id: string; precio: string; disponible: boolean; disponibilidad_efectiva: boolean }
export type Catalog = { sucursal: Branch; categorias: Category[]; productos: Product[]; ofertas: Offer[] }
export const catalogApi = {
 load: (commerce: string, branch: string, signal: AbortSignal) => request<Catalog>(`/comercios/${commerce}/sucursales/${branch}/catalogo`, { signal }),
 save: (commerce: string, resource: string, body: unknown, method: 'POST' | 'PATCH' | 'PUT', idempotencyKey: string, serializedBody: string) => request(`/comercios/${commerce}/${resource}`, { method, body, idempotencyKey, serializedBody }),
}
