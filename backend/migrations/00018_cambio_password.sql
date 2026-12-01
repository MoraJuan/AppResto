-- +goose Up
-- Self-service password change and owner reset (issue #19). The flag forces the
-- user to choose a new password after an owner reset; the API blocks every
-- business route except session, logout and password change while it is set.
ALTER TABLE usuario ADD COLUMN debe_cambiar_password boolean NOT NULL DEFAULT false;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION auth_credentials(p_email text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
 SELECT jsonb_build_object('id',id,'nombre',nombre,'email',email,'estado',estado,'password_hash',password_hash,'debe_cambiar_password',debe_cambiar_password)
 FROM public.usuario WHERE email=p_email;
$$;

CREATE OR REPLACE FUNCTION auth_session(p_hash bytea) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
 SELECT jsonb_build_object('sesion_id',s.id,'id',u.id,'nombre',u.nombre,'email',u.email,'estado',u.estado,'debe_cambiar_password',u.debe_cambiar_password)
 FROM public.sesion_usuario s JOIN public.usuario u ON u.id=s.usuario_id
 WHERE s.token_hash=p_hash AND s.revocada_en IS NULL AND s.vence_en>now() AND u.estado='activo';
$$;

-- The caller proves the current password in the application (argon2) and
-- passes the hash it verified: the update only applies when it is still the
-- stored one, so a concurrent change or reset wins instead of being overwritten.
-- Every other session of the user is revoked in the same statement batch.
CREATE FUNCTION auth_change_password(p_session bytea,p_old_hash text,p_new_hash text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_user uuid;
BEGIN
 SELECT u.id INTO v_user FROM public.sesion_usuario s JOIN public.usuario u ON u.id=s.usuario_id
 WHERE s.token_hash=p_session AND s.revocada_en IS NULL AND s.vence_en>now() AND u.estado='activo'
 FOR UPDATE OF u;
 IF NOT FOUND THEN
  RETURN false;
 END IF;
 UPDATE public.usuario SET password_hash=p_new_hash,debe_cambiar_password=false,actualizado_en=now()
 WHERE id=v_user AND password_hash=p_old_hash;
 IF NOT FOUND THEN
  RETURN false;
 END IF;
 UPDATE public.sesion_usuario SET revocada_en=now(),actualizado_en=now()
 WHERE usuario_id=v_user AND token_hash<>p_session AND revocada_en IS NULL;
 RETURN true;
END;
$$;

-- Owner reset of an employee password. Identities are global, so the owner of
-- one commerce must not take over an account that also works elsewhere: the
-- reset is refused when the user belongs to any other commerce or owns one.
CREATE FUNCTION miembro_restablecer_password(p_miembro uuid,p_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_comercio uuid := nullif(current_setting('app.comercio_id',true),'')::uuid; m public.miembro_comercio;
BEGIN
 IF NOT public.acceso_comercio(v_comercio,true) THEN
  RAISE EXCEPTION 'access denied' USING ERRCODE='42501';
 END IF;
 SELECT * INTO m FROM public.miembro_comercio WHERE comercio_id=v_comercio AND id=p_miembro FOR UPDATE;
 IF NOT FOUND THEN
  RETURN NULL;
 END IF;
 PERFORM 1 FROM public.usuario WHERE id=m.usuario_id FOR UPDATE;
 IF m.rol='propietario' OR EXISTS (
  SELECT 1 FROM public.miembro_comercio o WHERE o.usuario_id=m.usuario_id AND (o.comercio_id<>v_comercio OR o.rol='propietario')) THEN
  RAISE EXCEPTION 'password belongs to a shared identity' USING ERRCODE='42501';
 END IF;
 UPDATE public.usuario SET password_hash=p_hash,debe_cambiar_password=true,actualizado_en=now() WHERE id=m.usuario_id;
 UPDATE public.sesion_usuario SET revocada_en=now(),actualizado_en=now() WHERE usuario_id=m.usuario_id AND revocada_en IS NULL;
 RETURN to_jsonb(m);
END;
$$;
-- +goose StatementEnd

REVOKE ALL ON FUNCTION auth_change_password(bytea,text,text),miembro_restablecer_password(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_change_password(bytea,text,text),miembro_restablecer_password(uuid,text) TO app_resto_app;

-- +goose Down
DROP FUNCTION miembro_restablecer_password(uuid,text),auth_change_password(bytea,text,text);

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION auth_credentials(p_email text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
 SELECT jsonb_build_object('id',id,'nombre',nombre,'email',email,'estado',estado,'password_hash',password_hash)
 FROM public.usuario WHERE email=p_email;
$$;

CREATE OR REPLACE FUNCTION auth_session(p_hash bytea) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
 SELECT jsonb_build_object('sesion_id',s.id,'id',u.id,'nombre',u.nombre,'email',u.email,'estado',u.estado)
 FROM public.sesion_usuario s JOIN public.usuario u ON u.id=s.usuario_id
 WHERE s.token_hash=p_hash AND s.revocada_en IS NULL AND s.vence_en>now() AND u.estado='activo';
$$;
-- +goose StatementEnd

ALTER TABLE usuario DROP COLUMN debe_cambiar_password;
