# Base de datos básica para el producto gastronómico

## Propuesta

> Ampliación funcional acordada el 29/10/2026: [Flujo de salones, atención, cocina y cobros](Flujo_Mesas_Pedidos.md). Para la próxima implementación ese documento reemplaza las limitaciones de este recorte respecto de salones, plano y rondas/comandas. Conserva `pedido` como atención completa y los contratos históricos; no significa que la ampliación ya esté implementada. El conteo de 22 tablas corresponde al recorte original descrito debajo.

Empezar con **22 tablas**, frente a las 256 clases del modelo completo. El objetivo es tener un producto que permita operar un local y administrar varios comercios desde la misma plataforma, conservando una base que pueda crecer.

Esta es una propuesta de recorte para el primer producto, no una afirmación de cobertura de todos los requisitos. Los documentos originales se usan como referencia de arquitectura y dominio; su clasificación de 190 clases como «núcleo» no obliga a implementarlas en esta primera versión.

Se conserva el stack del documento: **Go, monolito modular, PostgreSQL, pgx, sqlc, goose y API OpenAPI**. Los clientes pueden ser Expo, React/Vite y Next.js según la interfaz que se implemente. Ninguna interfaz necesita una base central distinta. SQLite móvil y sincronización quedan para una etapa posterior.

## Qué permite vender esta primera versión

- Crear comercios y sucursales; iniciar cada comercio con una sucursal.
- Dar acceso a propietarios, encargados, cajeros, mozos y cocina mediante roles fijos.
- Administrar categorías, productos, variantes y precios por sucursal.
- Mostrar una carta QR de consulta con el mismo catálogo.
- Registrar pedidos de salón, mostrador y retiro.
- Gestionar mesas y mostrar a cocina los ítems enviados, en preparación, listos y entregados.
- Cobrar una cuenta con uno o varios medios de pago y registrar pagos parciales.
- Abrir y cerrar cajas, registrar gastos pagados y consultar diferencias de efectivo.
- Controlar stock simple de productos de reventa, con entradas, salidas y ajustes.
- Consultar ventas, cobros, gastos y productos vendidos con consultas sobre los registros existentes.
- Mostrar o imprimir un ticket interno desde los datos confirmados de la venta.

**Límites explícitos:** una cuenta por pedido; sin división de ítems entre cuentas, sin reunir pedidos, sin cuenta corriente, sin propinas separadas, sin descuentos complejos y sin pagos integrados. Los cobros electrónicos se registran manualmente tras comprobar su recepción. Los productos elaborados tienen disponibilidad manual, sin consumo automático de ingredientes. El ticket interno no implementa facturación fiscal: esta versión debe utilizarse junto con el mecanismo fiscal que ya tenga el comercio.

## Convenciones

- Identificadores `uuid`, generados como UUIDv7 desde Go.
- Dinero `numeric(19,4)`; cantidades `numeric(20,6)`. API con decimales como texto.
- Instantes `timestamptz`; zona horaria y corte de día operativo en la sucursal.
- Moneda única por comercio, inicialmente ARS. No se implementan conversiones.
- Todas las tablas del comercio llevan `comercio_id`. Las locales llevan también `sucursal_id`.
- Tablas mutables: `creado_en`, `actualizado_en`; pedidos y cuentas también `version`.
- `?` indica un campo opcional. Los campos enumerados a continuación son el diccionario lógico; no son una migración SQL ejecutable.
- Catálogos con `activo` para conservar referencias históricas. Libros de dinero, stock y auditoría se corrigen con nuevos registros.

## Las 22 tablas

### 1. Organización y acceso — 5 tablas

| Tabla | Campos principales | Función |
|---|---|---|
| `comercio` | `id`, `nombre`, `slug`, `razon_social?`, `cuit?`, `moneda`, `estado` | Frontera de datos de cada negocio. `slug` único para la carta pública. |
| `sucursal` | `id`, `comercio_id`, `nombre`, `direccion?`, `zona_horaria`, `corte_dia_operativo`, `activo` | Local físico. Conservarla incluso si al inicio hay uno solo. |
| `usuario` | `id`, `nombre`, `email`, `password_hash`, `estado` | Identidad global; email normalizado único y contraseña con Argon2id. |
| `miembro_comercio` | `id`, `comercio_id`, `usuario_id`, `rol`, `activo` | Pertenencia y rol fijo. Una persona puede participar en varios comercios. |
| `sesion_usuario` | `id`, `usuario_id`, `token_hash`, `vence_en`, `revocada_en?` | Sesiones revocables; nunca guardar el token original. |

Roles: `propietario`, `encargado`, `cajero`, `mozo`, `cocina`. Para simplificar, el acceso es a todas las sucursales del comercio según el rol. No hay permisos personalizados ni asignación individual por sucursal. Cada solicitud selecciona un comercio y sucursal y el servidor valida su pertenencia; no se confía en el contexto enviado por el cliente.

### 2. Catálogo — 4 tablas

| Tabla | Campos principales | Función |
|---|---|---|
| `categoria_producto` | `id`, `comercio_id`, `nombre`, `orden`, `activo` | Agrupación de la carta. |
| `producto` | `id`, `comercio_id`, `categoria_id`, `nombre`, `descripcion?`, `tipo`, `imagen_ref?`, `activo` | Producto de tipo `elaborado` o `reventa`. La imagen reside fuera de PostgreSQL. |
| `variante_producto` | `id`, `comercio_id`, `producto_id`, `nombre`, `sku?`, `unidad`, `controla_stock`, `activo` | Unidad vendible. Todo producto tiene al menos una variante, aunque sea «Estándar». |
| `oferta_sucursal` | `id`, `comercio_id`, `sucursal_id`, `variante_id`, `precio`, `disponible` | Precio actual y disponibilidad por local. Una oferta por variante y sucursal. |

Se conservan variantes para tamaños y presentaciones. Se eliminan listas de precios, precios por canal, promociones, cupones, combos estructurados y modificadores. Un combo puede venderse inicialmente como un producto independiente, sin descontar componentes. Los precios son finales; el desglose fiscal se incorporará con el módulo correspondiente.

### 3. Mesas, pedidos y cocina — 3 tablas

| Tabla | Campos principales | Función |
|---|---|---|
| `mesa` | `id`, `comercio_id`, `sucursal_id`, `numero`, `capacidad`, `estado_servicio`, `activo` | Mesa sin plano complejo. Servicio: `habilitada`, `limpieza` o `fuera_servicio`. |
| `pedido` | `id`, `comercio_id`, `sucursal_id`, `mesa_id?`, `creado_por_id`, `numero`, `canal`, `estado`, `nombre_contacto?`, `telefono_contacto?`, `observaciones?`, `dia_operativo`, `version` | Consumo de salón, mostrador o retiro. El autor referencia una pertenencia del comercio. |
| `item_pedido` | `id`, `comercio_id`, `sucursal_id`, `pedido_id`, `variante_id`, `descripcion_snapshot`, `cantidad`, `precio_unitario`, `importe`, `observaciones?`, `estado`, `estado_cocina`, `enviado_en?` | Línea con descripción y precio históricos, independiente de cambios futuros del catálogo. |

Pedido: `abierto`, `cerrado`, `cancelado`. Ítem: `activo`, `anulado`. Cocina: `sin_enviar`, `pendiente`, `en_preparacion`, `listo`, `entregado`, `cancelado`.

La pantalla de cocina consulta los ítems enviados de pedidos abiertos. No se crean tablas de comandas, sectores ni tandas en este alcance. El envío usa idempotencia y evento de salida. Un ítem enviado no cambia de cantidad silenciosamente: se anula con aviso a cocina y se agrega una nueva línea. El historial de esas acciones queda en auditoría.

Ocupación de una mesa = existencia de un pedido abierto asociado. Se admite un solo pedido abierto por mesa. Antes de liberar la mesa se cierra o cancela el pedido; las nuevas rondas agregan ítems al mismo pedido.

### 4. Venta y cobro — 2 tablas

| Tabla | Campos principales | Función |
|---|---|---|
| `cuenta_venta` | `id`, `comercio_id`, `sucursal_id`, `pedido_id`, `numero_ticket`, `estado`, `total`, `confirmada_en?`, `cerrada_en?`, `dia_operativo?`, `version` | Una cuenta por pedido. Estados: `abierta`, `confirmada`, `cerrada`, `anulada`. |
| `pago` | `id`, `comercio_id`, `sucursal_id`, `cuenta_id`, `sesion_caja_id`, `registrado_por_id`, `tipo`, `pago_original_id?`, `medio`, `importe`, `efectivo_recibido?`, `vuelto?`, `referencia?`, `fecha`, `dia_operativo`, `motivo?` | Cobro confirmado o reembolso manual confirmado, siempre con importe positivo. |

Medios fijos: `efectivo`, `debito`, `credito`, `transferencia`, `billetera`. No hay tabla editable de medios de pago.

Los tipos de pago son `cobro` y `reembolso`. Un reembolso referencia el cobro original, conserva su medio y requiere motivo y autorización. No se modifica ni elimina el cobro original.

La cuenta se confirma al iniciar el cobro y congela líneas y total; después no admite edición de consumos. El saldo se calcula como `total - cobros + reembolsos`. No se guarda un segundo saldo editable. Una devolución posterior al cierre no reabre el servicio de mesa: se registra y los reportes muestran su efecto. En esta primera versión se admiten reembolsos de dinero, pero no devoluciones parciales de productos con recálculo de la venta.

El ticket interno se obtiene de cuenta, ítems y pagos. No necesita tabla propia porque no hay series fiscales ni emisión externa. Una reimpresión es una copia del mismo ticket. La cola persistente de impresión del agente local se incorpora cuando se implemente esa función.

### 5. Caja y gastos — 4 tablas

| Tabla | Campos principales | Función |
|---|---|---|
| `caja` | `id`, `comercio_id`, `sucursal_id`, `nombre`, `activo` | Puesto de caja del local. |
| `sesion_caja` | `id`, `comercio_id`, `sucursal_id`, `caja_id`, `abierta_por_id`, `cerrada_por_id?`, `abierta_en`, `cerrada_en?`, `saldo_inicial`, `efectivo_declarado?`, `dia_operativo` | Apertura y cierre. La sesión cumple la función de turno; no hay `turno_caja` adicional. |
| `movimiento_dinero` | `id`, `comercio_id`, `sucursal_id`, `sesion_caja_id`, `pago_id?`, `gasto_id?`, `reversion_de_id?`, `medio`, `importe_firmado`, `motivo?`, `registrado_por_id`, `fecha`, `dia_operativo` | Libro de cobros, reembolsos, gastos y entradas/salidas manuales. Positivo entra; negativo sale. |
| `gasto` | `id`, `comercio_id`, `sucursal_id`, `concepto`, `categoria`, `importe`, `medio`, `registrado_por_id`, `fecha`, `dia_operativo` | Solo gastos ya pagados. Categoría como texto controlado en la aplicación, sin proveedores ni cuentas por pagar. |

Cada cobro, reembolso o gasto genera exactamente un movimiento dentro de la misma transacción. El movimiento referencia un pago **o** un gasto; un movimiento manual no referencia ninguno y exige motivo. Un pago solo puede originar un movimiento. Un gasto solo puede originar un movimiento. Toda referencia debe pertenecer a la misma sucursal y comercio.

`efectivo_esperado = saldo_inicial + suma(movimientos de efectivo)`.

El saldo inicial no vuelve a registrarse como ingreso. La diferencia de cierre es `efectivo_declarado - efectivo_esperado`. Los movimientos electrónicos sirven para el resumen del turno y no afectan el efectivo esperado; este alcance no administra saldos bancarios ni liquidaciones de pasarelas. No sumar los pagos o gastos otra vez al calcular caja.

Una sesión cerrada no admite movimientos nuevos. Una corrección genera una compensación en una sesión abierta y referencia el movimiento original. El cambio se audita y se controla para que no se compense más de lo permitido.

### 6. Stock simple — 1 tabla

| Tabla | Campos principales | Función |
|---|---|---|
| `movimiento_stock` | `id`, `comercio_id`, `sucursal_id`, `variante_id`, `item_pedido_id?`, `reversion_de_id?`, `tipo`, `cantidad_firmada`, `motivo?`, `registrado_por_id`, `fecha` | Entradas manuales, ventas, ajustes y reversión de movimientos. |

La existencia es la suma de movimientos por sucursal y variante. No hay columna de stock que el usuario pueda sobrescribir.

Se controla stock únicamente para reventa en unidad base, sin depósitos, lotes, reservas, recetas ni costos. Cada sucursal funciona como una única ubicación. El stock inicial entra como ajuste identificado.

Al enviar a cocina o confirmar para entrega un ítem de reventa, se descuenta una sola vez y se impide cambiar su cantidad. Los pedidos de mostrador usan ese mismo paso aunque no pasen por cocina. La anulación no repone automáticamente mercadería: si vuelve a existir físicamente, un usuario autorizado registra la reversión vinculada al movimiento original; si se perdió, la salida se conserva. Reembolsar dinero tampoco repone stock por sí solo.

Bloquear la variante en su sucursal, comprobar existencia y registrar la salida dentro de la misma transacción. Las entradas y ajustes de esa variante deben respetar el mismo bloqueo. Una restricción única impide dos salidas de venta para el mismo ítem. Las reposiciones vinculadas no pueden superar la salida original.

### 7. Integridad y comunicación — 3 tablas

| Tabla | Campos principales | Función |
|---|---|---|
| `auditoria` | `id`, `comercio_id`, `sucursal_id?`, `actor_id`, `accion`, `entidad`, `entidad_id`, `antes?`, `despues?`, `motivo?`, `fecha` | Evidencia de cambios sensibles; sin contraseñas ni tokens. Referencia genérica solo para auditoría, validada por el servidor. |
| `clave_idempotencia` | `id`, `comercio_id`, `ambito`, `clave`, `hash_peticion`, `resultado`, `creada_en` | Reintentar operaciones sin duplicar cobros, pedidos, envíos o movimientos. |
| `evento_salida` | `id`, `comercio_id`, `sucursal_id?`, `tipo`, `entidad_id`, `payload`, `creado_en`, `procesado_en?`, `intentos` | Outbox para avisar cambios a cocina y otros clientes después del commit. |

La clave y el resultado se escriben junto con la operación en la misma transacción. Misma clave y distinto contenido se rechaza. Un conflicto concurrente espera o recupera el resultado confirmado, sin ejecutar la acción por segunda vez. La entrega de eventos puede repetirse: consumidores deduplican por ID y actualizan la pantalla desde el estado del servidor.

## Relaciones principales

```mermaid
erDiagram
    COMERCIO ||--o{ SUCURSAL : tiene
    COMERCIO ||--o{ MIEMBRO_COMERCIO : habilita
    USUARIO ||--o{ MIEMBRO_COMERCIO : participa
    USUARIO ||--o{ SESION_USUARIO : inicia
    CATEGORIA_PRODUCTO ||--o{ PRODUCTO : agrupa
    PRODUCTO ||--|{ VARIANTE_PRODUCTO : presenta
    VARIANTE_PRODUCTO ||--o{ OFERTA_SUCURSAL : ofrece
    SUCURSAL ||--o{ OFERTA_SUCURSAL : define
    SUCURSAL ||--o{ MESA : tiene
    MESA o|--o{ PEDIDO : recibe
    PEDIDO ||--o{ ITEM_PEDIDO : contiene
    VARIANTE_PRODUCTO ||--o{ ITEM_PEDIDO : identifica
    PEDIDO ||--|| CUENTA_VENTA : tiene
    CUENTA_VENTA ||--o{ PAGO : recibe
    CAJA ||--o{ SESION_CAJA : abre
    SESION_CAJA ||--o{ PAGO : registra
    SESION_CAJA ||--o{ MOVIMIENTO_DINERO : contabiliza
    PAGO o|--o| MOVIMIENTO_DINERO : origina
    GASTO o|--o| MOVIMIENTO_DINERO : origina
    VARIANTE_PRODUCTO ||--o{ MOVIMIENTO_STOCK : registra
    ITEM_PEDIDO o|--o{ MOVIMIENTO_STOCK : origina
```

El diagrama muestra relaciones de negocio; omite relaciones transversales de comercio, sucursal y autor para facilitar su lectura. No se omiten en el esquema físico. Auditoría, idempotencia y outbox son las otras tres tablas transversales.

## Reglas mínimas para implementar

1. **Aislamiento:** `UNIQUE(comercio_id, id)` y FK compuestas hacia datos del comercio. Para referencias locales, `UNIQUE(comercio_id, sucursal_id, id)` y FK que incluyan ambos contextos. RLS como defensa adicional con contexto por transacción y un rol de aplicación que no la omita. Validar permisos en Go.
2. **Unicidad:** pertenencia por usuario/comercio; oferta por sucursal/variante; número de mesa por sucursal; número de pedido y ticket por sucursal; cuenta por pedido; clave de idempotencia por comercio/ámbito/clave.
3. **Concurrencia:** índice único parcial para una sesión abierta por caja y otro para un pedido abierto por mesa no nula. Pedidos y cuentas se actualizan con versión esperada; cambios en ítems bloquean o actualizan la versión del pedido.
4. **Importes:** cantidades positivas, precios no negativos, cobros/reembolsos positivos. En efectivo, recibido menos vuelto debe igualar importe del cobro. El servidor calcula los totales y define el redondeo de la moneda.
5. **Cobro:** bloquear la cuenta y comprobar saldo antes de registrar. La suma de cobros no supera el total. Reembolsos bloquean el cobro original y no superan su importe menos reembolsos previos. Cerrar comercialmente requiere saldo cero; sin cuenta corriente.
6. **Venta:** confirmar congela total, precios y líneas activas. Un pedido con cobros no se cancela como si nunca hubiera existido. El flujo de reembolso conserva la venta y su historial. Para este alcance no se editan productos vendidos ni se hacen devoluciones parciales de artículos.
7. **Atomicidad:** cobro + movimiento + auditoría + idempotencia + evento de salida se confirman juntos. Lo mismo para enviar un ítem con su salida de stock, cuando corresponda. Los avisos se entregan después de confirmar.
8. **Historia:** desactivar catálogos, no borrar ventas. Bloquear actualización y borrado de libros para el rol operativo. Las sesiones cerradas y las cuentas confirmadas no se modifican fuera de los flujos autorizados.
9. **Fechas:** guardar el día operativo al registrar cada venta, cobro, gasto y movimiento. La venta y su cobro pueden pertenecer a días distintos; los reportes respetan esa diferencia.
10. **Reportes:** ventas desde cuentas confirmadas/cerradas e ítems congelados; cobros y reembolsos desde pagos; caja desde movimientos; gastos desde gastos. No sumar tablas que describen el mismo hecho. Sin costo de recetas, no ofrecer un reporte de utilidad real.

Índices iniciales: pedidos por `(comercio_id, sucursal_id, estado, creado_en)`; ítems por pedido y estado de cocina; pagos por cuenta; movimientos de caja por sesión; stock por comercio/sucursal/variante; auditoría por comercio/fecha; outbox pendiente por fecha. No particionar ni añadir réplicas solo por previsión de crecimiento.

## Qué se pospone y cómo se incorpora

| Función | Simplificación inicial | Ampliación posterior |
|---|---|---|
| Permisos | Roles fijos de comercio | Roles configurables y acceso por sucursal |
| Suscripciones SaaS | Alta y habilitación manual de comercios | Planes, suscripciones, cuotas y cobro automático |
| Clientes | Nombre y teléfono opcionales en pedido | Cliente, direcciones, cuenta corriente y fidelización |
| Cocina | Estados en ítems | Sectores, envíos, comandas y cola de impresión |
| División de cuenta | Una cuenta por pedido; varios pagos | Asignaciones de ítems y aplicaciones de pagos |
| Facturación fiscal | Ticket interno y mecanismo fiscal externo | Configuración fiscal, comprobantes e intentos; sin volver a cobrar |
| Inventario | Reventa por sucursal | Insumos, depósitos, recetas versionadas, producción y lotes |
| Compras | Entradas manuales de stock y gastos pagados, hechos separados | Proveedores, recepciones, documentos, deuda y pagos |
| Delivery | Mostrador y retiro | Entrega, direcciones, zonas y repartidores |
| Web | Carta QR de consulta | Carrito, pedidos y cobro online |
| Offline | Operación conectada | Diario SQLite, sincronización, conflictos y agente local |
| Finanzas | Resumen por medio en cada sesión | Cuentas financieras, transferencias y conciliación |

Las extensiones requieren migraciones y ajustes de lógica. Conservar comercio, sucursal, variante, cuenta, pago y libros reduce el cambio, pero no elimina el trabajo de incorporar nuevos módulos.

## Administración de la plataforma SaaS

El panel interno `/plataforma` permite dar de alta comercios con su primera sucursal y propietario, listar sus datos administrativos y suspender o reactivar su acceso. Tiene identidad y sesión propias: un administrador del SaaS no obtiene pertenencia ni permisos operativos en los comercios.

Esta infraestructura agrega tres tablas al recorte gastronómico de 22 tablas: `administrador_plataforma`, `sesion_plataforma` y `auditoria_plataforma` (25 en el modelo extendido). La auditoría registra al operador real; no lo representa como propietario del comercio. El comando administrativo previo conserva su auditoría y comportamiento.

La suspensión utiliza `comercio.estado = inactivo`, conserva datos y pertenencias, y bloquea el acceso desde la siguiente solicitud. No afecta los otros comercios del usuario. La reactivación restablece las pertenencias activas. Cada cambio requiere motivo y se confirma junto con su auditoría.

El alta puede crear una identidad de propietario con contraseña inicial entregada manualmente o vincular un usuario activo existente sin modificar sus credenciales. No hay registro público ni envío automático de emails. Planes, suscripciones, cuotas y cobros del SaaS siguen pospuestos.

## Orden de desarrollo sugerido

1. Comercio, sucursal, acceso y catálogo.
2. Mesas, pedidos y cocina, con auditoría, idempotencia y outbox desde las primeras operaciones.
3. Cuentas, cobros, caja, gastos y ticket interno.
4. Stock simple, carta QR y reportes básicos.

Para el primer piloto se puede habilitar solo una sucursal y una caja por comercio sin quitar esas entidades. Así se evita construir funciones avanzadas antes de validar el uso real.

**Recomendación:** usar este modelo como alcance inicial. Conserva el circuito diario de venta y cobro, y deja explícitos los módulos que todavía no ofrece. La reducción proviene de limitar funciones, no de perder integridad de dinero o mezclar datos de negocios distintos.
