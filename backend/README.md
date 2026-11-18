# Backend

Go + `net/http`, PostgreSQL y pgx. Herramientas: goose y sqlc. Desarrollo y pruebas desde Docker Compose en la raíz; ver [instrucciones](../README.md).

## Organización

```text
cmd/api/              Entrada y ciclo de vida del proceso
cmd/admin/            Provisionar rol y alta inicial por entrada estándar
internal/auth/        Login, identidad y sesiones; servicios y contratos
internal/auth/postgres/ Adaptador de persistencia de autenticación
internal/organization/ Comercios, sucursales, miembros y casos de uso
internal/organization/postgres/ Adaptador de persistencia transaccional
internal/bootstrap/   Composición de servicios, adaptadores y HTTP
internal/apperror/    Errores de aplicación independientes de HTTP
internal/admin/       Provisión de rol y alta atómica administrativa
internal/security/    UUIDv7, Argon2id, tokens y validación
internal/config/      Variables de entorno y validación
internal/database/    Pool, transacciones RLS y errores PostgreSQL
internal/database/generated/ Consultas y tipos generados por sqlc
internal/httpapi/     Rutas, handlers, DTO, seguridad HTTP y health checks
api/                  Contrato OpenAPI
migrations/           Migraciones goose
queries/              Consultas fuente de sqlc
test/                 Pruebas unitarias e integración, agrupadas por paquete
```

Autenticación, organización, plataforma y catálogo son los módulos funcionales actuales. `internal/catalog` implementa el catálogo compartido del comercio y las ofertas de sus sucursales; su adaptador PostgreSQL utiliza sqlc y transacciones RLS. Pedidos y dinero se incorporarán después, sin crear módulos vacíos ni tablas anticipadas. Ver [arquitectura y reglas de dependencias](ARCHITECTURE.md).

## Versiones fijadas

Go 1.25.6, PostgreSQL 17.6 (Alpine), pgx v5.7.6, sqlc 1.29.0 y goose v3.24.3. Las dependencias Go quedan registradas en `go.mod` y `go.sum`. Las imágenes Go, PostgreSQL, sqlc y runtime están fijadas también por digest. La imagen runtime usa distroless Debian 12 como usuario sin privilegios.

## Configuración

`HTTP_PORT` usa 8080 por defecto y acepta 1–65535. `DATABASE_URL` es obligatoria y debe ser una URL PostgreSQL con host y base del rol `app_resto_app`; la API verifica privilegios al arrancar. El pool admite hasta diez conexiones y limita el tiempo de conexión a dos segundos. `ADMIN_DATABASE_URL` queda exclusivamente en las herramientas administrativas.

Autenticación: sesiones absolutas de 24 horas configurables, cookie HttpOnly y SameSite=Lax, Secure cuando `APP_ENV=production`. `ALLOWED_ORIGINS` exige orígenes exactos y HTTPS en producción. Escrituras autenticadas también requieren `X-CSRF-Token`. Los tokens de sesión de 32 bytes se generan con crypto/rand y solo se guarda su hash SHA-256; CSRF usa HMAC-SHA-256 ligado al token de sesión. Argon2id usa 19 MiB, dos iteraciones, paralelismo uno, salt de 16 bytes y resultado de 32 bytes.

Límite de login: 20 intentos fallidos por IP y 5 por email cada 15 minutos. Un login exitoso no cuenta y limpia el contador de su email; si el mapa llega a 10.000 claves se descartan las más viejas. La IP sale de `X-Forwarded-For` solo cuando la conexión viene de una dirección incluida en `TRUSTED_PROXIES` (IPs o CIDR separados por comas, vacío por defecto); si no, se usa la dirección de la conexión. En compose se confía en el nginx de `web` (`172.30.240.10`). En producción, poner ahí la IP del proxy que esté delante de la API.

Cada solicitud autentica la sesión, inicia una transacción y establece usuario/comercio mediante `set_config(..., true)`. Las políticas RLS validan pertenencia y comercio activo. Se separan las lecturas globales específicas de autenticación de las consultas de organización. Las modificaciones de comercio, sucursal y pertenencia incluyen auditoría en la misma transacción. El rol de aplicación no puede leer directamente hashes de usuarios ni sesiones, borrar entidades o alterar auditoría.

Las funciones de autenticación SECURITY DEFINER son una frontera de confianza del servidor: solo tienen EXECUTE para el rol de aplicación, search_path fijo y SQL parametrizado. Sus operaciones globales no autorizan endpoints por sí mismas; Go verifica contraseña, cookie, CSRF y rol. Las credenciales de base son secretos de servidor, nunca de un cliente.

Logs JSON a stdout. HTTP: cinco segundos para cabeceras, diez para lectura y escritura, sesenta de inactividad. Apagado: diez segundos antes de cerrar conexiones HTTP pendientes y liberar el pool.
