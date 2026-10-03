-- +goose Up
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

CREATE TABLE comercio (
 id uuid PRIMARY KEY,
 nombre text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 1 AND 120),
 slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 80),
 razon_social text,
 cuit text CHECK (cuit IS NULL OR cuit ~ '^[0-9]{11}$'),
 moneda text NOT NULL DEFAULT 'ARS' CHECK (moneda ~ '^[A-Z]{3}$'),
 estado text NOT NULL DEFAULT 'activo' CHECK (estado IN ('activo','inactivo')),
 creado_en timestamptz NOT NULL DEFAULT now(),
 actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE usuario (
 id uuid PRIMARY KEY,
 nombre text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 1 AND 120),
 email text NOT NULL UNIQUE CHECK (email = lower(btrim(email)) AND length(email) <= 254),
 password_hash text NOT NULL,
 estado text NOT NULL DEFAULT 'activo' CHECK (estado IN ('activo','inactivo')),
 creado_en timestamptz NOT NULL DEFAULT now(),
 actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sucursal (
 id uuid PRIMARY KEY,
 comercio_id uuid NOT NULL REFERENCES comercio(id),
 nombre text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 1 AND 120),
 direccion text CHECK (length(direccion) <= 300),
 zona_horaria text NOT NULL,
 corte_dia_operativo time NOT NULL DEFAULT '00:00',
 activo boolean NOT NULL DEFAULT true,
 creado_en timestamptz NOT NULL DEFAULT now(),
 actualizado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id)
);
CREATE TABLE miembro_comercio (
 id uuid PRIMARY KEY,
 comercio_id uuid NOT NULL REFERENCES comercio(id),
 usuario_id uuid NOT NULL REFERENCES usuario(id),
 rol text NOT NULL CHECK (rol IN ('propietario','encargado','cajero','mozo','cocina')),
 activo boolean NOT NULL DEFAULT true,
 creado_en timestamptz NOT NULL DEFAULT now(),
 actualizado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,usuario_id)
);
CREATE TABLE sesion_usuario (
 id uuid PRIMARY KEY,
 usuario_id uuid NOT NULL REFERENCES usuario(id),
 token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash)=32),
 vence_en timestamptz NOT NULL,
 revocada_en timestamptz,
 creado_en timestamptz NOT NULL DEFAULT now(),
 actualizado_en timestamptz NOT NULL DEFAULT now(),
 CHECK (vence_en > creado_en)
);
CREATE INDEX sesion_usuario_usuario ON sesion_usuario(usuario_id);
CREATE INDEX miembro_usuario ON miembro_comercio(usuario_id,comercio_id);
CREATE TABLE auditoria (
 id uuid PRIMARY KEY,
 comercio_id uuid NOT NULL REFERENCES comercio(id),
 sucursal_id uuid,
 actor_id uuid NOT NULL,
 accion text NOT NULL,
 entidad text NOT NULL,
 entidad_id uuid NOT NULL,
 antes jsonb,
 despues jsonb,
 motivo text,
 fecha timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(comercio_id,actor_id) REFERENCES miembro_comercio(comercio_id,id),
 FOREIGN KEY(comercio_id,sucursal_id) REFERENCES sucursal(comercio_id,id),
 UNIQUE(comercio_id,id)
);
CREATE INDEX auditoria_comercio_fecha ON auditoria(comercio_id,fecha);

-- These narrow functions are owned by the migration administrator. They are
-- the only permitted global credential/session operations for the API role.
-- +goose StatementBegin
CREATE FUNCTION auth_credentials(p_email text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
 SELECT jsonb_build_object('id',id,'nombre',nombre,'email',email,'estado',estado,'password_hash',password_hash)
 FROM public.usuario WHERE email=p_email;
$$;

CREATE FUNCTION auth_session(p_hash bytea) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
 SELECT jsonb_build_object('sesion_id',s.id,'id',u.id,'nombre',u.nombre,'email',u.email,'estado',u.estado)
 FROM public.sesion_usuario s JOIN public.usuario u ON u.id=s.usuario_id
 WHERE s.token_hash=p_hash AND s.revocada_en IS NULL AND s.vence_en>now() AND u.estado='activo';
$$;

CREATE FUNCTION auth_create_session(p_id uuid,p_user uuid,p_hash bytea,p_expiry timestamptz) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
 INSERT INTO public.sesion_usuario(id,usuario_id,token_hash,vence_en)
 SELECT p_id,id,p_hash,p_expiry FROM public.usuario WHERE id=p_user AND estado='activo';
 RETURN FOUND;
END;
$$;

CREATE FUNCTION auth_revoke_session(p_hash bytea) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
 UPDATE public.sesion_usuario SET revocada_en=now(),actualizado_en=now() WHERE token_hash=p_hash AND revocada_en IS NULL;
 RETURN FOUND;
END;
$$;

CREATE FUNCTION acceso_comercio(p_comercio uuid,p_owner boolean DEFAULT false) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
 SELECT EXISTS (
 SELECT 1 FROM public.miembro_comercio m JOIN public.comercio c ON c.id=m.comercio_id JOIN public.usuario u ON u.id=m.usuario_id
 WHERE m.comercio_id=p_comercio AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid
 AND m.activo AND c.estado='activo' AND u.estado='activo' AND (NOT p_owner OR m.rol='propietario'));
$$;

CREATE FUNCTION usuario_visible(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
 SELECT p_user=nullif(current_setting('app.usuario_id',true),'')::uuid OR EXISTS (
 SELECT 1 FROM public.miembro_comercio m WHERE m.usuario_id=p_user
 AND m.comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND public.acceso_comercio(m.comercio_id,true));
$$;

CREATE FUNCTION miembro_usuario(p_id uuid,p_nombre text,p_email text,p_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE u public.usuario; created boolean;
BEGIN
 IF NOT public.acceso_comercio(nullif(current_setting('app.comercio_id',true),'')::uuid,true) THEN
  RAISE EXCEPTION 'access denied' USING ERRCODE='42501';
 END IF;
 -- Serialize same-email creation, including concurrent administrative alta.
 PERFORM pg_advisory_xact_lock(hashtextextended(p_email,0));
 SELECT * INTO u FROM public.usuario WHERE email=p_email;
 IF FOUND THEN
  IF p_nombre IS NOT NULL OR p_hash IS NOT NULL THEN
   RAISE EXCEPTION 'existing credentials cannot be changed' USING ERRCODE='23505';
  END IF;
  created := false;
 ELSE
  IF p_nombre IS NULL OR p_hash IS NULL THEN
   RAISE EXCEPTION 'new user requires name and password' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.usuario(id,nombre,email,password_hash) VALUES(p_id,p_nombre,p_email,p_hash) RETURNING * INTO u;
  created := true;
 END IF;
 RETURN jsonb_build_object('id',u.id,'nombre',u.nombre,'email',u.email,'estado',u.estado,'created',created);
END;
$$;

CREATE FUNCTION proteger_propietario() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
 IF current_user='app_resto_app' AND OLD.rol='propietario' THEN
  RAISE EXCEPTION 'owner membership is immutable' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END;
$$;
-- +goose StatementEnd

CREATE TRIGGER proteger_propietario BEFORE UPDATE ON miembro_comercio FOR EACH ROW EXECUTE FUNCTION proteger_propietario();

ALTER TABLE comercio ENABLE ROW LEVEL SECURITY;
ALTER TABLE comercio FORCE ROW LEVEL SECURITY;
ALTER TABLE sucursal ENABLE ROW LEVEL SECURITY;
ALTER TABLE sucursal FORCE ROW LEVEL SECURITY;
ALTER TABLE miembro_comercio ENABLE ROW LEVEL SECURITY;
ALTER TABLE miembro_comercio FORCE ROW LEVEL SECURITY;
ALTER TABLE usuario ENABLE ROW LEVEL SECURITY;
ALTER TABLE usuario FORCE ROW LEVEL SECURITY;
ALTER TABLE sesion_usuario ENABLE ROW LEVEL SECURITY;
ALTER TABLE sesion_usuario FORCE ROW LEVEL SECURITY;
ALTER TABLE auditoria ENABLE ROW LEVEL SECURITY;
ALTER TABLE auditoria FORCE ROW LEVEL SECURITY;

CREATE POLICY comercio_read ON comercio FOR SELECT TO app_resto_app USING (acceso_comercio(id) AND (nullif(current_setting('app.comercio_id',true),'') IS NULL OR id=nullif(current_setting('app.comercio_id',true),'')::uuid));
CREATE POLICY comercio_update ON comercio FOR UPDATE TO app_resto_app
 USING (id=nullif(current_setting('app.comercio_id',true),'')::uuid AND acceso_comercio(id,true))
 WITH CHECK (id=nullif(current_setting('app.comercio_id',true),'')::uuid AND acceso_comercio(id,true));
CREATE POLICY sucursal_read ON sucursal FOR SELECT TO app_resto_app
 USING (comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND acceso_comercio(comercio_id) AND (activo OR acceso_comercio(comercio_id,true)));
CREATE POLICY sucursal_write ON sucursal FOR ALL TO app_resto_app
 USING (comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND acceso_comercio(comercio_id,true))
 WITH CHECK (comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND acceso_comercio(comercio_id,true));
CREATE POLICY miembro_read ON miembro_comercio FOR SELECT TO app_resto_app
 USING (comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND acceso_comercio(comercio_id) AND (usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid OR acceso_comercio(comercio_id,true)));
CREATE POLICY miembro_insert ON miembro_comercio FOR INSERT TO app_resto_app
 WITH CHECK (comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND acceso_comercio(comercio_id,true) AND rol<>'propietario');
CREATE POLICY miembro_update ON miembro_comercio FOR UPDATE TO app_resto_app
 USING (comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND acceso_comercio(comercio_id,true))
 WITH CHECK (comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND acceso_comercio(comercio_id,true) AND rol<>'propietario');
CREATE POLICY usuario_read ON usuario FOR SELECT TO app_resto_app USING (usuario_visible(id));
CREATE POLICY auditoria_read ON auditoria FOR SELECT TO app_resto_app
 USING (comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND acceso_comercio(comercio_id,true));
CREATE POLICY auditoria_insert ON auditoria FOR INSERT TO app_resto_app
 WITH CHECK (comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND acceso_comercio(comercio_id,true)
 AND EXISTS (SELECT 1 FROM miembro_comercio m WHERE m.comercio_id=auditoria.comercio_id AND m.id=actor_id AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid));

GRANT USAGE ON SCHEMA public TO app_resto_app;
GRANT SELECT ON comercio,sucursal,miembro_comercio,auditoria TO app_resto_app;
GRANT SELECT(id,nombre,email,estado) ON usuario TO app_resto_app;
GRANT UPDATE(nombre,razon_social,cuit,actualizado_en) ON comercio TO app_resto_app;
GRANT INSERT ON sucursal,miembro_comercio,auditoria TO app_resto_app;
GRANT UPDATE(nombre,direccion,zona_horaria,corte_dia_operativo,activo,actualizado_en) ON sucursal TO app_resto_app;
GRANT UPDATE(rol,activo,actualizado_en) ON miembro_comercio TO app_resto_app;
REVOKE ALL ON FUNCTION auth_credentials(text),auth_session(bytea),auth_create_session(uuid,uuid,bytea,timestamptz),auth_revoke_session(bytea),acceso_comercio(uuid,boolean),usuario_visible(uuid),miembro_usuario(uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_credentials(text),auth_session(bytea),auth_create_session(uuid,uuid,bytea,timestamptz),auth_revoke_session(bytea),acceso_comercio(uuid,boolean),usuario_visible(uuid),miembro_usuario(uuid,text,text,text) TO app_resto_app;

-- +goose Down
DROP TABLE auditoria,sesion_usuario,sucursal,miembro_comercio,usuario,comercio CASCADE;
DROP FUNCTION IF EXISTS miembro_usuario(uuid,text,text,text),usuario_visible(uuid),acceso_comercio(uuid,boolean),auth_revoke_session(bytea),auth_create_session(uuid,uuid,bytea,timestamptz),auth_session(bytea),auth_credentials(text);
DROP FUNCTION IF EXISTS proteger_propietario();
