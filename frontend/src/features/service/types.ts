export type ServiceState = 'habilitada' | 'limpieza' | 'fuera_servicio'
export type Table = { id: string; numero: number; capacidad: number; estado_servicio: ServiceState; activo: boolean; ocupacion?: { pedido_id?: string; id?: string; numero?: number } | boolean | string | null; pedido_abierto?: { id?: string; pedido_id?: string; numero?: number } | string | null; pedido_abierto_id?: string | null }
export type OrderChannel = 'salon' | 'mostrador' | 'retiro'
export type OrderState = 'abierto' | 'cerrado' | 'cancelado'
export type OrderItem = { id: string; variante_id: string; nombre: string; descripcion_snapshot?: string; cantidad: string; precio_unitario?: string; importe?: string; observaciones: string | null; estado: 'activo' | 'anulado'; estado_cocina?: string }
export type Order = { id: string; numero: number; canal: OrderChannel; estado: OrderState; mesa_id: string | null; version: number; total: string; items: OrderItem[]; nombre_contacto: string | null; telefono_contacto: string | null; observaciones: string | null }
export type OrderInput = { canal: OrderChannel; mesa_id: string | null; nombre_contacto: string | null; telefono_contacto: string | null; observaciones: string | null }
