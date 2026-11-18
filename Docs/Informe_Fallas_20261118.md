# Informe de fallas y funcionalidades — 18/11/2026

Revisión estática de la rama `func-v2` (commit `dd32bc3`) y de las primeras corridas del CI. Hay tres bloques: fallas concretas, funciones que existen pero están mal resueltas o a medio hacer, y funciones que no existen y hacen falta para competir con Fudo.

Severidad: **Alta** = afecta a usuarios reales o al dinero. **Media** = puede producir datos inconsistentes o esconder errores. **Baja** = rendimiento, mantenimiento o diagnóstico.

---

## 1. Fallas encontradas

### F1 · Alta · Límite de login compartido por todos los usuarios

- **Dónde:** [business.go:147](../backend/internal/httpapi/business.go), [platform.go:55](../backend/internal/httpapi/platform.go), [limiter.go](../backend/internal/auth/limiter.go)
- **Qué pasa:** la IP se toma de `r.RemoteAddr`. En producción la API recibe todo a través del nginx del frontend, así que todos los usuarios de todos los comercios llegan con la misma IP, la del contenedor nginx.
- **Impacto:** con 20 intentos de login cada 15 minutos para todo el sistema, un cambio de turno en dos o tres locales ya alcanza para dejar a todos afuera durante 15 minutos.
- **Agravantes:**
  - El contador suma también los logins exitosos. Un mozo que entra desde varias tablets llega rápido al tope de 5 intentos por email.
  - Cuando el mapa llega a 10.000 claves, se rechaza cualquier login nuevo. Alguien que pruebe muchos emails distintos bloquea a todo el mundo.
- **Corrección:**
  - Tomar la IP de `X-Forwarded-For` solo cuando la conexión viene de un proxy de confianza configurado.
  - Contar solo los intentos fallidos.
  - Cuando se llena el mapa, descartar las claves más viejas en lugar de rechazar todo.

### F2 · Media · Auditoría de pagos y comandas que puede perderse sin aviso

- **Dónde:** [orders.go:303](../backend/internal/orders/orders.go), [orders.go:1129](../backend/internal/orders/orders.go), [orders.go:1134](../backend/internal/orders/orders.go)
- **Qué pasa:** se ignora el error de `json.Unmarshal` al leer el resultado del SQL para registrar `pago.cobrar` y `comanda.crear`.
- **Impacto:** si cambia la forma del JSON que arma la query, los cobros se registran igual pero sin su auditoría individual, y nadie se entera.
- **Corrección:** propagar el error. Mejor todavía: que el repositorio devuelva structs tipados en lugar de JSON (ver D1).

### F3 · Media · Redondeo de dinero inconsistente

- **Dónde:** [orders.go:1148](../backend/internal/orders/orders.go) (`addMoney` usa `FloatString(2)`)
- **Qué pasa:** la base y el catálogo trabajan con 4 decimales (`numeric(19,4)`), pero la suma de importe más propina, que se usa para validar el efectivo recibido, redondea a 2. Los propios tests usan precios como `0.3333`.
- **Impacto:** la validación "efectivo recibido ≥ importe + propina" compara contra un valor redondeado. Puede aceptar centavos de menos o rechazar un pago justo.
- **Corrección:** un tipo `Money` único con escala y regla de redondeo definidas por moneda, usado en Go y en SQL.

### F4 · Media · El frontend adivina la forma de la respuesta de mesas

- **Dónde:** [TablesPage.tsx:22](../frontend/src/features/service/TablesPage.tsx)
- **Qué pasa:** `openOrderId` acepta tres campos distintos (`ocupacion`, `pedido_abierto`, `pedido_abierto_id`), y cada uno puede ser string, objeto o booleano.
- **Impacto:** el contrato entre API y UI ya se desalineó. Cualquier cambio en el SQL puede romper el plano de mesas sin que falle la compilación.
- **Corrección:** generar los tipos de TypeScript desde `backend/api/openapi.yaml` y dejar una sola forma del dato.

### F5 · Baja · Fallas del outbox sin detalle en el log

- **Dónde:** [worker.go:21](../backend/internal/outbox/worker.go)
- **Qué pasa:** cuando falla la publicación se loguea `"event publication failed"` sin el error.
- **Impacto:** si se traban los eventos, cocina y mesas dejan de actualizarse y el log no dice por qué.
- **Corrección:** `logger.Error("event publication failed", "err", err)`.

### F6 · Baja · Historiales paginados con OFFSET y `count(*)` en cada página

- **Dónde:** `queries/caja.sql` (ventas, pagos y sesiones de caja)
- **Impacto:** con meses de operación, las listas de ventas y pagos se van a poner lentas, porque cada página recorre y cuenta todo de nuevo.
- **Corrección:** paginación por cursor (`fecha, id`), como ya hacen stock y clientes.

### F8 · Media · La pantalla de cocina descarga todo el historial cada 3 segundos

- **Dónde:** query `Comandas` en `queries/pedidos.sql` y [KitchenPage.tsx](../frontend/src/features/service/KitchenPage.tsx)
- **Qué pasa:** el endpoint `/comandas` devuelve todas las comandas que tuvo la sucursal, incluidas las de pedidos cerrados o cancelados y las ya entregadas. El filtro de pendientes se aplica recién en el navegador.
- **Impacto:** cada tablet de cocina descarga y procesa todo el historial en cada consulta. Después de unas semanas de uso, la pantalla de cocina se vuelve lenta y consume cada vez más datos.
- **Corrección:** filtrar en SQL las comandas de pedidos abiertos con ítems activos sin entregar (o de las últimas N horas), y agregar un índice acorde.

### F7 · Baja · IDs de comanda con UUIDv4 generados en SQL

- **Dónde:** `ConfirmarRonda` en `queries/pedidos.sql` y 28 usos de `gen_random_uuid()`
- **Qué pasa:** la convención del proyecto (Base.md) es UUIDv7 generado desde Go. Los v4 no se ordenan por tiempo y fragmentan los índices.

### Corregidas durante esta revisión

| Falla | Arreglo | Commit |
|---|---|---|
| El test de cancelación de pedidos creaba una mesa repetida: número 91 (lo usa otro flujo) y posición (0,0), ya ocupada por la mesa 1 → 409 | Mesa 95 en la posición (20,5) | `dd32bc3`, `cfe504b` |
| **API:** confirmar una ronda en un pedido cancelado o con versión vieja devolvía 404 "Recurso no encontrado", aunque el pedido existe | Devuelve 409 (`conflictOnMissing`) | `bc987ba` |
| **API:** guardar el borrador de un pedido cancelado o con versión vieja devolvía 400 "Algún producto no está disponible", un mensaje engañoso para el mozo | Se valida estado y versión antes de guardar → 409 | `bc987ba` |
| Test de cancelación: pago en efectivo sin `efectivo_recibido` (400 en lugar del 409 esperado) | Se agrega el campo al cuerpo | `bc987ba` |
| Un test mock de clientes llenaba un input oculto (`.last()`) y se cortaba por timeout | El locator queda limitado al formulario de la ficha | `dd32bc3` |
| El test mock de cierre de caja esperaba el efectivo precargado, pero el arqueo ahora es a ciegas | Test alineado con el comportamiento actual | `9d366b8` |
| CI: `go build` fallaba por el VCS stamping dentro del contenedor | `GOFLAGS=-buildvcs=false` | `4d4c552` |
| Test del flujo de salón: la verificación del monitor de cocina tomaba la primera comanda de la sucursal, que ahora es la del pedido cancelado (ese flujo corre antes) | La verificación se limita a las comandas del propio pedido | `5de432f` |

> Desde `5de432f` los tres jobs del CI (`backend` con la integración completa contra `postgres-test`, `sqlc` y `frontend`) pasan en `func-v2`. `main` exige los tres checks en verde para mergear.

---

## 2. Funciones mal resueltas o incompletas

| Función | Estado actual | Problema |
|---|---|---|
| **Reembolsos** | La tabla `pago` ya admite `tipo='reembolso'`, `pago_original_id` y `motivo`, y el historial filtra por reembolso | No hay endpoint ni pantalla para registrar uno. Una devolución hoy no se puede cargar. |
| **Gastos** | Base.md los define (tabla `gasto` vinculada a caja) | La tabla no existe. Solo hay movimientos manuales de caja, sin categoría ni reporte. |
| **Medios de pago** | Tabla `medio_pago` configurable (migración 13) | Go conserva además una lista fija (`efectivo`, `debito`…) en [orders.go:1071](../backend/internal/orders/orders.go). Hay dos fuentes de verdad. |
| **Precuenta y tickets** | Se imprimen desde el navegador | No hay impresión térmica ni comanda impresa en cocina o barra. |
| **Actualización en tiempo real** | Cada pantalla consulta cada 3 s | Con varias tablets y el monitor de cocina se multiplica la carga, y hay hasta 3 s de demora en cocina. Conviene SSE con `LISTEN/NOTIFY`. |
| **Permisos** | 5 roles fijos con acceso a todas las sucursales | No se puede limitar un empleado a una sucursal ni ajustar permisos (por ejemplo, un mozo que sí puede cobrar). |
| **Cuentas de usuario** | El propietario crea el acceso con una contraseña inicial | El usuario no puede cambiar su contraseña y no hay recuperación por email. |
| **Alta de comercios** | Manual, por CLI o desde el panel de plataforma | No hay registro self-service, prueba gratis ni cobro de suscripción. |
| **Clientes** | Ficha e historial de ventas | No hay cuenta corriente ("fiado"), puntos ni descuentos por cliente. |
| **Stock** | Libro, recetas y recepciones | No hay alertas activas de stock bajo (solo se ven al entrar a la pantalla), ni conteo físico guiado ni costo de mercadería vendida. |

---

## 3. Funciones que no existen (comparado con Fudo)

Ordenadas por impacto en un piloto en Argentina.

| # | Función | Por qué importa |
|---|---|---|
| 1 | **Facturación electrónica ARCA** (Factura A/B/C, notas de crédito, CAE) | Sin esto muchos locales no pueden usarlo como sistema principal. El outbox ya resuelve los reintentos. |
| 2 | **Impresión térmica** (comandas por sector, precuenta, ticket) | La cocina y el salón dependen del papel. Requiere un agente local o ESC/POS en red. |
| 3 | **Mercado Pago** (QR y Point) y conciliación | Es el medio de pago dominante. Cargarlo a mano genera diferencias de caja. |
| 4 | **Reportes y tablero** (ventas por producto, categoría, mozo, medio de pago y franja horaria; exportar a Excel) | Es lo que el dueño mira todos los días. Los datos ya existen. |
| 5 | **Descuentos y promociones** (por ítem, por cuenta, happy hour, cortesías autorizadas) | Pasa todos los días en un salón. Hoy no hay cómo registrarlo. |
| 6 | **Carta QR y pedidos online** | Fudo lo incluye. El catálogo por sucursal ya alcanza para una carta de consulta. |
| 7 | **Delivery** (direcciones, zonas, repartidores, PedidosYa y Rappi) | Un canal importante en Argentina. Hoy solo existen mostrador y retiro. |
| 8 | **Reservas** | Básico para restaurantes con salón. |
| 9 | **Turnos y fichaje de empleados** | Lo piden los locales con personal rotativo. |
| 10 | **Operación sin internet** | Los cortes son frecuentes. Al menos tomar pedidos y cobrar en efectivo durante un corte breve. |

---

## 4. Deuda técnica que origina fallas

| Código | Problema | Consecuencia |
|---|---|---|
| D1 | El SQL arma JSON y el dominio Go lo pasa como `json.RawMessage` | Causa F2 y F4. Go no conoce sus propios datos. |
| D2 | El módulo `orders` concentra mesas, cocina, caja, cuentas y pagos (interfaz de unos 55 métodos) | Cada cambio toca todo. Es difícil de testear por separado. |
| D3 | Lógica de negocio en CTEs de miles de caracteres y unas 50 funciones PL/pgSQL. `registrar_evento_auditoria` se reescribe en 8 migraciones. | Difícil de revisar y depurar. Una migración puede pisar sin querer la lógica de otra. |
| D4 | `TablesPage.tsx` pesa 80 KB, tiene 48 `useState` y líneas de unos 3000 caracteres | No se puede revisar, y fue donde apareció F4. |
| D5 | No hay tests unitarios en el frontend; solo Playwright | Los errores de lógica se detectan tarde y son lentos de diagnosticar. |

---

## 5. Prioridad sugerida

1. **Ya:** F1 (login), F2 y F5 (son cambios de pocas líneas).
2. **Antes del piloto:** reembolsos, F3 (tipo `Money`), impresión, ARCA, Mercado Pago, reportes básicos y descuentos.
3. **Después:** D1/D2/D4 de forma gradual, SSE, carta QR, delivery y alta self-service.
