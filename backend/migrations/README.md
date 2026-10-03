# Migraciones

`00001_organizacion.sql` crea organización, identidades, sesiones y auditoría, incluyendo RLS, funciones de autenticación y permisos del rol `app_resto_app`.

Primero ejecutar `admin provision-db` con credenciales administrativas; después `docker compose run --rm --no-deps tools goose up` desde la raíz. El administrador de migraciones debe ser el administrador PostgreSQL del entorno: las funciones SECURITY DEFINER de acceso requieren acceso global a identidades y pertenencias, tienen search_path fijo y no son ejecutables por PUBLIC.

`goose down` elimina estas tablas y sus datos. Las pruebas de reversión se ejecutan únicamente en `app_resto_test`. No revocar ni revertir migraciones sobre datos de desarrollo que se quieran conservar.
