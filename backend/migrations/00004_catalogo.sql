-- +goose Up
CREATE TABLE categoria_producto (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL REFERENCES comercio(id),
 nombre text NOT NULL CHECK(length(btrim(nombre)) BETWEEN 1 AND 120),
 orden integer NOT NULL DEFAULT 0 CHECK(orden >= 0), activo boolean NOT NULL DEFAULT true,
 creado_en timestamptz NOT NULL DEFAULT now(), actualizado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id)
);
CREATE TABLE producto (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL REFERENCES comercio(id), categoria_id uuid NOT NULL,
 nombre text NOT NULL CHECK(length(btrim(nombre)) BETWEEN 1 AND 120),
 descripcion text CHECK(length(descripcion)<=1000), tipo text NOT NULL CHECK(tipo IN ('elaborado','reventa')),
 imagen_ref text, activo boolean NOT NULL DEFAULT true,
 creado_en timestamptz NOT NULL DEFAULT now(), actualizado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id), FOREIGN KEY(comercio_id,categoria_id) REFERENCES categoria_producto(comercio_id,id)
);
CREATE TABLE variante_producto (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL REFERENCES comercio(id), producto_id uuid NOT NULL,
 nombre text NOT NULL CHECK(length(btrim(nombre)) BETWEEN 1 AND 120), sku text CHECK(length(sku)<=80),
 unidad text NOT NULL CHECK(length(btrim(unidad)) BETWEEN 1 AND 30),
 controla_stock boolean NOT NULL DEFAULT false CHECK(NOT controla_stock), activo boolean NOT NULL DEFAULT true,
 creado_en timestamptz NOT NULL DEFAULT now(), actualizado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id), FOREIGN KEY(comercio_id,producto_id) REFERENCES producto(comercio_id,id)
);
CREATE TABLE oferta_sucursal (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL REFERENCES comercio(id), sucursal_id uuid NOT NULL, variante_id uuid NOT NULL,
 precio numeric(19,4) NOT NULL CHECK(precio>0), disponible boolean NOT NULL DEFAULT true,
 creado_en timestamptz NOT NULL DEFAULT now(), actualizado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,sucursal_id,variante_id),
 FOREIGN KEY(comercio_id,sucursal_id) REFERENCES sucursal(comercio_id,id),
 FOREIGN KEY(comercio_id,variante_id) REFERENCES variante_producto(comercio_id,id)
);
CREATE INDEX producto_categoria ON producto(comercio_id,categoria_id);
CREATE INDEX variante_producto_producto ON variante_producto(comercio_id,producto_id);

-- +goose StatementBegin
CREATE FUNCTION administra_catalogo(p_comercio uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT public.acceso_comercio(p_comercio) AND EXISTS (
 SELECT 1 FROM public.miembro_comercio m WHERE m.comercio_id=p_comercio
 AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid
 AND m.activo AND m.rol IN ('propietario','encargado'));
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION administra_catalogo(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION administra_catalogo(uuid) TO app_resto_app;

-- Commerce advisory locks in the service serialize catalog changes. Deferred checks
-- allow creation of product + first variant in the same transaction.
-- +goose StatementBegin
CREATE FUNCTION comprobar_variantes_catalogo() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE pid uuid;
BEGIN
 IF TG_TABLE_NAME='producto' THEN pid:=NEW.id; ELSE pid:=NEW.producto_id; END IF;
 IF EXISTS(SELECT 1 FROM public.producto WHERE id=pid AND activo)
 AND NOT EXISTS(SELECT 1 FROM public.variante_producto WHERE producto_id=pid AND activo) THEN
 RAISE EXCEPTION 'Un producto activo necesita una variante activa' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END;
$$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER producto_variantes AFTER INSERT OR UPDATE ON producto
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION comprobar_variantes_catalogo();
CREATE CONSTRAINT TRIGGER variante_activa AFTER INSERT OR UPDATE ON variante_producto
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION comprobar_variantes_catalogo();

-- +goose StatementBegin
DO $$
DECLARE tabla text;
BEGIN
 FOREACH tabla IN ARRAY ARRAY['categoria_producto','producto','variante_producto','oferta_sucursal'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tabla);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tabla);
 EXECUTE format('CREATE POLICY catalogo_read ON %I FOR SELECT TO app_resto_app USING (comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND acceso_comercio(comercio_id))',tabla);
 EXECUTE format('CREATE POLICY catalogo_insert ON %I FOR INSERT TO app_resto_app WITH CHECK (comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND administra_catalogo(comercio_id))',tabla);
 EXECUTE format('CREATE POLICY catalogo_update ON %I FOR UPDATE TO app_resto_app USING (comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND administra_catalogo(comercio_id)) WITH CHECK (comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND administra_catalogo(comercio_id))',tabla);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO app_resto_app',tabla);
 END LOOP;
END;
$$;
-- +goose StatementEnd
GRANT UPDATE(nombre,orden,activo,actualizado_en) ON categoria_producto TO app_resto_app;
GRANT UPDATE(categoria_id,nombre,descripcion,tipo,activo,actualizado_en) ON producto TO app_resto_app;
GRANT UPDATE(nombre,sku,unidad,activo,actualizado_en) ON variante_producto TO app_resto_app;
GRANT UPDATE(precio,disponible,actualizado_en) ON oferta_sucursal TO app_resto_app;
-- Additional policy only authorizes catalog audit entries, preserving organization permissions.
CREATE POLICY auditoria_catalogo_insert ON auditoria FOR INSERT TO app_resto_app
 WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid
 AND administra_catalogo(comercio_id) AND entidad IN ('categoria_producto','producto','variante_producto','oferta_sucursal')
 AND EXISTS(SELECT 1 FROM miembro_comercio m WHERE m.comercio_id=auditoria.comercio_id AND m.id=actor_id
 AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid));

-- +goose Down
DROP POLICY IF EXISTS auditoria_catalogo_insert ON auditoria;
DROP TABLE oferta_sucursal,variante_producto,producto,categoria_producto;
DROP FUNCTION comprobar_variantes_catalogo(),administra_catalogo(uuid);
