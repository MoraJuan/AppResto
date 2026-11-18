-- name: CrearCuenta :one
WITH p AS (
 UPDATE pedido SET version=version+1,actualizado_en=now()
 WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid
  AND id=sqlc.arg(pedido_id)::uuid AND estado='abierto' AND version=sqlc.arg(version_esperada)::bigint
 RETURNING id,comercio_id,sucursal_id,version
), siguiente AS (
 SELECT coalesce(max(c.numero),0)+1 AS numero FROM cuenta_venta c JOIN p ON p.comercio_id=c.comercio_id AND p.sucursal_id=c.sucursal_id AND p.id=c.pedido_id
), nueva AS (
 INSERT INTO cuenta_venta(id,comercio_id,sucursal_id,pedido_id,estado,total,numero,etiqueta,comensal_nro)
 SELECT sqlc.arg(id)::uuid,p.comercio_id,p.sucursal_id,p.id,'abierta',0,s.numero,sqlc.narg(etiqueta)::text,sqlc.narg(comensal_nro)::int
 FROM p CROSS JOIN siguiente s RETURNING id,pedido_id,estado,total,numero,etiqueta,comensal_nro,version
)
SELECT jsonb_build_object('id',n.id,'pedido_id',n.pedido_id,'numero',n.numero,'etiqueta',n.etiqueta,'comensal_nro',n.comensal_nro,'estado',n.estado,'total',n.total::text,'version',n.version,'version_pedido',(SELECT version FROM p)) FROM nueva n;

-- name: ItemsAsignablesPedido :one
SELECT coalesce(jsonb_agg(jsonb_build_object('item_id',i.id,'cantidad',i.cantidad::text) ORDER BY i.id),'[]'::jsonb)::text
FROM item_pedido i JOIN ronda_pedido r ON r.comercio_id=i.comercio_id AND r.sucursal_id=i.sucursal_id AND r.id=i.ronda_id
WHERE i.comercio_id=sqlc.arg(comercio_id)::uuid AND i.sucursal_id=sqlc.arg(sucursal_id)::uuid AND i.pedido_id=sqlc.arg(pedido_id)::uuid AND i.estado='activo' AND r.estado<>'borrador';

-- name: GuardarAsignaciones :one
WITH p AS MATERIALIZED (
 SELECT id,comercio_id,sucursal_id,version FROM pedido
 WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND id=sqlc.arg(pedido_id)::uuid AND estado='abierto' AND version=sqlc.arg(version_esperada)::bigint
 FOR UPDATE
), cuenta AS MATERIALIZED (
 SELECT c.id,c.comercio_id,c.sucursal_id,c.pedido_id,c.estado FROM cuenta_venta c JOIN p ON p.comercio_id=c.comercio_id AND p.sucursal_id=c.sucursal_id AND p.id=c.pedido_id
 WHERE c.id=sqlc.arg(cuenta_id)::uuid AND c.estado='abierta' FOR UPDATE OF c
), requested AS MATERIALIZED (
 SELECT (x.value->>'item_id')::uuid AS item_id,(x.value->>'cantidad')::numeric(20,6) AS cantidad
 FROM jsonb_array_elements(sqlc.arg(items)::jsonb) x(value)
), valid AS MATERIALIZED (
 SELECT i.id AS item_id,r.cantidad,i.cantidad AS cantidad_origen,i.importe AS importe_origen,
  coalesce((SELECT sum(a.cantidad) FROM asignacion_item_cuenta a WHERE a.comercio_id=i.comercio_id AND a.sucursal_id=i.sucursal_id AND a.item_pedido_id=i.id AND a.cuenta_id<>cuenta.id),0) AS otras_cantidades,
  coalesce((SELECT sum(a.importe) FROM asignacion_item_cuenta a WHERE a.comercio_id=i.comercio_id AND a.sucursal_id=i.sucursal_id AND a.item_pedido_id=i.id AND a.cuenta_id<>cuenta.id),0) AS otros_importes
 FROM requested r JOIN item_pedido i ON i.comercio_id=sqlc.arg(comercio_id)::uuid AND i.sucursal_id=sqlc.arg(sucursal_id)::uuid AND i.id=r.item_id AND i.pedido_id=sqlc.arg(pedido_id)::uuid AND i.estado='activo'
 JOIN cuenta ON true JOIN ronda_pedido rp ON rp.comercio_id=i.comercio_id AND rp.sucursal_id=i.sucursal_id AND rp.id=i.ronda_id AND rp.estado<>'borrador'
 WHERE r.cantidad>0 AND r.cantidad+coalesce((SELECT sum(a.cantidad) FROM asignacion_item_cuenta a WHERE a.comercio_id=i.comercio_id AND a.sucursal_id=i.sucursal_id AND a.item_pedido_id=i.id AND a.cuenta_id<>cuenta.id),0)<=i.cantidad
), prepared AS MATERIALIZED (
 SELECT v.*,CASE WHEN v.otras_cantidades+v.cantidad=v.cantidad_origen THEN v.importe_origen-v.otros_importes ELSE round(v.importe_origen*v.cantidad/v.cantidad_origen,2) END AS importe_asignado
 FROM valid v
), checked AS MATERIALIZED (
 SELECT p.* FROM prepared p
 WHERE p.importe_asignado>=0 AND p.importe_asignado+p.otros_importes<=p.importe_origen
 AND (SELECT count(*) FROM requested)=(SELECT count(*) FROM prepared)
), removed AS (
 DELETE FROM asignacion_item_cuenta a USING cuenta c,item_pedido i
 WHERE a.comercio_id=c.comercio_id AND a.sucursal_id=c.sucursal_id AND a.cuenta_id=c.id
  AND i.comercio_id=a.comercio_id AND i.sucursal_id=a.sucursal_id AND i.id=a.item_pedido_id AND i.pedido_id=c.pedido_id
 RETURNING a.item_pedido_id
), inserted AS (
 INSERT INTO asignacion_item_cuenta(id,comercio_id,sucursal_id,item_pedido_id,cuenta_id,cantidad,importe)
 SELECT gen_random_uuid(),sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid,ch.item_id,cuenta.id,ch.cantidad,ch.importe_asignado FROM checked ch CROSS JOIN cuenta
 RETURNING id,item_pedido_id,cantidad,importe
), bumped AS (
 UPDATE pedido SET version=pedido.version+1,actualizado_en=now() FROM p WHERE pedido.id=p.id RETURNING pedido.version
)
SELECT jsonb_build_object('cuenta_id',cuenta.id,'version_pedido',(SELECT bumped.version FROM bumped),'items',coalesce((SELECT jsonb_agg(jsonb_build_object('item_id',i.item_pedido_id,'cantidad',i.cantidad::text,'importe',i.importe::text) ORDER BY i.item_pedido_id) FROM inserted i),'[]'::jsonb),'total_sin_asignar',coalesce((SELECT to_char(sum(i.importe-coalesce((SELECT sum(a.importe) FROM asignacion_item_cuenta a WHERE a.comercio_id=i.comercio_id AND a.sucursal_id=i.sucursal_id AND a.item_pedido_id=i.id),0)),'FM99999999999999990.00') FROM item_pedido i JOIN ronda_pedido rp ON rp.id=i.ronda_id WHERE i.comercio_id=sqlc.arg(comercio_id)::uuid AND i.sucursal_id=sqlc.arg(sucursal_id)::uuid AND i.pedido_id=sqlc.arg(pedido_id)::uuid AND i.estado='activo' AND rp.estado<>'borrador'),'0.00'))
FROM cuenta WHERE (SELECT count(*) FROM requested)=(SELECT count(*) FROM checked);

-- name: ConfirmarCuentaPorID :one
WITH p AS MATERIALIZED (
 SELECT id,comercio_id,sucursal_id,version FROM pedido WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND id=sqlc.arg(pedido_id)::uuid AND estado='abierto' AND version=sqlc.arg(version_esperada)::bigint FOR UPDATE
), c AS MATERIALIZED (
 SELECT cv.* FROM cuenta_venta cv JOIN p ON p.id=cv.pedido_id AND p.comercio_id=cv.comercio_id AND p.sucursal_id=cv.sucursal_id WHERE cv.id=sqlc.arg(cuenta_id)::uuid AND cv.estado='abierta' FOR UPDATE OF cv
), valid AS MATERIALIZED (
 SELECT c.id,c.pedido_id,c.comercio_id,c.sucursal_id,c.version FROM c
 WHERE NOT EXISTS(SELECT 1 FROM ronda_pedido r WHERE r.comercio_id=c.comercio_id AND r.sucursal_id=c.sucursal_id AND r.pedido_id=c.pedido_id AND r.estado='borrador')
 AND NOT EXISTS(SELECT 1 FROM item_pedido i WHERE i.comercio_id=c.comercio_id AND i.sucursal_id=c.sucursal_id AND i.pedido_id=c.pedido_id AND i.estado='activo' AND EXISTS(SELECT 1 FROM ronda_pedido r WHERE r.comercio_id=i.comercio_id AND r.sucursal_id=i.sucursal_id AND r.id=i.ronda_id AND r.estado<>'borrador') AND ((SELECT coalesce(sum(x.cantidad),0) FROM asignacion_item_cuenta x WHERE x.comercio_id=i.comercio_id AND x.sucursal_id=i.sucursal_id AND x.item_pedido_id=i.id)<>i.cantidad OR (SELECT coalesce(sum(x.importe),0) FROM asignacion_item_cuenta x WHERE x.comercio_id=i.comercio_id AND x.sucursal_id=i.sucursal_id AND x.item_pedido_id=i.id)<>i.importe))
 AND NOT EXISTS(SELECT 1 FROM asignacion_item_cuenta a JOIN item_pedido i ON i.comercio_id=a.comercio_id AND i.sucursal_id=a.sucursal_id AND i.id=a.item_pedido_id WHERE a.comercio_id=c.comercio_id AND a.sucursal_id=c.sucursal_id AND a.cuenta_id=c.id AND (SELECT sum(x.cantidad) FROM asignacion_item_cuenta x WHERE x.comercio_id=a.comercio_id AND x.sucursal_id=a.sucursal_id AND x.item_pedido_id=a.item_pedido_id)<>i.cantidad)
 AND NOT EXISTS(SELECT 1 FROM asignacion_item_cuenta a JOIN item_pedido i ON i.comercio_id=a.comercio_id AND i.sucursal_id=a.sucursal_id AND i.id=a.item_pedido_id WHERE a.comercio_id=c.comercio_id AND a.sucursal_id=c.sucursal_id AND a.cuenta_id=c.id AND (SELECT sum(x.importe) FROM asignacion_item_cuenta x WHERE x.comercio_id=a.comercio_id AND x.sucursal_id=a.sucursal_id AND x.item_pedido_id=a.item_pedido_id)<>i.importe)
), updated AS (
 UPDATE cuenta_venta cv SET estado='confirmada',confirmada_en=now(),version=cv.version+1 FROM valid v WHERE cv.id=v.id RETURNING cv.id,cv.pedido_id,cv.estado,cv.total,cv.numero,cv.etiqueta,cv.comensal_nro,cv.version
), bumped AS (
 UPDATE pedido p SET version=p.version+1,actualizado_en=now() FROM valid v WHERE p.id=v.pedido_id RETURNING p.version
)
SELECT jsonb_build_object('id',u.id,'pedido_id',u.pedido_id,'numero',u.numero,'etiqueta',u.etiqueta,'comensal_nro',u.comensal_nro,'estado',u.estado,'total',u.total::text,'version',u.version,'version_pedido',(SELECT version FROM bumped)) FROM updated u;

-- name: TrasladarConsumo :one
WITH pedidos AS MATERIALIZED (
 SELECT p.id,p.version FROM pedido p WHERE p.comercio_id=sqlc.arg(comercio_id)::uuid AND p.sucursal_id=sqlc.arg(sucursal_id)::uuid AND p.id IN (sqlc.arg(origen_id)::uuid,sqlc.arg(destino_id)::uuid) AND p.estado='abierto' ORDER BY p.id FOR UPDATE
), versiones AS MATERIALIZED (
 SELECT count(*)=2 AND bool_and((id=sqlc.arg(origen_id)::uuid AND version=sqlc.arg(version_origen)::bigint) OR (id=sqlc.arg(destino_id)::uuid AND version=sqlc.arg(version_destino)::bigint)) AS ok FROM pedidos
), cuentas AS MATERIALIZED (
 SELECT c.id,c.pedido_id,c.estado FROM cuenta_venta c JOIN pedidos p ON p.id=c.pedido_id WHERE c.id IN (sqlc.arg(cuenta_origen_id)::uuid,sqlc.arg(cuenta_destino_id)::uuid) ORDER BY c.id FOR UPDATE OF c
), requested AS MATERIALIZED (
 SELECT (x.value->>'item_id')::uuid AS item_id,(x.value->>'cantidad')::numeric(20,6) AS cantidad FROM jsonb_array_elements(sqlc.arg(items)::jsonb) x(value)
), source AS MATERIALIZED (
 SELECT a.id AS asignacion_id,a.item_pedido_id,a.cantidad AS cantidad_actual,a.importe AS importe_actual,r.cantidad,i.pedido_id
 FROM requested r JOIN asignacion_item_cuenta a ON a.comercio_id=sqlc.arg(comercio_id)::uuid AND a.sucursal_id=sqlc.arg(sucursal_id)::uuid AND a.item_pedido_id=r.item_id AND a.cuenta_id=sqlc.arg(cuenta_origen_id)::uuid
 JOIN item_pedido i ON i.comercio_id=a.comercio_id AND i.sucursal_id=a.sucursal_id AND i.id=a.item_pedido_id
 WHERE r.cantidad>0 AND r.cantidad<=a.cantidad
), moved AS MATERIALIZED (
 SELECT s.*,CASE WHEN s.cantidad=s.cantidad_actual THEN s.importe_actual ELSE round(s.importe_actual*s.cantidad/s.cantidad_actual,2) END AS importe_movido FROM source s
), authorized AS MATERIALIZED (
 SELECT m.* FROM moved m CROSS JOIN versiones v
 WHERE v.ok AND (SELECT count(*) FROM cuentas)=2 AND (SELECT bool_and(estado='abierta') FROM cuentas)
 AND EXISTS(SELECT 1 FROM item_pedido i WHERE i.comercio_id=sqlc.arg(comercio_id)::uuid AND i.sucursal_id=sqlc.arg(sucursal_id)::uuid AND i.id=m.item_pedido_id AND i.pedido_id=sqlc.arg(origen_id)::uuid AND i.estado='activo')
 AND NOT EXISTS(SELECT 1 FROM pago pa WHERE pa.cuenta_id IN (sqlc.arg(cuenta_origen_id)::uuid,sqlc.arg(cuenta_destino_id)::uuid))
 AND (SELECT count(*) FROM source)=(SELECT count(*) FROM requested)
), header AS (
 INSERT INTO traslado_consumo(id,comercio_id,sucursal_id,pedido_origen_id,pedido_destino_id,cuenta_origen_id,cuenta_destino_id,actor_id,motivo)
 SELECT sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid,sqlc.arg(origen_id)::uuid,sqlc.arg(destino_id)::uuid,sqlc.arg(cuenta_origen_id)::uuid,sqlc.arg(cuenta_destino_id)::uuid,sqlc.arg(actor_id)::uuid,sqlc.arg(motivo)::text
 WHERE EXISTS(SELECT 1 FROM authorized) AND (SELECT count(*) FROM authorized)=(SELECT count(*) FROM requested)
 RETURNING id
), move_lines AS (
 INSERT INTO traslado_consumo_item(id,comercio_id,sucursal_id,traslado_id,item_pedido_id,cantidad,importe)
 SELECT gen_random_uuid(),sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid,h.id,a.item_pedido_id,a.cantidad,a.importe_movido FROM authorized a CROSS JOIN header h
 RETURNING item_pedido_id,cantidad,importe
), source_update AS (
 DELETE FROM asignacion_item_cuenta a USING authorized m WHERE a.id=m.asignacion_id AND m.cantidad=m.cantidad_actual RETURNING a.item_pedido_id
), source_reduce AS (
 UPDATE asignacion_item_cuenta a SET cantidad=a.cantidad-m.cantidad,importe=a.importe-m.importe_movido,version=a.version+1,actualizado_en=now()
 FROM authorized m WHERE a.id=m.asignacion_id AND m.cantidad<m.cantidad_actual RETURNING a.item_pedido_id
), destination AS (
 INSERT INTO asignacion_item_cuenta(id,comercio_id,sucursal_id,item_pedido_id,cuenta_id,cantidad,importe)
 SELECT gen_random_uuid(),sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid,m.item_pedido_id,sqlc.arg(cuenta_destino_id)::uuid,m.cantidad,m.importe_movido FROM authorized m
 ON CONFLICT(comercio_id,sucursal_id,item_pedido_id,cuenta_id) DO UPDATE SET cantidad=asignacion_item_cuenta.cantidad+excluded.cantidad,importe=asignacion_item_cuenta.importe+excluded.importe,version=asignacion_item_cuenta.version+1,actualizado_en=now()
 RETURNING item_pedido_id
), bumped AS (
 UPDATE pedido p SET version=p.version+1,actualizado_en=now() FROM pedidos l WHERE p.id=l.id RETURNING p.id,p.version
)
SELECT jsonb_build_object('id',h.id,'pedido_origen_id',sqlc.arg(origen_id)::uuid,'pedido_destino_id',sqlc.arg(destino_id)::uuid,'version_origen',(SELECT version FROM bumped WHERE id=sqlc.arg(origen_id)::uuid),'version_destino',(SELECT version FROM bumped WHERE id=sqlc.arg(destino_id)::uuid),'items',coalesce((SELECT jsonb_agg(jsonb_build_object('item_id',item_pedido_id,'cantidad',cantidad::text,'importe',importe::text) ORDER BY item_pedido_id) FROM move_lines),'[]'::jsonb)) FROM header h;
