# Verificación

## S01 — 28 de octubre de 2026

- Migración 00005: goose up/down/up y generación sqlc comprobados en `postgres-test/app_resto_test`.
- `RUN_INTEGRATION=1 go test -race -count=1 ./...`, `go vet ./...` y validación OpenAPI: aprobados.
- Cobertura: replay y conflicto de claves, concurrencia, permisos revocados, sucursales ajenas/inactivas, rollback ante fallo de auditoría/outbox y publicación posterior al commit.
- Publicadores concurrentes, commit tardío, arranque/reinicio y recuperación tras fallo: comprobados. `TestPublicationRetriesWithoutDiscard` verifica espera, conservación del ID y publicación única.
- La migración 00005 no se aplicó a desarrollo. Las pruebas utilizan exclusivamente la base desechable.

## Catálogo gastronómico por sucursal — 4 de octubre de 2026

- `RUN_INTEGRATION=1 go test -race -count=1 ./...`: aprobado con PostgreSQL real aislado. Incluye las suites existentes de organización, acceso y plataforma.
- Catálogo: producto y variante Estándar con sus auditorías, precios decimales exactos, repetición de PUT sin ofertas duplicadas y ofertas diferentes por sucursal comprobados.
- Permisos: propietario y encargado escriben; cajero, mozo y cocina consultan. El encargado conserva la prohibición de administrar sucursales. Pertenencia revocada, comercio suspendido y sucursal inactiva bloquean las siguientes solicitudes.
- Aislamiento: referencias ajenas rechazadas por HTTP; lectura y escritura directas mediante el rol de aplicación verifican RLS sin depender del handler.
- Integridad: dos solicitudes concurrentes con varias conexiones no pueden desactivar ambas últimas variantes. También se comprobó que PostgreSQL rechaza al confirmar un producto activo sin variantes y revierte su inserción.
- `go vet ./...`, generación sqlc, `docker compose config --quiet`, OpenAPI 0.5.0 y `git diff --check`: aprobados.
- Migración 00004 aplicada en la instalación local sin resetear el volumen; API y web reconstruidas y saludables. Readiness y web local responden correctamente.

Solo se crean fixtures en `postgres-test/app_resto_test`; las pruebas no insertan productos de ejemplo en desarrollo. La migración agrega el catálogo, no pedidos, dinero ni stock.

## Primera etapa: infraestructura (histórica)

Ejecutada el 2 de octubre de 2026 con Docker Desktop y contenedores Linux.

| Comprobación | Resultado |
|---|---|
| Construcción de API y herramientas | Correcta |
| `docker compose config --quiet` | Correcto |
| `go test -race ./...` | Configuración y HTTP aprobados, sin carreras detectadas |
| `go vet ./...` | Sin observaciones |
| Versiones de herramientas | sqlc v1.29.0 y goose v3.24.3 |
| Liveness y readiness con PostgreSQL activo | Ambos `200`, JSON `{"status":"ok"}` |
| PostgreSQL detenido | Readiness `503`; liveness `200` |
| PostgreSQL nuevamente activo | Readiness vuelve a `200` |
| Configuración inválida en contenedor | Puerto inválido y URL con esquema incorrecto rechazados con salida 1; sin contraseña en logs |
| Recreación del contenedor PostgreSQL | Mismo identificador del clúster y comentario de prueba de la base conservado |
| Limpieza de comprobación de persistencia | Comentario de prueba eliminado; cero tablas en el esquema público |
| SIGTERM a la API | Log `HTTP server stopped cleanly`, salida 0 |

No se ejecutaron migraciones ni generación SQL: aún no hay tablas de negocio ni consultas. La prueba de persistencia utilizó temporalmente un comentario de la base, sin crear tablas ni registros de negocio.

## Segunda etapa: organización y acceso

Ejecutada el 2 de octubre de 2026. Base de integración independiente: `postgres-test/app_resto_test`, con tmpfs. Los fixtures no se insertaron en la base de desarrollo.

| Comprobación | Resultado |
|---|---|
| goose up/down/up en base de pruebas | Correcto |
| Generación sqlc 1.29.0 | Correcta |
| `go test -race -count=1 ./...` con `RUN_INTEGRATION=1` | Aprobado |
| `go vet ./...` | Sin observaciones |
| Alta administrativa y slug duplicado | Alta atómica; usuario nuevo revertido ante conflicto |
| Propietario existente en otro comercio | Misma identidad, nombre y hash; sin lectura de contraseña |
| Sesión, expiración, logout y usuario inactivo | Acceso válido o rechazo `401` según corresponda |
| Cookies y CSRF | HttpOnly/SameSite=Lax; Secure en producción; escritura sin CSRF/origen rechazada |
| Dos comercios y pool de una conexión | Accesos cruzados rechazados; contexto no persiste tras commit/rollback |
| RLS y FK compuestas | Lectura/escritura cruzada y referencias a sucursal/actor de otro comercio rechazadas |
| Permisos de encargado/cajero/mozo/cocina | Consulta autorizada; administración denegada |
| Desactivar/reactivar empleado | Efecto desde la siguiente solicitud, con la misma sesión |
| Identidad global existente | No admite cambios de nombre/contraseña desde otra pertenencia |
| Auditoría y atomicidad | Sin hashes/tokens; actualización/borrado denegados; operación revertida si falla el registro |
| JSON y configuración | Campos desconocidos/nulos no permitidos rechazados; validación de TTL/orígenes |
| Login incorrecto e inexistente | Mismo error; `429` al superar ventana por email/IP |
| OpenAPI 3.0.3 | Validado con openapi-spec-validator 0.7.2 |
| Imagen runtime sin privilegios | Construcción y arranque correctos con rol restringido; health checks `200` |
| Flujo HTTP real desde PowerShell | Alta CLI en base de pruebas, login, cookie, lista, creación de sucursal y logout correctos |
| Arranque limpio de la suite | Aprobado desde PostgreSQL vacío en tmpfs; no depende de migraciones previas |
| Regresión de health checks con imagen final | PostgreSQL detenido: readiness `503`, liveness `200`; recuperación comprobada |

Las migraciones de desarrollo se aplicaron explícitamente sin borrar el volumen. No se creó un propietario ni datos de demostración en desarrollo: el alta requiere los datos reales y la contraseña por entrada estándar.

## Tercera etapa: modularización del backend

Ejecutada el 3 de octubre de 2026. Se guardó una copia previa en `../App-Resto-backup-20261003-111114`, fuera del proyecto. Las pruebas unitarias y la integración existente pasaron antes de comenzar el refactor.

Se retiró `internal/access`. Los servicios están en `auth` y `organization`; los adaptadores PostgreSQL en sus subpaquetes; HTTP en `httpapi`; la composición en `bootstrap`. La provisión administrativa y el alta inicial quedaron en archivos separados.

| Comprobación final | Resultado |
|---|---|
| `go test -race ./...` | Aprobado; incluye las nuevas pruebas aisladas de servicios |
| `RUN_INTEGRATION=1 go test -race -count=1 ./...` | Aprobado con PostgreSQL real en `postgres-test/app_resto_test` |
| `go vet ./...` | Sin observaciones |
| Compilación administrativa `go build -mod=readonly -trimpath -o /tmp/admin-modular ./cmd/admin` | Correcta dentro del contenedor de herramientas |
| `docker compose build api` | Imagen runtime construida correctamente |
| Arranque de la imagen final contra la base de pruebas | Correcto; `/api healthcheck` terminó con salida 0 |
| `docker compose config --quiet` | Correcto |
| Comparación con el respaldo | OpenAPI, migraciones, consultas, código sqlc, go.mod, go.sum, sqlc.yaml, Compose y primitivas de seguridad sin cambios |
| Mensajes originales en español | Conservados; comprobación de codificación y de textos originales |

Las nuevas pruebas cubren autorización antes del callback y antes de leer el cuerpo HTTP, comprobación de propietario desde los casos de uso, usuarios existentes, conflictos de identidad, errores de persistencia, defaults de sucursal, PATCH omitido/null y propagación del fallo de auditoría. Autenticación agrega pruebas de normalización, hash del token, usuario ausente/inactivo, rechazo de contraseña, rate limiting, revocación y desactivación concurrente al crear una sesión. Seguridad prueba cancelación y liberación de capacidad del límite de hashing.

La suite PostgreSQL conserva las comprobaciones de RLS, aislamiento entre comercios, cambios de permisos con la misma sesión, expiración/revocación, protección del propietario y rollback real ante fallo de auditoría. El contenedor temporal de API se eliminó y PostgreSQL de pruebas se detuvo al finalizar. La API de desarrollo no se recreó.

La documentación de responsabilidades, dependencias y flujo transaccional está en [ARCHITECTURE.md](ARCHITECTURE.md).

## Cuarta etapa: integración con el frontend

Ejecutada el 3 de octubre de 2026. La lista de comercios y la recuperación de sesión incluyen el rol vigente del usuario. La migración `00002_roles_en_comercios.sql` habilita únicamente las lecturas globales de pertenencias propias; mantiene el aislamiento de otras personas y comercios.

`RUN_INTEGRATION=1 go test -race -count=1 ./...` pasó con nuevos escenarios de rol de propietario, roles de empleados y ausencia de otras pertenencias en contexto global. También pasaron `go vet ./...`, sqlc, Compose config y la validación de OpenAPI 0.3.0. La limpieza final usa `goose reset` para revertir todas las migraciones.

El frontend pasó seis pruebas de navegador contra PostgreSQL real, incluyendo el build servido por Nginx. Ver [evidencia del frontend](../frontend/VERIFICACION.md). La migración se aplicó en desarrollo y el conjunto PostgreSQL/API/web quedó saludable; no se insertaron cuentas ni comercios de prueba en desarrollo.

## Plataforma SaaS - 4 de octubre de 2026

La suite previa al cambio pasó. Con la migración 00003 se ejecutaron `RUN_INTEGRATION=1 go test -race -count=1 ./...`, `go vet ./...` y compilación de ambos comandos en Docker. Resultado: correcto.

Las pruebas reales verifican sesiones independientes, rechazo de accesos cruzados, autorización antes de leer el cuerpo, Origin, CSRF, JSON desconocido/null, límite de cuerpo, cookie de plataforma, rate limiting, alta nueva, reutilización de identidades sin cambiar credenciales, usuarios inactivos, duplicados y auditoría. Un trigger de fallo en la base de integración prueba rollback tanto del alta como del cambio de estado. Cambios concurrentes producen una respuesta 200 y una 409. Suspender un comercio bloquea ese contexto y conserva los otros accesos; reactivarlo restaura el acceso existente.

La base destructiva es exclusivamente `postgres-test/app_resto_test`, validada por el harness. Se verificó reset/up y down/up con las tres migraciones. El contrato OpenAPI 0.4.0 pasó openapi-spec-validator 0.7.2. La API local permanece con el rol PostgreSQL restringido y servicios saludables.

La puesta en marcha local aplicó solo la migración pendiente y provisionó una identidad de plataforma mediante CLI. No se modificaron las identidades ni los dos comercios existentes. Se comprobó ingreso, listado y cierre de sesión en el sitio local; sin errores del navegador. Las credenciales locales se guardaron fuera del repositorio con permisos restringidos al usuario de Windows.

## S02: mesas y pedidos

En la rama backend S02, `go test ./...`, `go vet ./...`, `go build ./...` y sqlc generation pasaron con Go dentro del contenedor tools. La integración de `postgres-test/app_resto_test` ejecutó reset/up/down/up y verificó replay Idempotency-Key, rollback de auditoría e idempotencia, permisos de cocina/mozo, sucursal/tenant RLS, mesa abierta única bajo concurrencia, secuencia continua por sucursal, snapshot de oferta disponible, redondeo decimal 1.005 a 1.01 y 409 por versión obsoleta. OpenAPI se validó con swagger-cli; no se modificó ni usó la base de desarrollo.

## Cierre integrado S02 - 2026-10-29

Backend y frontend integrados en func-v1. La suite Go con RUN_INTEGRATION=1 y -race -count=1 paso completa sobre postgres-test/app_resto_test con la migracion final 00006, incluido CHECK canal/mesa. go vet y build TypeScript/Vite aprobados.

Playwright real: 14/16 aprobaron inicialmente; se corrigieron expectativas de navegacion y formato de dinero/snapshot. Las seis pruebas de catalogo volvieron a pasar y las dos restantes (navegacion escritorio/movil y circuito S02) aprobaron en repeticion dirigida. Todas las 16 pruebas quedaron verificadas, sin fallos pendientes. El circuito S02 comprobo mesa, pedido vacio, cantidad fraccionaria, edicion, anulacion con motivo, cancelacion y liberacion. La suite mock aprobo 10/10.

No se aplicaron migraciones ni fixtures en desarrollo. Para habilitar esta version localmente se requiere aplicar 00006 y reconstruir API/web. Cocina y cobros siguen fuera del alcance S02.

## Flujo operativo desplegado - 2026-10-29

Migracion 00007: salones/plano, atencion con comensales, rondas/borrador, comandas digitales, cuenta, pagos y caja minima. Backend validado con RUN_INTEGRATION=1 go test -race -count=1 ./... y go vet ./...; sqlc regenerado.

Playwright real: 16 regresiones aprobaron en la corrida completa; el flujo nuevo aprobo en repeticion dirigida tras corregir contrato de fecha de comanda, formulario de caja sin sesion y saldo de pedido tras pagos. El caso recorre salon/mesa/posicion persistente, recarga, apertura, dos rondas, cocina, caja, pago parcial combinado, pago restante y mesa libre. Los 17 casos quedan verificados. Pruebas simuladas: 11 aprobaron juntas y el caso de empleados aprobo aislado tras interceptar eventos para no consultar la API real. Total 12 casos verificados.

API/web locales reconstruidos y saludables, HTTP 200 en localhost:5173, bundle con configuracion-mesas, Nueva ronda y cocina. Migracion aplicada en desarrollo hasta version7, sin fixtures sinteticos en esa base. PostgreSQL de pruebas detenido.

Impresion fisica, pasarelas, descuentos avanzados, stock, gastos y reportes siguen fuera de esta entrega. La devolucion/reembolso de dinero y la precuenta/ticket imprimible requieren completar sus pantallas; no se presentan como entregados por esta verificacion.
