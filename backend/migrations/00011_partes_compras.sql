-- +goose Up
CREATE TABLE cliente (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL REFERENCES comercio(id), nombre text NOT NULL CHECK(length(btrim(nombre)) BETWEEN 1 AND 120),
 telefono text CHECK(telefono IS NULL OR length(telefono)<=40), email text CHECK(email IS NULL OR length(email)<=254),
 notas text CHECK(notas IS NULL OR length(notas)<=1000), activo boolean NOT NULL DEFAULT true,
 creado_en timestamptz NOT NULL DEFAULT now(), actualizado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id)
);
CREATE INDEX cliente_busqueda ON cliente(comercio_id,lower(nombre),id);
CREATE TABLE proveedor (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL REFERENCES comercio(id), nombre text NOT NULL CHECK(length(btrim(nombre)) BETWEEN 1 AND 120),
 telefono text CHECK(telefono IS NULL OR length(telefono)<=40), email text CHECK(email IS NULL OR length(email)<=254),
 identificacion_fiscal text CHECK(identificacion_fiscal IS NULL OR length(identificacion_fiscal)<=32), notas text CHECK(notas IS NULL OR length(notas)<=1000), activo boolean NOT NULL DEFAULT true,
 creado_en timestamptz NOT NULL DEFAULT now(), actualizado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id)
);
CREATE INDEX proveedor_busqueda ON proveedor(comercio_id,lower(nombre),id);
ALTER TABLE pedido ADD COLUMN cliente_id uuid,
 ADD COLUMN cliente_nombre_snapshot text CHECK(cliente_nombre_snapshot IS NULL OR length(cliente_nombre_snapshot)<=120),
 ADD COLUMN cliente_telefono_snapshot text CHECK(cliente_telefono_snapshot IS NULL OR length(cliente_telefono_snapshot)<=40),
 ADD CONSTRAINT pedido_cliente_fk FOREIGN KEY(comercio_id,cliente_id) REFERENCES cliente(comercio_id,id);

CREATE TABLE compra (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL REFERENCES comercio(id), sucursal_id uuid NOT NULL, proveedor_id uuid NOT NULL,
 numero_documento text CHECK(numero_documento IS NULL OR length(numero_documento)<=120),
 proveedor_nombre_snapshot text NOT NULL CHECK(length(btrim(proveedor_nombre_snapshot)) BETWEEN 1 AND 120),
 estado text NOT NULL DEFAULT 'recibido' CHECK(estado='recibido'),
 recibido_por_id uuid NOT NULL, recibido_en timestamptz NOT NULL DEFAULT now(), dia_operativo date NOT NULL DEFAULT CURRENT_DATE,
 total numeric(19,4) NOT NULL CHECK(total>=0), observaciones text CHECK(observaciones IS NULL OR length(observaciones)<=1000),
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,sucursal_id) REFERENCES sucursal(comercio_id,id),
 FOREIGN KEY(comercio_id,proveedor_id) REFERENCES proveedor(comercio_id,id),
 FOREIGN KEY(comercio_id,recibido_por_id) REFERENCES miembro_comercio(comercio_id,id)
);
CREATE INDEX compra_historial ON compra(comercio_id,sucursal_id,recibido_en DESC,id DESC);
CREATE TABLE compra_linea (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL, compra_id uuid NOT NULL,
 item_stock_id uuid NOT NULL, nombre_snapshot text NOT NULL CHECK(length(btrim(nombre_snapshot)) BETWEEN 1 AND 120),
 unidad_snapshot text NOT NULL CHECK(length(btrim(unidad_snapshot)) BETWEEN 1 AND 30),
 cantidad numeric(20,6) NOT NULL CHECK(cantidad>0), costo_unitario numeric(19,4) NOT NULL CHECK(costo_unitario>=0),
 importe numeric(19,4) NOT NULL CHECK(importe=round(cantidad*costo_unitario,4)),
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,compra_id,item_stock_id),
 FOREIGN KEY(comercio_id,sucursal_id,compra_id) REFERENCES compra(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,item_stock_id) REFERENCES item_stock(comercio_id,sucursal_id,id)
);

GRANT UPDATE(cliente_id,cliente_nombre_snapshot,cliente_telefono_snapshot) ON pedido TO app_resto_app;

-- +goose StatementBegin
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['cliente','proveedor','compra','compra_linea'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY %I_read ON %I FOR SELECT TO app_resto_app USING(comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND acceso_comercio(comercio_id))',t,t);
 EXECUTE format('CREATE POLICY %I_admin_write ON %I FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND administra_catalogo(comercio_id)) WITH CHECK(comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND administra_catalogo(comercio_id))',t,t);
 END LOOP; END $$;
-- +goose StatementEnd
GRANT SELECT,INSERT ON cliente,proveedor TO app_resto_app;
GRANT UPDATE(nombre,telefono,email,notas,activo,actualizado_en) ON cliente TO app_resto_app;
GRANT UPDATE(nombre,telefono,email,identificacion_fiscal,notas,activo,actualizado_en) ON proveedor TO app_resto_app;
GRANT SELECT,INSERT ON compra,compra_linea TO app_resto_app;
CREATE POLICY cliente_operativo_write ON cliente FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND s02_policy_write(comercio_id)) WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND s02_policy_write(comercio_id));
CREATE POLICY auditoria_partes_insert ON auditoria FOR INSERT TO app_resto_app WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND entidad IN ('cliente','proveedor','compra') AND EXISTS(SELECT 1 FROM miembro_comercio m WHERE m.comercio_id=auditoria.comercio_id AND m.id=actor_id AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo AND m.rol IN ('propietario','encargado','cajero','mozo')));

-- Stock is appended as part of receiving the purchase; no cash or payable entry is created.
-- +goose StatementBegin
CREATE FUNCTION registrar_linea_compra_stock() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid; compra_row public.compra;
BEGIN
 SELECT * INTO compra_row FROM public.compra WHERE comercio_id=NEW.comercio_id AND sucursal_id=NEW.sucursal_id AND id=NEW.compra_id;
 IF NOT FOUND OR compra_row.estado<>'recibido' THEN RAISE EXCEPTION 'purchase is not received' USING ERRCODE='23514'; END IF;
 actor:=compra_row.recibido_por_id;
 INSERT INTO public.movimiento_stock(id,comercio_id,sucursal_id,item_stock_id,tipo,cantidad,motivo,origen_id,registrado_por_id,costo_unitario,dia_operativo)
 VALUES(gen_random_uuid(),NEW.comercio_id,NEW.sucursal_id,NEW.item_stock_id,'compra',NEW.cantidad,'Recepción de compra '||NEW.compra_id,NEW.id,actor,NEW.costo_unitario,compra_row.dia_operativo);
 RETURN NEW;
END;
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION registrar_linea_compra_stock() FROM PUBLIC;
CREATE TRIGGER compra_linea_stock AFTER INSERT ON compra_linea FOR EACH ROW EXECUTE FUNCTION registrar_linea_compra_stock();

-- Extend the existing audit outbox allowlist without changing its behavior for prior modules.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION registrar_evento_auditoria() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.entidad IN ('comercio','sucursal','miembro_comercio','categoria_producto','producto','variante_producto','oferta_sucursal','mesa','pedido','item_pedido','salon','ronda_pedido','comanda','cuenta_venta','pago','caja','sesion_caja','insumo','item_stock','movimiento_stock','receta_version','compra','cliente','proveedor') THEN
  INSERT INTO public.evento_salida(id,comercio_id,sucursal_id,auditoria_id,tipo,entidad,entidad_id) VALUES(NEW.id,NEW.comercio_id,NEW.sucursal_id,NEW.id,NEW.accion,NEW.entidad,NEW.entidad_id);
 END IF; RETURN NEW;
END;
$$;
-- +goose StatementEnd

-- +goose Down
DROP TRIGGER compra_linea_stock ON compra_linea; DROP FUNCTION registrar_linea_compra_stock();
DROP POLICY auditoria_partes_insert ON auditoria;
DROP POLICY IF EXISTS cliente_operativo_write ON cliente;
DROP POLICY IF EXISTS pedido_cliente_read ON pedido;
DROP POLICY IF EXISTS pedido_cliente_write ON pedido;
DROP TABLE compra_linea,compra;
ALTER TABLE pedido DROP CONSTRAINT pedido_cliente_fk,DROP COLUMN cliente_telefono_snapshot,DROP COLUMN cliente_nombre_snapshot,DROP COLUMN cliente_id;
DROP TABLE proveedor,cliente;
