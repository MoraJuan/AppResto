-- name: PlatformCredentials :one
SELECT plataforma_credentials(sqlc.arg(email)::text)::jsonb;
-- name: PlatformSession :one
SELECT plataforma_session(sqlc.arg(hash)::bytea)::jsonb;
-- name: PlatformCreateSession :one
SELECT plataforma_create_session(sqlc.arg(id)::uuid,sqlc.arg(user_id)::uuid,sqlc.arg(hash)::bytea,sqlc.arg(expiry)::timestamptz)::boolean;
-- name: PlatformRevokeSession :one
SELECT plataforma_revoke_session(sqlc.arg(hash)::bytea)::boolean;
-- name: PlatformOperation :one
SELECT plataforma_operacion(sqlc.arg(hash)::bytea,sqlc.arg(action)::text,sqlc.arg(payload)::jsonb)::jsonb;
