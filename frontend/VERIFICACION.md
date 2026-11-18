# Verificación del frontend

## S02 frontend: mesas y pedidos — 29 de octubre de 2026

Alcance de esta entrega frontend: listado de pedidos con filtros por estado y canal etiquetados; creación según canal; consulta y edición de pedidos e ítems; cancelación/anulación con motivo, control de versión e idempotencia; permisos de interfaz por rol; conservación del borrador al responder conflicto. Cocina mantiene consulta y no recibe controles de escritura; cancelar/anular se ofrece a propietario y encargado. La autorización efectiva depende de la API.

| Comprobación | Evidencia |
|---|---|
| `npm.cmd run build` | TypeScript y build de Vite aprobados. |
| `npx.cmd playwright test --config=playwright.mock.config.ts` | 10 pruebas aprobadas, incluida una de filtros por estado/canal; suite con respuestas HTTP simuladas. |
| Integración frontend con API y PostgreSQL | No ejecutada en esta entrega; queda pendiente. |

Las pruebas mock comprueban el comportamiento del cliente frente a respuestas definidas en el test; no son E2E contra API real y PostgreSQL, no verifican despliegue en Nginx y no sustituyen la autorización del servidor.

## Catálogo por sucursal — 4 de octubre de 2026

La suite completa pasó **12 pruebas Playwright, sin reintentos**, con Chromium, API Go y PostgreSQL real. Incluye las pruebas previas de organización, acceso y plataforma.

| Comprobación | Resultado |
|---|---|
| Entrada desde sucursal activa | Abre su espacio gastronómico con comercio, sucursal y usuario visibles |
| Categorías, productos y presentaciones | Alta, edición del producto, presentación Estándar, nueva presentación, desactivación y reactivación verificadas |
| Ofertas locales | Precios distintos entre dos sucursales; una oferta nueva no aparece en la otra |
| Catálogo compartido | Cambiar el nombre del producto se refleja al abrir la otra sucursal |
| Errores de escritura | Precio cero y última variante activa rechazados; formulario conservado |
| Persistencia | Recarga recupera productos, variantes y precios desde PostgreSQL |
| Consulta de empleados | Sin controles de escritura; ruta ajena bloqueada |
| Sucursal inactiva | Sin enlace de entrada y ruta directa rechazada por el servidor |
| Cambio de contexto | Una respuesta demorada de la sucursal anterior no modifica las ofertas del nuevo local |
| Conexión | Fallo al guardar conserva el formulario; fallo al consultar ofrece reintento funcional |
| Nginx | Ruta directa y recuperación de sesión funcionan con el build de producción |
| Accesibilidad | axe WCAG 2 A/AA y 2.1 AA sin infracciones en las vistas comprobadas; apertura y cierre de formulario con teclado |
| Móvil | 375 × 812 sin desbordamiento horizontal; captura revisada visualmente |
| Build | TypeScript y Vite aprobados, también dentro de Docker |

Capturas revisadas: `test-results/catalogo-desktop.png` y `test-results/catalogo-mobile.png`. El reporte está en `playwright-report/`. Los artefactos se excluyen de Git. Los fixtures del catálogo usan identidades propias para no interferir con los límites de login de las pruebas anteriores.

En ese corte del 4 de octubre seguían pendientes los módulos gastronómicos. El estado S02 del frontend se documenta arriba; cocina, caja, stock, QR y reportes permanecen fuera de ese alcance. No se cargan datos de demostración en desarrollo.

## Registro histórico: organización y acceso

Ejecutada el 3 de octubre de 2026 con Node 24.13.0, Docker Desktop, Chromium y PostgreSQL real.

## Resultados

| Comprobación | Resultado |
|---|---|
| `npm.cmd run build` | TypeScript estricto y build Vite aprobados |
| `npm.cmd test` | 6 pruebas Playwright aprobadas; sin reintentos |
| Ingreso incorrecto y correcto | Mensaje del backend; acceso a los comercios propios |
| Sucursales | Alta, edición, limpieza de dirección, desactivación, recarga y reactivación confirmadas |
| Datos del comercio | Actualización y limpieza de razón social/CUIT confirmadas |
| Empleados | Cuenta nueva, rol, desactivación y reactivación confirmados |
| Cuenta existente | Payload sin nombre ni contraseña; identidad conservada; duplicado muestra conflicto y mantiene el formulario |
| Empleado y acceso directo | Controles de administración ausentes; ruta de empleados redirige; backend rechaza modificación y comercio ajeno |
| Revocación de sesión real | La siguiente consulta recibe `401`, limpia la pantalla protegida y vuelve al ingreso |
| Respuesta demorada de otro comercio | Lectura cancelada; no reemplaza los datos del comercio nuevo |
| Error de conexión | Ofrece reintento; no muestra una sesión inventada |
| Build servido por Nginx | Ingreso, consulta, recarga de ruta directa y logout aprobados con la API real |
| axe WCAG 2 A/AA y 2.1 AA | Sin infracciones en ingreso, sucursales, formulario de sucursal, empleados y vistas móviles comprobadas |
| Móvil 375 × 812 y horizontal 812 × 375 | Sin desbordamiento horizontal; comprobación con movimiento reducido |
| Capturas | Revisadas visualmente: ingreso, sucursales y adaptación móvil |
| `docker compose build web` | Build aprobado; imagen Nginx con usuario 101 |
| Inicio local por Compose | PostgreSQL, API y web saludables; `http://localhost:5173` muestra el ingreso sin errores JavaScript |
| Proxy local | `/api/v1/auth/session` devuelve JSON `401` sin cookie, como corresponde |

Las pruebas usan únicamente `postgres-test/app_resto_test`. Sus cuentas y comercios son fixtures sintéticos. La API de pruebas usa 18080; Vite 5174; Nginx 5175. Los contenedores temporales se eliminaron y PostgreSQL de pruebas se detuvo al finalizar.

Las capturas y el reporte reproducibles se guardan en `test-results/` y `playwright-report/`. Se excluyen de Git. `login-local-docker.png` registra además la pantalla de la instalación local.

## Integración con el backend

- La consulta de comercios incorpora el rol del usuario; OpenAPI se actualizó a 0.3.0 y se validó con openapi-spec-validator 0.7.2.
- La migración `00002_roles_en_comercios.sql` permite leer las pertenencias propias sin comercio seleccionado. Las otras pertenencias mantienen autorización y contexto de comercio.
- La integración Go con `RUN_INTEGRATION=1 go test -race -count=1 ./...` pasó, incluyendo nuevos escenarios de roles y aislamiento global. `go vet ./...` y Compose config también pasaron.
- La limpieza final de integración Go usa `goose reset` para revertir todas las migraciones, en lugar de asumir una única migración con `down`.
- Se aplicó la migración de roles en desarrollo y se agregaron los orígenes locales de la web. No se insertaron fixtures en desarrollo: la comprobación actual devuelve cero usuarios.

## Límites de la entrega

La interfaz cubre organización y acceso. Las funciones gastronómicas todavía no implementadas en la API no tienen pantallas simuladas. El alta del primer comercio y propietario continúa mediante el comando administrativo. No hay registro público ni datos de demostración en la instalación local.

Los controles automáticos de accesibilidad y las capturas cubren las pantallas indicadas; no constituyen una auditoría completa con lectores de pantalla.

## Plataforma SaaS - 4 de octubre de 2026

`npm run build` y las ocho pruebas Chromium/Playwright pasaron sin reintentos. Se conservaron las seis pruebas de comercios y se agregaron dos de plataforma: alta de comercio y propietario, reutilización de identidad, detalle, recarga, suspensión/reactivación, filtros, convivencia de sesiones y cierre independiente; además ingreso/detalle/recarga sobre la imagen Nginx.

Axe verificó WCAG A/AA y 2.1 AA en ingreso, listado, formulario, detalle y confirmación. Se comprobó la ausencia de desborde horizontal a 375x812 y se revisaron visualmente capturas de escritorio y móvil. Se corrigió la superposición entre nombres largos y el estado en tarjetas de plataforma. Esto no sustituye una auditoría completa con lector de pantalla.

Capturas regeneradas en `test-results/plataforma-desktop.png`, `plataforma-mobile.png` y `plataforma-local.png`. Se verificó también el ingreso/listado/cierre real en http://localhost:5173/plataforma sin errores del navegador. Los datos sintéticos de pruebas quedan exclusivamente en la base de integración; sus contenedores se retiraron al finalizar.


## Navigation spaces - 2026-10-04

- `npm run build`: passed.
- `npm test -- catalog.spec.ts organization.spec.ts`: 11 passed, using the disposable PostgreSQL test database and Vite/Nginx.
- Verified URL-based catalog views, reload, back/forward, disabled future modules, keyboard navigation and mobile menu.
- Axe WCAG 2 A/AA and 2.1 AA checks passed. Orange sidebar ink uses `#020617`: `#0f172a` measured 4.42:1 on `#d9531e`, below 4.5:1.
- Desktop and mobile screenshots inspected in `test-results/software-desktop.png`, `software-mobile-menu.png`, `catalogo-desktop.png` and `catalogo-mobile.png`.

## Cierre frontend S01 - 2026-10-28

Validacion de sincronizacion, idempotencia y borradores:

| Comprobacion | Resultado |
|---|---|
| `npm run build` | TypeScript y Vite aprobados. |
| `npx playwright test --config=playwright.mock.config.ts` | 5 pruebas aprobadas: evento nuevo con `recargar=false`, deduplicacion, recuperacion tras fallo de red, resume con cursor nuevo, borrador abierto preservado y clave nueva al cambiar payload. Estas pruebas aisladas complementan la integracion real; no la sustituyen. |
| `npm test -- catalog.spec.ts organization.spec.ts` | 13 pruebas aprobadas con Chromium, API Go, PostgreSQL descartable `postgres-test` y Nginx; 7 de catalogo y 6 de organizacion. Sin reintentos. |

La integracion verifico escrituras de catalogo y organizacion, clave/payload repetidos tras fallo de red, consulta real de eventos por comercio/sucursal, invalidacion, reconexion, cambio de contexto, permisos, sesion y build servido por Nginx. La base `postgres-test` se detuvo mediante el teardown. Los fixtures de catalogo incluyen propietarios sinteticos adicionales para no exceder el limite de autenticacion por email; solo existen en la base de pruebas.

## Cierre integrado S02 - 2026-10-29

Backend y frontend integrados en func-v1. La suite Go con RUN_INTEGRATION=1 y -race -count=1 paso completa sobre postgres-test/app_resto_test con la migracion final 00006, incluido CHECK canal/mesa. go vet y build TypeScript/Vite aprobados.

Playwright real: 14/16 aprobaron inicialmente; se corrigieron expectativas de navegacion y formato de dinero/snapshot. Las seis pruebas de catalogo volvieron a pasar y las dos restantes (navegacion escritorio/movil y circuito S02) aprobaron en repeticion dirigida. Todas las 16 pruebas quedaron verificadas, sin fallos pendientes. El circuito S02 comprobo mesa, pedido vacio, cantidad fraccionaria, edicion, anulacion con motivo, cancelacion y liberacion. La suite mock aprobo 10/10.

No se aplicaron migraciones ni fixtures en desarrollo. Para habilitar esta version localmente se requiere aplicar 00006 y reconstruir API/web. Cocina y cobros siguen fuera del alcance S02.

## Flujo operativo desplegado - 2026-10-29

Migracion 00007: salones/plano, atencion con comensales, rondas/borrador, comandas digitales, cuenta, pagos y caja minima. Backend validado con RUN_INTEGRATION=1 go test -race -count=1 ./... y go vet ./...; sqlc regenerado.

Playwright real: 16 regresiones aprobaron en la corrida completa; el flujo nuevo aprobo en repeticion dirigida tras corregir contrato de fecha de comanda, formulario de caja sin sesion y saldo de pedido tras pagos. El caso recorre salon/mesa/posicion persistente, recarga, apertura, dos rondas, cocina, caja, pago parcial combinado, pago restante y mesa libre. Los 17 casos quedan verificados. Pruebas simuladas: 11 aprobaron juntas y el caso de empleados aprobo aislado tras interceptar eventos para no consultar la API real. Total 12 casos verificados.

API/web locales reconstruidos y saludables, HTTP 200 en localhost:5173, bundle con configuracion-mesas, Nueva ronda y cocina. Migracion aplicada en desarrollo hasta version7, sin fixtures sinteticos en esa base. PostgreSQL de pruebas detenido.

Impresion fisica, pasarelas, descuentos avanzados, stock, gastos y reportes siguen fuera de esta entrega. La devolucion/reembolso de dinero y la precuenta/ticket imprimible requieren completar sus pantallas; no se presentan como entregados por esta verificacion.
