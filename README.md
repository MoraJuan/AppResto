# App Resto

[![CI](https://github.com/MoraJuan/AppResto/actions/workflows/ci.yml/badge.svg)](https://github.com/MoraJuan/AppResto/actions/workflows/ci.yml)
[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-blue.svg)](LICENSE)
![Go 1.25](https://img.shields.io/badge/Go-1.25-00ADD8?logo=go&logoColor=white)
![PostgreSQL 17](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)

Software de gestión gastronómica multi-comercio: una sola plataforma para administrar varios restaurantes, cada uno con sus sucursales, empleados, catálogo, mesas, cocina, caja y stock.

El backend es un monolito modular en Go sobre PostgreSQL con aislamiento por comercio mediante Row-Level Security. El frontend es una aplicación React servida bajo el mismo origen que la API.

![Vista de escritorio de App Resto](frontend/ui-review/1440-desktop.png)

## Contenido

- [Funcionalidades](#funcionalidades)
- [Stack](#stack)
- [Inicio rápido](#inicio-rápido)
- [Configuración](#configuración)
- [Primeros pasos en la aplicación](#primeros-pasos-en-la-aplicación)
- [Desarrollo](#desarrollo)
- [Pruebas](#pruebas)
- [Arquitectura](#arquitectura)
- [Estructura del repositorio](#estructura-del-repositorio)
- [Seguridad](#seguridad)
- [Operación](#operación)
- [Estado del proyecto y alcance](#estado-del-proyecto-y-alcance)
- [Documentación](#documentación)
- [Contribuir](#contribuir)
- [Licencia](#licencia)

## Funcionalidades

**Administración del comercio**

- Datos del comercio (nombre, razón social, CUIT), sucursales y empleados.
- Roles fijos: `propietario`, `encargado`, `cajero`, `mozo` y `cocina`. Los permisos se comprueban en cada solicitud.
- Cambio de contraseña desde la propia cuenta.

**Operación por sucursal**

- **Catálogo**: categorías, productos elaborados o de reventa, presentaciones y modificadores compartidos por el comercio; precios y disponibilidad propios de cada sucursal.
- **Salones y mesas**: plano configurable con posiciones persistentes y panel lateral de atención (comensales, contacto, camarero).
- **Pedidos**: salón, mostrador y retiro, con rondas o comandas independientes, borrador guardado en el servidor y traslado de cuentas.
- **Cocina**: cola digital de comandas con estados de preparación y entrega.
- **Caja y cobros**: sesiones de caja, pagos parciales y combinados, medios de pago configurables, reembolsos y gastos.
- **Ventas**: detalle de ventas y pagos confirmados.
- **Inventario**: stock, insumos y recetas.
- **Clientes, proveedores y compras**, con recepción de mercadería.
- **Sincronización en vivo**: las pantallas se actualizan a partir de los eventos del comercio, sin recargar.

**Panel de plataforma (SaaS)**

- Acceso separado en `/plataforma` para el dueño de la plataforma.
- Alta de comercios, vinculación de propietarios y suspensión o reactivación con motivo. Suspender un comercio conserva sus datos.

Todas las escrituras quedan auditadas y aceptan `Idempotency-Key`, así que un reintento de red no duplica un pedido ni un cobro.

## Stack

| Capa | Tecnología |
|---|---|
| Backend | Go 1.25 (`net/http`), pgx v5 |
| Base de datos | PostgreSQL 17.6 con Row-Level Security |
| Migraciones y consultas | [goose](https://github.com/pressly/goose) v3.24.3, [sqlc](https://sqlc.dev) 1.29.0 |
| Frontend | React 19, React Router 7, TypeScript, Vite |
| Servidor web | Nginx sin privilegios, como proxy de `/api` |
| Pruebas | `go test` (unitarias e integración), Playwright con axe-core |
| Infraestructura | Docker Compose; imágenes fijadas por digest, runtime distroless |
| CI | GitHub Actions |

## Inicio rápido

### Requisitos

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) con contenedores Linux.
- No hace falta instalar Go: todo el tooling del backend corre en el contenedor `tools`.
- Node 22.12 o superior solo si vas a desarrollar el frontend fuera de Docker.

### Levantar el entorno

Desde la raíz del repositorio, en PowerShell:

```powershell
# Solo la primera vez. No pises un .env que ya configuraste.
Copy-Item .env.example .env

docker compose up -d --wait postgres
docker compose build tools
docker compose run --rm --no-deps tools go run ./cmd/admin provision-db
docker compose run --rm --no-deps tools goose up
docker compose --profile web up --build -d --wait api web
```

Qué hace cada paso:

1. Arranca PostgreSQL (sin puerto expuesto al host).
2. Construye la imagen con Go, goose y sqlc.
3. `provision-db` crea o actualiza el rol restringido `app_resto_app` que usa la API.
4. Aplica las migraciones. Se ejecutan siempre de forma explícita, antes de iniciar la API.
5. Levanta la API y la interfaz web.

Abrí **http://localhost:5173**. La API queda en http://localhost:8080.

La instalación arranca vacía: no hay usuarios ni datos de ejemplo. Para entrar, creá un comercio con su propietario (siguiente sección).

## Primeros pasos en la aplicación

### Crear un comercio y su propietario

```powershell
docker compose run --rm tools go run ./cmd/admin alta --comercio "Mi Restaurante" --slug mi-restaurante --sucursal Principal --nombre "Nombre del propietario" --email propietario@example.com
```

El comando pide la contraseña por entrada estándar, sin eco. No la pases como argumento. Debe tener entre 12 caracteres y 256 bytes. Si el email ya existe y está activo, se reutiliza esa identidad sin pedir contraseña y `--nombre` se puede omitir.

El alta crea comercio, primera sucursal, propietario y sus registros de auditoría en una sola transacción, y devuelve los identificadores en JSON. Por defecto usa ARS, `America/Argentina/Buenos_Aires` y corte operativo a las `00:00`; se cambian con `--moneda`, `--zona-horaria` y `--corte`.

Después, el propietario da de alta a sus empleados desde **Empleados**, con rol y contraseña inicial.

### Crear el administrador de la plataforma

```powershell
docker compose run --rm tools go run ./cmd/admin crear-plataforma --nombre "Administrador de plataforma" --email admin@example.com
```

Ingresa en **http://localhost:5173/plataforma**. Es una cuenta independiente de las de comercio. No hay credenciales predeterminadas y la API pública no permite crear administradores.

### Recorrido típico

1. Elegí el comercio y entrá a una sucursal activa con **Abrir software**.
2. Cargá categorías y productos en **Catálogo** y fijá precios para la sucursal.
3. Configurá el plano en **Salones y mesas**.
4. Abrí la caja en **Caja**.
5. Desde **Mesas**, abrí una atención, armá el borrador y confirmá la ronda; aparece en **Cocina**.
6. En **Cobros**, confirmá la cuenta y registrá los pagos. Con saldo cero la mesa se libera.

El flujo completo está documentado en [Docs/Flujo_Mesas_Pedidos.md](Docs/Flujo_Mesas_Pedidos.md).

## Configuración

Las variables se leen de `.env` (excluido de Git). Los valores de [.env.example](.env.example) sirven solo para desarrollo local.

| Variable | Uso | Por defecto |
|---|---|---|
| `HTTP_PORT` | Puerto de la API, publicado solo en `127.0.0.1` | `8080` |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Inicialización del contenedor PostgreSQL | — |
| `ADMIN_DATABASE_URL` | Conexión administrativa. Solo la usan `tools` y goose, nunca la API | — |
| `DATABASE_URL` | Conexión de la API con el rol restringido `app_resto_app` | — |
| `APP_DB_PASSWORD` | Contraseña de `app_resto_app`; debe coincidir con la de `DATABASE_URL` | — |
| `APP_ENV` | `development` permite HTTP local; `production` exige HTTPS y cookie `Secure` | `development` |
| `ALLOWED_ORIGINS` | Orígenes exactos separados por coma, sin ruta ni barra final | `http://localhost:8080,http://localhost:5173,http://127.0.0.1:5173` |
| `SESSION_TTL` | Duración absoluta de la sesión, entre `5m` y `168h` | `24h` |
| `TRUSTED_PROXIES` | IPs o CIDR cuyo `X-Forwarded-For` se acepta como IP del cliente | `172.30.240.10` (nginx de `web`) |

Notas:

- Si cambiás un puerto, agregá el origen nuevo a `ALLOWED_ORIGINS` y recreá la API.
- No cambies las credenciales iniciales de PostgreSQL si querés reutilizar el volumen existente.
- En producción, poné en `TRUSTED_PROXIES` la IP del proxy que esté delante de la API.

## Desarrollo

### Servicios de Compose

| Servicio | Perfil | Descripción |
|---|---|---|
| `postgres` | — | Base de desarrollo con volumen persistente |
| `api` | — | API Go, puerto 8080 en localhost |
| `web` | `web` | Build del frontend servido por Nginx en 5173 |
| `tools` | `tools` | Go, goose y sqlc con el código montado |
| `postgres-test` | `tests` | Base desechable en tmpfs para integración |

### Frontend con recarga en caliente

Con PostgreSQL y la API corriendo, y el contenedor `web` detenido para liberar el 5173:

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Vite redirige `/api` a `http://127.0.0.1:8080`. Si la API usa otro puerto, definí `API_PROXY_TARGET` antes de iniciar.

### Cambios de base de datos

1. Agregá una migración nueva en [backend/migrations](backend/migrations) (formato goose, numerada).
2. Escribí o modificá las consultas en [backend/queries](backend/queries).
3. Regenerá el código y aplicá:

```powershell
docker compose run --rm --no-deps tools sqlc generate
docker compose run --rm --no-deps tools goose up
```

No edites a mano `backend/internal/database/generated`: CI corre `sqlc diff` y falla si el código generado no coincide con las consultas.

### Contrato de la API

El contrato está en [backend/api/openapi.yaml](backend/api/openapi.yaml). Algunas reglas generales:

- Base `/api/v1`. JSON de hasta 32 KiB; los campos desconocidos se rechazan.
- `PATCH` limpia campos opcionales con `null`.
- Dinero y cantidades viajan como texto decimal, nunca como `float`.
- No hay CORS: el frontend consume la API desde el mismo origen. Postman y otros clientes deben enviar `Origin` y conservar la cookie de sesión.

<details>
<summary>Ejemplo: probar la API desde PowerShell</summary>

```powershell
$origin = 'http://localhost:8080'
$credential = Get-Credential -UserName propietario@example.com -Message 'Acceso al comercio'
$loginBody = @{ email = $credential.UserName; password = $credential.GetNetworkCredential().Password } | ConvertTo-Json
$login = Invoke-RestMethod "$origin/api/v1/auth/login" -Method Post -Headers @{ Origin = $origin } -ContentType 'application/json' -Body $loginBody -SessionVariable restoSession
Remove-Variable loginBody, credential

$comercios = Invoke-RestMethod "$origin/api/v1/comercios" -WebSession $restoSession
$comercioId = $comercios[0].id
$writeHeaders = @{ Origin = $origin; 'X-CSRF-Token' = $login.csrf_token }

Invoke-RestMethod "$origin/api/v1/comercios/$comercioId/sucursales" -WebSession $restoSession
Invoke-RestMethod "$origin/api/v1/comercios/$comercioId/sucursales" -Method Post -WebSession $restoSession -Headers $writeHeaders -ContentType 'application/json' -Body (@{ nombre = 'Segunda sucursal' } | ConvertTo-Json)

Invoke-RestMethod "$origin/api/v1/auth/logout" -Method Post -WebSession $restoSession -Headers $writeHeaders
```

Para vincular un empleado nuevo, `POST .../miembros` requiere `email`, `rol`, `nombre` y `password`. Si la cuenta ya existe, se envían solo `email` y `rol`; mandar los otros dos devuelve `409`.

</details>

## Pruebas

### Backend

```powershell
# Unitarias, detector de carreras y análisis estático
docker compose run --rm --no-deps tools go test -race ./...
docker compose run --rm --no-deps tools go vet ./...

# Integración contra PostgreSQL real, aislado del volumen de desarrollo
docker compose --profile tests up -d --wait postgres-test
docker compose run --rm --no-deps -e RUN_INTEGRATION=1 tools go test -race -count=1 -p 1 ./...
docker compose --profile tests stop postgres-test
```

La integración solo acepta el host `postgres-test` y la base `app_resto_test`, así que nunca toca la base de desarrollo. Revierte y aplica migraciones, usa fixtures sintéticos y guarda los datos en tmpfs.

### Frontend

```powershell
cd frontend
npm.cmd run build                                  # typecheck + build
npx.cmd playwright install chromium
npx.cmd playwright test -c playwright.mock.config.ts  # API simulada, sin Docker
npm.cmd test                                       # end-to-end contra API y PostgreSQL reales
```

La suite end-to-end necesita Docker y los puertos 18080, 5174 y 5175 libres. Sus cuentas de prueba (por ejemplo `owner-web@example.test`) existen solo en `app_resto_test` mientras corre la suite; no sirven para entrar a una instalación local.

> No corras la integración Go y la suite end-to-end al mismo tiempo: comparten la base desechable.

### Integración continua

[El workflow de CI](.github/workflows/ci.yml) corre en cada pull request y en cada push a `main`:

- **Backend**: `go vet`, build y tests unitarios e integración contra PostgreSQL.
- **sqlc**: verifica que el código generado esté al día.
- **Frontend**: typecheck, build y Playwright con API simulada.

## Arquitectura

```text
Navegador ──► Nginx (web) ──/api──► API Go ──► PostgreSQL
               mismo origen           │         RLS por comercio
                                      └─ worker de eventos (outbox)
```

- **Monolito modular.** Cada módulo (`auth`, `organization`, `catalog`, `orders`, `inventory`, `parties`, `platform`) define sus casos de uso y las interfaces de persistencia que consume. Los servicios no importan `net/http`, pgx ni tipos sqlc; los adaptadores PostgreSQL viven dentro de cada módulo y `bootstrap` es el único lugar que conecta implementaciones concretas.
- **Una transacción por solicitud.** HTTP valida `Origin`, sesión y CSRF; luego se abre una transacción que fija usuario y comercio para las políticas RLS. Mutación, auditoría, evento e idempotencia se confirman juntas.
- **Eventos.** La auditoría genera invalidaciones en una tabla outbox; un worker las publica y el frontend las consume para refrescar las pantallas.
- **Dinero exacto.** `numeric(19,4)` para importes y `numeric(20,6)` para cantidades; identificadores UUIDv7 generados en Go.

El detalle, con las reglas de dependencias y cómo sumar un módulo, está en [backend/ARCHITECTURE.md](backend/ARCHITECTURE.md). El modelo de datos de partida está en [Docs/Base.md](Docs/Base.md).

## Estructura del repositorio

```text
.
├── backend/
│   ├── api/              Contrato OpenAPI y contratos por dominio
│   ├── cmd/api/          Proceso de la API
│   ├── cmd/admin/        CLI administrativa (provision-db, alta, crear-plataforma)
│   ├── internal/         Módulos de dominio, HTTP, base de datos y seguridad
│   ├── migrations/       Migraciones goose
│   ├── queries/          Consultas SQL fuente de sqlc
│   └── test/             Pruebas unitarias e integración
├── frontend/
│   ├── src/app/          Rutas, composición y estilos globales
│   ├── src/features/     Pantallas por dominio (auth, catalog, service, inventory…)
│   ├── src/shared/       Cliente HTTP, hooks, UI y formato
│   ├── tests/            Playwright contra la API real
│   └── tests-mock/       Playwright con API simulada
├── Docs/                 Modelo de datos, flujos, UI/UX y auditorías
├── compose.yaml
└── .env.example
```

## Seguridad

- La API se conecta con un rol sin privilegios administrativos y, al arrancar, rechaza credenciales que los tengan.
- Aislamiento entre comercios con Row-Level Security en PostgreSQL, además de la autorización en Go.
- Contraseñas con Argon2id. Sesiones con cookie `HttpOnly` y `SameSite=Lax` (`Secure` en producción); en la base solo se guarda el hash del token.
- Toda escritura exige un `Origin` permitido y, si está autenticada, `X-CSRF-Token`. El token CSRF vive en memoria del navegador, nunca en `localStorage`.
- Límite de login: 5 intentos por email y 20 por IP cada 15 minutos. El contador es en memoria y se reinicia con el proceso.
- Las contraseñas administrativas se ingresan por entrada estándar y no quedan en el historial de la terminal.

Si encontrás una vulnerabilidad, no abras un issue público: escribile directamente al mantenedor por GitHub.

## Operación

```powershell
Invoke-RestMethod http://localhost:8080/health/live    # el proceso responde
Invoke-RestMethod http://localhost:8080/health/ready   # además, PostgreSQL está disponible
docker compose ps
docker compose logs api
docker compose down          # conserva el volumen de PostgreSQL
docker compose down -v       # borra también los datos
```

Si PostgreSQL cae, `ready` devuelve `503` y `live` sigue en `200`. La API tiene diez segundos para cerrar conexiones HTTP en curso. Los logs salen en JSON por stdout.

**Actualizar una instalación existente**: bajá los cambios, corré `goose up` y después reconstruí `api` y `web`. Las migraciones son aditivas y conservan los datos previos.

## Estado del proyecto y alcance

El proyecto está en desarrollo activo. Lo que **no** incluye por ahora:

- Registro público, recuperación de contraseña e invitaciones por correo.
- Facturación fiscal: el ticket es interno y convive con el mecanismo fiscal del comercio.
- Pasarelas de pago integradas (los cobros electrónicos se registran manualmente), impresoras y descuentos avanzados.
- Reportes consolidados.
- Clientes móviles nativos y modo offline.

La planificación y los informes de estabilidad están en [Docs](Docs).

## Documentación

| Documento | Contenido |
|---|---|
| [backend/README.md](backend/README.md) | Organización del backend, versiones fijadas y configuración en detalle |
| [backend/ARCHITECTURE.md](backend/ARCHITECTURE.md) | Módulos, dependencias, transacciones, idempotencia y eventos |
| [backend/api/openapi.yaml](backend/api/openapi.yaml) | Contrato HTTP completo |
| [frontend/README.md](frontend/README.md) | Pantallas, desarrollo con Node, estructura y pruebas del frontend |
| [Docs/Base.md](Docs/Base.md) | Modelo de datos y convenciones |
| [Docs/Flujo_Mesas_Pedidos.md](Docs/Flujo_Mesas_Pedidos.md) | Flujo de salones, atención, cocina y cobros |
| [Docs/UI_UX.md](Docs/UI_UX.md) | Lineamientos de interfaz |

## Contribuir

1. Creá una rama desde `main`.
2. Hacé el cambio con sus pruebas. Si tocás SQL, regenerá sqlc y commiteá el código generado.
3. Corré localmente las pruebas del backend y la suite mock del frontend.
4. Abrí un pull request y esperá a que CI pase.

Los issues y la documentación del proyecto se escriben en español.

## Licencia

Distribuido bajo la [licencia MIT](LICENSE). © 2026 Juan Cruz Mora.
