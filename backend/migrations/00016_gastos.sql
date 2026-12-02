-- +goose Up
-- Paid expenses (Docs/Base.md, "Caja y gastos"). Each expense is recorded together
-- with exactly one negative cash-book movement in an open cash session; a revert is
-- a positive compensation that references that movement. Neither row is ever edited.
CREATE TABLE gasto (
 id uuid PRIMARY KEY, comercio_id uuid NOT NULL, sucursal_id uuid NOT NULL,
 concepto text NOT NULL CHECK(length(btrim(concepto)) BETWEEN 1 AND 160),
 -- The list of categories is controlled by the application; the column only guards its shape.
 categoria text NOT NULL CHECK(categoria ~ '^[a-z_]{1,40}$'),
 importe numeric(19,2) NOT NULL CHECK(importe>0),
 medio text NOT NULL CHECK(length(medio) BETWEEN 1 AND 80),
 medio_pago_id uuid NOT NULL,
 medio_nombre_snapshot text NOT NULL,
 medio_clase_snapshot text NOT NULL CHECK(medio_clase_snapshot IN ('efectivo','otro')),
 registrado_por_id uuid NOT NULL,
 fecha timestamptz NOT NULL DEFAULT now(),
 dia_operativo date NOT NULL,
 UNIQUE(comercio_id,id), UNIQUE(comercio_id,sucursal_id,id),
 FOREIGN KEY(comercio_id,sucursal_id) REFERENCES sucursal(comercio_id,id),
 FOREIGN KEY(comercio_id,medio_pago_id) REFERENCES medio_pago(comercio_id,id),
 FOREIGN KEY(comercio_id,registrado_por_id) REFERENCES miembro_comercio(comercio_id,id)
);
CREATE INDEX gasto_fecha ON gasto(comercio_id,sucursal_id,fecha DESC,id DESC);
CREATE INDEX gasto_categoria_dia ON gasto(comercio_id,sucursal_id,categoria,dia_operativo);

-- The cash book references the expense, and a compensation references the movement it reverts.
ALTER TABLE movimiento_dinero ADD CONSTRAINT movimiento_dinero_branch_id_unique UNIQUE(comercio_id,sucursal_id,id);
ALTER TABLE movimiento_dinero ADD COLUMN gasto_id uuid, ADD COLUMN reversion_de_id uuid,
 ADD CONSTRAINT movimiento_dinero_gasto_fk FOREIGN KEY(comercio_id,sucursal_id,gasto_id) REFERENCES gasto(comercio_id,sucursal_id,id),
 ADD CONSTRAINT movimiento_dinero_reversion_fk FOREIGN KEY(comercio_id,sucursal_id,reversion_de_id) REFERENCES movimiento_dinero(comercio_id,sucursal_id,id);
ALTER TABLE movimiento_dinero DROP CONSTRAINT movimiento_dinero_origen_check, DROP CONSTRAINT movimiento_dinero_origen_tipo_check;
ALTER TABLE movimiento_dinero ADD CONSTRAINT movimiento_dinero_origen_tipo_check CHECK(origen_tipo IN ('pago','manual','gasto')),
 ADD CONSTRAINT movimiento_dinero_origen_check CHECK(
  (origen_tipo='pago' AND pago_id IS NOT NULL AND gasto_id IS NULL AND reversion_de_id IS NULL AND motivo IS NULL)
  OR (origen_tipo='manual' AND pago_id IS NULL AND gasto_id IS NULL AND reversion_de_id IS NULL AND motivo IS NOT NULL)
  OR (origen_tipo='gasto' AND pago_id IS NULL AND gasto_id IS NOT NULL AND motivo IS NOT NULL
      AND ((reversion_de_id IS NULL AND importe_firmado<0) OR (reversion_de_id IS NOT NULL AND importe_firmado>0))));
-- One movement per expense and at most one compensation per movement.
CREATE UNIQUE INDEX movimiento_dinero_gasto_unique ON movimiento_dinero(comercio_id,sucursal_id,gasto_id) WHERE gasto_id IS NOT NULL AND reversion_de_id IS NULL;
CREATE UNIQUE INDEX movimiento_dinero_reversion_unique ON movimiento_dinero(comercio_id,sucursal_id,reversion_de_id) WHERE reversion_de_id IS NOT NULL;

-- Checked at commit so the expense and its movement can be written by the same statement.
-- +goose StatementBegin
CREATE FUNCTION validar_movimiento_gasto() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE g public.gasto%ROWTYPE; original public.movimiento_dinero%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.sesion_caja s WHERE s.comercio_id=NEW.comercio_id AND s.sucursal_id=NEW.sucursal_id AND s.id=NEW.sesion_caja_id AND s.cerrada_en IS NULL) THEN
  RAISE EXCEPTION 'expense movements need an open cash session' USING ERRCODE='23514';
 END IF;
 SELECT * INTO g FROM public.gasto WHERE comercio_id=NEW.comercio_id AND sucursal_id=NEW.sucursal_id AND id=NEW.gasto_id;
 IF NOT FOUND OR NEW.medio_pago_id<>g.medio_pago_id THEN
  RAISE EXCEPTION 'expense movement does not match its expense' USING ERRCODE='23514';
 END IF;
 IF NEW.reversion_de_id IS NULL THEN
  IF NEW.importe_firmado <> -g.importe THEN
   RAISE EXCEPTION 'expense movement must take the expense amount out' USING ERRCODE='23514';
  END IF;
 ELSE
  SELECT * INTO original FROM public.movimiento_dinero WHERE comercio_id=NEW.comercio_id AND sucursal_id=NEW.sucursal_id AND id=NEW.reversion_de_id;
  IF NOT FOUND OR original.gasto_id IS DISTINCT FROM NEW.gasto_id OR original.reversion_de_id IS NOT NULL OR NEW.importe_firmado <> -original.importe_firmado THEN
   RAISE EXCEPTION 'expense compensation must exactly offset the original movement' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NULL;
END; $$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER movimiento_dinero_gasto_valido AFTER INSERT ON movimiento_dinero DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW WHEN (NEW.gasto_id IS NOT NULL) EXECUTE FUNCTION validar_movimiento_gasto();
-- +goose StatementBegin
CREATE FUNCTION exigir_movimiento_gasto() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.movimiento_dinero m WHERE m.comercio_id=NEW.comercio_id AND m.sucursal_id=NEW.sucursal_id AND m.gasto_id=NEW.id AND m.reversion_de_id IS NULL) THEN
  RAISE EXCEPTION 'an expense must be recorded with its cash movement' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END; $$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER gasto_con_movimiento AFTER INSERT ON gasto DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION exigir_movimiento_gasto();

-- Expenses are an append-only book: no UPDATE or DELETE for the application role.
ALTER TABLE gasto ENABLE ROW LEVEL SECURITY; ALTER TABLE gasto FORCE ROW LEVEL SECURITY;
CREATE POLICY gasto_read ON gasto FOR SELECT TO app_resto_app USING(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND acceso_comercio(comercio_id));
CREATE POLICY gasto_write ON gasto FOR INSERT TO app_resto_app WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND s02_financial_write(comercio_id));
GRANT SELECT,INSERT ON gasto TO app_resto_app;
CREATE POLICY auditoria_gasto_insert ON auditoria FOR INSERT TO app_resto_app WITH CHECK(comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid AND entidad='gasto' AND EXISTS(SELECT 1 FROM miembro_comercio m WHERE m.comercio_id=auditoria.comercio_id AND m.id=actor_id AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo AND m.rol IN ('propietario','encargado','cajero')));

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM gasto) OR EXISTS(SELECT 1 FROM movimiento_dinero WHERE origen_tipo='gasto') THEN
  RAISE EXCEPTION 'expense history exists; migration 00016 cannot be rolled back without an explicit archive';
 END IF;
END $$;
-- +goose StatementEnd
DROP POLICY auditoria_gasto_insert ON auditoria;
DROP TRIGGER movimiento_dinero_gasto_valido ON movimiento_dinero;
DROP FUNCTION validar_movimiento_gasto();
DROP INDEX movimiento_dinero_gasto_unique, movimiento_dinero_reversion_unique;
ALTER TABLE movimiento_dinero DROP CONSTRAINT movimiento_dinero_origen_check, DROP CONSTRAINT movimiento_dinero_origen_tipo_check;
ALTER TABLE movimiento_dinero DROP CONSTRAINT movimiento_dinero_reversion_fk, DROP CONSTRAINT movimiento_dinero_gasto_fk, DROP COLUMN reversion_de_id, DROP COLUMN gasto_id;
ALTER TABLE movimiento_dinero DROP CONSTRAINT movimiento_dinero_branch_id_unique;
ALTER TABLE movimiento_dinero ADD CONSTRAINT movimiento_dinero_origen_tipo_check CHECK(origen_tipo IN ('pago','manual')),
 ADD CONSTRAINT movimiento_dinero_origen_check CHECK((origen_tipo='pago' AND pago_id IS NOT NULL AND motivo IS NULL) OR (origen_tipo='manual' AND pago_id IS NULL AND motivo IS NOT NULL));
DROP TABLE gasto;
DROP FUNCTION exigir_movimiento_gasto();
