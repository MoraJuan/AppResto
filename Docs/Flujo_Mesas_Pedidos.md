# Flujo de salones, atención, cocina y cobros

Fecha: 2026-10-29. Especificación funcional de la ampliación acordada. El circuito principal está implementado en la migración 00007 y en las pantallas Salones y Mesas, Cocina, Cobros y Caja. Ver la evidencia y los límites de esta entrega en frontend/VERIFICACION.md y backend/VERIFICACION.md; las extensiones descritas a futuro no se consideran implementadas.

## Referencia y alcance

Basado en la documentación oficial de Fudo consultada en la fecha indicada:

- [Salas y mesas](https://soporte.fu.do/es/articles/11730986-salas-y-mesas): configuración en Administración, plano, creación y ubicación de mesas.
- [Apertura de mesa](https://ayuda.fu.do/pt-br/como-abrir-uma-mesa-passo-a-passo): comensales obligatorios y datos opcionales de atención.
- [Monitor de cocina](https://soporte.fu.do/es/articles/11730998-sistema-de-monitor-de-cocina-kds): confirmar productos genera comandas visibles digitalmente.
- [Cierre de mesa](https://ayuda.fu.do/pt-br/como-fechar-mesa): resumen de consumos, medios combinados y registro de caja.
- [Mostrador](https://soporte.fu.do/es/articles/11730844-7-mostrador-meson): operación sin ocupar mesa, también para retiro.

Las decisiones concretas siguientes son adaptaciones para Comandante. No implican reproducir todas las funciones ni el diseño de Fudo.

Esta ampliación reemplaza las restricciones de Base.md que excluían salones, plano y comandas. Mantiene el monolito Go, PostgreSQL, pgx/sqlc/goose, React/Vite, catálogo existente, roles fijos, auditoría, idempotencia y outbox.

## 1. Configuración, separada de la atención

Administración del comercio → sucursal → Salones y Mesas.

1. Crear salón con nombre y orden de visualización.
2. Seleccionar una celda libre y crear mesa; sugerir siguiente número libre de la sucursal.
3. Completar capacidad y nombre opcional. Conservar número único por sucursal como identificador visible estable.
4. Mover mesas con ajuste a cuadrícula; ofrecer controles alternativos al arrastre para tablet y teclado.
5. Guardar la distribución completa de forma atómica y con versión esperada. Si otra persona la modificó, mostrar conflicto antes de sobrescribir.

No permitir superposición ni posiciones fuera del plano. Desactivar salón sólo sin atenciones abiertas y conservando sus mesas/historial. Una mesa ocupada no cambia de salón ni se desactiva. Mesas con historia se desactivan; sólo mesas sin historia pueden eliminarse. Los cambios de ubicación son exclusivamente de configuración, sin modificar una atención existente.

Migrar mesas existentes a un salón Principal por sucursal con posiciones deterministas, sin cambiar sus IDs ni sus pedidos. No crear datos de ejemplo comerciales.

## 2. Pantalla diaria: plano y panel lateral

Software de sucursal → Mesas. Mostrar salones como pestañas y sus mesas como tarjetas sobre el plano.

Cada mesa muestra número/nombre, estado, comensales, tiempo transcurrido y total confirmado cuando está ocupada. Estado indicado por texto e icono además del color:

- Libre: no existe atención abierta.
- Ocupada: existe atención abierta.
- Cuenta solicitada: atención abierta con indicador de precuenta; no libera la mesa ni registra un pago.

Limpieza y fuera de servicio son estados de servicio independientes: impiden nuevas aperturas. Al cerrar una atención, la mesa queda libre si continúa habilitada; no imponer limpieza automática en esta versión.

Buscar mesa por número/nombre. Seleccionar abre un panel lateral con URL propia; recargar o compartir esa URL recupera la atención. En tablet el panel puede ocupar el ancho disponible y mantiene un retorno claro al plano.

## 3. Apertura

Mesa libre → panel con número automático, comensales obligatorios positivos, camarero opcional, contacto opcional y observaciones → Abrir mesa.

Preseleccionar al usuario actual si su rol es mozo; permitir asignar sólo un miembro activo con rol operativo válido. No crear usuarios ni clientes desde este formulario. Contacto se guarda como nombre/teléfono, sin CRM adicional.

Comensales por encima de capacidad requieren aviso y confirmación expresa, no una prohibición rígida. Registrar apertura y responsable en servidor. El índice único existente y el bloqueo de mesa garantizan una atención abierta: si otro usuario se adelantó, ofrecer abrir la atención existente.

## 4. Adición rápida y rondas

El panel mantiene dos sectores: catálogo y consumo. Catálogo con categorías, búsqueda por nombre/SKU y variantes disponibles; un clic agrega una unidad, y productos con varias presentaciones permiten elegir. Admitir cantidades fraccionarias y comentarios por línea.

Separar visualmente:

- Nueva ronda: borrador editable persistido en servidor, con controles +/−, cantidad directa y quitar línea.
- Consumo confirmado: líneas enviadas, agrupadas por ronda con hora y estado de cocina.

Un borrador compartido por atención, protegido por versión. Guardar cambios sin bloquear la escritura del usuario; mostrar Guardando, Guardado o Error y no afirmar persistencia antes de confirmación del servidor. Ante conflicto conservar el contenido local y ofrecer comparar/recargar, sin reenviar automáticamente.

Mostrar total confirmado y subtotal de la ronda por separado. Los productos en borrador todavía no son venta confirmada, ni afectan cocina o stock.

Botón principal: Confirmar pedido · importe de la ronda. Deshabilitado si no hay líneas, existen errores o guardados pendientes.

Confirmar revalida catálogo y disponibilidad; si el precio cambió desde el borrador, devolver la diferencia para revisión explícita antes de confirmar. En una transacción: congelar descripción/precio/cantidad, confirmar ronda, crear comanda y auditoría/evento y recuperar respuesta idempotente. La respuesta confirma el guardado; no depende de que cocina haya recibido ya el aviso.

Después se mantiene el panel abierto, con consumo actualizado y una nueva ronda vacía. Confirmaciones repetidas o concurrentes no duplican productos ni comandas.

## 5. Cocina digital

Cada ronda confirmada genera una comanda digital identificable por atención, mesa/canal, número y hora. La primera versión usa una cola de preparación común, sin configuración de múltiples sectores o impresoras.

Pendiente → En preparación → Listo → Entregado. Permitir transiciones por ítem; estado general derivado, sin otro estado editable que pueda contradecir las líneas. Cocina prepara; mozo/encargado confirma entrega.

Una línea confirmada no se elimina ni cambia silenciosamente de cantidad: anulación autorizada con motivo y responsable, aviso persistente para cocina, y nueva línea en otra ronda si corresponde. Una cancelación conserva el historial. Si estaba preparada/entregada, advertir antes de autorizar.

Al reconectar, cargar estado actual desde servidor; deduplicar eventos. La futura impresión consumirá la comanda existente y registrará intentos/reimpresiones sin volver a confirmar ni cobrar.

## 6. Cuenta y cobro

Acciones separadas: Solicitar cuenta y Cobrar. Solicitar cuenta marca la precuenta; se puede volver a adicionar mientras no se confirme la cuenta para cobro. Una nueva confirmación de productos retira el indicador de cuenta solicitada y deja constancia de que cambió el total.

Cobrar abre resumen con consumos confirmados, total, pagos y saldo. Si queda borrador, primero confirmar o descartar explícitamente; no ignorarlo ni cobrarlo por accidente. Abrir el resumen no congela la atención. La acción Confirmar cuenta congela consumos/total antes del primer pago; si se abandona el cobro antes de confirmar, se puede volver a adicionar.

Cuenta confirmada: no admite nuevos productos; la primera versión no incorpora reapertura comercial. Advertir esta consecuencia en la confirmación. Una cuenta confirmada sin pagos puede anularse junto con la atención, con permiso y motivo. Con pagos registrados corresponde el flujo autorizado de reembolso, no la cancelación simple.

Requerir caja abierta. Si hay una sola sesión disponible, seleccionarla automáticamente; si hay varias, pedir elección antes de cobrar.

Pagos: efectivo, débito, crédito, transferencia y billetera; permitir combinar medios y pagos parciales sobre el saldo. Precargar saldo pendiente en efectivo, editable. En efectivo mostrar recibido y vuelto; los medios electrónicos se registran tras comprobar recepción, sin pasarela integrada.

Una confirmación de varios medios es atómica. Bloquear la cuenta para evitar sobrecobro; pagos, movimientos de caja, auditoría y respuesta idempotente se registran juntos. Ante respuesta incierta, consultar/reintentar con la misma clave, nunca ingresar el pago otra vez a ciegas.

Con saldo pendiente: Registrar pago y continuar, sin liberar mesa. Con saldo cero: Cobrar y cerrar mesa registra pagos y cierra cuenta/atención atómicamente; guarda hora de cierre y libera mesa. No cerrar con deuda. Si un pago previo dejó saldo cero sin completar el cierre, ofrecer Cerrar mesa sin generar otro pago.

Devoluciones posteriores se registran como reembolsos vinculados; no reabren la mesa ni alteran el cobro original. Ticket interno disponible al cerrar; no es comprobante fiscal.

Sin descuentos, división por persona/productos, propinas, traslado/unión de mesas ni cuenta corriente en esta ampliación. Se conservan futuras extensiones explícitas sin agregar controles vacíos.

## 7. Modelo y compatibilidad

- salon: espacio local, orden, estado y versión del plano.
- mesa existente: agregar salon_id, nombre opcional y coordenadas; conservar número/ID/historial.
- pedido existente: atención completa; agregar comensales, camarero, apertura/cierre y precuenta. No crear otra venta activa paralela.
- ronda_pedido: borrador/confirmación y versión; item_pedido existente se vincula a una ronda.
- comanda: envío digital único por ronda confirmada; estados de preparación en ítems.
- cuenta_venta, pago, caja, sesion_caja y movimiento_dinero: usar el diseño de Base.md, sin duplicar saldo editable.

FK compuestas, contexto comercio/sucursal, RLS y autorización en servidor. Precios/decimales, día operativo y redondeo conservan las convenciones existentes. Una ronda confirmada congela sus líneas; la cuenta confirmada congela el consumo completo para cobro.

Backfill de ítems históricos en rondas identificadas como heredadas; no generar comandas retrospectivas ni pagos inventados. Revisar atenciones abiertas al habilitar el flujo; nunca enviar automáticamente lo cargado antes de la migración. Mantener endpoints/rutas actuales compatibles durante la transición y publicar nuevos contratos de rondas, plano, cocina y cobros en OpenAPI.

Stock: conservar la estrategia vigente. No habilitar descuento hasta disponer del libro real; cuando exista, una salida por ítem al confirmar envío/entrega según su tipo, con referencia única. Anular o reembolsar no repone automáticamente mercadería.

## 8. Permisos y verificación

Propietario/encargado configuran salones/mesas, autorizan anulaciones/cancelaciones y reembolsos. Propietario/encargado/mozo/cajero abren y adicionan. Cocina consulta y actualiza preparación. Propietario/encargado/cajero confirman cuentas y cobran; mozo solicita cuenta y confirma entrega. El servidor verifica rol y pertenencia actual también antes de un replay.

Secuencia de implementación: migración aditiva y compatibilidad → configuración/plano → apertura/panel/borrador → confirmación/comandas/cocina → caja/cuentas/pagos/cierre → pruebas y despliegue local.

Probar concurrencia de apertura, edición de plano/borrador, confirmación/reintentos, anulación con aviso, desconexión, cambio de sucursal, snapshots/precios, saldo/pagos simultáneos, rollback y cierre. Mantener regresiones de acceso, organización, catálogo y plataforma. Probar navegación por teclado y tablet; una nueva ronda nunca modifica ni reenvía la anterior.

Entregable operativo: configurar salón/plano → abrir con comensales → confirmar primera ronda → confirmar segunda ronda → preparar/entregar → solicitar cuenta → combinar pagos → cerrar → reutilizar mesa, con persistencia e historial comprobados.
