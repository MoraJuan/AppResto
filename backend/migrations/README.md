# Migraciones

`00001_organizacion.sql` crea organización, identidades, sesiones y auditoría, incluyendo RLS, funciones de autenticación y permisos del rol `app_resto_app`.

`00006_pedidos.sql` crea mesas, pedidos e ítems con llaves compuestas de comercio/sucursal, RLS, un pedido abierto único por mesa e historial de anulaciones. El contador técnico vive en `sucursal` y se incrementa mediante una función transaccional con autorización explícita. Cada mutación S02 confirma su clave idempotente y genera auditoría/evento outbox en la misma transacción.

`00018_cambio_password.sql` agrega `usuario.debe_cambiar_password` y dos funciones SECURITY DEFINER: `auth_change_password` (cambio propio; aplica solo si el hash verificado sigue vigente y revoca las demás sesiones del usuario) y `miembro_restablecer_password` (restablecimiento del propietario; marca el cambio obligatorio, revoca todas las sesiones y rechaza identidades que pertenecen a otro comercio o son propietarias). Los números 00016 y 00017 quedan reservados para otros cambios en curso.

Primero ejecutar `admin provision-db` con credenciales administrativas; después `docker compose run --rm --no-deps tools goose up` desde la raíz. El administrador de migraciones debe ser el administrador PostgreSQL del entorno: las funciones SECURITY DEFINER de acceso requieren acceso global a identidades y pertenencias, tienen search_path fijo y no son ejecutables por PUBLIC.

`goose down` elimina estas tablas y sus datos. Las pruebas de reversión se ejecutan únicamente en `app_resto_test`. No revocar ni revertir migraciones sobre datos de desarrollo que se quieran conservar.

## S01: integridad y eventos

`00005_integridad.sql` incorpora `clave_idempotencia`, `evento_salida`, el cursor por comercio, RLS y el publicador limitado al rol de aplicación. La auditoría genera eventos mínimos dentro de la misma transacción; la publicación asigna cursores por comercio y conserva los eventos fallidos para reintentos. La API necesita esta migración antes de utilizar las funciones de S01.

Validación realizada solamente en `postgres-test/app_resto_test`: goose up/down/up mediante el harness de integración y prueba específica de recuperación con `docker compose --profile tests --profile tools run --rm -e RUN_INTEGRATION=1 tools go test -count=1 -run '^TestPublicationRetriesWithoutDiscard$' -v ./test/httpapi`. El trigger y los datos de esta última prueba se revierten al finalizar la transacción.

La migración 00005 **está pendiente en la base de desarrollo**. Cuando corresponda aplicarla, usar el procedimiento administrativo habitual y `docker compose run --rm --no-deps tools goose up`; no ejecutar `down` ni `reset` sobre datos que deban conservarse.
