# Auditoría y ejecución ERP — 30/10/2026

Alcance solicitado: hasta la sección 10 de la directiva (clientes y proveedores). No incluye implementar indiscriminadamente reportes avanzados, delivery integrado, ARCA ni pasarelas. Auditoría inicial estática; los resultados ejecutados se registran por etapa en VERIFICACION.md.

## Matriz inicial

| Funcionalidad | Estado actual verificado en código | Referencia Fudo | Problema | Acción | Prioridad |
|---|---|---|---|---|---|
| Arquitectura | Monolito Go, HTTP/servicios/repositorios; pgx/sqlc/goose | No aplica a arquitectura interna | orders concentra operación creciente | Extender capacidades concretas sin duplicar motor | Alta |
| Acceso y plataforma | Sesiones revocables, CSRF, roles, plataforma separada | Roles y permisos | No es un sistema de permisos configurables | Conservar y comprobar autorización backend | Alta |
| Multiempresa/sucursales | RLS, referencias compuestas y contexto transaccional | Multisucursal | Regresiones posibles en endpoints nuevos | Pruebas cruzadas de lectura/escritura | Crítica |
| Salones/plano | CRUD y posiciones persistentes | Salas y mesas | Falta descripción/tamaño; editor limitado | Ampliación aditiva y controles tablet | Alta |
| Apertura y atención | Comensales, camarero opcional, mesa única ocupada | Gestión de mesas | Falta modificar asignación/comensales durante atención | Extender casos de uso auditados | Alta |
| Rondas y borrador | Persistidos; confirmar crea comanda | KDS | No hay asignación a cuentas por comensal | Conservar y conectar distribución | Alta |
| Cocina digital | Estados por ítem y polling/outbox | Monitor KDS | Cola única; sin sectores/tiempos objetivo | Sectores reales y tiempos derivados | Alta |
| Impresión | Sin integración térmica | Impresoras y precuentas | No disponible | No simular; precuenta imprimible navegador separada | Media |
| Cobro parcial/mixto | Pago y movimiento atómicos, saldo persistente | Múltiples medios de pago | La consulta no ofrece historial | Corregir continuidad antes de ampliar | Crítica |
| Historial de cobros | No hay GET paginado ni vista histórica | Ventas y consulta de pagos | Cobros sólo muestra abiertos de salón | Historial paginado y trazabilidad bidireccional | Crítica |
| Historial de ventas | Pedidos conserva abiertos/cerrados/cancelados | Ventas | Falta detalle financiero navegable | Ventas todos canales y pagos vinculados | Crítica |
| Caja | Apertura y cierre backend; UI sólo sesión actual | Arqueos y movimientos | No se consultan movimientos ni cierres históricos | Sesiones, desglose, cierre y origen de movimientos | Crítica |
| Varias cuentas/división | Una cuenta por pedido por restricción única | Ventas por comensal | Sin asignación por línea/cantidad | Ampliar cuenta existente y asignaciones exactas | Alta |
| Traslado de consumos | Ausente | Gestión de mesas | Sin operación autorizada ni auditoría específica | Bloqueos ordenados, conservación e historial | Alta |
| Catálogo | Productos/categorías/variantes/ofertas por sucursal | Productos | No favoritos, adicionales ni subcategorías | Reutilizar catálogo y snapshots | Alta |
| Modificadores/combos | Ausentes; observación libre no es modificador | Grupos modificadores | No modela precio/elección estructurada | Opciones reales con selección y precio histórico | Alta |
| Stock | Sin libro; controla_stock forzado a false | Stock y recetas | No hay existencias reales | Libro inmutable y descuento único en confirmación | Alta |
| Ingredientes/recetas | Ausentes | Recetas de productos e ingredientes | No hay consumo ni costos fiables | Unidades base y receta versionada, sin utilidad ficticia | Alta |
| Clientes | Contacto snapshot en pedido | Clientes | Sin ficha ni historial vinculado | Identidad de cliente opcional y compras reales | Media |
| Proveedores/compras | Ausentes | Proveedores y compras | No existe recepción de mercadería | Recepción → libro stock; proveedor/documento vinculados | Media |
| Reportes/integraciones | Reportes, QR, gastos y stock son placeholders; sin pasarela/fiscal/impresora | Funcionalidades generales | No se deben presentar como activos | Mantener fuera del alcance no implementado; conciliar datos base | Media |

## Referencias oficiales consultadas

- [Funciones generales](https://fu.do/es-ar/funcionalidades/).
- [Ventas: filtros y consulta](https://soporte.fu.do/es/articles/11730864-1-ventas-como-consultar-filtrar-y-exportar-tus-ventas-en-fudo).
- [Arqueos](https://soporte.fu.do/es/articles/11730865-3-arqueos-de-caja) y [movimientos de caja](https://soporte.fu.do/es/articles/11730862-2-movimientos-de-caja).
- [Ventas por comensal](https://soporte.fu.do/es/articles/11730673-modulo-de-ventas-por-comensal).
- [Adicionales](https://soporte.fu.do/es/articles/11730915-como-crear-opcionales-adicionales-a-un-producto).
- [Recetas](https://soporte.fu.do/es/articles/11730888-recetas-de-productos-e-ingredientes), [clientes](https://soporte.fu.do/es/articles/11730960-clientes) y [compras](https://soporte.fu.do/es/articles/12621378-reporte-de-compras).

## Secuencia de ejecución

1. Trazabilidad de ventas/pagos/caja y conciliación real. Mantener intactos pagos ya registrados.
2. Atención y cuentas: asignaciones por comensal, división, traslado, comensales/camarero y cierre cuando todas las cuentas quedan saldadas.
3. Catálogo ampliado, modificadores, sectores de cocina e inventario/recetas. Un único descuento por confirmación; cobrar no vuelve a descontar.
4. Clientes/proveedores conectados a ventas y compras/recepciones, sin cuentas corrientes sin soporte.

Reglas de ejecución: workers Luna 6 con propiedad separada de archivos; sólo un consumidor de postgres-test; contratos compartidos antes de editar; tests de flujos completos; despliegue local tras validación. La implementación no se considera completa por aparecer en esta matriz.

## Avance verificado de continuidad financiera

Se incorporaron consultas paginadas de ventas, pagos y sesiones de caja, detalles vinculados y cierre con identificación opcional de la sesión esperada. Los cobros conservan su relación con venta y caja después del cierre. Las consultas de responsables usan relaciones opcionales para que las restricciones de visibilidad de nombres no oculten operaciones de otros cajeros.

El worker backend ejecutó `go test ./...`, `go vet ./...`, validación OpenAPI y `RUN_INTEGRATION=1 go test -race -count=1 ./...` sobre postgres-test, con resultado satisfactorio. La interfaz financiera compiló y su prueba simulada específica pasó. La comprobación real del recorrido de interfaz sigue en curso; estos resultados todavía no certifican el alcance completo hasta la sección 10.

La revisión de integración detectó y corrigió dos desajustes: número de venta en el detalle de pago y aplicación de fechas en el historial de sesiones de caja. Se agregó una regresión de rango de fechas; el backend volvió a pasar sus pruebas unitarias y compilación.

La prueba Playwright financiera real pasó (1/1) sobre postgres-test: pago parcial combinado efectivo/transferencia, pago restante, tres cobros recuperables tras recarga, navegación pago→venta y cobro→venta, cierre de caja y tres movimientos vinculados a la venta recuperables tras recarga. Esta prueba no certifica todavía las nuevas cuentas múltiples ni inventario/CRM, que siguen en implementación.

## Inventario y clientes/proveedores: entrega backend aislada

El commit `926a519b52b7c71fb87cb56653132b7a34efd2c5` incorpora migraciones 00010/00011, libro de stock, ingredientes, versiones de recetas, clientes, proveedores y recepciones de variantes/ingredientes. Conserva los costos de recepción y snapshots de contacto; una compra recibida no se registra como pago o movimiento de caja. Las recetas resuelven las existencias por sucursal y la confirmación dispone de un marcador único con versión de receta para evitar consumos repetidos.

Pruebas ejecutadas por el worker en el proyecto Docker aislado `erp-stock-audit`: integración HTTP/PostgreSQL (`RUN_INTEGRATION=1 go test ./test/httpapi -run '^TestIntegration$' -count=1`), `go test ./...`, `go vet ./...` y `go build ./cmd/api ./cmd/admin`, satisfactorias. La integración cubre dos sucursales, recepción y consumo de ingredientes, repetición tras cambio de receta y creación/limpieza de campos opcionales nulos.

Esta entrega todavía requiere integrar los módulos en la rama de trabajo, invocar el consumo dentro de la transacción de confirmación del pedido, conectar las pantallas y verificar el conjunto. No equivale a la finalización del módulo en producción.

## Reanudación del 03/11/2026

Se recuperaron los cambios de los workers interrumpidos y se integraron las migraciones 00008–00011 en la rama de trabajo. El worker backend ejecutó satisfactoriamente SQLC, `go test ./...` y `RUN_INTEGRATION=1 go test -race -count=1 -parallel=1 ./test/httpapi`, incluyendo el ciclo de migraciones up/down/up y los módulos de inventario/clientes. La preparación del test verifica el host `postgres-test` y `current_database() = app_resto_test` antes de limpiar sus fixtures; las protecciones de reversión sobre historia operativa permanecen.

El frontend aislado de inventario/clientes/proveedores se entregó en `a314ce4`, con build y seis pruebas Chromium satisfactorias. Cuatro pruebas montan componentes reales para stock, selector de cliente, recetas y fichas/recepción; las otras dos verifican contratos e idempotencia. Su montaje en la navegación principal y la comprobación integrada siguen pendientes. El hook de stock está incorporado a la transacción de confirmación, pero su nuevo camino HTTP y las operaciones de cuentas/traslados requieren todavía pruebas específicas. No se declara completo el apartado 10 con estos resultados parciales.
