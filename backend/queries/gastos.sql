-- name: RegistrarGasto :one
WITH sesion AS MATERIALIZED (
 SELECT ss.id,ss.comercio_id,ss.sucursal_id FROM sesion_caja ss
 WHERE ss.comercio_id=sqlc.arg(comercio_id)::uuid AND ss.sucursal_id=sqlc.arg(sucursal_id)::uuid AND ss.id=sqlc.arg(sesion_id)::uuid AND ss.cerrada_en IS NULL AND ss.version=sqlc.arg(version_esperada)::bigint
 FOR UPDATE
), medio AS MATERIALIZED (
 SELECT m.id,m.codigo,m.nombre,m.clase FROM medio_pago m WHERE m.comercio_id=sqlc.arg(comercio_id)::uuid AND m.id=sqlc.arg(medio_id)::uuid AND m.activo
), dia AS MATERIALIZED (
 SELECT CASE WHEN (now() AT TIME ZONE su.zona_horaria)::time<su.corte_dia_operativo THEN (now() AT TIME ZONE su.zona_horaria)::date-1 ELSE (now() AT TIME ZONE su.zona_horaria)::date END AS dia_operativo
 FROM sucursal su WHERE su.comercio_id=sqlc.arg(comercio_id)::uuid AND su.id=sqlc.arg(sucursal_id)::uuid
), nuevo AS (
 INSERT INTO gasto(id,comercio_id,sucursal_id,concepto,categoria,importe,medio,medio_pago_id,medio_nombre_snapshot,medio_clase_snapshot,registrado_por_id,dia_operativo)
 SELECT sqlc.arg(id)::uuid,s.comercio_id,s.sucursal_id,sqlc.arg(concepto)::text,sqlc.arg(categoria)::text,sqlc.arg(importe)::text::numeric,m.codigo,m.id,m.nombre,m.clase,sqlc.arg(actor_id)::uuid,d.dia_operativo
 FROM sesion s CROSS JOIN medio m CROSS JOIN dia d
 RETURNING id,comercio_id,sucursal_id,concepto,importe,medio,medio_pago_id,medio_nombre_snapshot,medio_clase_snapshot,registrado_por_id,dia_operativo
), movimiento AS (
 INSERT INTO movimiento_dinero(id,comercio_id,sucursal_id,sesion_caja_id,pago_id,gasto_id,medio,medio_pago_id,medio_nombre_snapshot,medio_clase_snapshot,origen_tipo,motivo,importe_firmado,registrado_por_id,dia_operativo)
 SELECT sqlc.arg(movimiento_id)::uuid,g.comercio_id,g.sucursal_id,s.id,NULL,g.id,g.medio,g.medio_pago_id,g.medio_nombre_snapshot,g.medio_clase_snapshot,'gasto',g.concepto,-g.importe,g.registrado_por_id,g.dia_operativo
 FROM nuevo g CROSS JOIN sesion s
 RETURNING id,comercio_id,sucursal_id,sesion_caja_id
), bumped AS (
 UPDATE sesion_caja ss SET version=ss.version+1 FROM movimiento mv WHERE ss.comercio_id=mv.comercio_id AND ss.sucursal_id=mv.sucursal_id AND ss.id=mv.sesion_caja_id RETURNING ss.version
)
SELECT jsonb_build_object('id',g.id,'movimiento_id',mv.id,'sesion_id',mv.sesion_caja_id,'version_sesion',b.version) FROM nuevo g CROSS JOIN movimiento mv CROSS JOIN bumped b;

-- name: RevertirGasto :one
WITH original AS MATERIALIZED (
 SELECT md.id,md.comercio_id,md.sucursal_id,md.gasto_id,md.medio,md.medio_pago_id,md.medio_nombre_snapshot,md.medio_clase_snapshot,md.importe_firmado
 FROM movimiento_dinero md
 WHERE md.comercio_id=sqlc.arg(comercio_id)::uuid AND md.sucursal_id=sqlc.arg(sucursal_id)::uuid AND md.gasto_id=sqlc.arg(gasto_id)::uuid AND md.reversion_de_id IS NULL
 FOR UPDATE
), sesion AS MATERIALIZED (
 SELECT ss.id FROM sesion_caja ss WHERE ss.comercio_id=sqlc.arg(comercio_id)::uuid AND ss.sucursal_id=sqlc.arg(sucursal_id)::uuid AND ss.cerrada_en IS NULL
 ORDER BY ss.abierta_en DESC LIMIT 1 FOR UPDATE
), dia AS MATERIALIZED (
 SELECT CASE WHEN (now() AT TIME ZONE su.zona_horaria)::time<su.corte_dia_operativo THEN (now() AT TIME ZONE su.zona_horaria)::date-1 ELSE (now() AT TIME ZONE su.zona_horaria)::date END AS dia_operativo
 FROM sucursal su WHERE su.comercio_id=sqlc.arg(comercio_id)::uuid AND su.id=sqlc.arg(sucursal_id)::uuid
), inserted AS (
 INSERT INTO movimiento_dinero(id,comercio_id,sucursal_id,sesion_caja_id,pago_id,gasto_id,reversion_de_id,medio,medio_pago_id,medio_nombre_snapshot,medio_clase_snapshot,origen_tipo,motivo,importe_firmado,registrado_por_id,dia_operativo)
 SELECT sqlc.arg(id)::uuid,o.comercio_id,o.sucursal_id,s.id,NULL,o.gasto_id,o.id,o.medio,o.medio_pago_id,o.medio_nombre_snapshot,o.medio_clase_snapshot,'gasto',sqlc.arg(motivo)::text,-o.importe_firmado,sqlc.arg(actor_id)::uuid,d.dia_operativo
 FROM original o CROSS JOIN sesion s CROSS JOIN dia d
 WHERE NOT EXISTS(SELECT 1 FROM movimiento_dinero r WHERE r.comercio_id=o.comercio_id AND r.sucursal_id=o.sucursal_id AND r.reversion_de_id=o.id)
 RETURNING id,comercio_id,sucursal_id,sesion_caja_id
), bumped AS (
 UPDATE sesion_caja ss SET version=ss.version+1 FROM inserted i WHERE ss.comercio_id=i.comercio_id AND ss.sucursal_id=i.sucursal_id AND ss.id=i.sesion_caja_id RETURNING ss.version
)
SELECT jsonb_build_object('movimiento_id',i.id,'sesion_id',i.sesion_caja_id,'version_sesion',b.version) FROM inserted i CROSS JOIN bumped b;

-- name: GastoDetalle :one
SELECT jsonb_build_object('id',g.id,'concepto',g.concepto,'categoria',g.categoria,'importe',g.importe::text,'medio_id',g.medio_pago_id,'medio_nombre_snapshot',g.medio_nombre_snapshot,'medio_clase_snapshot',g.medio_clase_snapshot,'registrado_por_id',g.registrado_por_id,'responsable_nombre',u.nombre,'fecha',to_char(g.fecha AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'dia_operativo',g.dia_operativo,'sesion_caja_id',mo.sesion_caja_id,'movimiento_id',mo.id,'estado',CASE WHEN rv.id IS NULL THEN 'vigente' ELSE 'revertido' END,
 'reversion',CASE WHEN rv.id IS NULL THEN NULL ELSE jsonb_build_object('movimiento_id',rv.id,'fecha',rv.fecha,'motivo',rv.motivo,'registrado_por_id',rv.registrado_por_id,'sesion_caja_id',rv.sesion_caja_id) END)
FROM gasto g
JOIN movimiento_dinero mo ON mo.comercio_id=g.comercio_id AND mo.sucursal_id=g.sucursal_id AND mo.gasto_id=g.id AND mo.reversion_de_id IS NULL
LEFT JOIN movimiento_dinero rv ON rv.comercio_id=mo.comercio_id AND rv.sucursal_id=mo.sucursal_id AND rv.reversion_de_id=mo.id
LEFT JOIN miembro_comercio mc ON mc.comercio_id=g.comercio_id AND mc.id=g.registrado_por_id LEFT JOIN usuario u ON u.id=mc.usuario_id
WHERE g.comercio_id=sqlc.arg(comercio_id)::uuid AND g.sucursal_id=sqlc.arg(sucursal_id)::uuid AND g.id=sqlc.arg(gasto_id)::uuid;

-- name: GastosPaginados :one
WITH base AS (
 SELECT g.id,g.concepto,g.categoria,g.importe,g.medio_pago_id,g.medio_nombre_snapshot,g.medio_clase_snapshot,g.registrado_por_id,g.fecha,g.dia_operativo,
  mo.id AS movimiento_id,mo.sesion_caja_id,u.nombre AS responsable_nombre,
  rv.id AS reversion_id,rv.fecha AS revertido_en,rv.motivo AS motivo_reversion,rv.registrado_por_id AS revertido_por_id,rv.sesion_caja_id AS reversion_sesion_id
 FROM gasto g
 JOIN movimiento_dinero mo ON mo.comercio_id=g.comercio_id AND mo.sucursal_id=g.sucursal_id AND mo.gasto_id=g.id AND mo.reversion_de_id IS NULL
 LEFT JOIN movimiento_dinero rv ON rv.comercio_id=mo.comercio_id AND rv.sucursal_id=mo.sucursal_id AND rv.reversion_de_id=mo.id
 LEFT JOIN miembro_comercio mc ON mc.comercio_id=g.comercio_id AND mc.id=g.registrado_por_id LEFT JOIN usuario u ON u.id=mc.usuario_id
 WHERE g.comercio_id=sqlc.arg(comercio_id)::uuid AND g.sucursal_id=sqlc.arg(sucursal_id)::uuid
 AND (sqlc.narg(categoria)::text IS NULL OR g.categoria=sqlc.narg(categoria)::text)
 AND (sqlc.narg(sesion_id)::uuid IS NULL OR mo.sesion_caja_id=sqlc.narg(sesion_id)::uuid)
 AND (sqlc.narg(desde)::text IS NULL OR g.dia_operativo>=sqlc.narg(desde)::text::date)
 AND (sqlc.narg(hasta)::text IS NULL OR g.dia_operativo<=sqlc.narg(hasta)::text::date)
), pagina AS (
 SELECT b.id,b.concepto,b.categoria,b.importe,b.medio_pago_id,b.medio_nombre_snapshot,b.medio_clase_snapshot,b.registrado_por_id,b.fecha,b.dia_operativo,b.movimiento_id,b.sesion_caja_id,b.responsable_nombre,b.reversion_id,b.revertido_en,b.motivo_reversion,b.revertido_por_id,b.reversion_sesion_id
 FROM base b
 WHERE (sqlc.narg(estado)::text IS NULL OR (CASE WHEN b.reversion_id IS NULL THEN 'vigente' ELSE 'revertido' END)=sqlc.narg(estado)::text)
 AND (sqlc.narg(cursor_fecha)::text IS NULL OR (b.fecha,b.id)<(sqlc.narg(cursor_fecha)::text::timestamptz,sqlc.narg(cursor_id)::uuid))
 ORDER BY b.fecha DESC,b.id DESC LIMIT sqlc.arg(limite)::int
)
SELECT jsonb_build_object(
 'items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'concepto',p.concepto,'categoria',p.categoria,'importe',p.importe::text,'medio_id',p.medio_pago_id,'medio_nombre_snapshot',p.medio_nombre_snapshot,'medio_clase_snapshot',p.medio_clase_snapshot,'registrado_por_id',p.registrado_por_id,'responsable_nombre',p.responsable_nombre,'fecha',to_char(p.fecha AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'dia_operativo',p.dia_operativo,'sesion_caja_id',p.sesion_caja_id,'movimiento_id',p.movimiento_id,'estado',CASE WHEN p.reversion_id IS NULL THEN 'vigente' ELSE 'revertido' END,
  'reversion',CASE WHEN p.reversion_id IS NULL THEN NULL ELSE jsonb_build_object('movimiento_id',p.reversion_id,'fecha',p.revertido_en,'motivo',p.motivo_reversion,'registrado_por_id',p.revertido_por_id,'sesion_caja_id',p.reversion_sesion_id) END) ORDER BY p.fecha DESC,p.id DESC) FROM pagina p),'[]'::jsonb),
 'totales',jsonb_build_object(
  'total',(SELECT coalesce(sum(t.importe),0) FROM base t WHERE t.reversion_id IS NULL)::numeric(19,2)::text,
  'cantidad',(SELECT count(*) FROM base t WHERE t.reversion_id IS NULL),
  'por_categoria',coalesce((SELECT jsonb_agg(jsonb_build_object('categoria',c.categoria,'total',c.total::numeric(19,2)::text,'cantidad',c.cantidad) ORDER BY c.categoria) FROM (SELECT t.categoria,sum(t.importe) AS total,count(*) AS cantidad FROM base t WHERE t.reversion_id IS NULL GROUP BY t.categoria) c),'[]'::jsonb)));
