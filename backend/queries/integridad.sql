-- name: ReserveIdempotency :execrows
INSERT INTO clave_idempotencia(comercio_id,actor_id,metodo,ruta,clave,huella)
VALUES(sqlc.arg(comercio_id)::uuid,sqlc.arg(actor_id)::uuid,sqlc.arg(metodo)::text,sqlc.arg(ruta)::text,sqlc.arg(clave)::text,sqlc.arg(huella)::bytea)
ON CONFLICT (comercio_id,actor_id,metodo,ruta,clave) DO NOTHING;

-- name: GetIdempotency :one
SELECT huella,estado_http,respuesta FROM clave_idempotencia
WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND actor_id=sqlc.arg(actor_id)::uuid
 AND metodo=sqlc.arg(metodo)::text AND ruta=sqlc.arg(ruta)::text AND clave=sqlc.arg(clave)::text
FOR UPDATE;

-- name: CompleteIdempotency :execrows
UPDATE clave_idempotencia SET estado_http=sqlc.arg(estado_http)::integer,respuesta=sqlc.arg(respuesta)::jsonb
WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND actor_id=sqlc.arg(actor_id)::uuid
 AND metodo=sqlc.arg(metodo)::text AND ruta=sqlc.arg(ruta)::text AND clave=sqlc.arg(clave)::text AND estado_http IS NULL;

-- name: CurrentEventCursor :one
SELECT coalesce(max(cursor),0)::bigint AS cursor FROM evento_salida
WHERE comercio_id=sqlc.arg(comercio_id)::uuid;

-- name: ListEvents :many
SELECT id,cursor,tipo,entidad,entidad_id,sucursal_id FROM evento_salida
WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND cursor>sqlc.arg(cursor_desde)::bigint
 AND (sqlc.narg(sucursal_id)::uuid IS NULL OR sucursal_id IS NULL OR sucursal_id=sqlc.narg(sucursal_id)::uuid)
ORDER BY cursor LIMIT sqlc.arg(limite)::integer;

-- name: PublishEvents :one
SELECT publicar_eventos(sqlc.arg(limite)::integer)::integer AS publicados;
