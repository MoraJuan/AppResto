-- +goose Up
ALTER TABLE categoria_producto ADD COLUMN categoria_padre_id uuid,
 ADD CONSTRAINT categoria_producto_padre_fk FOREIGN KEY(comercio_id,categoria_padre_id) REFERENCES categoria_producto(comercio_id,id),
 ADD CONSTRAINT categoria_producto_no_autopadre CHECK(categoria_padre_id IS NULL OR categoria_padre_id<>id);
ALTER TABLE producto DROP CONSTRAINT producto_tipo_check;
ALTER TABLE producto ADD CONSTRAINT producto_tipo_check CHECK(tipo IN ('elaborado','reventa','combo'));

CREATE TABLE producto_combo (
 comercio_id uuid NOT NULL, producto_id uuid NOT NULL, version bigint NOT NULL DEFAULT 1 CHECK(version>0),
 actualizado_en timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(comercio_id,producto_id),
 FOREIGN KEY(comercio_id,producto_id) REFERENCES producto(comercio_id,id)
);
CREATE TABLE producto_combo_componente (
 comercio_id uuid NOT NULL, producto_combo_id uuid NOT NULL, variante_id uuid NOT NULL,
 cantidad_por_combo numeric(20,6) NOT NULL CHECK(cantidad_por_combo>0),
 PRIMARY KEY(comercio_id,producto_combo_id,variante_id),
 FOREIGN KEY(comercio_id,producto_combo_id) REFERENCES producto_combo(comercio_id,producto_id) ON DELETE CASCADE,
 FOREIGN KEY(comercio_id,variante_id) REFERENCES variante_producto(comercio_id,id)
);
CREATE TABLE item_combo_componente_snapshot (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL, item_pedido_id uuid NOT NULL,
 variante_id uuid NOT NULL, nombre_snapshot text NOT NULL, cantidad numeric(20,6) NOT NULL CHECK(cantidad>0),
 UNIQUE(comercio_id,sucursal_id,item_pedido_id,variante_id),
 FOREIGN KEY(comercio_id,sucursal_id,item_pedido_id) REFERENCES item_pedido(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,variante_id) REFERENCES variante_producto(comercio_id,id)
);
CREATE INDEX item_combo_snapshot_item ON item_combo_componente_snapshot(comercio_id,sucursal_id,item_pedido_id);
CREATE TABLE item_combo_receta_snapshot (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL, item_pedido_id uuid NOT NULL,
 variante_id uuid NOT NULL, receta_version_id uuid NOT NULL, numero_version integer NOT NULL,
 componente_receta_id uuid NOT NULL, insumo_id uuid NOT NULL, cantidad numeric(20,6) NOT NULL CHECK(cantidad>0),
 UNIQUE(comercio_id,sucursal_id,item_pedido_id,componente_receta_id),
 FOREIGN KEY(comercio_id,sucursal_id,item_pedido_id) REFERENCES item_pedido(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,receta_version_id) REFERENCES receta_version(comercio_id,id),
 FOREIGN KEY(comercio_id,componente_receta_id) REFERENCES receta_componente(comercio_id,id),
 FOREIGN KEY(comercio_id,insumo_id) REFERENCES insumo(comercio_id,id)
);

CREATE TABLE favorito_producto (
 comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL, miembro_id uuid NOT NULL, producto_id uuid NOT NULL,
 creado_en timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(comercio_id,sucursal_id,miembro_id,producto_id),
 FOREIGN KEY(comercio_id,sucursal_id) REFERENCES sucursal(comercio_id,id),
 FOREIGN KEY(comercio_id,miembro_id) REFERENCES miembro_comercio(comercio_id,id),
 FOREIGN KEY(comercio_id,producto_id) REFERENCES producto(comercio_id,id)
);

-- Enforce a single subcategory level and prevent turning a parent with children into a child.
-- +goose StatementBegin
CREATE FUNCTION validar_padre_categoria() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.categoria_padre_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.categoria_producto p WHERE p.comercio_id=NEW.comercio_id AND p.id=NEW.categoria_padre_id AND p.categoria_padre_id IS NOT NULL) THEN
  RAISE EXCEPTION 'category nesting is limited to one subcategory level' USING ERRCODE='23514';
 END IF;
 IF NEW.categoria_padre_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.categoria_producto c WHERE c.comercio_id=NEW.comercio_id AND c.categoria_padre_id=NEW.id) THEN
  RAISE EXCEPTION 'category with subcategories cannot become a subcategory' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER categoria_padre_nivel BEFORE INSERT OR UPDATE OF categoria_padre_id ON categoria_producto FOR EACH ROW EXECUTE FUNCTION validar_padre_categoria();

CREATE FUNCTION validar_componente_combo() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.producto p WHERE p.comercio_id=NEW.comercio_id AND p.id=NEW.producto_combo_id AND p.tipo='combo' AND p.activo)
 OR NOT EXISTS(SELECT 1 FROM public.variante_producto v JOIN public.producto p ON p.comercio_id=v.comercio_id AND p.id=v.producto_id WHERE v.comercio_id=NEW.comercio_id AND v.id=NEW.variante_id AND v.activo AND p.activo AND p.tipo<>'combo') THEN
  RAISE EXCEPTION 'combo components must be active, non-combo variants in the same commerce' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER producto_combo_component_valid BEFORE INSERT OR UPDATE ON producto_combo_componente FOR EACH ROW EXECUTE FUNCTION validar_componente_combo();

CREATE FUNCTION rechazar_stock_combo_padre() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.variante_producto v WHERE v.comercio_id=NEW.comercio_id AND v.producto_id=NEW.id AND v.controla_stock)
 OR EXISTS(SELECT 1 FROM public.receta_version rv JOIN public.variante_producto v ON v.comercio_id=rv.comercio_id AND v.id=rv.variante_id WHERE rv.comercio_id=NEW.comercio_id AND v.producto_id=NEW.id AND rv.activa) THEN
  RAISE EXCEPTION 'combo parent cannot have stock control or an active recipe' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER producto_combo_stock_guard BEFORE UPDATE OF tipo ON producto FOR EACH ROW WHEN(NEW.tipo='combo') EXECUTE FUNCTION rechazar_stock_combo_padre();
CREATE FUNCTION rechazar_control_stock_combo() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.controla_stock AND EXISTS(SELECT 1 FROM public.producto p WHERE p.comercio_id=NEW.comercio_id AND p.id=NEW.producto_id AND p.tipo='combo') THEN
  RAISE EXCEPTION 'combo parent cannot have stock control' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER variante_combo_stock_guard BEFORE INSERT OR UPDATE OF controla_stock,producto_id ON variante_producto FOR EACH ROW EXECUTE FUNCTION rechazar_control_stock_combo();
CREATE FUNCTION rechazar_receta_combo_padre() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.activa AND EXISTS(SELECT 1 FROM public.variante_producto v JOIN public.producto p ON p.comercio_id=v.comercio_id AND p.id=v.producto_id WHERE v.comercio_id=NEW.comercio_id AND v.id=NEW.variante_id AND p.tipo='combo') THEN
  RAISE EXCEPTION 'combo parent cannot have an active recipe' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER receta_combo_stock_guard BEFORE INSERT OR UPDATE OF activa,variante_id ON receta_version FOR EACH ROW EXECUTE FUNCTION rechazar_receta_combo_padre();
-- +goose StatementEnd

-- Snapshot the composition before publishing the command. Any stock failure rolls it back with the round.
-- +goose StatementBegin
CREATE FUNCTION snapshot_combo_ronda() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.estado='confirmada' AND OLD.estado='borrador' THEN
  INSERT INTO public.item_combo_componente_snapshot(id,comercio_id,sucursal_id,item_pedido_id,variante_id,nombre_snapshot,cantidad)
  SELECT gen_random_uuid(),i.comercio_id,i.sucursal_id,i.id,cc.variante_id,p.nombre||' - '||v.nombre,i.cantidad*cc.cantidad_por_combo
  FROM public.item_pedido i JOIN public.variante_producto cv ON cv.comercio_id=i.comercio_id AND cv.id=i.variante_id
  JOIN public.producto combo ON combo.comercio_id=cv.comercio_id AND combo.id=cv.producto_id AND combo.tipo='combo'
  JOIN public.producto_combo_componente cc ON cc.comercio_id=combo.comercio_id AND cc.producto_combo_id=combo.id
  JOIN public.variante_producto v ON v.comercio_id=cc.comercio_id AND v.id=cc.variante_id
  JOIN public.producto p ON p.comercio_id=v.comercio_id AND p.id=v.producto_id
  WHERE i.comercio_id=NEW.comercio_id AND i.sucursal_id=NEW.sucursal_id AND i.ronda_id=NEW.id AND i.estado='activo';
  INSERT INTO public.item_combo_receta_snapshot(id,comercio_id,sucursal_id,item_pedido_id,variante_id,receta_version_id,numero_version,componente_receta_id,insumo_id,cantidad)
  SELECT gen_random_uuid(),s.comercio_id,s.sucursal_id,s.item_pedido_id,s.variante_id,rv.id,rv.numero_version,rc.id,rc.insumo_id,s.cantidad*rc.cantidad_por_unidad
  FROM public.item_combo_componente_snapshot s JOIN public.receta_version rv ON rv.comercio_id=s.comercio_id AND rv.variante_id=s.variante_id AND rv.activa
  JOIN public.receta_componente rc ON rc.comercio_id=rv.comercio_id AND rc.receta_id=rv.id
  WHERE s.comercio_id=NEW.comercio_id AND s.sucursal_id=NEW.sucursal_id AND EXISTS(SELECT 1 FROM public.item_pedido i WHERE i.comercio_id=s.comercio_id AND i.sucursal_id=s.sucursal_id AND i.id=s.item_pedido_id AND i.ronda_id=NEW.id AND i.estado='activo');
  IF EXISTS(SELECT 1 FROM public.item_pedido i JOIN public.variante_producto v ON v.comercio_id=i.comercio_id AND v.id=i.variante_id JOIN public.producto p ON p.comercio_id=v.comercio_id AND p.id=v.producto_id AND p.tipo='combo' WHERE i.comercio_id=NEW.comercio_id AND i.sucursal_id=NEW.sucursal_id AND i.ronda_id=NEW.id AND i.estado='activo' AND NOT EXISTS(SELECT 1 FROM public.item_combo_componente_snapshot s WHERE s.comercio_id=i.comercio_id AND s.sucursal_id=i.sucursal_id AND s.item_pedido_id=i.id)) THEN
   RAISE EXCEPTION 'combo has no configured components' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER ronda_snapshot_combo BEFORE UPDATE OF estado ON ronda_pedido FOR EACH ROW EXECUTE FUNCTION snapshot_combo_ronda();
-- +goose StatementEnd

-- Add a second idempotent stock hook for combo snapshots. orders calls the base
-- and this hook in the same transaction so either both commit or neither does.
CREATE TABLE consumo_stock_combo_ronda (
 comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL, ronda_id uuid NOT NULL,
 movimientos integer NOT NULL DEFAULT 0 CHECK(movimientos>=0), recetas jsonb NOT NULL DEFAULT '[]'::jsonb,
 creado_en timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(comercio_id,sucursal_id,ronda_id),
 FOREIGN KEY(comercio_id,sucursal_id,ronda_id) REFERENCES ronda_pedido(comercio_id,sucursal_id,id)
);
ALTER TABLE consumo_stock_combo_ronda ENABLE ROW LEVEL SECURITY;
ALTER TABLE consumo_stock_combo_ronda FORCE ROW LEVEL SECURITY;
CREATE POLICY consumo_stock_combo_read ON consumo_stock_combo_ronda FOR SELECT TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND acceso_comercio(comercio_id));
GRANT SELECT ON consumo_stock_combo_ronda TO app_resto_app;

-- +goose StatementBegin
CREATE FUNCTION consumir_stock_combo_ronda(p_comercio uuid,p_sucursal uuid,p_ronda uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid; r record; movs integer:=0; dia date; motivo text:='Consumo por confirmación de combo'; recetas_usadas jsonb;
BEGIN
 IF p_comercio IS DISTINCT FROM nullif(current_setting('app.comercio_id',true),'')::uuid OR p_sucursal IS NULL OR p_ronda IS NULL THEN RAISE EXCEPTION 'invalid stock context' USING ERRCODE='42501'; END IF;
 SELECT id INTO actor FROM public.miembro_comercio WHERE comercio_id=p_comercio AND usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND activo AND rol IN ('propietario','encargado','cajero','mozo') FOR SHARE;
 IF actor IS NULL THEN RAISE EXCEPTION 'stock consumption denied' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.ronda_pedido WHERE comercio_id=p_comercio AND sucursal_id=p_sucursal AND id=p_ronda AND estado='confirmada' FOR UPDATE) THEN RAISE EXCEPTION 'round must be confirmed first' USING ERRCODE='23514'; END IF;
 SELECT movimientos INTO movs FROM public.consumo_stock_combo_ronda WHERE comercio_id=p_comercio AND sucursal_id=p_sucursal AND ronda_id=p_ronda;
 IF FOUND THEN RETURN movs; END IF;
 movs:=0;
 INSERT INTO public.consumo_stock_combo_ronda(comercio_id,sucursal_id,ronda_id) VALUES(p_comercio,p_sucursal,p_ronda) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN SELECT movimientos INTO movs FROM public.consumo_stock_combo_ronda WHERE comercio_id=p_comercio AND sucursal_id=p_sucursal AND ronda_id=p_ronda; RETURN movs; END IF;
 SELECT (clock_timestamp() AT TIME ZONE zona_horaria)::date INTO dia FROM public.sucursal WHERE comercio_id=p_comercio AND id=p_sucursal;
 SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('variante_id',s.variante_id,'receta_id',s.receta_version_id,'numero_version',s.numero_version) ORDER BY jsonb_build_object('variante_id',s.variante_id,'receta_id',s.receta_version_id,'numero_version',s.numero_version)),'[]'::jsonb) INTO recetas_usadas
 FROM public.item_combo_receta_snapshot s JOIN public.item_pedido i ON i.comercio_id=s.comercio_id AND i.sucursal_id=s.sucursal_id AND i.id=s.item_pedido_id
 WHERE i.comercio_id=p_comercio AND i.sucursal_id=p_sucursal AND i.ronda_id=p_ronda AND i.estado='activo';
 UPDATE public.consumo_stock_combo_ronda SET recetas=recetas_usadas WHERE comercio_id=p_comercio AND sucursal_id=p_sucursal AND ronda_id=p_ronda;
 INSERT INTO public.item_stock(id,comercio_id,sucursal_id,variante_id)
 SELECT gen_random_uuid(),p_comercio,p_sucursal,cs.variante_id FROM public.item_combo_componente_snapshot cs
 JOIN public.item_pedido i ON i.comercio_id=cs.comercio_id AND i.sucursal_id=cs.sucursal_id AND i.id=cs.item_pedido_id
 JOIN public.variante_producto v ON v.comercio_id=cs.comercio_id AND v.id=cs.variante_id AND v.controla_stock
 JOIN public.producto pr ON pr.comercio_id=v.comercio_id AND pr.id=v.producto_id AND pr.tipo='reventa'
 WHERE i.comercio_id=p_comercio AND i.sucursal_id=p_sucursal AND i.ronda_id=p_ronda AND i.estado='activo'
 ON CONFLICT(comercio_id,sucursal_id,variante_id) WHERE variante_id IS NOT NULL DO NOTHING;
 INSERT INTO public.item_stock(id,comercio_id,sucursal_id,insumo_id)
 SELECT gen_random_uuid(),p_comercio,p_sucursal,cs.insumo_id FROM public.item_combo_receta_snapshot cs
 JOIN public.item_pedido i ON i.comercio_id=cs.comercio_id AND i.sucursal_id=cs.sucursal_id AND i.id=cs.item_pedido_id
 WHERE i.comercio_id=p_comercio AND i.sucursal_id=p_sucursal AND i.ronda_id=p_ronda AND i.estado='activo'
 ON CONFLICT(comercio_id,sucursal_id,insumo_id) WHERE insumo_id IS NOT NULL DO NOTHING;
 FOR r IN
  WITH req AS (
   SELECT st.id stock_id FROM public.item_combo_componente_snapshot cs JOIN public.item_pedido i ON i.comercio_id=cs.comercio_id AND i.sucursal_id=cs.sucursal_id AND i.id=cs.item_pedido_id JOIN public.variante_producto v ON v.comercio_id=cs.comercio_id AND v.id=cs.variante_id AND v.controla_stock JOIN public.producto p ON p.comercio_id=v.comercio_id AND p.id=v.producto_id AND p.tipo='reventa' JOIN public.item_stock st ON st.comercio_id=cs.comercio_id AND st.sucursal_id=cs.sucursal_id AND st.variante_id=cs.variante_id WHERE i.comercio_id=p_comercio AND i.sucursal_id=p_sucursal AND i.ronda_id=p_ronda AND i.estado='activo'
   UNION SELECT st.id FROM public.item_combo_receta_snapshot cs JOIN public.item_pedido i ON i.comercio_id=cs.comercio_id AND i.sucursal_id=cs.sucursal_id AND i.id=cs.item_pedido_id JOIN public.item_stock st ON st.comercio_id=cs.comercio_id AND st.sucursal_id=cs.sucursal_id AND st.insumo_id=cs.insumo_id WHERE i.comercio_id=p_comercio AND i.sucursal_id=p_sucursal AND i.ronda_id=p_ronda AND i.estado='activo'
  ) SELECT DISTINCT stock_id FROM req ORDER BY stock_id
 LOOP
  PERFORM 1 FROM public.item_stock WHERE id=r.stock_id AND comercio_id=p_comercio AND sucursal_id=p_sucursal FOR UPDATE;
 END LOOP;
 FOR r IN
  WITH req AS (
   SELECT st.id stock_id,-cs.cantidad qty FROM public.item_combo_componente_snapshot cs JOIN public.item_pedido i ON i.comercio_id=cs.comercio_id AND i.sucursal_id=cs.sucursal_id AND i.id=cs.item_pedido_id JOIN public.variante_producto v ON v.comercio_id=cs.comercio_id AND v.id=cs.variante_id AND v.controla_stock JOIN public.producto p ON p.comercio_id=v.comercio_id AND p.id=v.producto_id AND p.tipo='reventa' JOIN public.item_stock st ON st.comercio_id=cs.comercio_id AND st.sucursal_id=cs.sucursal_id AND st.variante_id=cs.variante_id WHERE i.comercio_id=p_comercio AND i.sucursal_id=p_sucursal AND i.ronda_id=p_ronda AND i.estado='activo'
   UNION ALL SELECT st.id,-cs.cantidad FROM public.item_combo_receta_snapshot cs JOIN public.item_pedido i ON i.comercio_id=cs.comercio_id AND i.sucursal_id=cs.sucursal_id AND i.id=cs.item_pedido_id JOIN public.item_stock st ON st.comercio_id=cs.comercio_id AND st.sucursal_id=cs.sucursal_id AND st.insumo_id=cs.insumo_id WHERE i.comercio_id=p_comercio AND i.sucursal_id=p_sucursal AND i.ronda_id=p_ronda AND i.estado='activo'
  ) SELECT stock_id,sum(qty) qty FROM req GROUP BY stock_id ORDER BY stock_id
 LOOP
  IF (SELECT coalesce(sum(cantidad),0)+r.qty FROM public.movimiento_stock WHERE comercio_id=p_comercio AND sucursal_id=p_sucursal AND item_stock_id=r.stock_id)<0 THEN RAISE EXCEPTION 'insufficient stock' USING ERRCODE='23514'; END IF;
 END LOOP;
 FOR r IN
  WITH req AS (
   SELECT i.id item_id,st.id stock_id,-cs.cantidad qty,NULL::uuid component_id,'venta'::text tipo FROM public.item_combo_componente_snapshot cs JOIN public.item_pedido i ON i.comercio_id=cs.comercio_id AND i.sucursal_id=cs.sucursal_id AND i.id=cs.item_pedido_id JOIN public.variante_producto v ON v.comercio_id=cs.comercio_id AND v.id=cs.variante_id AND v.controla_stock JOIN public.producto p ON p.comercio_id=v.comercio_id AND p.id=v.producto_id AND p.tipo='reventa' JOIN public.item_stock st ON st.comercio_id=cs.comercio_id AND st.sucursal_id=cs.sucursal_id AND st.variante_id=cs.variante_id WHERE i.comercio_id=p_comercio AND i.sucursal_id=p_sucursal AND i.ronda_id=p_ronda AND i.estado='activo'
   UNION ALL SELECT i.id,st.id,-cs.cantidad,cs.componente_receta_id,'consumo_receta'::text FROM public.item_combo_receta_snapshot cs JOIN public.item_pedido i ON i.comercio_id=cs.comercio_id AND i.sucursal_id=cs.sucursal_id AND i.id=cs.item_pedido_id JOIN public.item_stock st ON st.comercio_id=cs.comercio_id AND st.sucursal_id=cs.sucursal_id AND st.insumo_id=cs.insumo_id WHERE i.comercio_id=p_comercio AND i.sucursal_id=p_sucursal AND i.ronda_id=p_ronda AND i.estado='activo'
  ) SELECT * FROM req ORDER BY stock_id,item_id,component_id
 LOOP
  IF r.tipo='venta' THEN
   INSERT INTO public.movimiento_stock(id,comercio_id,sucursal_id,item_stock_id,tipo,cantidad,motivo,item_pedido_id,registrado_por_id,dia_operativo) VALUES(gen_random_uuid(),p_comercio,p_sucursal,r.stock_id,'venta',r.qty,motivo,r.item_id,actor,dia) ON CONFLICT DO NOTHING;
  ELSE
   INSERT INTO public.movimiento_stock(id,comercio_id,sucursal_id,item_stock_id,tipo,cantidad,motivo,item_pedido_id,componente_id,registrado_por_id,dia_operativo) VALUES(gen_random_uuid(),p_comercio,p_sucursal,r.stock_id,'consumo_receta',r.qty,motivo,r.item_id,r.component_id,actor,dia) ON CONFLICT DO NOTHING;
  END IF;
  IF FOUND THEN movs:=movs+1; END IF;
 END LOOP;
 UPDATE public.consumo_stock_combo_ronda SET movimientos=movs WHERE comercio_id=p_comercio AND sucursal_id=p_sucursal AND ronda_id=p_ronda;
 RETURN movs;
END; $$;

-- +goose StatementEnd
REVOKE ALL ON FUNCTION consumir_stock_combo_ronda(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION consumir_stock_combo_ronda(uuid,uuid,uuid) TO app_resto_app;

-- RLS and least privilege for new branch-scoped records.
-- +goose StatementBegin
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['producto_combo','producto_combo_componente','item_combo_componente_snapshot','item_combo_receta_snapshot','favorito_producto'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY %I_read ON %I FOR SELECT TO app_resto_app USING(comercio_id=nullif(current_setting(''app.comercio_id'',true),'''')::uuid AND acceso_comercio(comercio_id))',t,t);
 END LOOP;
END $$;
-- +goose StatementEnd
CREATE POLICY producto_combo_admin_write ON producto_combo FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND administra_catalogo(comercio_id)) WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND administra_catalogo(comercio_id));
CREATE POLICY producto_combo_componente_admin_write ON producto_combo_componente FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND administra_catalogo(comercio_id)) WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND administra_catalogo(comercio_id));
CREATE POLICY item_combo_snapshot_write ON item_combo_componente_snapshot FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND s02_policy_write(comercio_id,false)) WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND s02_policy_write(comercio_id,false));
CREATE POLICY item_combo_recipe_snapshot_write ON item_combo_receta_snapshot FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND s02_policy_write(comercio_id,false)) WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND s02_policy_write(comercio_id,false));
CREATE POLICY favorito_producto_write ON favorito_producto FOR ALL TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND acceso_comercio(comercio_id)) WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND acceso_comercio(comercio_id) AND EXISTS(SELECT 1 FROM miembro_comercio m WHERE m.comercio_id=favorito_producto.comercio_id AND m.id=favorito_producto.miembro_id AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo));
GRANT SELECT,INSERT,UPDATE,DELETE ON producto_combo,producto_combo_componente,favorito_producto TO app_resto_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON item_combo_componente_snapshot,item_combo_receta_snapshot TO app_resto_app;
GRANT UPDATE(categoria_padre_id) ON categoria_producto TO app_resto_app;

CREATE POLICY auditoria_catalogo_extra_insert ON auditoria FOR INSERT TO app_resto_app WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND entidad IN ('producto_combo','favorito_producto','categoria_producto') AND EXISTS(SELECT 1 FROM miembro_comercio m WHERE m.comercio_id=auditoria.comercio_id AND m.id=actor_id AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo));
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION registrar_evento_auditoria() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.entidad IN ('comercio','sucursal','miembro_comercio','categoria_producto','producto','variante_producto','oferta_sucursal','mesa','pedido','item_pedido','salon','ronda_pedido','comanda','cuenta_venta','pago','caja','sesion_caja','asignacion_item_cuenta','traslado_consumo','propina_pago','sector_cocina','grupo_modificador','opcion_modificador','producto_combo','favorito_producto') THEN
  INSERT INTO public.evento_salida(id,comercio_id,sucursal_id,auditoria_id,tipo,entidad,entidad_id) VALUES(NEW.id,NEW.comercio_id,NEW.sucursal_id,NEW.id,NEW.accion,NEW.entidad,NEW.entidad_id);
 END IF; RETURN NEW;
END; $$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM producto_combo_componente) OR EXISTS(SELECT 1 FROM item_combo_componente_snapshot) OR EXISTS(SELECT 1 FROM item_combo_receta_snapshot) OR EXISTS(SELECT 1 FROM consumo_stock_combo_ronda) OR EXISTS(SELECT 1 FROM favorito_producto) OR EXISTS(SELECT 1 FROM categoria_producto WHERE categoria_padre_id IS NOT NULL) THEN
  RAISE EXCEPTION 'catalog extensions have history; 00012 cannot be rolled back without an explicit archive';
 END IF;
END $$;
-- +goose StatementEnd
DROP POLICY auditoria_catalogo_extra_insert ON auditoria;
DROP POLICY favorito_producto_write ON favorito_producto;
DROP POLICY item_combo_recipe_snapshot_write ON item_combo_receta_snapshot;
DROP POLICY item_combo_snapshot_write ON item_combo_componente_snapshot;
DROP POLICY producto_combo_componente_admin_write ON producto_combo_componente;
DROP POLICY producto_combo_admin_write ON producto_combo;
DROP TRIGGER ronda_snapshot_combo ON ronda_pedido;
DROP TRIGGER receta_combo_stock_guard ON receta_version;
DROP TRIGGER variante_combo_stock_guard ON variante_producto;
DROP TRIGGER producto_combo_stock_guard ON producto;
DROP TRIGGER producto_combo_component_valid ON producto_combo_componente;
DROP TRIGGER categoria_padre_nivel ON categoria_producto;
DROP FUNCTION consumir_stock_combo_ronda(uuid,uuid,uuid);
DROP FUNCTION snapshot_combo_ronda(),rechazar_receta_combo_padre(),rechazar_control_stock_combo(),rechazar_stock_combo_padre(),validar_componente_combo(),validar_padre_categoria();
DROP TABLE favorito_producto,consumo_stock_combo_ronda,item_combo_receta_snapshot,item_combo_componente_snapshot,producto_combo_componente,producto_combo;
ALTER TABLE producto DROP CONSTRAINT producto_tipo_check;
ALTER TABLE producto ADD CONSTRAINT producto_tipo_check CHECK(tipo IN ('elaborado','reventa'));
ALTER TABLE categoria_producto DROP CONSTRAINT categoria_producto_no_autopadre,DROP CONSTRAINT categoria_producto_padre_fk,DROP COLUMN categoria_padre_id;
