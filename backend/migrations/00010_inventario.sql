-- +goose Up
-- Inventory is a signed append-only ledger. Balances are always SUM(cantidad).
ALTER TABLE variante_producto ALTER COLUMN controla_stock SET DEFAULT false;
ALTER TABLE variante_producto DROP CONSTRAINT IF EXISTS variante_producto_controla_stock_check;
ALTER TABLE variante_producto ADD CONSTRAINT variante_stock_flag CHECK(controla_stock IN (true,false));

CREATE TABLE insumo (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL REFERENCES comercio(id), nombre text NOT NULL CHECK(length(btrim(nombre)) BETWEEN 1 AND 120),
 unidad_base text NOT NULL CHECK(length(btrim(unidad_base)) BETWEEN 1 AND 30), stock_minimo numeric(20,6) NOT NULL DEFAULT 0 CHECK(stock_minimo>=0), activo boolean NOT NULL DEFAULT true,
 creado_en timestamptz NOT NULL DEFAULT now(), actualizado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id)
);
CREATE TABLE item_stock (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL REFERENCES comercio(id), sucursal_id uuid NOT NULL,
 variante_id uuid, insumo_id uuid,
 creado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,sucursal_id) REFERENCES sucursal(comercio_id,id),
 FOREIGN KEY(comercio_id,variante_id) REFERENCES variante_producto(comercio_id,id),
 FOREIGN KEY(comercio_id,insumo_id) REFERENCES insumo(comercio_id,id),
 CHECK((variante_id IS NOT NULL)::integer + (insumo_id IS NOT NULL)::integer = 1)
);
CREATE UNIQUE INDEX item_stock_variante ON item_stock(comercio_id,sucursal_id,variante_id) WHERE variante_id IS NOT NULL;
CREATE UNIQUE INDEX item_stock_insumo ON item_stock(comercio_id,sucursal_id,insumo_id) WHERE insumo_id IS NOT NULL;
CREATE TABLE movimiento_stock (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL, item_stock_id uuid NOT NULL,
 tipo text NOT NULL CHECK(tipo IN ('entrada','ajuste','merma','venta','consumo_receta','compra','reversion')),
 cantidad numeric(20,6) NOT NULL CHECK(cantidad<>0), motivo text NOT NULL CHECK(length(btrim(motivo)) BETWEEN 1 AND 500),
 origen_id uuid, item_pedido_id uuid, componente_id uuid, movimiento_original_id uuid,
 registrado_por_id uuid NOT NULL, fecha timestamptz NOT NULL DEFAULT now(), dia_operativo date NOT NULL DEFAULT CURRENT_DATE,
 costo_unitario numeric(19,4) CHECK(costo_unitario IS NULL OR costo_unitario>=0),
 UNIQUE(comercio_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,item_stock_id) REFERENCES item_stock(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,registrado_por_id) REFERENCES miembro_comercio(comercio_id,id),
 FOREIGN KEY(comercio_id,item_pedido_id) REFERENCES item_pedido(comercio_id,id),
 FOREIGN KEY(comercio_id,movimiento_original_id) REFERENCES movimiento_stock(comercio_id,id),
 CHECK((tipo IN ('entrada','compra','reversion') AND cantidad>0) OR (tipo IN ('merma','venta','consumo_receta') AND cantidad<0) OR tipo='ajuste'),
 CHECK((tipo='compra')=(costo_unitario IS NOT NULL)),
 CHECK((tipo='reversion')=(movimiento_original_id IS NOT NULL)),
 CHECK((item_pedido_id IS NULL)=(tipo NOT IN ('venta','consumo_receta')))
);
CREATE UNIQUE INDEX movimiento_stock_origen_unico ON movimiento_stock(comercio_id,tipo,origen_id,item_stock_id) WHERE origen_id IS NOT NULL;
CREATE UNIQUE INDEX movimiento_stock_venta_item ON movimiento_stock(comercio_id,item_pedido_id,item_stock_id) WHERE tipo='venta';
CREATE UNIQUE INDEX movimiento_stock_consumo_item_componente ON movimiento_stock(comercio_id,item_pedido_id,componente_id) WHERE tipo='consumo_receta';
CREATE INDEX movimiento_stock_historial ON movimiento_stock(comercio_id,sucursal_id,item_stock_id,fecha DESC,id DESC);

CREATE TABLE receta_version (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL REFERENCES comercio(id), variante_id uuid NOT NULL,
 numero_version integer NOT NULL CHECK(numero_version>0), activa boolean NOT NULL DEFAULT true,
 creado_por_id uuid NOT NULL, creado_en timestamptz NOT NULL DEFAULT now(),
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,variante_id,numero_version),
 FOREIGN KEY(comercio_id,variante_id) REFERENCES variante_producto(comercio_id,id),
 FOREIGN KEY(comercio_id,creado_por_id) REFERENCES miembro_comercio(comercio_id,id)
);
CREATE UNIQUE INDEX receta_version_vigente ON receta_version(comercio_id,variante_id) WHERE activa;
CREATE TABLE receta_componente (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL REFERENCES comercio(id), receta_id uuid NOT NULL,
 insumo_id uuid NOT NULL, cantidad_por_unidad numeric(20,6) NOT NULL CHECK(cantidad_por_unidad>0),
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,receta_id,insumo_id),
 FOREIGN KEY(comercio_id,receta_id) REFERENCES receta_version(comercio_id,id),
 FOREIGN KEY(comercio_id,insumo_id) REFERENCES insumo(comercio_id,id)
);

-- Records the first successful consumption even when the round has no stock lines.
-- It freezes the recipe set used for that confirmation and prevents later retries
-- from observing a newly activated recipe version.
CREATE TABLE consumo_stock_ronda (
 comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL, ronda_id uuid NOT NULL,
 movimientos integer NOT NULL DEFAULT 0 CHECK(movimientos>=0), recetas jsonb NOT NULL DEFAULT '[]'::jsonb,
 creado_en timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(comercio_id,sucursal_id,ronda_id),
 FOREIGN KEY(comercio_id,sucursal_id) REFERENCES sucursal(comercio_id,id),
 FOREIGN KEY(comercio_id,sucursal_id,ronda_id) REFERENCES ronda_pedido(comercio_id,sucursal_id,id)
);

-- Serialize every ledger insert on its branch item and reject a negative result.
-- Direct UPDATE/DELETE are intentionally unavailable to the app role.
-- +goose StatementBegin
CREATE FUNCTION validar_movimiento_stock() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actual numeric(20,6);
BEGIN
 PERFORM 1 FROM public.item_stock WHERE comercio_id=NEW.comercio_id AND sucursal_id=NEW.sucursal_id AND id=NEW.item_stock_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'stock item not found' USING ERRCODE='23503'; END IF;
 SELECT coalesce(sum(cantidad),0) INTO actual FROM public.movimiento_stock
  WHERE comercio_id=NEW.comercio_id AND sucursal_id=NEW.sucursal_id AND item_stock_id=NEW.item_stock_id;
 IF actual+NEW.cantidad<0 THEN RAISE EXCEPTION 'stock would become negative' USING ERRCODE='23514'; END IF;
 IF NEW.tipo='reversion' AND NOT EXISTS(SELECT 1 FROM public.movimiento_stock m WHERE m.comercio_id=NEW.comercio_id AND m.id=NEW.movimiento_original_id AND m.cantidad<0 AND m.item_stock_id=NEW.item_stock_id AND abs(NEW.cantidad)+coalesce((SELECT sum(r.cantidad) FROM public.movimiento_stock r WHERE r.comercio_id=NEW.comercio_id AND r.movimiento_original_id=m.id),0)<=abs(m.cantidad)) THEN
  RAISE EXCEPTION 'reversal exceeds original movement' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;
$$;
CREATE FUNCTION proteger_libro_stock() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'stock ledger is append only' USING ERRCODE='42501'; END; $$;
-- +goose StatementEnd
CREATE TRIGGER movimiento_stock_validar BEFORE INSERT ON movimiento_stock FOR EACH ROW EXECUTE FUNCTION validar_movimiento_stock();
CREATE TRIGGER movimiento_stock_inmutable BEFORE UPDATE OR DELETE ON movimiento_stock FOR EACH ROW EXECUTE FUNCTION proteger_libro_stock();

-- A round hook for the order module. Call after the round is confirmed and before
-- commit; validation, row locks, ledger writes and order changes share that tx.
-- +goose StatementBegin
CREATE FUNCTION consumir_stock_ronda(p_comercio uuid,p_sucursal uuid,p_ronda uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid; r record; movs integer:=0; dia date; motivo text:='Consumo por confirmación de ronda'; recetas_usadas jsonb;
BEGIN
 IF p_comercio IS DISTINCT FROM nullif(current_setting('app.comercio_id',true),'')::uuid
   OR p_sucursal IS NULL OR p_ronda IS NULL THEN RAISE EXCEPTION 'invalid stock context' USING ERRCODE='42501'; END IF;
 SELECT id INTO actor FROM public.miembro_comercio WHERE comercio_id=p_comercio
  AND usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND activo
  AND rol IN ('propietario','encargado','cajero','mozo') FOR SHARE;
 IF actor IS NULL THEN RAISE EXCEPTION 'stock consumption denied' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.ronda_pedido WHERE comercio_id=p_comercio AND sucursal_id=p_sucursal AND id=p_ronda AND estado='confirmada' FOR UPDATE) THEN
  RAISE EXCEPTION 'round must be confirmed first' USING ERRCODE='23514';
 END IF;
 SELECT movimientos INTO movs FROM public.consumo_stock_ronda WHERE comercio_id=p_comercio AND sucursal_id=p_sucursal AND ronda_id=p_ronda;
 IF FOUND THEN RETURN movs; END IF;
 movs:=0;
 INSERT INTO public.consumo_stock_ronda(comercio_id,sucursal_id,ronda_id) VALUES(p_comercio,p_sucursal,p_ronda);
 SELECT (clock_timestamp() AT TIME ZONE zona_horaria)::date INTO dia FROM public.sucursal WHERE comercio_id=p_comercio AND id=p_sucursal;
 SELECT coalesce(jsonb_agg(jsonb_build_object('variante_id',rv.variante_id,'receta_id',rv.id,'numero_version',rv.numero_version) ORDER BY rv.variante_id),'[]'::jsonb)
 INTO recetas_usadas FROM public.receta_version rv WHERE rv.comercio_id=p_comercio AND rv.activa AND EXISTS(
  SELECT 1 FROM public.item_pedido it WHERE it.comercio_id=p_comercio AND it.sucursal_id=p_sucursal AND it.ronda_id=p_ronda AND it.estado='activo' AND it.variante_id=rv.variante_id);
 UPDATE public.consumo_stock_ronda SET recetas=recetas_usadas WHERE comercio_id=p_comercio AND sucursal_id=p_sucursal AND ronda_id=p_ronda;
 -- Missing branch ledgers start at zero; the later balance check still blocks
 -- consumption until a documented receipt or adjustment supplies stock.
 INSERT INTO public.item_stock(id,comercio_id,sucursal_id,variante_id)
 SELECT gen_random_uuid(),p_comercio,p_sucursal,v.id FROM public.item_pedido it
 JOIN public.variante_producto v ON v.comercio_id=it.comercio_id AND v.id=it.variante_id AND v.controla_stock
 JOIN public.producto p ON p.comercio_id=v.comercio_id AND p.id=v.producto_id AND p.tipo='reventa'
 WHERE it.comercio_id=p_comercio AND it.sucursal_id=p_sucursal AND it.ronda_id=p_ronda AND it.estado='activo'
 ON CONFLICT(comercio_id,sucursal_id,variante_id) WHERE variante_id IS NOT NULL DO NOTHING;
 INSERT INTO public.item_stock(id,comercio_id,sucursal_id,insumo_id)
 SELECT gen_random_uuid(),p_comercio,p_sucursal,c.insumo_id FROM public.item_pedido it
 JOIN public.receta_version rv ON rv.comercio_id=it.comercio_id AND rv.variante_id=it.variante_id AND rv.activa
 JOIN public.receta_componente c ON c.comercio_id=rv.comercio_id AND c.receta_id=rv.id
 WHERE it.comercio_id=p_comercio AND it.sucursal_id=p_sucursal AND it.ronda_id=p_ronda AND it.estado='activo'
 ON CONFLICT(comercio_id,sucursal_id,insumo_id) WHERE insumo_id IS NOT NULL DO NOTHING;
 IF EXISTS(SELECT 1 FROM public.item_pedido it JOIN public.variante_producto v ON v.comercio_id=it.comercio_id AND v.id=it.variante_id JOIN public.producto p ON p.comercio_id=v.comercio_id AND p.id=v.producto_id LEFT JOIN public.item_stock st ON st.comercio_id=it.comercio_id AND st.sucursal_id=it.sucursal_id AND st.variante_id=it.variante_id WHERE it.comercio_id=p_comercio AND it.sucursal_id=p_sucursal AND it.ronda_id=p_ronda AND it.estado='activo' AND p.tipo='reventa' AND v.controla_stock AND st.id IS NULL) THEN
  RAISE EXCEPTION 'controlled variant has no stock ledger for branch' USING ERRCODE='23503';
 END IF;
 IF EXISTS(SELECT 1 FROM public.item_pedido it JOIN public.receta_version rv ON rv.comercio_id=it.comercio_id AND rv.variante_id=it.variante_id AND rv.activa JOIN public.receta_componente c ON c.comercio_id=rv.comercio_id AND c.receta_id=rv.id LEFT JOIN public.item_stock st ON st.comercio_id=it.comercio_id AND st.sucursal_id=it.sucursal_id AND st.insumo_id=c.insumo_id WHERE it.comercio_id=p_comercio AND it.sucursal_id=p_sucursal AND it.ronda_id=p_ronda AND it.estado='activo' AND st.id IS NULL) THEN
  RAISE EXCEPTION 'recipe ingredient has no stock ledger for branch' USING ERRCODE='23503';
 END IF;
 -- Resolve all sale and recipe requirements, lock stock rows in deterministic UUID order.
 FOR r IN
  WITH req AS (
   SELECT it.id AS item_id, st.id AS stock_id, -it.cantidad AS qty, NULL::uuid AS component_id, 'venta'::text AS tipo
    FROM public.item_pedido it JOIN public.item_stock st ON st.comercio_id=it.comercio_id AND st.sucursal_id=it.sucursal_id AND st.variante_id=it.variante_id
    JOIN public.variante_producto v ON v.comercio_id=it.comercio_id AND v.id=it.variante_id AND v.controla_stock JOIN public.producto p ON p.comercio_id=v.comercio_id AND p.id=v.producto_id AND p.tipo='reventa'
    WHERE it.comercio_id=p_comercio AND it.sucursal_id=p_sucursal AND it.ronda_id=p_ronda AND it.estado='activo'
   UNION ALL
   SELECT it.id, st.id, -(it.cantidad*c.cantidad_por_unidad), c.id, 'consumo_receta'
    FROM public.item_pedido it JOIN public.receta_version rv ON rv.comercio_id=it.comercio_id AND rv.variante_id=it.variante_id AND rv.activa
    JOIN public.receta_componente c ON c.comercio_id=rv.comercio_id AND c.receta_id=rv.id
    JOIN public.item_stock st ON st.comercio_id=it.comercio_id AND st.sucursal_id=it.sucursal_id AND st.insumo_id=c.insumo_id
    WHERE it.comercio_id=p_comercio AND it.sucursal_id=p_sucursal AND it.ronda_id=p_ronda AND it.estado='activo'
  ) SELECT * FROM req ORDER BY stock_id,item_id,component_id
 LOOP
  PERFORM 1 FROM public.item_stock WHERE id=r.stock_id AND comercio_id=p_comercio AND sucursal_id=p_sucursal FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'recipe component is not stocked at branch' USING ERRCODE='23503'; END IF;
 END LOOP;
 -- Check all requirements before appending any movement; transaction remains atomic regardless.
 FOR r IN
  WITH req AS (
   SELECT st.id stock_id,-it.cantidad qty FROM public.item_pedido it JOIN public.item_stock st ON st.comercio_id=it.comercio_id AND st.sucursal_id=it.sucursal_id AND st.variante_id=it.variante_id JOIN public.variante_producto v ON v.comercio_id=it.comercio_id AND v.id=it.variante_id AND v.controla_stock JOIN public.producto p ON p.comercio_id=v.comercio_id AND p.id=v.producto_id AND p.tipo='reventa' WHERE it.comercio_id=p_comercio AND it.sucursal_id=p_sucursal AND it.ronda_id=p_ronda AND it.estado='activo'
   UNION ALL SELECT st.id,-(it.cantidad*c.cantidad_por_unidad) FROM public.item_pedido it JOIN public.receta_version rv ON rv.comercio_id=it.comercio_id AND rv.variante_id=it.variante_id AND rv.activa JOIN public.receta_componente c ON c.comercio_id=rv.comercio_id AND c.receta_id=rv.id JOIN public.item_stock st ON st.comercio_id=it.comercio_id AND st.sucursal_id=it.sucursal_id AND st.insumo_id=c.insumo_id WHERE it.comercio_id=p_comercio AND it.sucursal_id=p_sucursal AND it.ronda_id=p_ronda AND it.estado='activo'
  ) SELECT stock_id,sum(qty) qty FROM req GROUP BY stock_id ORDER BY stock_id
 LOOP
  IF (SELECT coalesce(sum(cantidad),0)+r.qty FROM public.movimiento_stock WHERE comercio_id=p_comercio AND sucursal_id=p_sucursal AND item_stock_id=r.stock_id)<0 THEN
   RAISE EXCEPTION 'insufficient stock' USING ERRCODE='23514';
  END IF;
 END LOOP;
 FOR r IN
  WITH req AS (
   SELECT it.id item_id,st.id stock_id,-it.cantidad qty,NULL::uuid component_id,'venta'::text tipo FROM public.item_pedido it JOIN public.item_stock st ON st.comercio_id=it.comercio_id AND st.sucursal_id=it.sucursal_id AND st.variante_id=it.variante_id JOIN public.variante_producto v ON v.comercio_id=it.comercio_id AND v.id=it.variante_id AND v.controla_stock JOIN public.producto p ON p.comercio_id=v.comercio_id AND p.id=v.producto_id AND p.tipo='reventa' WHERE it.comercio_id=p_comercio AND it.sucursal_id=p_sucursal AND it.ronda_id=p_ronda AND it.estado='activo'
   UNION ALL SELECT it.id,st.id,-(it.cantidad*c.cantidad_por_unidad),c.id,'consumo_receta'::text FROM public.item_pedido it JOIN public.receta_version rv ON rv.comercio_id=it.comercio_id AND rv.variante_id=it.variante_id AND rv.activa JOIN public.receta_componente c ON c.comercio_id=rv.comercio_id AND c.receta_id=rv.id JOIN public.item_stock st ON st.comercio_id=it.comercio_id AND st.sucursal_id=it.sucursal_id AND st.insumo_id=c.insumo_id WHERE it.comercio_id=p_comercio AND it.sucursal_id=p_sucursal AND it.ronda_id=p_ronda AND it.estado='activo'
  ) SELECT * FROM req ORDER BY stock_id,item_id,component_id
 LOOP
  IF r.tipo='venta' THEN
   INSERT INTO public.movimiento_stock(id,comercio_id,sucursal_id,item_stock_id,tipo,cantidad,motivo,item_pedido_id,registrado_por_id,dia_operativo)
   VALUES(gen_random_uuid(),p_comercio,p_sucursal,r.stock_id,r.tipo,r.qty,motivo,r.item_id,actor,dia) ON CONFLICT DO NOTHING;
  ELSE
   INSERT INTO public.movimiento_stock(id,comercio_id,sucursal_id,item_stock_id,tipo,cantidad,motivo,item_pedido_id,componente_id,registrado_por_id,dia_operativo)
   VALUES(gen_random_uuid(),p_comercio,p_sucursal,r.stock_id,r.tipo,r.qty,motivo,r.item_id,r.component_id,actor,dia) ON CONFLICT DO NOTHING;
  END IF;
  IF FOUND THEN movs:=movs+1; END IF;
 END LOOP;
 UPDATE public.consumo_stock_ronda SET movimientos=movs WHERE comercio_id=p_comercio AND sucursal_id=p_sucursal AND ronda_id=p_ronda;
 RETURN movs;
END;
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION consumir_stock_ronda(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION consumir_stock_ronda(uuid,uuid,uuid) TO app_resto_app;

-- RLS and least privilege.
-- +goose StatementBegin
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['insumo','item_stock','movimiento_stock','receta_version','receta_componente','consumo_stock_ronda'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY %I_read ON %I FOR SELECT TO app_resto_app USING(comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND acceso_comercio(comercio_id))',t,t);
 EXECUTE format('CREATE POLICY %I_admin_write ON %I FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND administra_catalogo(comercio_id)) WITH CHECK(comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND administra_catalogo(comercio_id))',t,t);
 END LOOP; END $$;
-- +goose StatementEnd
GRANT SELECT,INSERT ON insumo,item_stock,receta_version,receta_componente,consumo_stock_ronda TO app_resto_app;
GRANT UPDATE(nombre,unidad_base,stock_minimo,activo,actualizado_en) ON insumo TO app_resto_app;
GRANT UPDATE(activa) ON receta_version TO app_resto_app;
GRANT UPDATE(controla_stock,actualizado_en) ON variante_producto TO app_resto_app;
GRANT SELECT,INSERT ON movimiento_stock TO app_resto_app;
CREATE POLICY auditoria_inventario_insert ON auditoria FOR INSERT TO app_resto_app WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND entidad IN ('insumo','item_stock','movimiento_stock','receta_version','compra') AND EXISTS(SELECT 1 FROM miembro_comercio m WHERE m.comercio_id=auditoria.comercio_id AND m.id=actor_id AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo AND m.rol IN ('propietario','encargado')));

-- +goose Down
DROP POLICY IF EXISTS auditoria_inventario_insert ON auditoria;
DROP FUNCTION consumir_stock_ronda(uuid,uuid,uuid);
DROP TRIGGER movimiento_stock_inmutable ON movimiento_stock; DROP TRIGGER movimiento_stock_validar ON movimiento_stock;
DROP FUNCTION proteger_libro_stock(); DROP FUNCTION validar_movimiento_stock();
DROP TABLE IF EXISTS consumo_stock_ronda,receta_componente,receta_version,movimiento_stock,item_stock,insumo;
UPDATE variante_producto SET controla_stock=false WHERE controla_stock;
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE variante_producto DROP CONSTRAINT IF EXISTS variante_stock_flag;
ALTER TABLE variante_producto ADD CONSTRAINT variante_producto_controla_stock_check CHECK(NOT controla_stock);
