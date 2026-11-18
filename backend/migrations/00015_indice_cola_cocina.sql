-- +goose Up
-- Kitchen queue (query Comandas): rounds that still have an active item to prepare or hand off.
CREATE INDEX item_pedido_cola_cocina ON item_pedido(comercio_id,sucursal_id,ronda_id,sector_id)
 WHERE estado='activo' AND estado_cocina IN ('sin_enviar','pendiente','en_preparacion','listo');

-- +goose Down
DROP INDEX item_pedido_cola_cocina;
