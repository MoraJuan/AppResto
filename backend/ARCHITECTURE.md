# Arquitectura del backend

El backend es un monolito modular: un proceso Go, una base PostgreSQL y módulos con responsabilidades explícitas. La separación permite probar las reglas sin levantar HTTP ni PostgreSQL.

## Módulos

| Paquete | Responsabilidad |
|---|---|
| `auth` | Identidad global, login, autenticación y revocación de sesiones; limitación de intentos |
| `organization` | Comercios, sucursales, miembros, autorización del propietario y auditoría de cambios |
| `auth/postgres` | Adaptador de persistencia de autenticación |
| `organization/postgres` | Adaptador de organización ligado a una transacción |
| `orders` | Mesas, pedidos, snapshots de oferta, versiones y anulaciones |
| `orders/postgres` | Persistencia sqlc de mesas y pedidos en la transacción RLS |
| `httpapi` | Rutas, DTO, JSON, cookies, Origin, CSRF, respuestas y health checks |
| `bootstrap` | Construcción y conexión de servicios, adaptadores y handlers |
| `database` | Pool, verificación del rol, transacciones RLS y conversión de errores PostgreSQL |
| `database/generated` | Código sqlc; no editar manualmente |
| `security` | UUIDv7, contraseñas, tokens y validación; límite compartido de trabajo Argon2id |
| `admin` | Provisión del rol y alta inicial en archivos separados; acceso administrativo exclusivo de CLI |

## Dependencias

Los servicios dependen de interfaces definidas en su propio módulo, de errores de aplicación y de primitivas de seguridad. No importan `net/http`, pgx, configuración de entorno ni tipos sqlc. Los adaptadores importan el módulo y la infraestructura; el módulo no importa sus adaptadores.

HTTP conoce los servicios y convierte entradas y resultados. `bootstrap` es el único lugar que conecta implementaciones concretas. `cmd/api` conserva el ciclo de vida, la configuración y la comprobación de privilegios del rol. `cmd/admin` conserva credenciales administrativas separadas de la API.

Los errores de aplicación tienen una categoría y un mensaje, sin códigos HTTP. La persistencia convierte errores conocidos de PostgreSQL a categorías; HTTP determina el código de respuesta. Los errores inesperados producen el mensaje genérico existente, sin exponer detalles internos ni secretos.

## Solicitudes y transacciones

1. HTTP verifica Origin cuando corresponde, autentica la cookie y comprueba CSRF.
2. `organization.Service.Within` valida los identificadores y pide una transacción al adaptador.
3. `database.Transactions` establece usuario y comercio con contexto RLS local a esa transacción.
4. Organización consulta la pertenencia y verifica el rol antes de invocar el callback HTTP. El handler decodifica el cuerpo y llama al caso de uso mediante una `Operation` ligada a esa transacción.
5. El caso de uso valida las reglas y ejecuta persistencia y auditoría. Los métodos de modificación y la consulta de miembros también exigen propietario desde el servicio.
6. Si cualquier paso falla se revierte la transacción. HTTP escribe la respuesta únicamente después de un commit exitoso.

El callback permite conservar la autorización previa a la lectura del cuerpo sin guardar `ResponseWriter` en el contexto. Una `Operation` pertenece a una solicitud: no debe almacenarse, compartirse entre goroutines ni utilizarse después de que termine `Within`.

Las interfaces de organización se agrupan por autorización, comercio, sucursal, miembro y auditoría. El repositorio transaccional compone esas capacidades para que los cambios utilicen una sola conexión y transacción.

La lista de comercios y la recuperación de sesión incluyen el rol vigente del usuario para cada comercio. La migración `00002_roles_en_comercios.sql` permite leer únicamente las pertenencias propias en contexto global. La lectura de pertenencias de otras personas conserva el requisito de comercio seleccionado y autorización de propietario.

Los resultados de organización conservan el JSON completo devuelto por las consultas existentes. Esto mantiene campos de metadata y snapshots de auditoría sin cambiar el contrato HTTP. Los parámetros de persistencia usan strings, punteros, booleanos y bytes; las conversiones a UUID, hora y texto pgx ocurren en los adaptadores. Las entradas PATCH representan explícitamente campo omitido, texto y limpieza con `null`.

Autenticación conserva las funciones globales SECURITY DEFINER existentes. El alta de un miembro resuelve la identidad dentro de la transacción de organización: la función SQL mantiene la protección de usuarios existentes. Login y creación de usuarios comparten una única instancia de `security.Passwords`, con cuatro trabajos de hashing/verificación concurrentes.

## Incorporar una funcionalidad

- Crear un módulo cuando exista funcionalidad implementable; definir sus entradas, reglas y las interfaces de persistencia que consume.
- Mesas y pedidos usan una única transacción por solicitud; las escrituras incluyen idempotencia, auditoría y outbox. El contador técnico de pedidos se actualiza en la fila de sucursal bajo bloqueo transaccional.
- Implementar el adaptador PostgreSQL dentro del módulo. Usar sqlc desde el adaptador; agregar consultas y migraciones solamente si la funcionalidad las necesita.
- Incorporar DTO y handlers en HTTP, manteniendo autorización y contexto RLS en cada operación de comercio. Conectar dependencias explícitamente en `bootstrap`.
- Probar reglas con dobles de repositorio y probar aislamiento, permisos y atomicidad con la base `postgres-test/app_resto_test`.

No crear módulos vacíos, repositorios genéricos ni una carpeta de utilidades para reglas de negocio. Las primitivas compartidas deben tener una responsabilidad concreta.

## Verificación

Desde la raíz, usar los comandos Docker del README para `go test -race`, `go vet` e integración. Las suites HTTP están en `test/httpapi/`; exigen la base aislada de pruebas antes de resetear migraciones. No ejecutar dos suites de integración sobre esa base al mismo tiempo.

## Catálogo y sucursal operativa

`internal/catalog` contiene casos de uso y contratos de persistencia sin dependencias de HTTP ni pgx. `catalog/postgres` adapta consultas sqlc y reutiliza las capacidades de autorización y auditoría de organización en la misma transacción. `bootstrap` conecta el servicio al router de negocio. El contrato OpenAPI incorpora catálogo y ofertas, además de un snapshot del catálogo de una sucursal activa.

La migración `00004_catalogo.sql` agrega cuatro tablas, FK compuestas, RLS y permisos de actualización limitados a campos editables. Una política adicional permite al encargado insertar únicamente auditorías del catálogo, sin ampliar sus permisos de organización. El bloqueo asesor por comercio serializa las escrituras del catálogo; una restricción diferida comprueba que cada producto activo conserve al menos una variante activa al confirmar la transacción. El alta de producto, primera variante y ambas auditorías es atómica.

La base es compartida. Categorías, productos y variantes son del comercio; las ofertas son de la sucursal. Los endpoints locales comprueban sucursal activa y pertenencia. Precios `numeric(19,4)` se envían como texto, nunca como `float`. `controla_stock` permanece en false hasta implementar stock; no se exponen imágenes ni operaciones gastronómicas futuras.

## Plataforma SaaS

`internal/platform` contiene casos de uso independientes de HTTP y pgx; consume las interfaces Repository y Passwords declaradas junto al servicio. `platform/postgres` implementa persistencia y autenticación mediante sqlc. `httpapi` autoriza la sesión de plataforma antes de decodificar cuerpos; `bootstrap` compone ambos espacios con el mismo limitador de hashing.

Se reutiliza `auth.Service` con un repositorio de identidades/sesiones separado. Las cookies y los tokens CSRF tienen espacios independientes. No se agregan roles a `miembro_comercio` ni permisos globales a propietarios. La identidad del caso de uso de plataforma lleva el hash del token de sesión; la persistencia vuelve a validar y bloquear la sesión y el administrador dentro de la operación atómica.

Las funciones SQL de plataforma son una frontera privilegiada acotada. Tienen `search_path` fijo, no son ejecutables por PUBLIC y no conceden acceso directo a sus tablas al rol de la API. El alta y el cambio de estado se realizan con auditoría en la misma transacción PostgreSQL. El cambio de estado bloquea el comercio y compara el estado esperado; las altas comparten el bloqueo por email de los flujos existentes. Los servicios validan las entradas y entregan solo el hash de contraseña a persistencia.

Las validaciones comunes del alta se encuentran en `organization.NormalizeOnboarding`, sin dependencias de persistencia. El alta CLI conserva sus tres registros de auditoría del comercio; el alta web de plataforma registra una operación agregada con autor de plataforma en `auditoria_plataforma`.

## S01: idempotencia y eventos

Las mutaciones de organización y catálogo aceptan `Idempotency-Key` opcional de 1 a 128 bytes ASCII visibles. La reserva, la mutación, la auditoría, el evento y la respuesta exitosa comparten transacción; el replay comprueba nuevamente la autorización y compara SHA-256 del objeto JSON normalizado. La clave se limita a comercio, actor, método y ruta; otro contenido devuelve 409.

La auditoría crea invalidaciones mínimas en `evento_salida`. El worker de la API llama cada segundo a `publicar_eventos(100)` con el rol de aplicación; PostgreSQL usa `SKIP LOCKED`, reintentos con backoff y bloqueos de cursor por comercio hasta commit. Los endpoints de eventos autorizan comercio y sucursal activa; sin cursor entregan el cursor actual con `recargar: true`, y con cursor hasta 100 eventos y `hay_mas`. Los eventos de miembros se filtran para usuarios que no son propietarios y los de sucursal incluyen los compartidos.
