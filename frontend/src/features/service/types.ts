export type ServiceState = 'habilitada' | 'limpieza' | 'fuera_servicio'
export type Salon = { id: string; nombre: string; descripcion?: string | null; orden: number; activo: boolean; version_plano: number; mesas?: Table[] }
export type Table = { id: string; numero: number; capacidad: number; estado_servicio: ServiceState; activo: boolean; salon_id?: string; nombre?: string | null; x?: number; y?: number; ancho?: number; alto?: number; ocupada?: boolean; ocupacion?: { pedido_id?: string; id?: string; numero?: number; comensales?: number; abierto_en?: string; cuenta_solicitada_en?: string | null; total_confirmado?: string } | boolean | string | null; pedido_abierto?: { id?: string; pedido_id?: string; numero?: number } | string | null; pedido_abierto_id?: string | null }
export type OrderChannel = 'salon' | 'mostrador' | 'retiro'
export type OrderState = 'abierto' | 'cerrado' | 'cancelado'
export type KitchenState = 'sin_enviar' | 'pendiente' | 'en_preparacion' | 'listo' | 'entregado' | 'cancelado'
export type ItemModifier = { opcion_id?: string; nombre_snapshot: string; adicional: string; cantidad?: number }
export type ItemAssignment = { cuenta_id: string; cantidad: string; importe: string; cuenta_numero?: number; cuenta_etiqueta?: string | null; estado_cuenta?: AccountState['estado']; pedido_origen_id?: string | null; pedido_origen_numero?: number | null }
export type ComboComponentSnapshot = { variante_id: string; nombre_snapshot: string; cantidad: string }
export type OrderItem = { id: string; variante_id: string; nombre?: string; descripcion_snapshot?: string; cantidad: string; precio_unitario?: string; importe?: string; observaciones: string | null; estado: 'activo' | 'anulado'; estado_cocina?: KitchenState; sector_id?: string | null; sector_nombre_snapshot?: string | null; modificadores?: ItemModifier[]; componentes_combo_snapshot?: ComboComponentSnapshot[]; asignaciones?: ItemAssignment[]; pedido_origen_id?: string | null; pedido_origen_numero?: number | null; comanda_origen_numero?: number | null }
export type OrderRound = { id: string; estado: 'borrador' | 'confirmada' | 'heredada'; version: number; creado_en: string; confirmado_en: string | null; subtotal: string; items: OrderItem[] }
export type ServiceAccount = { asignaciones?: Array<{ item_id: string; cantidad: string; importe: string }>; id: string; numero: number; etiqueta: string | null; comensal_nro: number | null; estado: 'abierta' | 'confirmada' | 'cerrada' | 'anulada'; total: string; abonado: string; propina_pagada: string; saldo: string; version: number; confirmada_en?: string | null; cerrada_en?: string | null }
export type OutgoingTransfer = { id: string; pedido_destino_id: string; pedido_destino_numero: number; motivo: string; registrado_en: string; items: Array<{ item_id: string; cantidad: string; importe: string; cuenta_origen_id: string; cuenta_destino_id: string }> }
export type Order = { id: string; numero: number; canal: OrderChannel; estado: OrderState; mesa_id: string | null; salon_id?: string | null; comensales?: number; camarero_id?: string | null; cliente_id?: string | null; cliente_nombre_snapshot?: string | null; cliente_telefono_snapshot?: string | null; abierto_en?: string; cuenta_solicitada_en?: string | null; cuenta_estado?: 'abierta' | 'confirmada' | 'cerrada' | 'anulada'; total_confirmado?: string; total_sin_asignar?: string; cuentas?: ServiceAccount[]; traslados_salientes?: OutgoingTransfer[]; version: number; total: string; items: OrderItem[]; rondas?: OrderRound[]; nombre_contacto: string | null; telefono_contacto: string | null; observaciones: string | null; pagado?: string; saldo?: string }
export type OrderInput = { canal: OrderChannel; mesa_id: string | null; comensales?: number; camarero_id?: string | null; nombre_contacto: string | null; telefono_contacto: string | null; observaciones: string | null }
export type KitchenSector = { id: string; nombre: string; activo: boolean; version: number }
export type KitchenTicket = { id: string; numero: number; pedido_id: string; pedido_numero: number; mesa_id: string | null; salon_id: string | null; mesa_numero?: number | null; canal: OrderChannel; creada_en: string; version_pedido: number; items: Array<OrderItem & { version?: number }> }
export type CashBox = { id: string; nombre: string; activo: boolean }
export type CashSession = { id: string; sesion_id: string; caja_id: string; nombre: string; abierta_en: string; saldo_inicial: string; efectivo_esperado: string; version: number }
export type AccountState = { id: string; estado: 'abierta' | 'confirmada' | 'cerrada' | 'anulada'; total: string; abonado: string; version: number; saldo: string }
export type AccountResult = { pedido: Order; cuenta: AccountState }
export type PaymentResult = AccountResult & { pagos: Array<{ id: string; medio_id: string; medio_nombre_snapshot: string; medio_clase_snapshot: 'efectivo' | 'otro'; importe: string; efectivo_recibido: string | null; vuelto: string }> }
export type PaymentMethod = string
export type PaymentMethodOption = { id: string; nombre: string; clase: 'efectivo' | 'otro'; activo: boolean; integrado?: boolean; editable?: boolean; version: number }
export type PageResult<T> = { items: T[]; total: number; page: number; page_size: number }
export type FinancialState = 'abierta' | 'cerrada' | 'cancelada'
export type FinancialSale = {
  id: string
  numero: number
  canal: OrderChannel
  estado_pedido: OrderState
  estado_atencion: FinancialState
  mesa_id: string | null
  salon_id: string | null
  cuenta_id: string | null
  estado_cuenta: string | null
  total_confirmado: string
  cobrado: string
  saldo: string
  medios_cobrados: string[]
  abierta_en: string
  cerrada_en: string | null
  nombre_contacto: string | null
  version: number
}
export type FinancialPaymentCore = {
  id: string
  pedido_id: string
  cuenta_id: string
  fecha: string
  medio?: PaymentMethod
  medio_id?: string
  medio_nombre_snapshot?: string | null
  medio_clase_snapshot?: 'efectivo' | 'otro' | null
  importe: string
  pedido_numero?: number
  nombre_contacto?: string | null
  registrado_por_id: string
  responsable_nombre: string | null
  caja_id: string
  sesion_caja_id: string
  caja_nombre: string
  tipo: string
  estado: 'cobrado' | 'reembolso'
  referencia?: string | null
}
export type FinancialPaymentList = FinancialPaymentCore & { pedido_numero: number; nombre_contacto: string | null }
export type PaymentRefund = { id: string; fecha: string; importe: string; motivo: string; medio_id: string; medio_nombre_snapshot: string; medio_clase_snapshot: 'efectivo' | 'otro'; registrado_por_id: string }
export type FinancialPaymentDetail = FinancialPaymentCore & {
  pago_original_id?: string | null
  motivo?: string | null
  efectivo_recibido?: string | null
  vuelto?: string | null
  /** Only on payments (tipo cobro): refunded so far, what remains, and each refund. */
  reembolsado?: string
  reembolsable?: string
  reembolsos?: PaymentRefund[]
}
export type RefundResult = { reembolso: FinancialPaymentDetail; pago: FinancialPaymentDetail }
export type FinancialKitchenTicket = { id: string; numero: number; ronda_id: string; creada_en: string; items: Array<Pick<OrderItem, 'id' | 'descripcion_snapshot' | 'cantidad' | 'estado_cocina'>> }
export type FinancialAuditEntry = { id: string; fecha: string; accion: string; entidad: string; entidad_id: string; actor_id: string; antes: unknown; despues: unknown; motivo: string | null }
export type FinancialSaleAccount = AccountState & { confirmada_en: string | null; cerrada_en: string | null }
export type FinancialSaleDetail = { pedido: Order; cuenta: FinancialSaleAccount | null; pagos: FinancialPaymentCore[]; comandas: FinancialKitchenTicket[]; auditoria: FinancialAuditEntry[] }
export type CashSessionSummary = { id: string; caja_id: string; caja_nombre: string; abierta_en: string; cerrada_en: string | null; saldo_inicial: string; esperado: string; declarado: string | null; diferencia: string | null; estado: string; version: number }
export type CashMovement = { id: string; pago_id?: string | null; pedido_id?: string | null; pedido_numero?: number | null; origen?: 'pago' | 'manual' | 'gasto'; origen_tipo?: string; fecha: string; medio?: PaymentMethod; medio_id?: string; medio_nombre_snapshot?: string | null; medio_clase_snapshot?: 'efectivo' | 'otro' | null; importe: string; registrado_por_id: string; tipo_pago?: string; tipo?: 'ingreso' | 'egreso' | 'pago'; motivo?: string | null; referencia?: string | null }
export type CashSessionDetail = {
  sesion: { id: string; caja_id: string; caja_nombre: string; abierta_por_id: string; cerrada_por_id: string | null; abierta_en: string; cerrada_en: string | null; saldo_inicial: string; efectivo_declarado: string | null; dia_operativo: string; version: number }
  esperado: string
  declarado: string | null
  diferencia: string | null
  medios: Record<string, string>
  medios_detalle: Array<{ medio_id: string; nombre: string; clase: 'efectivo' | 'otro'; total: string }>
  movimientos: CashMovement[]
  movimientos_total: number
  page: number
  page_size: number
}
export type ExpenseCategory = { codigo: string; nombre: string }
export type ExpenseState = 'vigente' | 'revertido'
export type Expense = {
  id: string
  concepto: string
  categoria: string
  importe: string
  medio_id: string
  medio_nombre_snapshot: string
  medio_clase_snapshot: 'efectivo' | 'otro'
  registrado_por_id: string
  responsable_nombre?: string | null
  fecha: string
  dia_operativo: string
  sesion_caja_id: string
  movimiento_id: string
  estado: ExpenseState
  reversion: { movimiento_id: string; fecha: string; motivo: string; registrado_por_id: string; sesion_caja_id: string } | null
  version_sesion?: number
}
export type ExpenseTotals = { total: string; cantidad: number; por_categoria: Array<{ categoria: string; total: string; cantidad: number }> }
export type ExpensePage = { items: Expense[]; siguiente_cursor: string | null; totales: ExpenseTotals }
export type ExpenseFilters = { categoria?: string; sesion_id?: string; estado?: ExpenseState | ''; desde?: string; hasta?: string; limite?: number }
