# App Resto

Backend Go y frontend web de organización, acceso y catálogo gastronómico por sucursal, basados en [Docs/Base.md](Docs/Base.md). Ver [frontend: funciones e inicio](frontend/README.md).

## Preparar el entorno en PowerShell

Requisito: Docker Desktop iniciado con contenedores Linux. No hace falta instalar Go en Windows. Desde la raíz:

```powershell
# Solo la primera vez: no sobrescribir un .env ya configurado.
Copy-Item .env.example .env

docker compose up -d --wait postgres
docker compose build tools
docker compose run --rm --no-deps tools go run ./cmd/admin provision-db
docker compose run --rm --no-deps tools goose up
docker compose run --rm --no-deps tools sqlc generate
docker compose up --build -d --wait api
```

La API usa `DATABASE_URL` con el rol restringido `app_resto_app`. Los comandos administrativos y goose usan `ADMIN_DATABASE_URL`. La API no recibe credenciales administrativas. `APP_DB_PASSWORD` debe coincidir con la contraseña escapada en `DATABASE_URL`; `provision-db` crea o actualiza ese rol sin modificar el volumen. Las migraciones se ejecutan explícitamente, antes de iniciar la API.

`.env` está excluido de Git. Los valores de `.env.example` son para desarrollo local. Al actualizar desde la primera etapa, conservar la antigua URL administrativa como `ADMIN_DATABASE_URL`, agregar `APP_DB_PASSWORD` y cambiar `DATABASE_URL` al usuario `app_resto_app`. No cambiar las credenciales iniciales de PostgreSQL para reutilizar su volumen.

`HTTP_PORT` publica la API solo en localhost. PostgreSQL no expone puerto en Windows. `APP_ENV=development` permite HTTP local; `production` exige orígenes HTTPS y activa cookie Secure. `ALLOWED_ORIGINS` contiene orígenes exactos separados por comas, sin ruta ni barra final. Ajustarlo si se cambia el puerto. `SESSION_TTL` usa `24h` y admite de `5m` a `168h`.

## Crear un comercio y su propietario

```powershell
docker compose run --rm tools go run ./cmd/admin alta --comercio "Mi Restaurante" --slug mi-restaurante --sucursal Principal --nombre "Nombre del propietario" --email propietario@example.com
```

El comando pide la contraseña por entrada estándar, sin eco cuando tiene terminal. No pasarla como argumento ni dejarla escrita en el historial. Un usuario nuevo requiere nombre y contraseña de al menos 12 caracteres, máximo 256 bytes. Si el email ya existe y está activo, se reutiliza su identidad y no se solicita contraseña ni se modifican sus datos; `--nombre` puede omitirse.

El alta crea comercio, primera sucursal, propietario y tres registros de auditoría en una sola transacción. Devuelve sus identificadores JSON. Por defecto usa ARS, `America/Argentina/Buenos_Aires` y corte operativo `00:00`; se pueden indicar `--moneda`, `--zona-horaria` y `--corte`. No crea datos de demostración automáticamente.

## Probar login y acceso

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

# Vincular un empleado cuya cuenta global ya existe:
Invoke-RestMethod "$origin/api/v1/comercios/$comercioId/miembros" -Method Post -WebSession $restoSession -Headers $writeHeaders -ContentType 'application/json' -Body (@{ email = 'empleado@example.com'; rol = 'mozo' } | ConvertTo-Json)

Invoke-RestMethod "$origin/api/v1/auth/logout" -Method Post -WebSession $restoSession -Headers $writeHeaders
```

Para un empleado nuevo, `POST .../miembros` requiere además `nombre` y `password`; si ya existe, omitir ambos. Enviarlos para una cuenta existente devuelve `409` y conserva su identidad. Una pertenencia duplicada también devuelve `409`; se reactiva mediante PATCH. El propietario puede listar accesos, asignar `encargado`, `cajero`, `mozo` o `cocina` y desactivarlos; no puede modificar al propietario ni otorgar ese rol.

Los empleados consultan su comercio y sucursales activas; solo el propietario administra organización y accesos. Los permisos se comprueban en cada solicitud, sin quedar congelados en la cookie. `GET /api/v1/auth/session` devuelve usuario, comercios activos y el token CSRF cuando el cliente necesita recuperarlo. Toda escritura exige `Origin` autorizado, y las escrituras autenticadas también `X-CSRF-Token`.

El contrato completo está en [backend/api/openapi.yaml](backend/api/openapi.yaml). Cuerpos JSON hasta 32 KiB, campos desconocidos rechazados. PATCH permite limpiar campos opcionales con `null`; los restantes campos no admiten valores nulos. No hay CORS: el frontend utiliza el mismo origen mediante proxy. Postman y otros clientes manuales también deben enviar `Origin` y conservar la cookie. Las listas de comercios de `/comercios` y `/auth/session` incluyen el rol vigente del usuario en cada comercio.

## Interfaz web

Después de aplicar las migraciones y crear un propietario, iniciar la interfaz desde la raíz:

```powershell
docker compose --profile web up --build -d --wait api web
```

Abrir **http://localhost:5173**. Incluye ingreso, selección de comercio, datos generales, sucursales y empleados. Desde una sucursal activa, **Entrar a la sucursal** abre el software gastronómico con su catálogo. Los propietarios administran organización y accesos; propietarios y encargados administran el catálogo, mientras los demás roles lo consultan. El alta inicial sigue siendo administrativa. No se agregan datos de ejemplo. Ver [desarrollo, estructura y pruebas del frontend](frontend/README.md).

### Catálogo de cada sucursal

La ruta `/comercios/:commerceId/sucursales/:branchId` muestra el comercio, la sucursal y el usuario actuales. Permite administrar categorías, productos elaborados o de reventa, presentaciones, precios y disponibilidad. Cada producto se crea junto con una presentación Estándar. Los formularios advierten qué cambios afectan a todas las sucursales.

PostgreSQL es compartido: categorías, productos y variantes pertenecen al comercio; precios y disponibilidad pertenecen a cada sucursal. Crear una sucursal no copia ofertas. Una presentación sin oferta figura como **Sin configurar**. El precio debe ser positivo, admite cuatro decimales y se transmite como texto. La disponibilidad efectiva también requiere categoría, producto, presentación y sucursal activos. No se permite dejar un producto activo sin presentaciones activas.

Aplicar la migración `00004_catalogo.sql` con `docker compose run --rm --no-deps tools goose up` antes de actualizar API y web. Las escrituras conservan auditoría y aislamiento por comercio. Mesas y pedidos se incorporan en S02 mediante la migración 00006; cocina, stock, caja, cobros y reportes siguen pendientes.

## Pruebas

```powershell
# Unitarias, detector de carreras y análisis estático:
docker compose run --rm --no-deps tools go test -race ./...
docker compose run --rm --no-deps tools go vet ./...

# Integración con PostgreSQL real, separado del volumen de desarrollo:
docker compose --profile tests up -d --wait postgres-test
docker compose run --rm --no-deps -e RUN_INTEGRATION=1 tools go test -race -count=1 ./...
docker compose --profile tests stop postgres-test

docker compose config --quiet
docker compose run --rm --no-deps tools sqlc generate
```

La integración exige host `postgres-test` y base `app_resto_test`, revierte/aplica migraciones y utiliza fixtures sintéticos. Nunca usa la base de desarrollo. Sus datos viven en tmpfs y se eliminan al detener el contenedor; una ejecución exitosa también limpia los fixtures. No ejecutar dos suites de integración simultáneamente sobre esa misma base de pruebas.

## Estado y detención

```powershell
Invoke-RestMethod http://localhost:8080/health/live
Invoke-RestMethod http://localhost:8080/health/ready
docker compose ps
docker compose logs api
docker compose down
```

`down` conserva el volumen PostgreSQL; `down -v` lo elimina. La API dispone de diez segundos para cerrar HTTP ordenadamente; Compose espera quince. Si PostgreSQL cae después del arranque, readiness devuelve `503` y liveness permanece `200`. Al arrancar, la API valida que su rol de base sea restringido y rechaza credenciales administrativas.

No hay registro público, recuperación de contraseña, invitaciones por correo, transferencia de propiedad ni tokens móviles. La limitación de login cuenta todos los intentos: cinco por email normalizado y veinte por IP en quince minutos. Es memoria local de esta instancia, se reinicia con el proceso y no utiliza cabeceras de proxy como IP confiable.

[Detalles del backend](backend/README.md) · [Arquitectura modular](backend/ARCHITECTURE.md) · [Evidencia de verificación](backend/VERIFICACION.md)


## Cuentas de prueba

Estas cuentas son fixtures sintéticos de la suite Playwright. Solo se crean en la base temporal `app_resto_test` durante las pruebas; la suite los limpia al terminar. No son cuentas de la instalación local ni de producción.

| Correo | Contraseña de prueba | Rol | Comercio de prueba |
|---|---|---|---|
| `owner-web@example.test` | `web-test-password-12345` | Propietario | Resto Web Uno y Resto Web Dos |
| `employee-web@example.test` | `web-test-password-12345` | Mozo | Resto Web Uno |
| `other-web@example.test` | `web-test-password-12345` | Propietario | Resto Ajeno |

La aplicación no puede mostrar ni recuperar contraseñas de cuentas reales: conserva contraseñas con hash. En desarrollo no se crean usuarios por defecto; para obtener acceso, seguí [Crear un comercio y su propietario](#crear-un-comercio-y-su-propietario). Para empleados, el propietario crea el acceso desde la sección Empleados y define su rol y contraseña inicial.
## Administración del SaaS

El dueño de la plataforma ingresa en **http://localhost:5173/plataforma** con una cuenta independiente de los propietarios y empleados. Permite alta de comercios, vinculación de propietarios y suspensión/reactivación con motivo.

Aplicar las migraciones y crear el administrador inicial desde las herramientas administrativas:

```powershell
docker compose run --rm --no-deps tools goose up
docker compose run --rm tools go run ./cmd/admin crear-plataforma --nombre "Administrador de plataforma" --email tu-correo@ejemplo.com
docker compose --profile web up --build -d --wait api web
```

El comando solicita una contraseña de al menos 12 caracteres por entrada estándar, sin eco cuando tiene terminal. Rechaza correos existentes; no cambia contraseñas ni habilita cuentas automáticamente. No hay credenciales predeterminadas. Los administradores se provisionan con este comando, fuera de la API pública.

Las credenciales de `ADMIN_DATABASE_URL` siguen exclusivamente en las herramientas; la API usa `app_resto_app` sin privilegios administrativos. La suspensión de un comercio conserva sus datos y no bloquea los otros comercios de sus miembros.

## Sprint 2: mesas y pedidos

La sucursal incluye Mesas y Pedidos para salón, mostrador y retiro, con rondas, cantidades fraccionarias, precios históricos, control de versiones, idempotencia y auditoría. Propietario y encargado administran mesas y autorizan anulaciones/cancelaciones con motivo; mozo y cajero cargan y editan consumos. Cocina consulta.

Aplicar la migración 00006 antes de actualizar API/web. En este sprint un pedido sólo termina por cancelación auditada: envío a cocina y cierre comercial con cobros pertenecen a sprints posteriores. Las pruebas usan la base aislada; no aplican migraciones a desarrollo.

## Flujo operativo de salones y mesas

Desde la sucursal: Salones y Mesas configura salones, mesas y posiciones persistentes; Mesas muestra el plano y abre un panel lateral con comensales, contacto y camarero opcional. El catalogo permite armar un borrador guardado en servidor; confirmar crea una ronda/comanda independiente. Cocina registra preparacion y entrega. Caja abre la sesion y Cobros confirma la cuenta y registra pagos parciales o combinados. Con saldo cero se cierra la atencion y se libera la mesa.

La migracion aditiva 00007 conserva las mesas existentes en el salon Principal y los consumos anteriores como rondas heredadas sin enviarlos a cocina. Requiere aplicarla antes de reconstruir API/web. Ver Docs/Flujo_Mesas_Pedidos.md. Impresoras, pasarelas, descuentos avanzados, stock, gastos y reportes no se incorporan en este flujo. Los medios electronicos se registran manualmente tras comprobar recepcion.
