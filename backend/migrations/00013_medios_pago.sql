-- +goose Up
-- DELETE is used for audited soft-deactivation; reserve/replay it in the same transaction.
ALTER TABLE clave_idempotencia DROP CONSTRAINT clave_idempotencia_metodo_check;
ALTER TABLE clave_idempotencia ADD CONSTRAINT clave_idempotencia_metodo_check CHECK(metodo IN ('POST','PATCH','PUT','DELETE'));

CREATE TABLE medio_pago (
 id uuid PRIMARY KEY,
 comercio_id uuid NOT NULL REFERENCES comercio(id) ON DELETE CASCADE,
 codigo text NOT NULL CHECK(length(codigo) BETWEEN 1 AND 80),
 nombre text NOT NULL CHECK(length(btrim(nombre)) BETWEEN 1 AND 80),
 clase text NOT NULL CHECK(clase IN ('efectivo','otro')),
 integrado boolean NOT NULL DEFAULT false,
 activo boolean NOT NULL DEFAULT true,
 version bigint NOT NULL DEFAULT 1 CHECK(version>0),
 creado_en timestamptz NOT NULL DEFAULT now(),
 actualizado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,codigo),
 CHECK((integrado AND codigo IN ('efectivo','debito','credito','transferencia','billetera')) OR (NOT integrado AND codigo LIKE 'custom:%')),
 CHECK((codigo='efectivo' AND clase='efectivo') OR (codigo<>'efectivo' AND (NOT integrado OR clase='otro')))
);
CREATE UNIQUE INDEX medio_pago_nombre_normalizado ON medio_pago(comercio_id,lower(btrim(nombre)));

-- Keep the five historical keys available for old clients and new commerces.
-- +goose StatementBegin
CREATE FUNCTION crear_medios_pago_integrados() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 INSERT INTO public.medio_pago(id,comercio_id,codigo,nombre,clase,integrado)
 SELECT gen_random_uuid(),NEW.id,v.codigo,v.nombre,v.clase,true
 FROM (VALUES('efectivo','Efectivo','efectivo'),('debito','Débito','otro'),('credito','Crédito','otro'),('transferencia','Transferencia','otro'),('billetera','Billetera','otro')) v(codigo,nombre,clase)
 ON CONFLICT(comercio_id,codigo) DO NOTHING;
 RETURN NEW;
END; $$;
CREATE TRIGGER comercio_medios_pago_integrados AFTER INSERT ON comercio FOR EACH ROW EXECUTE FUNCTION crear_medios_pago_integrados();
-- +goose StatementEnd
REVOKE ALL ON FUNCTION crear_medios_pago_integrados() FROM PUBLIC;
INSERT INTO medio_pago(id,comercio_id,codigo,nombre,clase,integrado)
SELECT gen_random_uuid(),c.id,v.codigo,v.nombre,v.clase,true
FROM comercio c CROSS JOIN (VALUES('efectivo','Efectivo','efectivo'),('debito','Débito','otro'),('credito','Crédito','otro'),('transferencia','Transferencia','otro'),('billetera','Billetera','otro')) v(codigo,nombre,clase)
ON CONFLICT(comercio_id,codigo) DO NOTHING;

ALTER TABLE pago ADD COLUMN medio_pago_id uuid,
 ADD COLUMN medio_nombre_snapshot text,
 ADD COLUMN medio_clase_snapshot text;
ALTER TABLE movimiento_dinero ADD COLUMN medio_pago_id uuid,
 ADD COLUMN medio_nombre_snapshot text,
 ADD COLUMN medio_clase_snapshot text;
UPDATE pago p SET medio_pago_id=m.id,medio_nombre_snapshot=m.nombre,medio_clase_snapshot=m.clase FROM medio_pago m WHERE m.comercio_id=p.comercio_id AND m.codigo=p.medio;
UPDATE movimiento_dinero d SET medio_pago_id=p.medio_pago_id,medio_nombre_snapshot=p.medio_nombre_snapshot,medio_clase_snapshot=p.medio_clase_snapshot FROM pago p WHERE p.comercio_id=d.comercio_id AND p.sucursal_id=d.sucursal_id AND p.id=d.pago_id;
UPDATE movimiento_dinero d SET medio_pago_id=m.id,medio_nombre_snapshot=m.nombre,medio_clase_snapshot=m.clase FROM medio_pago m WHERE d.medio_pago_id IS NULL AND m.comercio_id=d.comercio_id AND m.codigo=d.medio;
ALTER TABLE pago ALTER COLUMN medio_pago_id SET NOT NULL, ALTER COLUMN medio_nombre_snapshot SET NOT NULL, ALTER COLUMN medio_clase_snapshot SET NOT NULL,
 ADD CONSTRAINT pago_medio_pago_fk FOREIGN KEY(comercio_id,medio_pago_id) REFERENCES medio_pago(comercio_id,id),
 ADD CONSTRAINT pago_medio_snapshot_check CHECK(medio_clase_snapshot IN ('efectivo','otro'));
ALTER TABLE movimiento_dinero ALTER COLUMN medio_pago_id SET NOT NULL, ALTER COLUMN medio_nombre_snapshot SET NOT NULL, ALTER COLUMN medio_clase_snapshot SET NOT NULL,
 ADD CONSTRAINT movimiento_medio_pago_fk FOREIGN KEY(comercio_id,medio_pago_id) REFERENCES medio_pago(comercio_id,id),
 ADD CONSTRAINT movimiento_medio_snapshot_check CHECK(medio_clase_snapshot IN ('efectivo','otro'));
ALTER TABLE pago DROP CONSTRAINT pago_efectivo_propina_check;
ALTER TABLE pago DROP CONSTRAINT pago_medio_check;
ALTER TABLE pago ADD CONSTRAINT pago_medio_check CHECK(length(medio) BETWEEN 1 AND 80);
ALTER TABLE pago ADD CONSTRAINT pago_efectivo_propina_check CHECK((medio_clase_snapshot='efectivo' AND efectivo_recibido IS NOT NULL AND vuelto IS NOT NULL AND efectivo_recibido>=importe AND vuelto<=efectivo_recibido-importe) OR (medio_clase_snapshot='otro' AND efectivo_recibido IS NULL AND vuelto IS NULL));

-- Payment snapshots and the ledger copy are immutable for historical reporting.
-- +goose StatementBegin
CREATE FUNCTION proteger_snapshot_medio_pago() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.medio_pago_id IS DISTINCT FROM OLD.medio_pago_id OR NEW.medio_nombre_snapshot IS DISTINCT FROM OLD.medio_nombre_snapshot OR NEW.medio_clase_snapshot IS DISTINCT FROM OLD.medio_clase_snapshot THEN
  RAISE EXCEPTION 'payment medium snapshot is immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER pago_medio_snapshot_immutable BEFORE UPDATE ON pago FOR EACH ROW EXECUTE FUNCTION proteger_snapshot_medio_pago();
CREATE TRIGGER movimiento_medio_snapshot_immutable BEFORE UPDATE ON movimiento_dinero FOR EACH ROW EXECUTE FUNCTION proteger_snapshot_medio_pago();
CREATE FUNCTION proteger_clase_medio_pago() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.clase<>OLD.clase OR NEW.codigo<>OLD.codigo OR NEW.integrado<>OLD.integrado THEN
  RAISE EXCEPTION 'payment medium class and code are immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER medio_pago_class_immutable BEFORE UPDATE ON medio_pago FOR EACH ROW EXECUTE FUNCTION proteger_clase_medio_pago();
-- +goose StatementEnd

ALTER TABLE medio_pago ENABLE ROW LEVEL SECURITY; ALTER TABLE medio_pago FORCE ROW LEVEL SECURITY;
CREATE POLICY medio_pago_read ON medio_pago FOR SELECT TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND acceso_comercio(comercio_id));
CREATE POLICY medio_pago_write ON medio_pago FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND administra_catalogo(comercio_id)) WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND administra_catalogo(comercio_id) AND NOT integrado AND codigo LIKE 'custom:%');
GRANT SELECT,INSERT,UPDATE ON medio_pago TO app_resto_app;
REVOKE DELETE ON medio_pago FROM app_resto_app;
CREATE POLICY auditoria_s13_medio_pago ON auditoria FOR INSERT TO app_resto_app WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND entidad='medio_pago' AND EXISTS(SELECT 1 FROM miembro_comercio m WHERE m.comercio_id=auditoria.comercio_id AND m.id=actor_id AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo AND m.rol IN ('propietario','encargado')));
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION registrar_evento_auditoria() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.entidad IN ('comercio','sucursal','miembro_comercio','categoria_producto','producto','variante_producto','oferta_sucursal','mesa','pedido','item_pedido','salon','ronda_pedido','comanda','cuenta_venta','pago','caja','sesion_caja','asignacion_item_cuenta','traslado_consumo','propina_pago','sector_cocina','grupo_modificador','opcion_modificador','producto_combo','favorito_producto','medio_pago') THEN
  INSERT INTO public.evento_salida(id,comercio_id,sucursal_id,auditoria_id,tipo,entidad,entidad_id) VALUES(NEW.id,NEW.comercio_id,NEW.sucursal_id,NEW.id,NEW.accion,NEW.entidad,NEW.entidad_id);
 END IF; RETURN NEW;
END; $$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM medio_pago WHERE NOT integrado) THEN
  RAISE EXCEPTION 'custom payment media exist; migration 00013 cannot be rolled back without preserving their history';
 END IF;
 IF EXISTS(SELECT 1 FROM clave_idempotencia WHERE metodo='DELETE') THEN
  RAISE EXCEPTION 'DELETE idempotency history exists; migration 00013 cannot be rolled back without preserving it';
 END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE clave_idempotencia DROP CONSTRAINT clave_idempotencia_metodo_check;
ALTER TABLE clave_idempotencia ADD CONSTRAINT clave_idempotencia_metodo_check CHECK(metodo IN ('POST','PATCH','PUT'));
DROP POLICY auditoria_s13_medio_pago ON auditoria;
DROP POLICY medio_pago_write ON medio_pago;
DROP POLICY medio_pago_read ON medio_pago;
DROP TRIGGER pago_medio_snapshot_immutable ON pago;
DROP TRIGGER movimiento_medio_snapshot_immutable ON movimiento_dinero;
DROP TRIGGER medio_pago_class_immutable ON medio_pago;
DROP TRIGGER comercio_medios_pago_integrados ON comercio;
DROP FUNCTION proteger_snapshot_medio_pago(),proteger_clase_medio_pago(),crear_medios_pago_integrados();
ALTER TABLE pago DROP CONSTRAINT pago_medio_pago_fk,DROP CONSTRAINT pago_medio_snapshot_check,DROP CONSTRAINT pago_efectivo_propina_check,DROP CONSTRAINT pago_medio_check,DROP COLUMN medio_pago_id,DROP COLUMN medio_nombre_snapshot,DROP COLUMN medio_clase_snapshot;
ALTER TABLE movimiento_dinero DROP CONSTRAINT movimiento_medio_pago_fk,DROP CONSTRAINT movimiento_medio_snapshot_check,DROP COLUMN medio_pago_id,DROP COLUMN medio_nombre_snapshot,DROP COLUMN medio_clase_snapshot;
ALTER TABLE pago ADD CONSTRAINT pago_medio_check CHECK(medio IN ('efectivo','debito','credito','transferencia','billetera'));
ALTER TABLE pago ADD CONSTRAINT pago_efectivo_propina_check CHECK((medio='efectivo' AND efectivo_recibido IS NOT NULL AND vuelto IS NOT NULL AND efectivo_recibido>=importe AND vuelto<=efectivo_recibido-importe) OR (medio<>'efectivo' AND efectivo_recibido IS NULL AND vuelto IS NULL));
DROP TABLE medio_pago;
-- Restore the previous event allowlist from migration 12.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION registrar_evento_auditoria() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.entidad IN ('comercio','sucursal','miembro_comercio','categoria_producto','producto','variante_producto','oferta_sucursal','mesa','pedido','item_pedido','salon','ronda_pedido','comanda','cuenta_venta','pago','caja','sesion_caja','asignacion_item_cuenta','traslado_consumo','propina_pago','sector_cocina','grupo_modificador','opcion_modificador','producto_combo','favorito_producto') THEN
  INSERT INTO public.evento_salida(id,comercio_id,sucursal_id,auditoria_id,tipo,entidad,entidad_id) VALUES(NEW.id,NEW.comercio_id,NEW.sucursal_id,NEW.id,NEW.accion,NEW.entidad,NEW.entidad_id);
 END IF; RETURN NEW;
END; $$;
-- +goose StatementEnd
