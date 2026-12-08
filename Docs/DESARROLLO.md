# Desarrollo

Todo lo necesario para levantar Comandante, administrarlo y probarlo en local. Para una vista general del proyecto, ver el [README](../README.md).

## Requisitos

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) con contenedores Linux. No hace falta instalar Go: el tooling del backend corre en el contenedor `tools`.
- Node 22.12 o superior, solo para desarrollar el frontend fuera de Docker.

## Levantar el entorno

Desde la raíz, en PowerShell:

```powershell
# Solo la primera vez. No pises un .env que ya configuraste.
Copy-Item .env.example .env

docker compose up -d --wait postgres
docker compose build tools
docker compose run --rm --no-deps tools go run ./cmd/admin provision-db
docker compose run --rm --no-deps tools goose up
docker compose --profile web up --build -d --wait api web
```

1. Arranca PostgreSQL, sin puerto expuesto al host.
2. Construye la imagen con Go, goose y sqlc.
3. `provision-db` crea o actualiza el rol restringido `app_resto_app` que usa la API.
4. Aplica las migraciones. Siempre se corren a mano, antes de iniciar la API.
5. Levanta la API (http://localhost:8080) y la web (http://localhost:5173).

La instalación arranca vacía: no hay usuarios ni datos de ejemplo.

## Crear un comercio y su propietario

```powershell
docker compose run --rm tools go run ./cmd/admin alta --comercio "Mi Restaurante" --slug mi-restaurante --sucursal Principal --nombre "Nombre del propietario" --email propietario@example.com
```

El comando pide la contraseña por entrada estándar, sin eco; no la pases como argumento. Tiene que tener entre 12 caracteres y 256 bytes. Si el email ya existe y está activo, se reutiliza esa identidad sin pedir contraseña y `--nombre` se puede omitir.

El alta crea comercio, primera sucursal, propietario y sus auditorías en una sola transacción, y devuelve los identificadores en JSON. Por defecto usa ARS, `America/Argentina/Buenos_Aires` y corte operativo a las `00:00`; se cambian con `--moneda`, `--zona-horaria` y `--corte`.

Después, el propietario da de alta a sus empleados desde **Empleados**, con rol y contraseña inicial. Roles disponibles: `encargado`, `cajero`, `mozo` y `cocina`.

## Crear el administrador de la plataforma

```powershell
docker compose run --rm tools go run ./cmd/admin crear-plataforma --nombre "Administrador de plataforma" --email admin@example.com
```

Entra en http://localhost:5173/plataforma con una cuenta independiente de las de comercio. Desde ahí da de alta comercios, vincula propietarios y suspende o reactiva comercios con motivo. No hay credenciales predeterminadas y la API pública no permite crear administradores.

## Configuración

Las variables se leen de `.env`, que no se sube a Git. Los valores de [.env.example](../.env.example) son solo para desarrollo.

| Variable | Uso | Por defecto |
|---|---|---|
| `HTTP_PORT` | Puerto de la API, publicado solo en `127.0.0.1` | `8080` |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Inicialización del contenedor PostgreSQL | — |
| `ADMIN_DATABASE_URL` | Conexión administrativa; solo la usan `tools` y goose | — |
| `DATABASE_URL` | Conexión de la API con el rol `app_resto_app` | — |
| `APP_DB_PASSWORD` | Contraseña de `app_resto_app` (mínimo 12 bytes); coincide con la de `DATABASE_URL` | — |
| `APP_ENV` | `development` permite HTTP; `production` exige HTTPS y cookie `Secure` | `development` |
| `ALLOWED_ORIGINS` | Orígenes exactos separados por coma, sin ruta ni barra final | `http://localhost:8080,http://localhost:5173,http://127.0.0.1:5173` |
| `SESSION_TTL` | Duración absoluta de la sesión, entre `5m` y `168h` | `24h` |
| `TRUSTED_PROXIES` | IPs o CIDR cuyo `X-Forwarded-For` se acepta como IP del cliente | `172.30.240.10` (el nginx de `web`) |

- Si cambiás un puerto, sumá el origen nuevo a `ALLOWED_ORIGINS` y recreá la API.
- No cambies las credenciales iniciales de PostgreSQL si querés seguir usando el volumen existente.
- En producción, `TRUSTED_PROXIES` lleva la IP del proxy que está delante de la API.

## Servicios de Compose

| Servicio | Perfil | Qué es |
|---|---|---|
| `postgres` | — | Base de desarrollo con volumen persistente |
| `api` | — | API Go en el puerto 8080 de localhost |
| `web` | `web` | Build del frontend servido por Nginx en el 5173 |
| `tools` | `tools` | Go, goose y sqlc con el código montado |
| `postgres-test` | `tests` | Base desechable en tmpfs para la integración |

## Frontend con recarga en caliente

Con PostgreSQL y la API corriendo, y el contenedor `web` detenido para liberar el 5173:

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Vite redirige `/api` a `http://127.0.0.1:8080`. Si la API está en otro puerto, definí `API_PROXY_TARGET` antes de iniciar.

## Cambios en la base de datos

1. Agregá una migración numerada en [backend/migrations](../backend/migrations).
2. Escribí o modificá las consultas en [backend/queries](../backend/queries).
3. Regenerá el código y aplicá:

```powershell
docker compose run --rm --no-deps tools sqlc generate
docker compose run --rm --no-deps tools goose up
```

No edites a mano `backend/internal/database/generated`: CI corre `sqlc diff` y falla si no coincide con las consultas.

Para actualizar una instalación existente: bajá los cambios, corré `goose up` y reconstruí `api` y `web`. Las migraciones son aditivas y conservan los datos.

## La API

El contrato está en [backend/api/openapi.yaml](../backend/api/openapi.yaml).

- Base `/api/v1`. JSON de hasta 32 KiB; los campos desconocidos se rechazan.
- `PATCH` limpia campos opcionales con `null`.
- Dinero y cantidades viajan como texto decimal.
- Toda escritura exige un `Origin` permitido; las autenticadas, además, `X-CSRF-Token`. Las mutaciones aceptan `Idempotency-Key`.
- No hay CORS. Postman y otros clientes tienen que mandar `Origin` y conservar la cookie de sesión.

Ejemplo desde PowerShell:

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

Para vincular un empleado nuevo, `POST .../miembros` lleva `email`, `rol`, `nombre` y `password`. Si la cuenta ya existe, solo `email` y `rol`; mandar los otros dos devuelve `409`.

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
npm.cmd run build
npx.cmd playwright install chromium
npx.cmd playwright test -c playwright.mock.config.ts
npm.cmd test
```

- `npm run build` hace el chequeo de tipos y el build.
- La suite `playwright.mock.config.ts` usa una API simulada y no necesita Docker.
- `npm test` corre los flujos de punta a punta contra la API y PostgreSQL reales. Necesita Docker y los puertos 18080, 5174 y 5175 libres. Sus cuentas (por ejemplo `owner-web@example.test`) existen solo en `app_resto_test` mientras corre la suite.

No corras la integración Go y la suite de punta a punta a la vez: comparten la base desechable.

### Integración continua

[El workflow de CI](../.github/workflows/ci.yml) corre en cada pull request y en cada push a `main`: `go vet`, build y tests del backend contra PostgreSQL; `sqlc diff`; y typecheck, build y Playwright con API simulada en el frontend.

## Operación

```powershell
Invoke-RestMethod http://localhost:8080/health/live
Invoke-RestMethod http://localhost:8080/health/ready
docker compose ps
docker compose logs api
docker compose down
```

- `live` responde mientras el proceso esté vivo; `ready` devuelve `503` si PostgreSQL no está disponible.
- `docker compose down` conserva el volumen; `down -v` borra los datos.
- La API tiene diez segundos para cerrar las conexiones en curso. Los logs salen en JSON por stdout.

## Seguridad

- La API usa un rol sin privilegios administrativos y, al arrancar, rechaza credenciales que los tengan.
- Row-Level Security en PostgreSQL aísla los comercios, además de la autorización en Go.
- Contraseñas con Argon2id. Cookie de sesión `HttpOnly` y `SameSite=Lax` (`Secure` en producción); en la base solo queda el hash del token.
- El token CSRF vive en memoria del navegador, nunca en `localStorage`.
- Límite de login: 5 intentos por email y 20 por IP cada 15 minutos, en memoria del proceso.

Más detalle en [backend/README.md](../backend/README.md).
