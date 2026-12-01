-- name: Credentials :one
SELECT auth_credentials(sqlc.arg(email)::text)::jsonb AS data;
-- name: Session :one
SELECT auth_session(sqlc.arg(token_hash)::bytea)::jsonb AS data;
-- name: CreateSession :one
SELECT auth_create_session(sqlc.arg(id)::uuid,sqlc.arg(usuario_id)::uuid,sqlc.arg(token_hash)::bytea,sqlc.arg(vence_en)::timestamptz)::boolean AS ok;
-- name: RevokeSession :one
SELECT auth_revoke_session(sqlc.arg(token_hash)::bytea)::boolean AS ok;
-- name: SetContext :exec
SELECT set_config('app.usuario_id',sqlc.arg(usuario_id)::text,true),set_config('app.comercio_id',sqlc.arg(comercio_id)::text,true);
-- name: ListComercios :one
SELECT coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('rol',m.rol) ORDER BY c.nombre,c.id),'[]'::jsonb)::jsonb AS data
FROM comercio c JOIN miembro_comercio m ON m.comercio_id=c.id
WHERE m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo;
-- name: GetComercio :one
SELECT to_jsonb(c)::jsonb AS data FROM comercio c WHERE c.id=sqlc.arg(id)::uuid;
-- name: LockComercio :one
SELECT to_jsonb(c)::jsonb AS data FROM comercio c WHERE c.id=sqlc.arg(id)::uuid FOR UPDATE;
-- name: Actor :one
SELECT id,rol FROM miembro_comercio WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND usuario_id=sqlc.arg(usuario_id)::uuid AND activo;
-- name: UpdateComercio :one
UPDATE comercio SET nombre=sqlc.arg(nombre)::text,razon_social=sqlc.narg(razon_social)::text,cuit=sqlc.narg(cuit)::text,actualizado_en=now() WHERE id=sqlc.arg(id)::uuid RETURNING to_jsonb(comercio)::jsonb AS data;
-- name: ListSucursales :one
SELECT coalesce(jsonb_agg(to_jsonb(s) - 'ultimo_numero_pedido' ORDER BY s.nombre,s.id),'[]'::jsonb)::jsonb AS data FROM sucursal s WHERE comercio_id=sqlc.arg(comercio_id)::uuid;
-- name: GetSucursal :one
SELECT (to_jsonb(s) - 'ultimo_numero_pedido')::jsonb AS data FROM sucursal s WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(id)::uuid FOR UPDATE;
-- name: CreateSucursal :one
INSERT INTO sucursal(id,comercio_id,nombre,direccion,zona_horaria,corte_dia_operativo) VALUES(sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,sqlc.arg(nombre)::text,sqlc.narg(direccion)::text,sqlc.arg(zona_horaria)::text,sqlc.arg(corte_dia_operativo)::time) RETURNING (to_jsonb(sucursal) - 'ultimo_numero_pedido')::jsonb AS data;
-- name: UpdateSucursal :one
UPDATE sucursal SET nombre=sqlc.arg(nombre)::text,direccion=sqlc.narg(direccion)::text,zona_horaria=sqlc.arg(zona_horaria)::text,corte_dia_operativo=sqlc.arg(corte_dia_operativo)::time,activo=sqlc.arg(activo)::boolean,actualizado_en=now() WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(id)::uuid RETURNING (to_jsonb(sucursal) - 'ultimo_numero_pedido')::jsonb AS data;
-- name: ListMiembros :one
SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'comercio_id',m.comercio_id,'usuario_id',m.usuario_id,'rol',m.rol,'activo',m.activo,'nombre',u.nombre,'email',u.email) ORDER BY u.nombre,m.id),'[]'::jsonb)::jsonb AS data FROM miembro_comercio m JOIN usuario u ON u.id=m.usuario_id WHERE m.comercio_id=sqlc.arg(comercio_id)::uuid;
-- name: ResolveUsuario :one
SELECT miembro_usuario(sqlc.arg(id)::uuid,sqlc.narg(nombre)::text,sqlc.arg(email)::text,sqlc.narg(password_hash)::text)::jsonb AS data;
-- name: CreateMiembro :one
INSERT INTO miembro_comercio(id,comercio_id,usuario_id,rol) VALUES(sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,sqlc.arg(usuario_id)::uuid,sqlc.arg(rol)::text) RETURNING to_jsonb(miembro_comercio)::jsonb AS data;
-- name: GetMiembro :one
SELECT to_jsonb(m)::jsonb AS data FROM miembro_comercio m WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(id)::uuid FOR UPDATE;
-- name: UpdateMiembro :one
UPDATE miembro_comercio SET rol=sqlc.arg(rol)::text,activo=sqlc.arg(activo)::boolean,actualizado_en=now() WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(id)::uuid AND rol<>'propietario' RETURNING to_jsonb(miembro_comercio)::jsonb AS data;
-- name: Audit :exec
INSERT INTO auditoria(id,comercio_id,sucursal_id,actor_id,accion,entidad,entidad_id,antes,despues) VALUES(sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,sqlc.narg(sucursal_id)::uuid,sqlc.arg(actor_id)::uuid,sqlc.arg(accion)::text,sqlc.arg(entidad)::text,sqlc.arg(entidad_id)::uuid,sqlc.narg(antes)::jsonb,sqlc.narg(despues)::jsonb);
-- name: ChangePassword :one
SELECT auth_change_password(sqlc.arg(token_hash)::bytea,sqlc.arg(password_actual)::text,sqlc.arg(password_nueva)::text)::boolean AS ok;
-- name: ResetMiembroPassword :one
SELECT miembro_restablecer_password(sqlc.arg(id)::uuid,sqlc.arg(password_hash)::text)::jsonb AS data;
