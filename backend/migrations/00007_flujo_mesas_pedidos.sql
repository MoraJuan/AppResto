-- +goose Up
-- S02 extends the existing orders model; no parallel order aggregate is introduced.
CREATE TABLE salon (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL,
 nombre text NOT NULL CHECK(length(btrim(nombre)) BETWEEN 1 AND 120),
 orden integer NOT NULL DEFAULT 0, activo boolean NOT NULL DEFAULT true,
 version_plano bigint NOT NULL DEFAULT 1 CHECK(version_plano>0),
 creado_en timestamptz NOT NULL DEFAULT now(), actualizado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,sucursal_id,id), UNIQUE(comercio_id,sucursal_id,nombre),
 FOREIGN KEY(comercio_id,sucursal_id) REFERENCES sucursal(comercio_id,id)
);
INSERT INTO salon(id,comercio_id,sucursal_id,nombre,orden)
 SELECT gen_random_uuid(),s.comercio_id,s.id,'Principal',0 FROM sucursal s
;
ALTER TABLE mesa ADD COLUMN salon_id uuid, ADD COLUMN nombre text CHECK(nombre IS NULL OR length(btrim(nombre)) BETWEEN 1 AND 120),
 ADD COLUMN x integer NOT NULL DEFAULT 0, ADD COLUMN y integer NOT NULL DEFAULT 0;
WITH posiciones AS (SELECT id, row_number() OVER (PARTITION BY comercio_id,sucursal_id ORDER BY numero,id)-1 AS n FROM mesa)
UPDATE mesa m SET salon_id=s.id, x=(p.n % 8)::integer, y=(p.n / 8)::integer
 FROM salon s, posiciones p WHERE p.id=m.id AND s.comercio_id=m.comercio_id AND s.sucursal_id=m.sucursal_id AND s.nombre='Principal';
ALTER TABLE mesa ALTER COLUMN salon_id SET NOT NULL;
ALTER TABLE mesa ADD CONSTRAINT mesa_salon_fk FOREIGN KEY(comercio_id,sucursal_id,salon_id) REFERENCES salon(comercio_id,sucursal_id,id),
 ADD CONSTRAINT mesa_xy_check CHECK(x BETWEEN 0 AND 63 AND y BETWEEN 0 AND 63),
 ADD CONSTRAINT mesa_posicion_unica UNIQUE(comercio_id,sucursal_id,salon_id,x,y) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pedido ADD COLUMN comensales integer NOT NULL DEFAULT 1 CHECK(comensales BETWEEN 1 AND 1000),
 ADD COLUMN camarero_id uuid, ADD COLUMN abierto_en timestamptz NOT NULL DEFAULT now(),
 ADD COLUMN cerrado_en timestamptz, ADD COLUMN cuenta_solicitada_en timestamptz;
UPDATE pedido SET abierto_en=creado_en;
ALTER TABLE pedido ADD CONSTRAINT pedido_camarero_fk FOREIGN KEY(comercio_id,camarero_id) REFERENCES miembro_comercio(comercio_id,id);
UPDATE pedido SET camarero_id=creado_por_id WHERE canal='salon' AND EXISTS(SELECT 1 FROM miembro_comercio mc WHERE mc.comercio_id=pedido.comercio_id AND mc.id=pedido.creado_por_id AND mc.rol='mozo');

CREATE TABLE ronda_pedido (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL, pedido_id uuid NOT NULL,
 estado text NOT NULL CHECK(estado IN ('borrador','confirmada','heredada')),
 version bigint NOT NULL DEFAULT 1 CHECK(version>0), creado_por_id uuid NOT NULL, confirmado_por_id uuid,
 creado_en timestamptz NOT NULL DEFAULT now(), confirmado_en timestamptz,
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,sucursal_id,id), UNIQUE(comercio_id,sucursal_id,pedido_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,pedido_id) REFERENCES pedido(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,creado_por_id) REFERENCES miembro_comercio(comercio_id,id),
 FOREIGN KEY(comercio_id,confirmado_por_id) REFERENCES miembro_comercio(comercio_id,id),
 CHECK((estado='borrador' AND confirmado_en IS NULL) OR (estado<>'borrador' AND confirmado_en IS NOT NULL))
);
CREATE UNIQUE INDEX ronda_borrador_pedido ON ronda_pedido(comercio_id,sucursal_id,pedido_id) WHERE estado='borrador';
CREATE UNIQUE INDEX ronda_heredada_pedido ON ronda_pedido(comercio_id,sucursal_id,pedido_id) WHERE estado='heredada';
ALTER TABLE item_pedido ADD COLUMN ronda_id uuid;
INSERT INTO ronda_pedido(id,comercio_id,sucursal_id,pedido_id,estado,creado_por_id,confirmado_por_id,confirmado_en)
 SELECT gen_random_uuid(),p.comercio_id,p.sucursal_id,p.id,'heredada',p.creado_por_id,p.creado_por_id,p.creado_en
 FROM pedido p WHERE EXISTS(SELECT 1 FROM item_pedido i WHERE i.pedido_id=p.id);
UPDATE item_pedido i SET ronda_id=r.id FROM ronda_pedido r WHERE r.comercio_id=i.comercio_id AND r.sucursal_id=i.sucursal_id AND r.pedido_id=i.pedido_id;
ALTER TABLE item_pedido ADD CONSTRAINT item_ronda_fk FOREIGN KEY(comercio_id,sucursal_id,pedido_id,ronda_id) REFERENCES ronda_pedido(comercio_id,sucursal_id,pedido_id,id);
ALTER TABLE item_pedido ALTER COLUMN ronda_id SET NOT NULL;
CREATE TABLE comanda (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL, pedido_id uuid NOT NULL, ronda_id uuid NOT NULL,
 numero bigint NOT NULL CHECK(numero>0), creada_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,sucursal_id,ronda_id), UNIQUE(comercio_id,sucursal_id,numero),
 FOREIGN KEY(comercio_id,sucursal_id,pedido_id) REFERENCES pedido(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,pedido_id,ronda_id) REFERENCES ronda_pedido(comercio_id,sucursal_id,pedido_id,id)
);
ALTER TABLE sucursal ADD COLUMN ultimo_numero_comanda bigint NOT NULL DEFAULT 0 CHECK(ultimo_numero_comanda>=0);
-- Reserve a unique kitchen sequence without granting branch-counter writes to service roles.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION siguiente_numero_comanda(p_comercio uuid,p_sucursal uuid) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=off AS $$
DECLARE numero bigint;
BEGIN
 IF p_comercio<>nullif(current_setting('app.comercio_id',true),'')::uuid OR NOT EXISTS(SELECT 1 FROM public.miembro_comercio m WHERE m.comercio_id=p_comercio AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo AND m.rol IN ('propietario','encargado','cajero','mozo')) THEN RAISE EXCEPTION 'order access denied' USING ERRCODE='42501'; END IF;
 UPDATE public.sucursal SET ultimo_numero_comanda=ultimo_numero_comanda+1 WHERE comercio_id=p_comercio AND id=p_sucursal AND activo RETURNING ultimo_numero_comanda INTO numero;
 IF numero IS NULL THEN RAISE EXCEPTION 'branch unavailable' USING ERRCODE='P0002'; END IF;
 RETURN numero;
END;
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION siguiente_numero_comanda(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION siguiente_numero_comanda(uuid,uuid) TO app_resto_app;

CREATE TABLE caja (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL, nombre text NOT NULL CHECK(length(btrim(nombre)) BETWEEN 1 AND 120), activo boolean NOT NULL DEFAULT true,
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,sucursal_id,id), UNIQUE(comercio_id,sucursal_id,nombre),
 FOREIGN KEY(comercio_id,sucursal_id) REFERENCES sucursal(comercio_id,id)
);
INSERT INTO caja(id,comercio_id,sucursal_id,nombre) SELECT gen_random_uuid(),comercio_id,id,'Principal' FROM sucursal;
-- New branches receive operational defaults without creating any business activity.
-- +goose StatementBegin
CREATE FUNCTION s02_crear_defaults_sucursal() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 INSERT INTO public.salon(id,comercio_id,sucursal_id,nombre,orden) VALUES(gen_random_uuid(),NEW.comercio_id,NEW.id,'Principal',0);
 INSERT INTO public.caja(id,comercio_id,sucursal_id,nombre) VALUES(gen_random_uuid(),NEW.comercio_id,NEW.id,'Principal');
 RETURN NEW;
END;
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION s02_crear_defaults_sucursal() FROM PUBLIC;
CREATE TRIGGER sucursal_s02_defaults AFTER INSERT ON sucursal FOR EACH ROW EXECUTE FUNCTION s02_crear_defaults_sucursal();
CREATE TABLE sesion_caja (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL, caja_id uuid NOT NULL,
 abierta_por_id uuid NOT NULL, cerrada_por_id uuid, abierta_en timestamptz NOT NULL DEFAULT now(), cerrada_en timestamptz,
 saldo_inicial numeric(19,2) NOT NULL CHECK(saldo_inicial>=0), efectivo_declarado numeric(19,2), dia_operativo date NOT NULL DEFAULT CURRENT_DATE, version bigint NOT NULL DEFAULT 1 CHECK(version>0),
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,caja_id) REFERENCES caja(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,abierta_por_id) REFERENCES miembro_comercio(comercio_id,id),
 FOREIGN KEY(comercio_id,cerrada_por_id) REFERENCES miembro_comercio(comercio_id,id),
 CHECK((cerrada_en IS NULL AND cerrada_por_id IS NULL AND efectivo_declarado IS NULL) OR (cerrada_en IS NOT NULL AND cerrada_por_id IS NOT NULL AND efectivo_declarado>=0))
);
CREATE UNIQUE INDEX sesion_caja_abierta ON sesion_caja(comercio_id,sucursal_id,caja_id) WHERE cerrada_en IS NULL;
CREATE TABLE cuenta_venta (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL, pedido_id uuid NOT NULL,
 estado text NOT NULL CHECK(estado IN ('confirmada','cerrada','anulada')), total numeric(19,2) NOT NULL CHECK(total>=0), version bigint NOT NULL DEFAULT 1 CHECK(version>0),
 confirmada_en timestamptz NOT NULL DEFAULT now(), cerrada_en timestamptz,
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,sucursal_id,id), UNIQUE(comercio_id,sucursal_id,pedido_id),
 FOREIGN KEY(comercio_id,sucursal_id,pedido_id) REFERENCES pedido(comercio_id,sucursal_id,id)
);
CREATE TABLE pago (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL, cuenta_id uuid NOT NULL, sesion_caja_id uuid NOT NULL,
 registrado_por_id uuid NOT NULL, tipo text NOT NULL DEFAULT 'cobro' CHECK(tipo IN ('cobro','reembolso')), pago_original_id uuid,
 medio text NOT NULL CHECK(medio IN ('efectivo','debito','credito','transferencia','billetera')),
 importe numeric(19,2) NOT NULL CHECK(importe>0), efectivo_recibido numeric(19,2), vuelto numeric(19,2), referencia text, motivo text, fecha timestamptz NOT NULL DEFAULT now(), dia_operativo date NOT NULL DEFAULT CURRENT_DATE,
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,cuenta_id) REFERENCES cuenta_venta(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,sesion_caja_id) REFERENCES sesion_caja(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,pago_original_id) REFERENCES pago(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,registrado_por_id) REFERENCES miembro_comercio(comercio_id,id),
 CHECK((medio='efectivo' AND efectivo_recibido IS NOT NULL AND vuelto IS NOT NULL AND efectivo_recibido>=importe AND vuelto=efectivo_recibido-importe) OR (medio<>'efectivo' AND efectivo_recibido IS NULL AND vuelto IS NULL)),
 CHECK((tipo='cobro' AND pago_original_id IS NULL) OR (tipo='reembolso' AND pago_original_id IS NOT NULL AND motivo IS NOT NULL))
);
CREATE TABLE movimiento_dinero (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL, sesion_caja_id uuid NOT NULL, pago_id uuid NOT NULL,
 medio text NOT NULL, importe_firmado numeric(19,2) NOT NULL CHECK(importe_firmado<>0), registrado_por_id uuid NOT NULL, fecha timestamptz NOT NULL DEFAULT now(), dia_operativo date NOT NULL DEFAULT CURRENT_DATE,
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,sucursal_id,pago_id),
 FOREIGN KEY(comercio_id,sucursal_id,sesion_caja_id) REFERENCES sesion_caja(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,pago_id) REFERENCES pago(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,registrado_por_id) REFERENCES miembro_comercio(comercio_id,id)
);

-- RLS keeps tenant and branch boundaries enforceable even for direct application SQL.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION s02_policy_write(p_comercio uuid,p_cocina boolean DEFAULT false) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.miembro_comercio m WHERE m.comercio_id=p_comercio AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo AND (m.rol IN ('propietario','encargado','cajero','mozo') OR (p_cocina AND m.rol='cocina')));
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION s02_policy_write(uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION s02_policy_write(uuid,boolean) TO app_resto_app;
-- +goose StatementBegin
CREATE FUNCTION s02_financial_write(p_comercio uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.miembro_comercio m WHERE m.comercio_id=p_comercio AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo AND m.rol IN ('propietario','encargado','cajero'));
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION s02_financial_write(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION s02_financial_write(uuid) TO app_resto_app;
-- +goose StatementBegin
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['salon','ronda_pedido','comanda','caja','sesion_caja','cuenta_venta','pago','movimiento_dinero'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY %I_read ON %I FOR SELECT TO app_resto_app USING(comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND acceso_comercio(comercio_id))',t,t);
  EXECUTE format('CREATE POLICY %I_write ON %I FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND s02_policy_write(comercio_id,%L)) WITH CHECK(comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND s02_policy_write(comercio_id,%L))',t,t,t='comanda',t='comanda');
 END LOOP;
END $$;
-- +goose StatementEnd
-- Restrict cash, account, and payment writes to cashier-capable roles.
-- +goose StatementBegin
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['sesion_caja','cuenta_venta','pago','movimiento_dinero'] LOOP
  EXECUTE format('DROP POLICY %I_write ON %I',t,t);
  EXECUTE format('CREATE POLICY %I_write ON %I FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND s02_financial_write(comercio_id)) WITH CHECK(comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND s02_financial_write(comercio_id))',t,t);
 END LOOP;
END $$;
-- +goose StatementEnd
DROP POLICY caja_write ON caja;
CREATE POLICY caja_write ON caja FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND administra_catalogo(comercio_id)) WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND administra_catalogo(comercio_id));
-- This application sets commerce and user context; branch authorization is enforced by every query and FK.
DROP POLICY salon_write ON salon;
CREATE POLICY salon_write ON salon FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND administra_catalogo(comercio_id)) WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND administra_catalogo(comercio_id));
ALTER TABLE mesa ENABLE ROW LEVEL SECURITY; ALTER TABLE mesa FORCE ROW LEVEL SECURITY;
DROP POLICY mesa_write ON mesa;
CREATE POLICY mesa_write ON mesa FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND administra_catalogo(comercio_id)) WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND administra_catalogo(comercio_id));
GRANT SELECT,INSERT,UPDATE ON salon TO app_resto_app;
GRANT UPDATE(nombre,orden,activo,version_plano,actualizado_en) ON salon TO app_resto_app;
GRANT UPDATE(salon_id,nombre,x,y,numero,capacidad,estado_servicio,activo,actualizado_en) ON mesa TO app_resto_app;
GRANT SELECT,INSERT,UPDATE ON ronda_pedido,sesion_caja,cuenta_venta TO app_resto_app;
GRANT SELECT,INSERT ON comanda,caja,pago,movimiento_dinero TO app_resto_app;
GRANT UPDATE(comensales,camarero_id,cerrado_en,cuenta_solicitada_en,version,actualizado_en) ON pedido TO app_resto_app;
GRANT UPDATE(ronda_id,estado_cocina,actualizado_en) ON item_pedido TO app_resto_app;
GRANT UPDATE(estado,version,confirmado_por_id,confirmado_en) ON ronda_pedido TO app_resto_app;
GRANT UPDATE(estado,version,cerrada_en) ON cuenta_venta TO app_resto_app;
GRANT UPDATE(cerrada_por_id,cerrada_en,efectivo_declarado,version) ON sesion_caja TO app_resto_app;
GRANT UPDATE(ultimo_numero_comanda) ON sucursal TO app_resto_app;
CREATE POLICY auditoria_s02_insert ON auditoria FOR INSERT TO app_resto_app WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND entidad IN ('salon','mesa','pedido','item_pedido','ronda_pedido','comanda','cuenta_venta','pago','caja','sesion_caja') AND EXISTS(SELECT 1 FROM miembro_comercio m WHERE m.comercio_id=auditoria.comercio_id AND m.id=actor_id AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo));
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION registrar_evento_auditoria() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.entidad IN ('comercio','sucursal','miembro_comercio','categoria_producto','producto','variante_producto','oferta_sucursal','mesa','pedido','item_pedido','salon','ronda_pedido','comanda','cuenta_venta','pago','caja','sesion_caja') THEN
  INSERT INTO public.evento_salida(id,comercio_id,sucursal_id,auditoria_id,tipo,entidad,entidad_id) VALUES(NEW.id,NEW.comercio_id,NEW.sucursal_id,NEW.id,NEW.accion,NEW.entidad,NEW.entidad_id);
 END IF; RETURN NEW;
END; $$;
-- +goose StatementEnd

-- +goose Down
DROP POLICY auditoria_s02_insert ON auditoria;
DROP TRIGGER IF EXISTS sucursal_s02_defaults ON sucursal;
DROP FUNCTION IF EXISTS s02_crear_defaults_sucursal();
DROP TABLE movimiento_dinero,pago,cuenta_venta,sesion_caja,caja;
DROP TABLE comanda;
ALTER TABLE item_pedido DROP CONSTRAINT item_ronda_fk,DROP COLUMN ronda_id;
DROP TABLE ronda_pedido;
ALTER TABLE pedido DROP CONSTRAINT pedido_camarero_fk,DROP COLUMN comensales,DROP COLUMN camarero_id,DROP COLUMN abierto_en,DROP COLUMN cerrado_en,DROP COLUMN cuenta_solicitada_en;
ALTER TABLE mesa DROP CONSTRAINT mesa_posicion_unica,DROP CONSTRAINT mesa_xy_check,DROP CONSTRAINT mesa_salon_fk,DROP COLUMN salon_id,DROP COLUMN nombre,DROP COLUMN x,DROP COLUMN y;
ALTER TABLE sucursal DROP COLUMN ultimo_numero_comanda;
DROP TABLE salon;
DROP FUNCTION s02_policy_write(uuid,boolean);
DROP FUNCTION s02_financial_write(uuid);
DROP FUNCTION IF EXISTS siguiente_numero_comanda(uuid,uuid);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION registrar_evento_auditoria() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.entidad IN ('comercio','sucursal','miembro_comercio','categoria_producto','producto','variante_producto','oferta_sucursal','mesa','pedido','item_pedido') THEN
  INSERT INTO public.evento_salida(id,comercio_id,sucursal_id,auditoria_id,tipo,entidad,entidad_id) VALUES(NEW.id,NEW.comercio_id,NEW.sucursal_id,NEW.id,NEW.accion,NEW.entidad,NEW.entidad_id);
 END IF; RETURN NEW;
END; $$;
-- +goose StatementEnd
