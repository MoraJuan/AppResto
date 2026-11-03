import { idempotentPut, request } from '../../shared/api/client'
import type { Branch } from '../organization/types'

export type Category = { id: string; nombre: string; orden: number; activo: boolean; categoria_padre_id?: string | null }
export type Variant = { id: string; producto_id: string; nombre: string; sku: string | null; unidad: string; activo: boolean; controla_stock: false }
export type ComboComponent = { variante_id: string; nombre: string; cantidad: string }
export type Product = { id: string; categoria_id: string; nombre: string; descripcion: string | null; tipo: 'elaborado' | 'reventa' | 'combo'; activo: boolean; favorito?: boolean; combo_version?: number; componentes_combo?: ComboComponent[]; variantes: Variant[]; sector_id?: string | null; sector_nombre?: string | null; sector_version?: number }
export type Offer = { id: string; variante_id: string; precio: string; disponible: boolean; disponibilidad_efectiva: boolean }
export type ModifierOption = { id: string; nombre: string; adicional: string; activo: boolean; orden: number }
export type ModifierGroup = { id: string; producto_id: string; nombre: string; orden: number; min_selecciones: number; max_selecciones: number; version: number; opciones: ModifierOption[] }
export type Catalog = { sucursal: Branch; categorias: Category[]; productos: Product[]; ofertas: Offer[]; grupos_modificadores?: ModifierGroup[] }
export const catalogApi = {
 load: (commerce: string, branch: string, signal: AbortSignal) => request<Catalog>(`/comercios/${commerce}/sucursales/${branch}/catalogo`, { signal }),
 setFavorite: (commerce: string, branch: string, product: string, favorito: boolean) => idempotentPut<{ producto_id: string; favorito: boolean }>(`producto:${product}:favorito`, `/comercios/${commerce}/sucursales/${branch}/productos/${encodeURIComponent(product)}/favorito`, { favorito }),
 setComboComponents: (commerce: string, branch: string, product: string, version: number, componentes: Array<{ variante_id: string; cantidad: string }>) => idempotentPut<{ producto_id: string; combo_version: number; componentes: ComboComponent[] }>(`producto:${product}:componentes-combo`, `/comercios/${commerce}/sucursales/${branch}/productos/${encodeURIComponent(product)}/componentes-combo`, { version_esperada: version, componentes }),
 save: (commerce: string, resource: string, body: unknown, method: 'POST' | 'PATCH' | 'PUT', idempotencyKey: string, serializedBody: string) => request(`/comercios/${commerce}/${resource}`, { method, body, idempotencyKey, serializedBody }),
}
