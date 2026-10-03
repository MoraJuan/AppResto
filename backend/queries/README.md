# Consultas

`acceso.sql` contiene consultas de autenticación, contexto transaccional y organización; `admin.sql` contiene las consultas exclusivas del alta administrativa. Aunque compartan el paquete generado, la API no recibe conexiones administrativas.

Ejecutar `docker compose run --rm --no-deps tools sqlc generate` desde la raíz. La salida está en `internal/database/generated` y no se edita manualmente. Los resultados JSON solo contienen columnas públicas de las entidades; las credenciales globales se convierten a modelos internos que nunca se devuelven por HTTP.
