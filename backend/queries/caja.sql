-- name: CajaActual :one
SELECT coalesce((SELECT jsonb_build_object('id',ss.id,'sesion_id',ss.id,'caja_id',c.id,'nombre',c.nombre,'abierta_en',ss.abierta_en,'saldo_inicial',ss.saldo_inicial::text,'efectivo_esperado',(ss.saldo_inicial+coalesce((SELECT sum(md.importe_firmado) FROM movimiento_dinero md WHERE md.sesion_caja_id=ss.id AND md.medio='efectivo'),0))::text,'version',ss.version) FROM sesion_caja ss JOIN caja c ON c.comercio_id=ss.comercio_id AND c.sucursal_id=ss.sucursal_id AND c.id=ss.caja_id WHERE ss.comercio_id=sqlc.arg(comercio_id)::uuid AND ss.sucursal_id=sqlc.arg(sucursal_id)::uuid AND ss.cerrada_en IS NULL ORDER BY ss.abierta_en DESC LIMIT 1),'null'::jsonb);

-- name: AbrirCaja :one
INSERT INTO sesion_caja(id,comercio_id,sucursal_id,caja_id,abierta_por_id,saldo_inicial,dia_operativo)
SELECT sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid,c.id,sqlc.arg(actor_id)::uuid,sqlc.arg(saldo_inicial)::text::numeric,
 CASE WHEN (now() AT TIME ZONE s.zona_horaria)::time<s.corte_dia_operativo THEN (now() AT TIME ZONE s.zona_horaria)::date-1 ELSE (now() AT TIME ZONE s.zona_horaria)::date END
FROM caja c JOIN sucursal s ON s.comercio_id=c.comercio_id AND s.id=c.sucursal_id WHERE c.comercio_id=sqlc.arg(comercio_id)::uuid AND c.sucursal_id=sqlc.arg(sucursal_id)::uuid AND c.activo
AND NOT EXISTS(SELECT 1 FROM sesion_caja ss WHERE ss.comercio_id=c.comercio_id AND ss.sucursal_id=c.sucursal_id AND ss.caja_id=c.id AND ss.cerrada_en IS NULL)
ORDER BY c.nombre,c.id LIMIT 1
RETURNING jsonb_build_object('id',id,'sesion_id',id,'caja_id',caja_id,'abierta_en',abierta_en,'saldo_inicial',saldo_inicial::text,'efectivo_esperado',saldo_inicial::text,'version',version);

-- name: CerrarCaja :execrows
UPDATE sesion_caja SET cerrada_en=now(),cerrada_por_id=sqlc.arg(actor_id)::uuid,efectivo_declarado=sqlc.arg(efectivo_declarado)::text::numeric,version=version+1
WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND id=sqlc.arg(sesion_id)::uuid AND cerrada_en IS NULL AND version=sqlc.arg(version_esperada)::bigint;

-- name: ConfirmarCuenta :one
WITH p AS (UPDATE pedido SET version=version+1,actualizado_en=now() WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND id=sqlc.arg(pedido_id)::uuid AND estado='abierto' AND version=sqlc.arg(version_esperada)::bigint AND NOT EXISTS(SELECT 1 FROM ronda_pedido r WHERE r.pedido_id=pedido.id AND r.estado='borrador') RETURNING id,comercio_id,sucursal_id), c AS (
 INSERT INTO cuenta_venta(id,comercio_id,sucursal_id,pedido_id,estado,total)
 SELECT sqlc.arg(id)::uuid,p.comercio_id,p.sucursal_id,p.id,'confirmada',coalesce(sum(i.importe),0)::numeric(19,2)
 FROM p LEFT JOIN item_pedido i ON i.comercio_id=p.comercio_id AND i.sucursal_id=p.sucursal_id AND i.pedido_id=p.id AND i.estado='activo' AND EXISTS(SELECT 1 FROM ronda_pedido r WHERE r.id=i.ronda_id AND r.estado<>'borrador') GROUP BY p.comercio_id,p.sucursal_id,p.id
 RETURNING id,pedido_id,estado,total,version)
SELECT jsonb_build_object('id',c.id,'estado',c.estado,'total',c.total::text,'abonado','0.00','saldo',c.total::text,'version',c.version) FROM c;

-- name: ResumenCuenta :one
SELECT jsonb_build_object('id',c.id,'estado',c.estado,'total',c.total::text,'abonado',coalesce((SELECT sum(CASE WHEN p.tipo='cobro' THEN p.importe ELSE -p.importe END) FROM pago p WHERE p.cuenta_id=c.id),0)::numeric(19,2)::text,'saldo',(c.total-coalesce((SELECT sum(CASE WHEN p.tipo='cobro' THEN p.importe ELSE -p.importe END) FROM pago p WHERE p.cuenta_id=c.id),0))::numeric(19,2)::text,'version',c.version)
FROM cuenta_venta c WHERE c.comercio_id=sqlc.arg(comercio_id)::uuid AND c.sucursal_id=sqlc.arg(sucursal_id)::uuid AND c.pedido_id=sqlc.arg(pedido_id)::uuid;

-- name: RegistrarPagos :one
WITH pedido_lock AS (
 SELECT id FROM pedido WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND id=sqlc.arg(pedido_id)::uuid AND estado='abierto' AND version=sqlc.arg(version_esperada)::bigint FOR UPDATE
), cuenta_lock AS (
 SELECT c.* FROM cuenta_venta c JOIN pedido_lock p ON p.id=c.pedido_id WHERE c.estado='confirmada' FOR UPDATE OF c
), sesion_lock AS (
 SELECT ss.id FROM sesion_caja ss JOIN cuenta_lock c ON c.comercio_id=ss.comercio_id AND c.sucursal_id=ss.sucursal_id WHERE ss.cerrada_en IS NULL ORDER BY ss.abierta_en DESC LIMIT 1 FOR UPDATE OF ss
), requested AS (
 SELECT (v.value->>'id')::uuid AS id,v.value->>'medio' AS medio,v.value->>'importe' AS importe,v.value->>'efectivo_recibido' AS efectivo_recibido FROM jsonb_array_elements(sqlc.arg(pagos)::jsonb) AS v(value)
), prior AS (
 SELECT coalesce(sum(CASE WHEN pp.tipo='cobro' THEN pp.importe ELSE -pp.importe END),0) AS abonado FROM pago pp JOIN cuenta_lock c ON c.id=pp.cuenta_id
), totals AS (
 SELECT c.id,c.pedido_id,c.comercio_id,c.sucursal_id,c.total,c.version,s.id AS sesion_id,prior.abonado,coalesce((SELECT sum(r.importe::numeric) FROM requested r),0) AS nuevo
 FROM cuenta_lock c LEFT JOIN sesion_lock s ON true CROSS JOIN prior
), valid AS (
 SELECT totals.* FROM totals
 WHERE (totals.sesion_id IS NOT NULL OR jsonb_array_length(sqlc.arg(pagos)::jsonb)=0)
 AND totals.total-totals.abonado>=totals.nuevo
 AND (NOT sqlc.arg(cerrar)::boolean OR totals.total-totals.abonado=totals.nuevo)
 AND NOT EXISTS(SELECT 1 FROM requested r WHERE r.importe::numeric<=0 OR r.medio NOT IN ('efectivo','debito','credito','transferencia','billetera') OR r.medio='efectivo' AND (r.efectivo_recibido IS NULL OR r.efectivo_recibido::numeric<r.importe::numeric))
), inserted AS (
 INSERT INTO pago(id,comercio_id,sucursal_id,cuenta_id,sesion_caja_id,registrado_por_id,medio,importe,efectivo_recibido,vuelto,dia_operativo)
 SELECT r.id,v.comercio_id,v.sucursal_id,v.id,v.sesion_id,sqlc.arg(actor_id)::uuid,r.medio,r.importe::numeric,CASE WHEN r.medio='efectivo' THEN r.efectivo_recibido::numeric ELSE NULL END,CASE WHEN r.medio='efectivo' THEN r.efectivo_recibido::numeric-r.importe::numeric ELSE NULL END,CASE WHEN (now() AT TIME ZONE su.zona_horaria)::time<su.corte_dia_operativo THEN (now() AT TIME ZONE su.zona_horaria)::date-1 ELSE (now() AT TIME ZONE su.zona_horaria)::date END
 FROM requested r CROSS JOIN valid v JOIN sucursal su ON su.comercio_id=v.comercio_id AND su.id=v.sucursal_id RETURNING id,cuenta_id,medio,importe,efectivo_recibido,vuelto
), moved AS (
 INSERT INTO movimiento_dinero(id,comercio_id,sucursal_id,sesion_caja_id,pago_id,medio,importe_firmado,registrado_por_id,dia_operativo)
 SELECT gen_random_uuid(),v.comercio_id,v.sucursal_id,v.sesion_id,i.id,i.medio,i.importe,sqlc.arg(actor_id)::uuid,CASE WHEN (now() AT TIME ZONE su.zona_horaria)::time<su.corte_dia_operativo THEN (now() AT TIME ZONE su.zona_horaria)::date-1 ELSE (now() AT TIME ZONE su.zona_horaria)::date END FROM inserted i CROSS JOIN valid v JOIN sucursal su ON su.comercio_id=v.comercio_id AND su.id=v.sucursal_id RETURNING pago_id
), updated AS (
 UPDATE cuenta_venta c SET version=c.version+1,estado=CASE WHEN sqlc.arg(cerrar)::boolean THEN 'cerrada' ELSE c.estado END,cerrada_en=CASE WHEN sqlc.arg(cerrar)::boolean THEN now() ELSE c.cerrada_en END FROM valid v WHERE c.id=v.id RETURNING c.id,c.pedido_id,c.estado,c.total,c.version
), updated_pedido AS (
 UPDATE pedido p SET version=p.version+1,estado=CASE WHEN sqlc.arg(cerrar)::boolean THEN 'cerrado' ELSE p.estado END,cerrado_en=CASE WHEN sqlc.arg(cerrar)::boolean THEN now() ELSE p.cerrado_en END,actualizado_en=now() FROM valid v WHERE p.id=v.pedido_id RETURNING p.id,p.version
)
SELECT jsonb_build_object('id',u.id,'estado',u.estado,'total',u.total::text,'abonado',((SELECT v.abonado FROM valid v)+(SELECT coalesce(sum(i.importe),0) FROM inserted i))::numeric(19,2)::text,'saldo',greatest(u.total-(SELECT v.abonado FROM valid v)-(SELECT coalesce(sum(i.importe),0) FROM inserted i),0)::numeric(19,2)::text,'version',u.version,'version_pedido',p.version,'pagos',coalesce((SELECT jsonb_agg(jsonb_build_object('id',i.id,'medio',i.medio,'importe',i.importe::text,'efectivo_recibido',i.efectivo_recibido::text,'vuelto',i.vuelto::text) ORDER BY i.id) FROM inserted i),'[]'::jsonb)) FROM updated u JOIN updated_pedido p ON p.id=u.pedido_id;
