-- +goose Up
ALTER TABLE sucursal ADD COLUMN ultimo_numero_pedido bigint NOT NULL DEFAULT 0 CHECK(ultimo_numero_pedido>=0);
-- Keep the technical counter out of platform branch snapshots as well.
-- +goose StatementBegin
DO $$
DECLARE definition text;
BEGIN
 SELECT pg_get_functiondef('public.plataforma_operacion(bytea,text,jsonb)'::regprocedure) INTO definition;
 definition:=replace(definition,'jsonb_agg(to_jsonb(s) ORDER BY','jsonb_agg(to_jsonb(s) - ''ultimo_numero_pedido'' ORDER BY');
 EXECUTE definition;
END;
$$;
-- +goose StatementEnd
CREATE TABLE mesa (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL REFERENCES comercio(id), sucursal_id uuid NOT NULL,
 numero integer NOT NULL CHECK(numero>0), capacidad integer NOT NULL CHECK(capacidad BETWEEN 1 AND 1000),
 estado_servicio text NOT NULL DEFAULT 'habilitada' CHECK(estado_servicio IN ('habilitada','limpieza','fuera_servicio')),
 activo boolean NOT NULL DEFAULT true, creado_en timestamptz NOT NULL DEFAULT now(), actualizado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,sucursal_id,id), UNIQUE(comercio_id,sucursal_id,numero),
 FOREIGN KEY(comercio_id,sucursal_id) REFERENCES sucursal(comercio_id,id)
);
CREATE TABLE pedido (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL REFERENCES comercio(id), sucursal_id uuid NOT NULL,
 mesa_id uuid, creado_por_id uuid NOT NULL, numero bigint NOT NULL CHECK(numero>0), canal text NOT NULL CHECK(canal IN ('salon','mostrador','retiro')),
 estado text NOT NULL DEFAULT 'abierto' CHECK(estado IN ('abierto','cerrado','cancelado')),
 nombre_contacto text CHECK(length(nombre_contacto)<=120), telefono_contacto text CHECK(length(telefono_contacto)<=40),
 observaciones text CHECK(length(observaciones)<=1000), dia_operativo date NOT NULL DEFAULT CURRENT_DATE,
 version bigint NOT NULL DEFAULT 1 CHECK(version>0), creado_en timestamptz NOT NULL DEFAULT now(), actualizado_en timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT pedido_canal_mesa CHECK((canal='salon' AND mesa_id IS NOT NULL) OR (canal IN ('mostrador','retiro') AND mesa_id IS NULL)),
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,sucursal_id,id), UNIQUE(comercio_id,sucursal_id,numero),
 FOREIGN KEY(comercio_id,sucursal_id) REFERENCES sucursal(comercio_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,mesa_id) REFERENCES mesa(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,creado_por_id) REFERENCES miembro_comercio(comercio_id,id)
);
CREATE UNIQUE INDEX pedido_mesa_abierto ON pedido(comercio_id,sucursal_id,mesa_id) WHERE estado='abierto' AND mesa_id IS NOT NULL;
CREATE INDEX pedido_sucursal_estado_fecha ON pedido(comercio_id,sucursal_id,estado,creado_en DESC);
CREATE TABLE item_pedido (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL REFERENCES comercio(id), sucursal_id uuid NOT NULL, pedido_id uuid NOT NULL,
 variante_id uuid NOT NULL, descripcion_snapshot text NOT NULL CHECK(length(btrim(descripcion_snapshot)) BETWEEN 1 AND 240),
 cantidad numeric(20,6) NOT NULL CHECK(cantidad>0), precio_unitario numeric(19,4) NOT NULL CHECK(precio_unitario>=0),
 importe numeric(19,2) NOT NULL CHECK(importe>=0), observaciones text CHECK(length(observaciones)<=500),
 estado text NOT NULL DEFAULT 'activo' CHECK(estado IN ('activo','anulado')),
 estado_cocina text NOT NULL DEFAULT 'sin_enviar' CHECK(estado_cocina IN ('sin_enviar','pendiente','en_preparacion','listo','entregado','cancelado')),
 creado_en timestamptz NOT NULL DEFAULT now(), actualizado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id), FOREIGN KEY(comercio_id,sucursal_id,pedido_id) REFERENCES pedido(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,variante_id) REFERENCES variante_producto(comercio_id,id)
);
CREATE INDEX item_pedido_pedido ON item_pedido(comercio_id,sucursal_id,pedido_id,estado,creado_en);
ALTER TABLE mesa ENABLE ROW LEVEL SECURITY; ALTER TABLE mesa FORCE ROW LEVEL SECURITY;
CREATE POLICY mesa_read ON mesa FOR SELECT TO app_resto_app USING (comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND acceso_comercio(comercio_id));
CREATE POLICY mesa_write ON mesa FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND administra_catalogo(comercio_id)) WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND administra_catalogo(comercio_id));
ALTER TABLE pedido ENABLE ROW LEVEL SECURITY; ALTER TABLE pedido FORCE ROW LEVEL SECURITY;
CREATE POLICY pedido_read ON pedido FOR SELECT TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND acceso_comercio(comercio_id));
CREATE POLICY pedido_write ON pedido FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND EXISTS(SELECT 1 FROM miembro_comercio m WHERE m.comercio_id=pedido.comercio_id AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo AND m.rol IN ('propietario','encargado','cajero','mozo'))) WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND EXISTS(SELECT 1 FROM miembro_comercio m WHERE m.comercio_id=pedido.comercio_id AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo AND m.rol IN ('propietario','encargado','cajero','mozo')));
ALTER TABLE item_pedido ENABLE ROW LEVEL SECURITY; ALTER TABLE item_pedido FORCE ROW LEVEL SECURITY;
CREATE POLICY item_pedido_read ON item_pedido FOR SELECT TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND acceso_comercio(comercio_id));
CREATE POLICY item_pedido_write ON item_pedido FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND EXISTS(SELECT 1 FROM miembro_comercio m WHERE m.comercio_id=item_pedido.comercio_id AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo AND m.rol IN ('propietario','encargado','cajero','mozo'))) WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND EXISTS(SELECT 1 FROM miembro_comercio m WHERE m.comercio_id=item_pedido.comercio_id AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo AND m.rol IN ('propietario','encargado','cajero','mozo')));
GRANT SELECT,INSERT ON mesa,pedido,item_pedido TO app_resto_app;
GRANT UPDATE(numero,capacidad,estado_servicio,activo,actualizado_en) ON mesa TO app_resto_app;
GRANT UPDATE(estado,nombre_contacto,telefono_contacto,observaciones,version,actualizado_en) ON pedido TO app_resto_app;
GRANT UPDATE(cantidad,importe,observaciones,estado,estado_cocina,actualizado_en) ON item_pedido TO app_resto_app;
-- The technical sequence is updated atomically without granting branch write access.
-- +goose StatementBegin
CREATE FUNCTION siguiente_numero_pedido(p_comercio uuid,p_sucursal uuid) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=off AS $$
DECLARE numero bigint;
BEGIN
 IF p_comercio<>nullif(current_setting('app.comercio_id',true),'')::uuid OR NOT EXISTS(
  SELECT 1 FROM public.miembro_comercio m WHERE m.comercio_id=p_comercio AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo AND m.rol IN ('propietario','encargado','cajero','mozo')) THEN
  RAISE EXCEPTION 'order access denied' USING ERRCODE='42501';
 END IF;
 UPDATE public.sucursal SET ultimo_numero_pedido=ultimo_numero_pedido+1 WHERE comercio_id=p_comercio AND id=p_sucursal AND activo RETURNING ultimo_numero_pedido INTO numero;
 IF numero IS NULL THEN RAISE EXCEPTION 'branch unavailable' USING ERRCODE='P0002'; END IF;
 RETURN numero;
END;
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION siguiente_numero_pedido(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION siguiente_numero_pedido(uuid,uuid) TO app_resto_app;
CREATE POLICY auditoria_pedidos_insert ON auditoria FOR INSERT TO app_resto_app WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND entidad IN ('mesa','pedido','item_pedido') AND EXISTS(SELECT 1 FROM miembro_comercio m WHERE m.comercio_id=auditoria.comercio_id AND m.id=actor_id AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo));
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION registrar_evento_auditoria() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.entidad IN ('comercio','sucursal','miembro_comercio','categoria_producto','producto','variante_producto','oferta_sucursal','mesa','pedido','item_pedido') THEN
  INSERT INTO public.evento_salida(id,comercio_id,sucursal_id,auditoria_id,tipo,entidad,entidad_id) VALUES(NEW.id,NEW.comercio_id,NEW.sucursal_id,NEW.id,NEW.accion,NEW.entidad,NEW.entidad_id);
 END IF; RETURN NEW;
END; $$;
-- +goose StatementEnd

-- +goose Down
DROP POLICY IF EXISTS auditoria_pedidos_insert ON auditoria;
REVOKE ALL ON FUNCTION siguiente_numero_pedido(uuid,uuid) FROM PUBLIC,app_resto_app;
DROP FUNCTION siguiente_numero_pedido(uuid,uuid);
-- +goose StatementBegin
DO $$
DECLARE definition text;
BEGIN
 SELECT pg_get_functiondef('public.plataforma_operacion(bytea,text,jsonb)'::regprocedure) INTO definition;
 definition:=replace(definition,'jsonb_agg(to_jsonb(s) - ''ultimo_numero_pedido'' ORDER BY','jsonb_agg(to_jsonb(s) ORDER BY');
 EXECUTE definition;
END;
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION registrar_evento_auditoria() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.entidad IN ('comercio','sucursal','miembro_comercio','categoria_producto','producto','variante_producto','oferta_sucursal') THEN
  INSERT INTO public.evento_salida(id,comercio_id,sucursal_id,auditoria_id,tipo,entidad,entidad_id) VALUES(NEW.id,NEW.comercio_id,NEW.sucursal_id,NEW.id,NEW.accion,NEW.entidad,NEW.entidad_id);
 END IF; RETURN NEW;
END; $$;
-- +goose StatementEnd
DROP TABLE item_pedido,pedido,mesa;
ALTER TABLE sucursal DROP COLUMN ultimo_numero_pedido;
