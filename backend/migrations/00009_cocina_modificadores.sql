-- +goose Up
ALTER TABLE salon ADD COLUMN descripcion text CHECK(descripcion IS NULL OR length(btrim(descripcion))<=500);
ALTER TABLE mesa ADD COLUMN ancho integer NOT NULL DEFAULT 1 CHECK(ancho BETWEEN 1 AND 8),
 ADD COLUMN alto integer NOT NULL DEFAULT 1 CHECK(alto BETWEEN 1 AND 8),
 ADD CONSTRAINT mesa_dimensiones_grilla CHECK(x+ancho<=64 AND y+alto<=64);

CREATE TABLE sector_cocina (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL,
 nombre text NOT NULL CHECK(length(btrim(nombre)) BETWEEN 1 AND 80), activo boolean NOT NULL DEFAULT true,
 version bigint NOT NULL DEFAULT 1 CHECK(version>0), creado_en timestamptz NOT NULL DEFAULT now(), actualizado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,sucursal_id,id), UNIQUE(comercio_id,sucursal_id,nombre),
 FOREIGN KEY(comercio_id,sucursal_id) REFERENCES sucursal(comercio_id,id)
);
CREATE TABLE producto_sector_cocina (
 comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL, producto_id uuid NOT NULL, sector_id uuid,
 version bigint NOT NULL DEFAULT 1 CHECK(version>0),
 actualizado_en timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(comercio_id,sucursal_id,producto_id),
 FOREIGN KEY(comercio_id,sucursal_id) REFERENCES sucursal(comercio_id,id),
 FOREIGN KEY(comercio_id,producto_id) REFERENCES producto(comercio_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,sector_id) REFERENCES sector_cocina(comercio_id,sucursal_id,id)
);
ALTER TABLE item_pedido ADD COLUMN sector_id uuid, ADD COLUMN sector_nombre_snapshot text;
ALTER TABLE item_pedido ADD CONSTRAINT item_pedido_sector_fk FOREIGN KEY(comercio_id,sucursal_id,sector_id) REFERENCES sector_cocina(comercio_id,sucursal_id,id);
CREATE INDEX item_pedido_sector_cocina ON item_pedido(comercio_id,sucursal_id,sector_id,estado_cocina,creado_en) WHERE sector_id IS NOT NULL;

CREATE TABLE grupo_modificador (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, producto_id uuid NOT NULL,
 nombre text NOT NULL CHECK(length(btrim(nombre)) BETWEEN 1 AND 120), orden integer NOT NULL DEFAULT 0 CHECK(orden>=0),
 min_selecciones integer NOT NULL DEFAULT 0 CHECK(min_selecciones BETWEEN 0 AND 100),
 max_selecciones integer NOT NULL CHECK(max_selecciones BETWEEN 1 AND 100), activo boolean NOT NULL DEFAULT true,
 version bigint NOT NULL DEFAULT 1 CHECK(version>0), creado_en timestamptz NOT NULL DEFAULT now(), actualizado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,producto_id,id),
 FOREIGN KEY(comercio_id,producto_id) REFERENCES producto(comercio_id,id),
 CHECK(min_selecciones<=max_selecciones)
);
CREATE TABLE opcion_modificador (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, producto_id uuid NOT NULL, grupo_id uuid NOT NULL,
 nombre text NOT NULL CHECK(length(btrim(nombre)) BETWEEN 1 AND 120), orden integer NOT NULL DEFAULT 0 CHECK(orden>=0), activo boolean NOT NULL DEFAULT true,
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,producto_id,id), UNIQUE(comercio_id,producto_id,grupo_id,id),
 FOREIGN KEY(comercio_id,producto_id,grupo_id) REFERENCES grupo_modificador(comercio_id,producto_id,id)
);
CREATE TABLE precio_opcion_modificador_sucursal (
 comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL, producto_id uuid NOT NULL, opcion_id uuid NOT NULL,
 adicional numeric(19,4) NOT NULL CHECK(adicional>=0), disponible boolean NOT NULL DEFAULT true,
 actualizado_en timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(comercio_id,sucursal_id,opcion_id),
 FOREIGN KEY(comercio_id,sucursal_id) REFERENCES sucursal(comercio_id,id),
 FOREIGN KEY(comercio_id,producto_id,opcion_id) REFERENCES opcion_modificador(comercio_id,producto_id,id)
);
CREATE TABLE item_modificador_snapshot (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL, item_pedido_id uuid NOT NULL,
 opcion_id uuid, grupo_nombre_snapshot text NOT NULL, nombre_snapshot text NOT NULL,
 cantidad integer NOT NULL DEFAULT 1 CHECK(cantidad BETWEEN 1 AND 100), adicional numeric(19,4) NOT NULL CHECK(adicional>=0),
 UNIQUE(comercio_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,item_pedido_id) REFERENCES item_pedido(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,opcion_id) REFERENCES opcion_modificador(comercio_id,id)
);
CREATE INDEX item_modificador_snapshot_item ON item_modificador_snapshot(comercio_id,sucursal_id,item_pedido_id);

-- +goose StatementBegin
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['sector_cocina','producto_sector_cocina','grupo_modificador','opcion_modificador','precio_opcion_modificador_sucursal','item_modificador_snapshot'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY %I_read ON %I FOR SELECT TO app_resto_app USING(comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND acceso_comercio(comercio_id))',t,t);
  EXECUTE format('CREATE POLICY %I_write ON %I FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND s02_policy_write(comercio_id,false)) WITH CHECK(comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND s02_policy_write(comercio_id,false))',t,t);
 END LOOP;
END $$;
-- +goose StatementEnd
GRANT SELECT,INSERT,UPDATE,DELETE ON sector_cocina,producto_sector_cocina,grupo_modificador,opcion_modificador,precio_opcion_modificador_sucursal,item_modificador_snapshot TO app_resto_app;
GRANT UPDATE(sector_id,sector_nombre_snapshot) ON item_pedido TO app_resto_app;
GRANT UPDATE(descripcion) ON salon TO app_resto_app;
GRANT UPDATE(ancho,alto) ON mesa TO app_resto_app;
CREATE POLICY auditoria_s09_insert ON auditoria FOR INSERT TO app_resto_app WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND entidad IN ('salon','mesa','sector_cocina','producto_sector_cocina','grupo_modificador','opcion_modificador','item_pedido') AND EXISTS(SELECT 1 FROM miembro_comercio m WHERE m.comercio_id=auditoria.comercio_id AND m.id=actor_id AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo));
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION registrar_evento_auditoria() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.entidad IN ('comercio','sucursal','miembro_comercio','categoria_producto','producto','variante_producto','oferta_sucursal','mesa','pedido','item_pedido','salon','ronda_pedido','comanda','cuenta_venta','pago','caja','sesion_caja','asignacion_item_cuenta','traslado_consumo','propina_pago','sector_cocina','producto_sector_cocina','grupo_modificador','opcion_modificador') THEN
  INSERT INTO public.evento_salida(id,comercio_id,sucursal_id,auditoria_id,tipo,entidad,entidad_id) VALUES(NEW.id,NEW.comercio_id,NEW.sucursal_id,NEW.id,NEW.accion,NEW.entidad,NEW.entidad_id);
 END IF; RETURN NEW;
END; $$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM sector_cocina) OR EXISTS(SELECT 1 FROM item_modificador_snapshot) OR EXISTS(SELECT 1 FROM grupo_modificador) THEN
  RAISE EXCEPTION 'kitchen sector or modifier history exists; migration 00009 cannot be rolled back without an explicit archive';
 END IF;
END $$;
-- +goose StatementEnd
DROP POLICY auditoria_s09_insert ON auditoria;
DROP INDEX item_pedido_sector_cocina;
ALTER TABLE item_pedido DROP CONSTRAINT item_pedido_sector_fk,DROP COLUMN sector_id,DROP COLUMN sector_nombre_snapshot;
DROP TABLE item_modificador_snapshot,precio_opcion_modificador_sucursal,opcion_modificador,grupo_modificador,producto_sector_cocina,sector_cocina;
ALTER TABLE mesa DROP CONSTRAINT mesa_dimensiones_grilla,DROP COLUMN ancho,DROP COLUMN alto;
ALTER TABLE salon DROP COLUMN descripcion;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION registrar_evento_auditoria() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.entidad IN ('comercio','sucursal','miembro_comercio','categoria_producto','producto','variante_producto','oferta_sucursal','mesa','pedido','item_pedido','salon','ronda_pedido','comanda','cuenta_venta','pago','caja','sesion_caja','asignacion_item_cuenta','traslado_consumo','propina_pago') THEN
  INSERT INTO public.evento_salida(id,comercio_id,sucursal_id,auditoria_id,tipo,entidad,entidad_id) VALUES(NEW.id,NEW.comercio_id,NEW.sucursal_id,NEW.id,NEW.accion,NEW.entidad,NEW.entidad_id);
 END IF; RETURN NEW;
END; $$;
-- +goose StatementEnd
