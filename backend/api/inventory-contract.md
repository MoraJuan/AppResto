# Contrato backend: inventario y partes

Base: `32e50bb` (`func-v1`). Rutas privadas bajo `/api/v1/comercios/{comercio_id}/sucursales/{sucursal_id}`. Requieren sesión, CSRF/origin cuando corresponda, pertenencia activa y sucursal activa. Las escrituras usan la transacción RLS de organización; cuando indiquen `Idempotency-Key`, su reserva, auditoría, outbox y resultado se confirman con la operación.

## Convenciones

- UUID en `id`; horas RFC3339 y fechas `YYYY-MM-DD` inclusivas en ambos extremos para historial y movimientos.
- Importes y cantidades decimales se reciben/devuelven como texto; dinero conserva `numeric(19,4)` y cantidades `numeric(20,6)`. Nunca se convierten a `float`.
- Listados aceptan `limite` (1–100, predeterminado 50) y `cursor` opaco; orden estable descendente por fecha e ID. Filtros documentados por recurso se aplican en SQL.
- Respuestas de lista: `{ "items": [...], "siguiente_cursor": "..." | null }`.
- Toda mutación requiere `Idempotency-Key`; misma clave y cuerpo devuelve el resultado original, y otro cuerpo responde 409.

## Inventario

| Método y ruta | Roles | Uso |
|---|---|---|
| `GET /stock` | todos los miembros operativos | Saldos paginados del libro; cada item tiene `id` (item_stock_id), exactamente uno de `variante_id`/`insumo_id`, nombre, tipo, unidad, controla_stock, stock_minimo y saldo. Filtra `busqueda`, `tipo` (`reventa`/`ingrediente`), `solo_controlados`, cursor. |
| `GET /stock/movimientos` | propietario, encargado, cajero | Libro paginado; filtros `variante_id` o `insumo_id`, `tipo`, `desde`, `hasta`, `origen_id`. |
| `POST /stock/movimientos` | propietario, encargado | Entrada, ajuste o merma con `variante_id` o `insumo_id`, `tipo`, `cantidad` positiva, `motivo` y clave idempotente. Ajuste agrega `direccion` (`entrada`/`salida`); merma siempre descuenta. Jamás permite saldo negativo. |
| `POST /stock/reversiones` | propietario, encargado | Revertir una salida identificada con `movimiento_id`, `cantidad` y `motivo`; acumulado revertido no supera el original. No se revierte una recepción de compra por esta ruta. |
| `PUT /catalogo/variantes/{variante_id}/control-stock` | propietario, encargado | Activar/desactivar control de la variante. La migración conserva inactivas las variantes existentes. Activar requiere saldo inicial no negativo documentado. |
| `GET /insumos` | propietario, encargado | Catálogo paginado de insumos con `busqueda` y `activo`. |
| `POST /insumos` | propietario, encargado | `{ "nombre": "Harina", "unidad_base": "kg", "stock_minimo": "2.000" }`. `stock_minimo` es opcional, predeterminado `0`; unidad fija; no hay conversiones. |
| `PATCH /insumos/{insumo_id}` | propietario, encargado | Actualiza nombre/estado/stock_minimo, nunca `unidad_base` después de crear stock o recetas. |
| `GET /recetas?variante_id=` | propietario, encargado | Versiones e historial de recetas; la consulta completa queda restringida a administración. |
| `POST /recetas` | propietario, encargado | Crea versión inmutable con componentes y cantidades positivas en la unidad base fija del ingrediente; sin conversiones implícitas. |
| `POST /rondas/{ronda_id}/preview-stock` | miembros operativos | Preview sin escritura del consumo de ingredientes y reventa por ítem; informa faltantes y cantidades, sin costos. |

Creación de receta: `{ "variante_id": "uuid", "componentes": [{"insumo_id":"uuid","cantidad":"0.125"}] }`. Las recetas son globales por variante y referencian IDs globales de ingrediente; el hook resuelve el `item_stock_id` de esa sucursal. Si todavía no existe, lo crea con saldo cero; el saldo inicial se ingresa con un movimiento documentado.

La función SQL `consumir_stock_ronda(comercio, sucursal, ronda)` es el hook para confirmación de ronda desde `orders`: se ejecuta en la misma transacción PostgreSQL, valida el contexto RLS y los permisos operativos, toma locks de stock en orden determinista, rechaza faltantes y registra una salida única por ítem y componente. Un marcador por ronda impide consumir una segunda vez aunque cambie la receta activa. La cobranza no llama el hook. La anulación conserva movimientos; cualquier reposición requiere reversión autorizada y motivo.

## Clientes

| Método y ruta | Roles |
|---|---|
| `GET /clientes?busqueda=&limite=&cursor=` | miembros operativos |
| `POST /clientes` | propietario, encargado, cajero, mozo |
| `GET /clientes/{cliente_id}` | miembros operativos |
| `PATCH /clientes/{cliente_id}` | propietario, encargado, cajero |
| `GET /clientes/{cliente_id}/ventas?desde=&hasta=&limite=&cursor=` | propietario, encargado, cajero |

Las fechas de historial son `YYYY-MM-DD` según el día operativo de sucursal: `desde` y `hasta` inclusivos; los filtros se aplican sobre la venta registrada.

`pedido.cliente_id` es opcional; se asigna en `POST /pedidos/{pedido_id}/cliente` con `{ "cliente_id":"uuid" }` o se limpia enviando `null`. Al asignar se conservan `cliente_nombre_snapshot` y `cliente_telefono_snapshot`. El historial usa pedidos con cuenta confirmada/cerrada y sus snapshots. No se incorpora cuenta corriente.

## Proveedores y recepciones

| Método y ruta | Roles |
|---|---|
| `GET /proveedores?busqueda=&limite=&cursor=` | propietario, encargado, cajero |
| `POST /proveedores` | propietario, encargado |
| `GET /proveedores/{proveedor_id}` | propietario, encargado, cajero |
| `PATCH /proveedores/{proveedor_id}` | propietario, encargado |
| `GET /proveedores/{proveedor_id}/compras?desde=&hasta=&limite=&cursor=` | propietario, encargado, cajero |
| `POST /compras` | propietario, encargado |
| `GET /compras/{compra_id}` | propietario, encargado, cajero |

`POST /compras` registra proveedor/documento y líneas con variante de reventa o ingrediente, cantidad y costo unitario real de recepción. Cada línea identifica exactamente uno de `variante_id` o `insumo_id`; la variante debe tener control de stock activo y el ingrediente estar activo. La operación genera snapshots y entradas de stock atómicas; estado inicial `recibido`. No genera gasto, pago, caja ni saldo adeudado. Las entradas registradas no se editan; una corrección se documenta mediante operación compensatoria autorizada.

Payload: `{ "proveedor_id":"uuid", "numero_documento":"FC A 0001-00001234", "lineas":[{"variante_id":"uuid","cantidad":"3","costo_unitario":"1250.50"},{"insumo_id":"uuid","cantidad":"1.5","costo_unitario":"120.00"}], "observaciones":null }`. El proveedor debe existir; historial de compras usa fechas inclusivas de día operativo como clientes. GET `/compras/{compra_id}` devuelve en cada línea el `item_stock_id`, identificador discriminado, nombre/unidad snapshot, cantidad, costo_unitario e importe.

## Errores

Se conservan los errores HTTP existentes: 400 entrada inválida, 401 sin sesión, 403 rol/scope insuficiente, 404 recurso fuera del comercio/sucursal, 409 idempotencia/versión/stock concurrente, 500 genérico sin detalles PostgreSQL.
