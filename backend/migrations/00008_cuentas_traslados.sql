-- +goose Up
-- Extend the existing order/account model without creating a parallel sale aggregate.
ALTER TABLE item_pedido ADD CONSTRAINT item_pedido_branch_id_unique UNIQUE(comercio_id,sucursal_id,id);
ALTER TABLE cuenta_venta DROP CONSTRAINT cuenta_venta_comercio_id_sucursal_id_pedido_id_key;
ALTER TABLE cuenta_venta DROP CONSTRAINT cuenta_venta_estado_check;
ALTER TABLE cuenta_venta ADD CONSTRAINT cuenta_venta_estado_check CHECK(estado IN ('abierta','confirmada','cerrada','anulada'));
ALTER TABLE cuenta_venta ADD COLUMN numero integer NOT NULL DEFAULT 1 CHECK(numero>0),
 ADD COLUMN etiqueta text CHECK(etiqueta IS NULL OR length(btrim(etiqueta)) BETWEEN 1 AND 80),
 ADD COLUMN comensal_nro integer CHECK(comensal_nro IS NULL OR comensal_nro BETWEEN 1 AND 1000);
ALTER TABLE cuenta_venta ALTER COLUMN confirmada_en DROP NOT NULL,ALTER COLUMN confirmada_en DROP DEFAULT;
ALTER TABLE cuenta_venta ADD CONSTRAINT cuenta_venta_numero_unique UNIQUE(comercio_id,sucursal_id,pedido_id,numero);
CREATE INDEX cuenta_venta_pedido_estado ON cuenta_venta(comercio_id,sucursal_id,pedido_id,estado,numero);

CREATE TABLE asignacion_item_cuenta (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL,
 item_pedido_id uuid NOT NULL, cuenta_id uuid NOT NULL,
 cantidad numeric(20,6) NOT NULL CHECK(cantidad>0), importe numeric(19,2) NOT NULL CHECK(importe>=0),
 version bigint NOT NULL DEFAULT 1 CHECK(version>0), creado_en timestamptz NOT NULL DEFAULT now(), actualizado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,sucursal_id,id), UNIQUE(comercio_id,sucursal_id,item_pedido_id,cuenta_id),
 FOREIGN KEY(comercio_id,sucursal_id,item_pedido_id) REFERENCES item_pedido(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,cuenta_id) REFERENCES cuenta_venta(comercio_id,sucursal_id,id)
);
CREATE INDEX asignacion_item_cuenta_cuenta ON asignacion_item_cuenta(comercio_id,sucursal_id,cuenta_id,item_pedido_id);
CREATE INDEX asignacion_item_cuenta_item ON asignacion_item_cuenta(comercio_id,sucursal_id,item_pedido_id,cuenta_id);

-- Backfill only provable historical associations. Never synthesize orders, accounts, or payments.
INSERT INTO asignacion_item_cuenta(id,comercio_id,sucursal_id,item_pedido_id,cuenta_id,cantidad,importe)
SELECT gen_random_uuid(),i.comercio_id,i.sucursal_id,i.id,c.id,i.cantidad,i.importe
FROM cuenta_venta c JOIN item_pedido i ON i.comercio_id=c.comercio_id AND i.sucursal_id=c.sucursal_id AND i.pedido_id=c.pedido_id
JOIN ronda_pedido r ON r.comercio_id=i.comercio_id AND r.sucursal_id=i.sucursal_id AND r.id=i.ronda_id
WHERE i.estado='activo' AND r.estado<>'borrador';

CREATE TABLE traslado_consumo (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL,
 pedido_origen_id uuid NOT NULL, pedido_destino_id uuid NOT NULL,
 cuenta_origen_id uuid NOT NULL, cuenta_destino_id uuid NOT NULL,
 actor_id uuid NOT NULL, motivo text NOT NULL CHECK(length(btrim(motivo)) BETWEEN 1 AND 500),
 creado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,pedido_origen_id) REFERENCES pedido(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,pedido_destino_id) REFERENCES pedido(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,cuenta_origen_id) REFERENCES cuenta_venta(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,cuenta_destino_id) REFERENCES cuenta_venta(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,actor_id) REFERENCES miembro_comercio(comercio_id,id),
 CHECK(pedido_origen_id<>pedido_destino_id), CHECK(cuenta_origen_id<>cuenta_destino_id)
);
CREATE INDEX traslado_consumo_pedidos ON traslado_consumo(comercio_id,sucursal_id,pedido_origen_id,creado_en DESC);
CREATE TABLE traslado_consumo_item (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL,
 traslado_id uuid NOT NULL, item_pedido_id uuid NOT NULL,
 cantidad numeric(20,6) NOT NULL CHECK(cantidad>0), importe numeric(19,2) NOT NULL CHECK(importe>=0),
 UNIQUE(comercio_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,traslado_id) REFERENCES traslado_consumo(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,item_pedido_id) REFERENCES item_pedido(comercio_id,sucursal_id,id)
);

CREATE TABLE propina_pago (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL, pago_id uuid NOT NULL,
 importe numeric(19,2) NOT NULL CHECK(importe>=0), creado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,sucursal_id,pago_id),
 FOREIGN KEY(comercio_id,sucursal_id,pago_id) REFERENCES pago(comercio_id,sucursal_id,id)
);

-- Manual cash movements use the existing cash book, without fabricating a payment/sale.
ALTER TABLE movimiento_dinero DROP CONSTRAINT movimiento_dinero_comercio_id_sucursal_id_pago_id_key;
ALTER TABLE movimiento_dinero ALTER COLUMN pago_id DROP NOT NULL;
ALTER TABLE movimiento_dinero ADD COLUMN origen_tipo text NOT NULL DEFAULT 'pago' CHECK(origen_tipo IN ('pago','manual')),
 ADD COLUMN motivo text CHECK(motivo IS NULL OR length(btrim(motivo)) BETWEEN 1 AND 500),
 ADD COLUMN referencia text CHECK(referencia IS NULL OR length(btrim(referencia)) BETWEEN 1 AND 160),
 ADD CONSTRAINT movimiento_dinero_origen_check CHECK((origen_tipo='pago' AND pago_id IS NOT NULL AND motivo IS NULL) OR (origen_tipo='manual' AND pago_id IS NULL AND motivo IS NOT NULL));
CREATE UNIQUE INDEX movimiento_dinero_pago_unique ON movimiento_dinero(comercio_id,sucursal_id,pago_id) WHERE pago_id IS NOT NULL;
CREATE INDEX movimiento_dinero_origen ON movimiento_dinero(comercio_id,sucursal_id,sesion_caja_id,origen_tipo,fecha DESC);
ALTER TABLE pago DROP CONSTRAINT pago_check;
ALTER TABLE pago ADD CONSTRAINT pago_efectivo_propina_check CHECK((medio='efectivo' AND efectivo_recibido IS NOT NULL AND vuelto IS NOT NULL AND efectivo_recibido>=importe AND vuelto<=efectivo_recibido-importe) OR (medio<>'efectivo' AND efectivo_recibido IS NULL AND vuelto IS NULL));

-- Account totals remain materialized for compatibility with the existing payment/cash ledger.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION s08_actualizar_total_cuenta() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE cuenta uuid; comercio uuid; sucursal uuid;
BEGIN
 IF TG_OP='UPDATE' AND (NEW.cuenta_id<>OLD.cuenta_id OR NEW.item_pedido_id<>OLD.item_pedido_id OR NEW.comercio_id<>OLD.comercio_id OR NEW.sucursal_id<>OLD.sucursal_id) THEN
  RAISE EXCEPTION 'account allocation identity is immutable; use delete and insert' USING ERRCODE='23514';
 END IF;
 cuenta:=coalesce(NEW.cuenta_id,OLD.cuenta_id); comercio:=coalesce(NEW.comercio_id,OLD.comercio_id); sucursal:=coalesce(NEW.sucursal_id,OLD.sucursal_id);
 UPDATE public.cuenta_venta c SET total=coalesce((SELECT sum(a.importe) FROM public.asignacion_item_cuenta a WHERE a.comercio_id=comercio AND a.sucursal_id=sucursal AND a.cuenta_id=cuenta),0),version=c.version+1
 WHERE c.comercio_id=comercio AND c.sucursal_id=sucursal AND c.id=cuenta AND c.estado='abierta';
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END;
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION s08_actualizar_total_cuenta() FROM PUBLIC;
CREATE TRIGGER asignacion_item_cuenta_total AFTER INSERT OR UPDATE OR DELETE ON asignacion_item_cuenta FOR EACH ROW EXECUTE FUNCTION s08_actualizar_total_cuenta();

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION s08_validar_asignacion_item() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE linea public.item_pedido%ROWTYPE; unidades numeric; importe_total numeric;
BEGIN
 SELECT * INTO linea FROM public.item_pedido WHERE comercio_id=coalesce(NEW.comercio_id,OLD.comercio_id) AND sucursal_id=coalesce(NEW.sucursal_id,OLD.sucursal_id) AND id=coalesce(NEW.item_pedido_id,OLD.item_pedido_id) FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT coalesce(sum(cantidad),0),coalesce(sum(importe),0) INTO unidades,importe_total FROM public.asignacion_item_cuenta WHERE comercio_id=linea.comercio_id AND sucursal_id=linea.sucursal_id AND item_pedido_id=linea.id;
 IF unidades>linea.cantidad OR importe_total>linea.importe THEN RAISE EXCEPTION 'account allocation exceeds source line' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END;
$$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER asignacion_item_cuenta_balance AFTER INSERT OR UPDATE OR DELETE ON asignacion_item_cuenta DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION s08_validar_asignacion_item();

ALTER TABLE cuenta_venta ENABLE ROW LEVEL SECURITY; ALTER TABLE cuenta_venta FORCE ROW LEVEL SECURITY;
DROP POLICY cuenta_venta_write ON cuenta_venta;
CREATE POLICY cuenta_venta_write ON cuenta_venta FOR UPDATE TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND s02_financial_write(comercio_id)) WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND s02_financial_write(comercio_id));
CREATE POLICY cuenta_venta_create_open ON cuenta_venta FOR INSERT TO app_resto_app WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND s02_policy_write(comercio_id,false) AND estado='abierta' AND total=0 AND version=1 AND confirmada_en IS NULL AND cerrada_en IS NULL);
REVOKE UPDATE ON cuenta_venta FROM app_resto_app;
REVOKE UPDATE(estado,version,cerrada_en) ON cuenta_venta FROM app_resto_app;
-- +goose StatementBegin
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['asignacion_item_cuenta','traslado_consumo','traslado_consumo_item','propina_pago'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY %I_read ON %I FOR SELECT TO app_resto_app USING(comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND acceso_comercio(comercio_id))',t,t);
  EXECUTE format('CREATE POLICY %I_write ON %I FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND s02_policy_write(comercio_id,false)) WITH CHECK(comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND s02_policy_write(comercio_id,false))',t,t);
 END LOOP;
END $$;
-- +goose StatementEnd
GRANT SELECT,INSERT,UPDATE,DELETE ON asignacion_item_cuenta TO app_resto_app;
GRANT SELECT,INSERT ON traslado_consumo,traslado_consumo_item,propina_pago TO app_resto_app;
GRANT UPDATE(estado,total,version,confirmada_en,cerrada_en) ON cuenta_venta TO app_resto_app;
CREATE POLICY auditoria_s08_insert ON auditoria FOR INSERT TO app_resto_app WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND entidad IN ('asignacion_item_cuenta','traslado_consumo','cuenta_venta','pago','sesion_caja') AND EXISTS(SELECT 1 FROM miembro_comercio m WHERE m.comercio_id=auditoria.comercio_id AND m.id=actor_id AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo));
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION registrar_evento_auditoria() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.entidad IN ('comercio','sucursal','miembro_comercio','categoria_producto','producto','variante_producto','oferta_sucursal','mesa','pedido','item_pedido','salon','ronda_pedido','comanda','cuenta_venta','pago','caja','sesion_caja','asignacion_item_cuenta','traslado_consumo','propina_pago') THEN
  INSERT INTO public.evento_salida(id,comercio_id,sucursal_id,auditoria_id,tipo,entidad,entidad_id) VALUES(NEW.id,NEW.comercio_id,NEW.sucursal_id,NEW.id,NEW.accion,NEW.entidad,NEW.entidad_id);
 END IF; RETURN NEW;
END; $$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM cuenta_venta GROUP BY comercio_id,sucursal_id,pedido_id HAVING count(*)>1)
 OR EXISTS(SELECT 1 FROM cuenta_venta WHERE estado='abierta')
 OR EXISTS(SELECT 1 FROM cuenta_venta WHERE estado='anulada')
 OR EXISTS(SELECT 1 FROM asignacion_item_cuenta)
 OR EXISTS(SELECT 1 FROM traslado_consumo)
 OR EXISTS(SELECT 1 FROM propina_pago)
 OR EXISTS(SELECT 1 FROM movimiento_dinero WHERE origen_tipo='manual') THEN
  RAISE EXCEPTION 'operational account, transfer, tip, or manual cash history exists; migration 00008 cannot be rolled back without an explicit archive';
 END IF;
END $$;
-- +goose StatementEnd
DROP POLICY auditoria_s08_insert ON auditoria;
DROP INDEX movimiento_dinero_pago_unique,movimiento_dinero_origen;
ALTER TABLE movimiento_dinero DROP CONSTRAINT movimiento_dinero_origen_check,DROP COLUMN origen_tipo,DROP COLUMN motivo,DROP COLUMN referencia;
ALTER TABLE movimiento_dinero ALTER COLUMN pago_id SET NOT NULL;
ALTER TABLE movimiento_dinero ADD CONSTRAINT movimiento_dinero_comercio_id_sucursal_id_pago_id_key UNIQUE(comercio_id,sucursal_id,pago_id);
ALTER TABLE pago DROP CONSTRAINT pago_efectivo_propina_check;
ALTER TABLE pago ADD CONSTRAINT pago_check CHECK((medio='efectivo' AND efectivo_recibido IS NOT NULL AND vuelto IS NOT NULL AND efectivo_recibido>=importe AND vuelto=efectivo_recibido-importe) OR (medio<>'efectivo' AND efectivo_recibido IS NULL AND vuelto IS NULL));
DROP TRIGGER asignacion_item_cuenta_total ON asignacion_item_cuenta;
DROP TRIGGER asignacion_item_cuenta_balance ON asignacion_item_cuenta;
DROP FUNCTION s08_actualizar_total_cuenta();
DROP FUNCTION s08_validar_asignacion_item();
DROP TABLE propina_pago,traslado_consumo_item,traslado_consumo,asignacion_item_cuenta;
DROP INDEX cuenta_venta_pedido_estado;
ALTER TABLE cuenta_venta DROP CONSTRAINT cuenta_venta_numero_unique,DROP COLUMN numero,DROP COLUMN etiqueta,DROP COLUMN comensal_nro;
ALTER TABLE cuenta_venta ADD CONSTRAINT cuenta_venta_comercio_id_sucursal_id_pedido_id_key UNIQUE(comercio_id,sucursal_id,pedido_id);
ALTER TABLE cuenta_venta DROP CONSTRAINT cuenta_venta_estado_check;
ALTER TABLE cuenta_venta ADD CONSTRAINT cuenta_venta_estado_check CHECK(estado IN ('confirmada','cerrada','anulada'));
ALTER TABLE cuenta_venta ALTER COLUMN confirmada_en SET DEFAULT now(),ALTER COLUMN confirmada_en SET NOT NULL;
DROP POLICY cuenta_venta_write ON cuenta_venta;
DROP POLICY cuenta_venta_create_open ON cuenta_venta;
CREATE POLICY cuenta_venta_write ON cuenta_venta FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND s02_financial_write(comercio_id)) WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND s02_financial_write(comercio_id));
GRANT SELECT,INSERT,UPDATE ON cuenta_venta TO app_resto_app;
ALTER TABLE item_pedido DROP CONSTRAINT item_pedido_branch_id_unique;
-- Restore the prior outbox allowlist on rollback of S08.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION registrar_evento_auditoria() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.entidad IN ('comercio','sucursal','miembro_comercio','categoria_producto','producto','variante_producto','oferta_sucursal','mesa','pedido','item_pedido','salon','ronda_pedido','comanda','cuenta_venta','pago','caja','sesion_caja') THEN
  INSERT INTO public.evento_salida(id,comercio_id,sucursal_id,auditoria_id,tipo,entidad,entidad_id) VALUES(NEW.id,NEW.comercio_id,NEW.sucursal_id,NEW.id,NEW.accion,NEW.entidad,NEW.entidad_id);
 END IF; RETURN NEW;
END; $$;
-- +goose StatementEnd
