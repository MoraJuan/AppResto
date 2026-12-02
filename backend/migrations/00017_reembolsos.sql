-- +goose Up
-- A refund returns money: it records neither cash received nor change, even in cash.
ALTER TABLE pago DROP CONSTRAINT pago_efectivo_propina_check;
ALTER TABLE pago ADD CONSTRAINT pago_efectivo_propina_check CHECK(
 (tipo='cobro' AND medio_clase_snapshot='efectivo' AND efectivo_recibido IS NOT NULL AND vuelto IS NOT NULL AND efectivo_recibido>=importe AND vuelto<=efectivo_recibido-importe)
 OR (tipo='cobro' AND medio_clase_snapshot='otro' AND efectivo_recibido IS NULL AND vuelto IS NULL)
 OR (tipo='reembolso' AND efectivo_recibido IS NULL AND vuelto IS NULL));
CREATE INDEX pago_reembolsos ON pago(comercio_id,sucursal_id,pago_original_id) WHERE pago_original_id IS NOT NULL;

-- Every refund locks its original payment, which must be a payment of the same
-- account, and cannot exceed its amount minus the refunds already recorded.
-- The lock serializes concurrent refunds of one payment; each statement below
-- reads with a fresh snapshot, so refunds committed while waiting are counted.
-- +goose StatementBegin
CREATE FUNCTION validar_reembolso_pago() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE original numeric(19,2); reembolsado numeric(19,2);
BEGIN
 SELECT p.importe INTO original FROM public.pago p
  WHERE p.comercio_id=NEW.comercio_id AND p.sucursal_id=NEW.sucursal_id AND p.id=NEW.pago_original_id AND p.tipo='cobro' AND p.cuenta_id=NEW.cuenta_id
  FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'refund original payment not found' USING ERRCODE='23503'; END IF;
 SELECT coalesce(sum(r.importe),0) INTO reembolsado FROM public.pago r
  WHERE r.comercio_id=NEW.comercio_id AND r.sucursal_id=NEW.sucursal_id AND r.pago_original_id=NEW.pago_original_id AND r.tipo='reembolso';
 IF reembolsado+NEW.importe>original THEN RAISE EXCEPTION 'refund exceeds original payment' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER pago_reembolso_validar BEFORE INSERT ON pago FOR EACH ROW WHEN (NEW.tipo='reembolso') EXECUTE FUNCTION validar_reembolso_pago();

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pago WHERE tipo='reembolso') THEN
  RAISE EXCEPTION 'refunds exist; migration 00017 cannot be rolled back without preserving them';
 END IF;
END $$;
-- +goose StatementEnd
DROP TRIGGER pago_reembolso_validar ON pago;
DROP FUNCTION validar_reembolso_pago();
DROP INDEX pago_reembolsos;
ALTER TABLE pago DROP CONSTRAINT pago_efectivo_propina_check;
ALTER TABLE pago ADD CONSTRAINT pago_efectivo_propina_check CHECK((medio_clase_snapshot='efectivo' AND efectivo_recibido IS NOT NULL AND vuelto IS NOT NULL AND efectivo_recibido>=importe AND vuelto<=efectivo_recibido-importe) OR (medio_clase_snapshot='otro' AND efectivo_recibido IS NULL AND vuelto IS NULL));
