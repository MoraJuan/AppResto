import { idempotentPatch, idempotentPut, idempotentRequest, request } from '../../shared/api/client'

const base = (commerce: string, branch: string) => `/comercios/${encodeURIComponent(commerce)}/sucursales/${encodeURIComponent(branch)}`
export type Page<T> = { items: T[]; siguiente_cursor: string | null }
export type Query = { busqueda?: string; tipo?: string; solo_controlados?: string; cursor?: string; desde?: string; hasta?: string; variante_id?: string; insumo_id?: string; limite?: string }
export type StockBalance = { id: string; variante_id: string | null; insumo_id: string | null; nombre: string; tipo: 'reventa' | 'elaborado' | 'ingrediente'; unidad: string; controla_stock: boolean; stock_minimo: string; saldo: string }
export type StockMovement = { id: string; item_stock_id: string; tipo: string; cantidad: string; motivo: string; fecha: string; origen_id: string | null; item_pedido_id: string | null; componente_id: string | null; movimiento_original_id: string | null; costo_unitario: string | null; nombre: string; unidad: string }
export type Ingredient = { id: string; nombre: string; unidad_base: string; stock_minimo: string; activo: boolean; creado_en?: string }
export type RecipeComponent = { id: string; insumo_id: string | null; variante_id: string | null; nombre: string; unidad: string; cantidad_por_unidad: string }
export type Recipe = { id: string; variante_id: string; numero_version: number; activa: boolean; creado_en: string; componentes: RecipeComponent[] }
export type Customer = { id: string; nombre: string; telefono: string | null; email: string | null; notas?: string | null; activo: boolean; creado_en?: string }
export type Sale = { id: string; numero: number; estado: string; dia_operativo: string; creado_en: string; cerrado_en: string | null; cliente_nombre_snapshot: string | null; cliente_telefono_snapshot: string | null; total: string }
export type Supplier = { id: string; nombre: string; telefono: string | null; email: string | null; identificacion_fiscal: string | null; notas?: string | null; activo: boolean; creado_en?: string }
export type PurchaseSummary = { id: string; proveedor_id: string; proveedor_nombre_snapshot: string; numero_documento: string | null; estado: string; recibido_en: string; dia_operativo: string; total: string }
export type PurchaseLineInput = ({ variante_id: string; insumo_id?: never } | { insumo_id: string; variante_id?: never }) & { cantidad: string; costo_unitario: string }
export type Purchase = PurchaseSummary & { observaciones: string | null; lineas: Array<{ id: string; item_stock_id: string; variante_id?: string | null; insumo_id?: string | null; nombre_snapshot: string; unidad_snapshot: string; cantidad: string; costo_unitario: string; importe: string }> }
export type CustomerDetail = Customer & { notas: string | null }
export type SupplierDetail = Supplier & { notas: string | null }
const query = (values: Record<string, string | undefined>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(values)) if (v) p.set(k, v); return p.size ? `?${p}` : '' }
export const inventoryApi = {
  stock: (c: string, b: string, values: Query, signal: AbortSignal) => request<Page<StockBalance>>(`${base(c,b)}/stock${query({ limite:'100', ...values })}`, { signal }),
  movements: (c: string, b: string, values: Query, signal: AbortSignal) => request<Page<StockMovement>>(`${base(c,b)}/stock/movimientos${query({ limite:'100', ...values })}`, { signal }),
  move: (c: string, b: string, body: { variante_id?: string; insumo_id?: string; tipo: 'entrada'|'ajuste'|'merma'; direccion?: 'entrada'|'salida'; cantidad: string; motivo: string }) => idempotentRequest(`stock-move:${c}:${b}`, `${base(c,b)}/stock/movimientos`, body),
  reverse: (c: string, b: string, body: { movimiento_id: string; cantidad: string; motivo: string }) => idempotentRequest(`stock-reverse:${body.movimiento_id}`, `${base(c,b)}/stock/reversiones`, body),
  ingredients: (c: string, b: string, values: Query, signal: AbortSignal) => request<Page<Ingredient>>(`${base(c,b)}/insumos${query({ limite:'100', ...values })}`, { signal }),
  createIngredient: (c:string,b:string,body:{nombre:string;unidad_base:string;stock_minimo?:string})=>idempotentRequest(`ingredient-new:${c}:${b}`,`${base(c,b)}/insumos`,body),
  updateIngredient: (c:string,b:string,id:string,body:{nombre?:string;activo?:boolean;stock_minimo?:string})=>idempotentPatch(`ingredient:${id}`,`${base(c,b)}/insumos/${encodeURIComponent(id)}`,body),
  recipes: (c:string,b:string,variantId:string|undefined,signal:AbortSignal)=>request<Recipe[]>(`${base(c,b)}/recetas${query({variante_id:variantId})}`,{signal}),
  createRecipe: (c:string,b:string,body:{variante_id:string;componentes:Array<{insumo_id?:string;variante_id?:string;cantidad:string}>})=>idempotentRequest(`recipe:${body.variante_id}`,`${base(c,b)}/recetas`,body),
  toggleStock: (c:string,b:string,id:string,controla_stock:boolean)=>idempotentPut(`stock-control:${id}`,`${base(c,b)}/catalogo/variantes/${encodeURIComponent(id)}/control-stock`,{controla_stock}),
}
export const partiesApi = {
  customers:(c:string,b:string,search:string,cursor:string|undefined,signal:AbortSignal)=>request<Page<Customer>>(`${base(c,b)}/clientes${query({busqueda:search||undefined,cursor,limite:'100'})}`,{signal}),
  customer:(c:string,b:string,id:string,signal:AbortSignal)=>request<CustomerDetail>(`${base(c,b)}/clientes/${encodeURIComponent(id)}`,{signal}),
  customerSales:(c:string,b:string,id:string,cursor:string|undefined,signal:AbortSignal)=>request<Page<Sale>>(`${base(c,b)}/clientes/${encodeURIComponent(id)}/ventas${query({limite:'100',cursor})}`,{signal}),
  createCustomer:(c:string,b:string,body:Pick<Customer,'nombre'|'telefono'|'email'|'notas'>)=>idempotentRequest(`customer-new:${c}:${b}`,`${base(c,b)}/clientes`,body),
  updateCustomer:(c:string,b:string,id:string,body:Partial<Pick<CustomerDetail,'nombre'|'telefono'|'email'|'notas'|'activo'>>)=>idempotentPatch(`customer:${id}`,`${base(c,b)}/clientes/${encodeURIComponent(id)}`,body),
  linkOrderCustomer:(c:string,b:string,orderId:string,customerId:string|null)=>idempotentRequest(`order-customer:${orderId}`,`${base(c,b)}/pedidos/${encodeURIComponent(orderId)}/cliente`,{cliente_id:customerId}),
  suppliers:(c:string,b:string,search:string,cursor:string|undefined,signal:AbortSignal)=>request<Page<Supplier>>(`${base(c,b)}/proveedores${query({busqueda:search||undefined,limite:'100',cursor})}`,{signal}),
  supplier:(c:string,b:string,id:string,signal:AbortSignal)=>request<SupplierDetail>(`${base(c,b)}/proveedores/${encodeURIComponent(id)}`,{signal}),
  supplierPurchases:(c:string,b:string,id:string,cursor:string|undefined,signal:AbortSignal)=>request<Page<PurchaseSummary>>(`${base(c,b)}/proveedores/${encodeURIComponent(id)}/compras${query({limite:'100',cursor})}`,{signal}),
  createSupplier:(c:string,b:string,body:Pick<Supplier,'nombre'|'telefono'|'email'|'identificacion_fiscal'|'notas'>)=>idempotentRequest(`supplier-new:${c}:${b}`,`${base(c,b)}/proveedores`,body),
  updateSupplier:(c:string,b:string,id:string,body:Partial<Pick<SupplierDetail,'nombre'|'telefono'|'email'|'identificacion_fiscal'|'notas'|'activo'>>)=>idempotentPatch(`supplier:${id}`,`${base(c,b)}/proveedores/${encodeURIComponent(id)}`,body),
  purchase:(c:string,b:string,id:string,signal:AbortSignal)=>request<Purchase>(`${base(c,b)}/compras/${encodeURIComponent(id)}`,{signal}),
  receive:(c:string,b:string,body:{proveedor_id:string;numero_documento:string|null;lineas:PurchaseLineInput[];observaciones:string|null})=>idempotentRequest(`purchase-new:${c}:${b}`,`${base(c,b)}/compras`,body),
}
