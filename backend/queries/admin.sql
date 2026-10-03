-- name: AdminLockEmail :exec
SELECT pg_advisory_xact_lock(hashtextextended(sqlc.arg(email)::text,0));
-- name: AdminUsuario :one
SELECT id,estado FROM usuario WHERE email=sqlc.arg(email)::text;
-- name: AdminCreateUsuario :exec
INSERT INTO usuario(id,nombre,email,password_hash) VALUES(sqlc.arg(id)::uuid,sqlc.arg(nombre)::text,sqlc.arg(email)::text,sqlc.arg(password_hash)::text);
-- name: AdminCreateComercio :one
INSERT INTO comercio(id,nombre,slug,moneda) VALUES(sqlc.arg(id)::uuid,sqlc.arg(nombre)::text,sqlc.arg(slug)::text,sqlc.arg(moneda)::text) RETURNING to_jsonb(comercio)::jsonb AS data;
