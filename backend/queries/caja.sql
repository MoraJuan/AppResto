-- name: CajaActual :one
SELECT coalesce((SELECT jsonb_build_object('id',ss.id,'sesion_id',ss.id,'caja_id',c.id,'nombre',c.nombre,'abierta_en',ss.abierta_en,'saldo_inicial',ss.saldo_inicial::text,'efectivo_esperado',(ss.saldo_inicial+coalesce((SELECT sum(md.importe_firmado) FROM movimiento_dinero md WHERE md.sesion_caja_id=ss.id AND md.medio_clase_snapshot='efectivo'),0))::text,'version',ss.version) FROM sesion_caja ss JOIN caja c ON c.comercio_id=ss.comercio_id AND c.sucursal_id=ss.sucursal_id AND c.id=ss.caja_id WHERE ss.comercio_id=sqlc.arg(comercio_id)::uuid AND ss.sucursal_id=sqlc.arg(sucursal_id)::uuid AND ss.cerrada_en IS NULL ORDER BY ss.abierta_en DESC LIMIT 1),'null'::jsonb);

-- name: CajasSucursal :one
SELECT jsonb_build_object('cajas',coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.id,'nombre',c.nombre,'activo',c.activo) ORDER BY c.nombre,c.id) FROM caja c WHERE c.comercio_id=sqlc.arg(comercio_id)::uuid AND c.sucursal_id=sqlc.arg(sucursal_id)::uuid),'[]'::jsonb));

-- name: AbrirCaja :one
INSERT INTO sesion_caja(id,comercio_id,sucursal_id,caja_id,abierta_por_id,saldo_inicial,dia_operativo)
SELECT sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid,c.id,sqlc.arg(actor_id)::uuid,sqlc.arg(saldo_inicial)::text::numeric,
 CASE WHEN (now() AT TIME ZONE s.zona_horaria)::time<s.corte_dia_operativo THEN (now() AT TIME ZONE s.zona_horaria)::date-1 ELSE (now() AT TIME ZONE s.zona_horaria)::date END
FROM caja c JOIN sucursal s ON s.comercio_id=c.comercio_id AND s.id=c.sucursal_id WHERE c.comercio_id=sqlc.arg(comercio_id)::uuid AND c.sucursal_id=sqlc.arg(sucursal_id)::uuid AND c.activo
AND (sqlc.narg(caja_id)::uuid IS NULL OR c.id=sqlc.narg(caja_id)::uuid)
AND NOT EXISTS(SELECT 1 FROM sesion_caja ss WHERE ss.comercio_id=c.comercio_id AND ss.sucursal_id=c.sucursal_id AND ss.caja_id=c.id AND ss.cerrada_en IS NULL)
ORDER BY c.nombre,c.id LIMIT 1
RETURNING jsonb_build_object('id',id,'sesion_id',id,'caja_id',caja_id,'abierta_en',abierta_en,'saldo_inicial',saldo_inicial::text,'efectivo_esperado',saldo_inicial::text,'version',version);

-- name: CerrarCaja :execrows
UPDATE sesion_caja SET cerrada_en=now(),cerrada_por_id=sqlc.arg(actor_id)::uuid,efectivo_declarado=sqlc.arg(efectivo_declarado)::text::numeric,version=version+1
WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND id=sqlc.arg(sesion_id)::uuid AND cerrada_en IS NULL AND version=sqlc.arg(version_esperada)::bigint;

-- name: RegistrarMovimientoManualCaja :one
WITH sesion AS MATERIALIZED (
 SELECT ss.id,ss.comercio_id,ss.sucursal_id,ss.version,ss.dia_operativo
 FROM sesion_caja ss WHERE ss.comercio_id=sqlc.arg(comercio_id)::uuid AND ss.sucursal_id=sqlc.arg(sucursal_id)::uuid
  AND ss.id=sqlc.arg(sesion_id)::uuid AND ss.cerrada_en IS NULL AND ss.version=sqlc.arg(version_esperada)::bigint
 FOR UPDATE
), medio AS MATERIALIZED (
 SELECT m.id,m.codigo,m.nombre,m.clase FROM medio_pago m
 WHERE m.comercio_id=sqlc.arg(comercio_id)::uuid AND m.id=sqlc.arg(medio_id)::uuid AND m.activo
), inserted AS (
 INSERT INTO movimiento_dinero(id,comercio_id,sucursal_id,sesion_caja_id,pago_id,medio,medio_pago_id,medio_nombre_snapshot,medio_clase_snapshot,origen_tipo,motivo,referencia,importe_firmado,registrado_por_id,dia_operativo)
 SELECT sqlc.arg(id)::uuid,s.comercio_id,s.sucursal_id,s.id,NULL,m.codigo,m.id,m.nombre,m.clase,'manual',sqlc.arg(motivo)::text,nullif(sqlc.narg(referencia)::text,''),
  CASE WHEN sqlc.arg(tipo)::text='ingreso' THEN sqlc.arg(importe)::text::numeric ELSE -sqlc.arg(importe)::text::numeric END,
  sqlc.arg(actor_id)::uuid,s.dia_operativo
 FROM sesion s CROSS JOIN medio m
 WHERE sqlc.arg(importe)::text::numeric>0 AND sqlc.arg(tipo)::text IN ('ingreso','egreso')
 RETURNING id,comercio_id,sucursal_id,sesion_caja_id,medio,medio_pago_id,medio_nombre_snapshot,medio_clase_snapshot,importe_firmado,registrado_por_id,motivo,referencia,fecha,origen_tipo
), bumped AS (
 UPDATE sesion_caja ss SET version=ss.version+1 WHERE ss.comercio_id=sqlc.arg(comercio_id)::uuid AND ss.sucursal_id=sqlc.arg(sucursal_id)::uuid AND ss.id=sqlc.arg(sesion_id)::uuid AND EXISTS(SELECT 1 FROM inserted) RETURNING ss.version
)
SELECT jsonb_build_object('id',i.id,'sesion_id',i.sesion_caja_id,'origen',i.origen_tipo,'fecha',i.fecha,'medio',i.medio,'medio_id',i.medio_pago_id,'medio_nombre_snapshot',i.medio_nombre_snapshot,'medio_clase_snapshot',i.medio_clase_snapshot,'importe',i.importe_firmado::text,'registrado_por_id',i.registrado_por_id,'tipo',sqlc.arg(tipo)::text,'motivo',i.motivo,'referencia',i.referencia,'version',b.version)
FROM inserted i CROSS JOIN bumped b;

-- name: PagosPaginados :one
WITH suc AS (SELECT zona_horaria FROM sucursal WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(sucursal_id)::uuid), base AS (
 SELECT pa.*, c.pedido_id, ss.caja_id, ca.nombre AS caja_nombre, p.numero AS pedido_numero, p.nombre_contacto, u.nombre AS responsable_nombre
 FROM pago pa JOIN cuenta_venta c ON c.comercio_id=pa.comercio_id AND c.sucursal_id=pa.sucursal_id AND c.id=pa.cuenta_id
 JOIN sesion_caja ss ON ss.comercio_id=pa.comercio_id AND ss.sucursal_id=pa.sucursal_id AND ss.id=pa.sesion_caja_id JOIN caja ca ON ca.comercio_id=ss.comercio_id AND ca.sucursal_id=ss.sucursal_id AND ca.id=ss.caja_id
 JOIN pedido p ON p.comercio_id=c.comercio_id AND p.sucursal_id=c.sucursal_id AND p.id=c.pedido_id LEFT JOIN miembro_comercio mc ON mc.comercio_id=pa.comercio_id AND mc.id=pa.registrado_por_id LEFT JOIN usuario u ON u.id=mc.usuario_id
 WHERE pa.comercio_id=sqlc.arg(comercio_id)::uuid AND pa.sucursal_id=sqlc.arg(sucursal_id)::uuid
 AND (sqlc.narg(estado)::text IS NULL OR (CASE WHEN pa.tipo='cobro' THEN 'cobrado' ELSE 'reembolso' END)=sqlc.narg(estado)::text OR pa.tipo=sqlc.narg(estado)::text)
 AND (sqlc.narg(medio_id)::uuid IS NOT NULL AND pa.medio_pago_id=sqlc.narg(medio_id)::uuid OR sqlc.narg(medio_id)::uuid IS NULL AND (sqlc.narg(medio)::text IS NULL OR pa.medio=sqlc.narg(medio)::text))
 AND (sqlc.narg(canal)::text IS NULL OR p.canal=sqlc.narg(canal)::text)
 AND (sqlc.narg(q)::text IS NULL OR pa.id::text ILIKE '%'||sqlc.narg(q)::text||'%' OR p.numero::text ILIKE '%'||sqlc.narg(q)::text||'%' OR coalesce(p.nombre_contacto,'') ILIKE '%'||sqlc.narg(q)::text||'%' OR u.nombre ILIKE '%'||sqlc.narg(q)::text||'%' OR coalesce(pa.referencia,'') ILIKE '%'||sqlc.narg(q)::text||'%')
 AND (sqlc.narg(desde)::text IS NULL OR (pa.fecha AT TIME ZONE (SELECT zona_horaria FROM suc))::date >= sqlc.narg(desde)::text::date)
 AND (sqlc.narg(hasta)::text IS NULL OR (pa.fecha AT TIME ZONE (SELECT zona_horaria FROM suc))::date <= sqlc.narg(hasta)::text::date)
)
SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',id,'pedido_id',pedido_id,'cuenta_id',cuenta_id,'fecha',fecha,'medio',medio,'medio_id',medio_pago_id,'medio_nombre_snapshot',medio_nombre_snapshot,'medio_clase_snapshot',medio_clase_snapshot,'importe',importe::text,'registrado_por_id',registrado_por_id,'responsable_nombre',responsable_nombre,'caja_id',caja_id,'sesion_caja_id',sesion_caja_id,'caja_nombre',caja_nombre,'tipo',tipo,'estado',CASE WHEN tipo='cobro' THEN 'cobrado' ELSE 'reembolso' END,'referencia',referencia,'pedido_numero',pedido_numero,'nombre_contacto',nombre_contacto)) ORDER BY fecha DESC,id DESC) FROM (SELECT * FROM base ORDER BY fecha DESC,id DESC LIMIT sqlc.arg(page_size)::int OFFSET ((sqlc.arg(page)::int-1)*sqlc.arg(page_size)::int)) base),'[]'::jsonb),'total',(SELECT count(*) FROM base),'page',sqlc.arg(page)::int,'page_size',sqlc.arg(page_size)::int);

-- name: PagoDetalle :one
SELECT jsonb_strip_nulls(jsonb_build_object('id',pa.id,'pedido_id',c.pedido_id,'cuenta_id',pa.cuenta_id,'fecha',pa.fecha,'medio',pa.medio,'medio_id',pa.medio_pago_id,'medio_nombre_snapshot',pa.medio_nombre_snapshot,'medio_clase_snapshot',pa.medio_clase_snapshot,'importe',pa.importe::text,'propina',(SELECT pp.importe::text FROM propina_pago pp WHERE pp.comercio_id=pa.comercio_id AND pp.sucursal_id=pa.sucursal_id AND pp.pago_id=pa.id),'registrado_por_id',pa.registrado_por_id,'responsable_nombre',u.nombre,'caja_id',ca.id,'sesion_caja_id',ss.id,'caja_nombre',ca.nombre,'tipo',pa.tipo,'estado',CASE WHEN pa.tipo='cobro' THEN 'cobrado' ELSE 'reembolso' END,'referencia',pa.referencia,'pago_original_id',pa.pago_original_id,'motivo',pa.motivo,'efectivo_recibido',pa.efectivo_recibido::text,'vuelto',pa.vuelto::text,'pedido_numero',(SELECT p.numero FROM pedido p WHERE p.comercio_id=c.comercio_id AND p.sucursal_id=c.sucursal_id AND p.id=c.pedido_id),'nombre_contacto',(SELECT p.nombre_contacto FROM pedido p WHERE p.comercio_id=c.comercio_id AND p.sucursal_id=c.sucursal_id AND p.id=c.pedido_id),
 'reembolsado',CASE WHEN pa.tipo='cobro' THEN coalesce((SELECT sum(r.importe) FROM pago r WHERE r.comercio_id=pa.comercio_id AND r.sucursal_id=pa.sucursal_id AND r.pago_original_id=pa.id AND r.tipo='reembolso'),0)::numeric(19,2)::text END,
 'reembolsable',CASE WHEN pa.tipo='cobro' THEN (pa.importe-coalesce((SELECT sum(r.importe) FROM pago r WHERE r.comercio_id=pa.comercio_id AND r.sucursal_id=pa.sucursal_id AND r.pago_original_id=pa.id AND r.tipo='reembolso'),0))::numeric(19,2)::text END,
 'reembolsos',CASE WHEN pa.tipo='cobro' THEN coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'fecha',r.fecha,'importe',r.importe::text,'motivo',r.motivo,'medio_id',r.medio_pago_id,'medio_nombre_snapshot',r.medio_nombre_snapshot,'medio_clase_snapshot',r.medio_clase_snapshot,'registrado_por_id',r.registrado_por_id) ORDER BY r.fecha,r.id) FROM pago r WHERE r.comercio_id=pa.comercio_id AND r.sucursal_id=pa.sucursal_id AND r.pago_original_id=pa.id AND r.tipo='reembolso'),'[]'::jsonb) END))
FROM pago pa JOIN cuenta_venta c ON c.comercio_id=pa.comercio_id AND c.sucursal_id=pa.sucursal_id AND c.id=pa.cuenta_id
JOIN sesion_caja ss ON ss.comercio_id=pa.comercio_id AND ss.sucursal_id=pa.sucursal_id AND ss.id=pa.sesion_caja_id JOIN caja ca ON ca.comercio_id=ss.comercio_id AND ca.sucursal_id=ss.sucursal_id AND ca.id=ss.caja_id LEFT JOIN miembro_comercio mc ON mc.comercio_id=pa.comercio_id AND mc.id=pa.registrado_por_id LEFT JOIN usuario u ON u.id=mc.usuario_id
WHERE pa.comercio_id=sqlc.arg(comercio_id)::uuid AND pa.sucursal_id=sqlc.arg(sucursal_id)::uuid AND pa.id=sqlc.arg(pago_id)::uuid;

-- name: RegistrarReembolso :one
WITH original AS (
 SELECT pa.id,pa.comercio_id,pa.sucursal_id,pa.cuenta_id FROM pago pa
 WHERE pa.comercio_id=sqlc.arg(comercio_id)::uuid AND pa.sucursal_id=sqlc.arg(sucursal_id)::uuid AND pa.id=sqlc.arg(pago_original_id)::uuid AND pa.tipo='cobro'
), sesion AS (
 SELECT ss.id FROM sesion_caja ss WHERE ss.comercio_id=sqlc.arg(comercio_id)::uuid AND ss.sucursal_id=sqlc.arg(sucursal_id)::uuid AND ss.cerrada_en IS NULL ORDER BY ss.abierta_en DESC LIMIT 1 FOR UPDATE
), medio AS (
 SELECT m.id,m.codigo,m.nombre,m.clase FROM medio_pago m WHERE m.comercio_id=sqlc.arg(comercio_id)::uuid AND m.id=sqlc.arg(medio_id)::uuid AND m.activo
), inserted AS (
 INSERT INTO pago(id,comercio_id,sucursal_id,cuenta_id,sesion_caja_id,registrado_por_id,tipo,pago_original_id,medio,medio_pago_id,medio_nombre_snapshot,medio_clase_snapshot,importe,motivo,dia_operativo)
 SELECT sqlc.arg(id)::uuid,o.comercio_id,o.sucursal_id,o.cuenta_id,s.id,sqlc.arg(actor_id)::uuid,'reembolso',o.id,m.codigo,m.id,m.nombre,m.clase,sqlc.arg(importe)::text::numeric,sqlc.arg(motivo)::text,
  CASE WHEN (now() AT TIME ZONE su.zona_horaria)::time<su.corte_dia_operativo THEN (now() AT TIME ZONE su.zona_horaria)::date-1 ELSE (now() AT TIME ZONE su.zona_horaria)::date END
 FROM original o CROSS JOIN sesion s CROSS JOIN medio m JOIN sucursal su ON su.comercio_id=o.comercio_id AND su.id=o.sucursal_id
 WHERE sqlc.arg(importe)::text::numeric>0
 RETURNING id,comercio_id,sucursal_id,cuenta_id,sesion_caja_id,medio,medio_pago_id,medio_nombre_snapshot,medio_clase_snapshot,importe,dia_operativo
), moved AS (
 INSERT INTO movimiento_dinero(id,comercio_id,sucursal_id,sesion_caja_id,pago_id,medio,medio_pago_id,medio_nombre_snapshot,medio_clase_snapshot,importe_firmado,registrado_por_id,dia_operativo)
 SELECT gen_random_uuid(),i.comercio_id,i.sucursal_id,i.sesion_caja_id,i.id,i.medio,i.medio_pago_id,i.medio_nombre_snapshot,i.medio_clase_snapshot,-i.importe,sqlc.arg(actor_id)::uuid,i.dia_operativo FROM inserted i
 RETURNING id
), bumped AS (
 UPDATE cuenta_venta c SET version=c.version+1 FROM inserted i WHERE c.comercio_id=i.comercio_id AND c.sucursal_id=i.sucursal_id AND c.id=i.cuenta_id RETURNING c.id
)
SELECT jsonb_build_object('id',i.id,'sesion_caja_id',i.sesion_caja_id,'importe',i.importe::text,'movimiento_id',(SELECT mv.id FROM moved mv),'cuenta_id',(SELECT b.id FROM bumped b)) FROM inserted i;

-- name: MediosPago :one
SELECT jsonb_build_object('items',coalesce(jsonb_agg(jsonb_build_object('id',id,'nombre',nombre,'clase',clase,'activo',activo,'integrado',integrado,'editable',NOT integrado,'version',version) ORDER BY integrado DESC,nombre,id),'[]'::jsonb),'total',count(*),'page',1,'page_size',count(*))
FROM medio_pago WHERE comercio_id=sqlc.arg(comercio_id)::uuid;

-- name: ObtenerMedioPago :one
SELECT jsonb_build_object('id',id,'nombre',nombre,'clase',clase,'activo',activo,'integrado',integrado,'editable',NOT integrado,'version',version)
FROM medio_pago WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(id)::uuid;

-- name: ClaseMedioPagoActivo :one
-- Class of an active payment medium, by id or (when no id is given) by code.
SELECT clase FROM medio_pago WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND activo
 AND (sqlc.narg(id)::uuid IS NOT NULL AND id=sqlc.narg(id)::uuid OR sqlc.narg(id)::uuid IS NULL AND codigo=sqlc.arg(codigo)::text);

-- name: CrearMedioPago :one
INSERT INTO medio_pago(id,comercio_id,codigo,nombre,clase,integrado)
VALUES(sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,'custom:'||sqlc.arg(id)::uuid::text,sqlc.arg(nombre)::text,sqlc.arg(clase)::text,false)
RETURNING jsonb_build_object('id',id,'nombre',nombre,'clase',clase,'activo',activo,'integrado',integrado,'editable',NOT integrado,'version',version);

-- name: ActualizarMedioPago :one
UPDATE medio_pago SET nombre=coalesce(sqlc.narg(nombre)::text,nombre),activo=coalesce(sqlc.narg(activo)::boolean,activo),version=version+1,actualizado_en=now()
WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(id)::uuid AND NOT integrado AND version=sqlc.arg(version_esperada)::bigint
RETURNING jsonb_build_object('id',id,'nombre',nombre,'clase',clase,'activo',activo,'integrado',integrado,'editable',NOT integrado,'version',version);

-- name: SesionesCajaPaginadas :one
WITH base AS (SELECT ss.*, ca.nombre AS caja_nombre, (ss.saldo_inicial+coalesce((SELECT sum(md.importe_firmado) FROM movimiento_dinero md WHERE md.comercio_id=ss.comercio_id AND md.sucursal_id=ss.sucursal_id AND md.sesion_caja_id=ss.id AND md.medio_clase_snapshot='efectivo'),0)) AS esperado FROM sesion_caja ss JOIN caja ca ON ca.comercio_id=ss.comercio_id AND ca.sucursal_id=ss.sucursal_id AND ca.id=ss.caja_id WHERE ss.comercio_id=sqlc.arg(comercio_id)::uuid AND ss.sucursal_id=sqlc.arg(sucursal_id)::uuid AND (sqlc.narg(estado)::text IS NULL OR (CASE WHEN ss.cerrada_en IS NULL THEN 'abierta' ELSE 'cerrada' END)=sqlc.narg(estado)::text) AND (sqlc.narg(desde)::text IS NULL OR ss.dia_operativo>=sqlc.narg(desde)::text::date) AND (sqlc.narg(hasta)::text IS NULL OR ss.dia_operativo<=sqlc.narg(hasta)::text::date))
SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',id,'caja_id',caja_id,'caja_nombre',caja_nombre,'abierta_en',abierta_en,'cerrada_en',cerrada_en,'saldo_inicial',saldo_inicial::text,'esperado',esperado::numeric(19,2)::text,'declarado',efectivo_declarado::text,'diferencia',CASE WHEN efectivo_declarado IS NULL THEN NULL ELSE (efectivo_declarado-esperado)::numeric(19,2)::text END,'estado',CASE WHEN cerrada_en IS NULL THEN 'abierta' ELSE 'cerrada' END,'version',version)) ORDER BY abierta_en DESC,id DESC) FROM (SELECT * FROM base ORDER BY abierta_en DESC,id DESC LIMIT sqlc.arg(page_size)::int OFFSET ((sqlc.arg(page)::int-1)*sqlc.arg(page_size)::int)) base),'[]'::jsonb),'total',(SELECT count(*) FROM base),'page',sqlc.arg(page)::int,'page_size',sqlc.arg(page_size)::int);

-- name: SesionCajaDetalle :one
SELECT jsonb_build_object('sesion',jsonb_strip_nulls(jsonb_build_object('id',ss.id,'caja_id',ss.caja_id,'caja_nombre',ca.nombre,'abierta_por_id',ss.abierta_por_id,'cerrada_por_id',ss.cerrada_por_id,'abierta_en',ss.abierta_en,'cerrada_en',ss.cerrada_en,'saldo_inicial',ss.saldo_inicial::text,'efectivo_declarado',ss.efectivo_declarado::text,'dia_operativo',ss.dia_operativo,'version',ss.version)),
 'esperado',(ss.saldo_inicial+coalesce((SELECT sum(md.importe_firmado) FROM movimiento_dinero md WHERE md.comercio_id=ss.comercio_id AND md.sucursal_id=ss.sucursal_id AND md.sesion_caja_id=ss.id AND md.medio_clase_snapshot='efectivo'),0))::numeric(19,2)::text,
 'declarado',ss.efectivo_declarado::text,
 'diferencia',CASE WHEN ss.efectivo_declarado IS NULL THEN NULL ELSE (ss.efectivo_declarado-ss.saldo_inicial-coalesce((SELECT sum(md.importe_firmado) FROM movimiento_dinero md WHERE md.comercio_id=ss.comercio_id AND md.sucursal_id=ss.sucursal_id AND md.sesion_caja_id=ss.id AND md.medio_clase_snapshot='efectivo'),0))::numeric(19,2)::text END,
 'medios',coalesce((SELECT jsonb_object_agg(t.medio,t.total::numeric(19,2)::text) FROM (SELECT md.medio,sum(md.importe_firmado) AS total FROM movimiento_dinero md WHERE md.comercio_id=ss.comercio_id AND md.sucursal_id=ss.sucursal_id AND md.sesion_caja_id=ss.id GROUP BY md.medio) t),'{}'::jsonb),
 'medios_detalle',coalesce((SELECT jsonb_agg(jsonb_build_object('medio_id',t.medio_pago_id,'nombre',m.nombre,'clase',m.clase,'total',t.total::numeric(19,2)::text) ORDER BY m.nombre,m.id) FROM (SELECT md.medio_pago_id,sum(md.importe_firmado) AS total FROM movimiento_dinero md WHERE md.comercio_id=ss.comercio_id AND md.sucursal_id=ss.sucursal_id AND md.sesion_caja_id=ss.id GROUP BY md.medio_pago_id) t JOIN medio_pago m ON m.comercio_id=ss.comercio_id AND m.id=t.medio_pago_id),'[]'::jsonb),
 'movimientos_total',(SELECT count(*) FROM movimiento_dinero md WHERE md.comercio_id=ss.comercio_id AND md.sucursal_id=ss.sucursal_id AND md.sesion_caja_id=ss.id),
 'page',sqlc.arg(page)::int,'page_size',sqlc.arg(page_size)::int,
 'movimientos',coalesce((SELECT jsonb_agg(movimiento ORDER BY fecha,id) FROM (SELECT md.id,md.fecha, jsonb_strip_nulls(jsonb_build_object('id',md.id,'pago_id',pa.id,'pedido_id',cv.pedido_id,'origen',md.origen_tipo,'fecha',md.fecha,'medio',md.medio,'medio_id',md.medio_pago_id,'medio_nombre_snapshot',md.medio_nombre_snapshot,'medio_clase_snapshot',md.medio_clase_snapshot,'importe',md.importe_firmado::text,'registrado_por_id',md.registrado_por_id,'tipo',CASE WHEN md.origen_tipo='manual' THEN CASE WHEN md.importe_firmado>0 THEN 'ingreso' ELSE 'egreso' END ELSE pa.tipo END,'tipo_pago',pa.tipo,'motivo',md.motivo,'referencia',coalesce(md.referencia,pa.referencia),'pedido_numero',(SELECT p.numero FROM pedido p WHERE p.comercio_id=cv.comercio_id AND p.sucursal_id=cv.sucursal_id AND p.id=cv.pedido_id))) AS movimiento FROM movimiento_dinero md LEFT JOIN pago pa ON pa.comercio_id=md.comercio_id AND pa.sucursal_id=md.sucursal_id AND pa.id=md.pago_id LEFT JOIN cuenta_venta cv ON cv.comercio_id=pa.comercio_id AND cv.sucursal_id=pa.sucursal_id AND cv.id=pa.cuenta_id WHERE md.comercio_id=ss.comercio_id AND md.sucursal_id=ss.sucursal_id AND md.sesion_caja_id=ss.id ORDER BY md.fecha,md.id LIMIT sqlc.arg(page_size)::int OFFSET ((sqlc.arg(page)::int-1)*sqlc.arg(page_size)::int)) page_rows),'[]'::jsonb))
FROM sesion_caja ss JOIN caja ca ON ca.comercio_id=ss.comercio_id AND ca.sucursal_id=ss.sucursal_id AND ca.id=ss.caja_id WHERE ss.comercio_id=sqlc.arg(comercio_id)::uuid AND ss.sucursal_id=sqlc.arg(sucursal_id)::uuid AND ss.id=sqlc.arg(sesion_id)::uuid;

-- name: ConfirmarCuenta :one
WITH p AS (UPDATE pedido SET version=version+1,actualizado_en=now() WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND id=sqlc.arg(pedido_id)::uuid AND estado='abierto' AND version=sqlc.arg(version_esperada)::bigint AND NOT EXISTS(SELECT 1 FROM cuenta_venta c WHERE c.pedido_id=pedido.id) AND NOT EXISTS(SELECT 1 FROM ronda_pedido r WHERE r.pedido_id=pedido.id AND r.estado='borrador') RETURNING id,comercio_id,sucursal_id), nueva AS (
 INSERT INTO cuenta_venta(id,comercio_id,sucursal_id,pedido_id,estado,total,confirmada_en)
 SELECT sqlc.arg(id)::uuid,p.comercio_id,p.sucursal_id,p.id,'confirmada',coalesce((SELECT sum(i.importe) FROM item_pedido i JOIN ronda_pedido r ON r.id=i.ronda_id AND r.estado<>'borrador' WHERE i.comercio_id=p.comercio_id AND i.sucursal_id=p.sucursal_id AND i.pedido_id=p.id AND i.estado='activo'),0),now() FROM p RETURNING id,pedido_id,comercio_id,sucursal_id,estado,total,version
), asignaciones AS (
 INSERT INTO asignacion_item_cuenta(id,comercio_id,sucursal_id,item_pedido_id,cuenta_id,cantidad,importe)
 SELECT gen_random_uuid(),i.comercio_id,i.sucursal_id,i.id,n.id,i.cantidad,i.importe FROM nueva n JOIN item_pedido i ON i.comercio_id=n.comercio_id AND i.sucursal_id=n.sucursal_id AND i.pedido_id=n.pedido_id JOIN ronda_pedido r ON r.id=i.ronda_id AND r.estado<>'borrador' WHERE i.estado='activo' RETURNING cuenta_id
)
SELECT jsonb_build_object('id',n.id,'estado',n.estado,'total',n.total::text,'abonado','0.00','saldo',n.total::text,'version',n.version) FROM nueva n;

-- name: ResumenCuenta :one
SELECT jsonb_build_object('id',c.id,'estado',c.estado,'total',c.total::text,'abonado',coalesce((SELECT sum(CASE WHEN p.tipo='cobro' THEN p.importe ELSE -p.importe END) FROM pago p WHERE p.cuenta_id=c.id),0)::numeric(19,2)::text,'saldo',(c.total-coalesce((SELECT sum(CASE WHEN p.tipo='cobro' THEN p.importe ELSE -p.importe END) FROM pago p WHERE p.cuenta_id=c.id),0))::numeric(19,2)::text,'version',c.version)
FROM cuenta_venta c WHERE c.comercio_id=sqlc.arg(comercio_id)::uuid AND c.sucursal_id=sqlc.arg(sucursal_id)::uuid AND c.pedido_id=sqlc.arg(pedido_id)::uuid AND (sqlc.narg(cuenta_id)::uuid=c.id OR sqlc.narg(cuenta_id)::uuid IS NULL AND (SELECT count(*) FROM cuenta_venta ca WHERE ca.pedido_id=c.pedido_id)=1);

-- name: RegistrarPagos :one
WITH pedido_lock AS (
 SELECT id FROM pedido WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND id=sqlc.arg(pedido_id)::uuid AND estado='abierto' AND version=sqlc.arg(version_esperada)::bigint FOR UPDATE
), cuenta_lock AS (
 SELECT c.* FROM cuenta_venta c JOIN pedido_lock p ON p.id=c.pedido_id WHERE c.estado='confirmada' AND (sqlc.narg(cuenta_id)::uuid IS NOT NULL AND c.id=sqlc.narg(cuenta_id)::uuid OR sqlc.narg(cuenta_id)::uuid IS NULL AND (SELECT count(*) FROM cuenta_venta cc WHERE cc.pedido_id=p.id)=1) FOR UPDATE OF c
), sesion_lock AS (
 SELECT ss.id FROM sesion_caja ss JOIN cuenta_lock c ON c.comercio_id=ss.comercio_id AND c.sucursal_id=ss.sucursal_id WHERE ss.cerrada_en IS NULL ORDER BY ss.abierta_en DESC LIMIT 1 FOR UPDATE OF ss
), requested_raw AS (
 SELECT (v.value->>'id')::uuid AS id,v.value->>'medio' AS medio,nullif(v.value->>'medio_id','')::uuid AS medio_id,v.value->>'importe' AS importe,v.value->>'propina' AS propina,v.value->>'efectivo_recibido' AS efectivo_recibido FROM jsonb_array_elements(sqlc.arg(pagos)::jsonb) AS v(value)
), requested AS (
 SELECT r.id,m.codigo AS medio,m.id AS medio_pago_id,m.nombre AS medio_nombre_snapshot,m.clase AS medio_clase_snapshot,r.importe,r.propina,r.efectivo_recibido
 FROM requested_raw r JOIN medio_pago m ON m.comercio_id=sqlc.arg(comercio_id)::uuid AND m.activo AND ((r.medio_id IS NOT NULL AND m.id=r.medio_id) OR (r.medio_id IS NULL AND m.codigo=r.medio))
), prior AS (
 SELECT coalesce(sum(CASE WHEN pp.tipo='cobro' THEN pp.importe ELSE -pp.importe END),0) AS abonado FROM pago pp JOIN cuenta_lock c ON c.id=pp.cuenta_id
), totals AS (
 SELECT c.id,c.pedido_id,c.comercio_id,c.sucursal_id,c.total,c.version,s.id AS sesion_id,prior.abonado,coalesce((SELECT sum(r.importe::numeric) FROM requested r),0) AS nuevo
 FROM cuenta_lock c LEFT JOIN sesion_lock s ON true CROSS JOIN prior
), valid AS (
 SELECT totals.* FROM totals
 WHERE (totals.sesion_id IS NOT NULL OR jsonb_array_length(sqlc.arg(pagos)::jsonb)=0)
 AND (sqlc.narg(cuenta_id)::uuid IS NOT NULL OR (SELECT count(*) FROM cuenta_venta cc JOIN pedido_lock pl ON pl.id=cc.pedido_id)=1)
 AND totals.total-totals.abonado>=totals.nuevo
 AND (NOT sqlc.arg(cerrar)::boolean OR totals.total-totals.abonado=totals.nuevo)
 AND (SELECT count(*) FROM requested)=(SELECT jsonb_array_length(sqlc.arg(pagos)::jsonb))
 AND NOT EXISTS(SELECT 1 FROM requested r WHERE r.importe::numeric<=0 OR coalesce(r.propina,'0')::numeric<0 OR r.medio_clase_snapshot='efectivo' AND (r.efectivo_recibido IS NULL OR r.efectivo_recibido::numeric<r.importe::numeric+coalesce(r.propina,'0')::numeric) OR r.medio_clase_snapshot='otro' AND r.efectivo_recibido IS NOT NULL)
), inserted AS (
 INSERT INTO pago(id,comercio_id,sucursal_id,cuenta_id,sesion_caja_id,registrado_por_id,medio,medio_pago_id,medio_nombre_snapshot,medio_clase_snapshot,importe,efectivo_recibido,vuelto,dia_operativo)
 SELECT r.id,v.comercio_id,v.sucursal_id,v.id,v.sesion_id,sqlc.arg(actor_id)::uuid,r.medio,r.medio_pago_id,r.medio_nombre_snapshot,r.medio_clase_snapshot,r.importe::numeric,CASE WHEN r.medio_clase_snapshot='efectivo' THEN r.efectivo_recibido::numeric ELSE NULL END,CASE WHEN r.medio_clase_snapshot='efectivo' THEN r.efectivo_recibido::numeric-r.importe::numeric-coalesce(r.propina,'0')::numeric ELSE NULL END,CASE WHEN (now() AT TIME ZONE su.zona_horaria)::time<su.corte_dia_operativo THEN (now() AT TIME ZONE su.zona_horaria)::date-1 ELSE (now() AT TIME ZONE su.zona_horaria)::date END
 FROM requested r CROSS JOIN valid v JOIN sucursal su ON su.comercio_id=v.comercio_id AND su.id=v.sucursal_id RETURNING id,cuenta_id,medio,medio_pago_id,medio_nombre_snapshot,medio_clase_snapshot,importe,efectivo_recibido,vuelto
), tips AS (
 INSERT INTO propina_pago(id,comercio_id,sucursal_id,pago_id,importe)
 SELECT gen_random_uuid(),sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid,i.id,r.propina::numeric FROM inserted i JOIN requested r ON r.id=i.id WHERE coalesce(r.propina,'0')::numeric>0 RETURNING pago_id,importe
), moved AS (
 INSERT INTO movimiento_dinero(id,comercio_id,sucursal_id,sesion_caja_id,pago_id,medio,medio_pago_id,medio_nombre_snapshot,medio_clase_snapshot,importe_firmado,registrado_por_id,dia_operativo)
 SELECT gen_random_uuid(),v.comercio_id,v.sucursal_id,v.sesion_id,i.id,i.medio,i.medio_pago_id,i.medio_nombre_snapshot,i.medio_clase_snapshot,i.importe+coalesce((SELECT t.importe FROM tips t WHERE t.pago_id=i.id),0),sqlc.arg(actor_id)::uuid,CASE WHEN (now() AT TIME ZONE su.zona_horaria)::time<su.corte_dia_operativo THEN (now() AT TIME ZONE su.zona_horaria)::date-1 ELSE (now() AT TIME ZONE su.zona_horaria)::date END FROM inserted i CROSS JOIN valid v JOIN sucursal su ON su.comercio_id=v.comercio_id AND su.id=v.sucursal_id RETURNING pago_id
), updated AS (
 UPDATE cuenta_venta c SET version=c.version+1,estado=CASE WHEN sqlc.arg(cerrar)::boolean THEN 'cerrada' ELSE c.estado END,cerrada_en=CASE WHEN sqlc.arg(cerrar)::boolean THEN now() ELSE c.cerrada_en END FROM valid v WHERE c.id=v.id RETURNING c.id,c.pedido_id,c.estado,c.total,c.version
), updated_pedido AS (
 UPDATE pedido p SET version=p.version+1,estado=CASE WHEN sqlc.arg(cerrar)::boolean AND NOT EXISTS(SELECT 1 FROM cuenta_venta other WHERE other.comercio_id=p.comercio_id AND other.sucursal_id=p.sucursal_id AND other.pedido_id=p.id AND other.id<>v.id AND (other.estado NOT IN ('cerrada','anulada') OR other.total>coalesce((SELECT sum(CASE WHEN pa.tipo='cobro' THEN pa.importe ELSE -pa.importe END) FROM pago pa WHERE pa.comercio_id=other.comercio_id AND pa.sucursal_id=other.sucursal_id AND pa.cuenta_id=other.id),0))) AND NOT EXISTS(SELECT 1 FROM item_pedido i JOIN ronda_pedido r ON r.id=i.ronda_id WHERE i.comercio_id=p.comercio_id AND i.sucursal_id=p.sucursal_id AND i.pedido_id=p.id AND i.estado='activo' AND r.estado<>'borrador' AND i.importe>coalesce((SELECT sum(a.importe) FROM asignacion_item_cuenta a JOIN cuenta_venta ca ON ca.id=a.cuenta_id WHERE a.comercio_id=i.comercio_id AND a.sucursal_id=i.sucursal_id AND a.item_pedido_id=i.id AND ca.estado<>'anulada'),0)) AND NOT EXISTS(SELECT 1 FROM ronda_pedido r WHERE r.pedido_id=p.id AND r.estado='borrador') THEN 'cerrado' ELSE p.estado END,cerrado_en=CASE WHEN sqlc.arg(cerrar)::boolean AND NOT EXISTS(SELECT 1 FROM cuenta_venta other WHERE other.comercio_id=p.comercio_id AND other.sucursal_id=p.sucursal_id AND other.pedido_id=p.id AND other.id<>v.id AND other.estado NOT IN ('cerrada','anulada')) THEN now() ELSE p.cerrado_en END,actualizado_en=now() FROM valid v WHERE p.id=v.pedido_id RETURNING p.id,p.version
)
SELECT jsonb_build_object('id',u.id,'estado',u.estado,'total',u.total::text,'abonado',((SELECT v.abonado FROM valid v)+(SELECT coalesce(sum(i.importe),0) FROM inserted i))::numeric(19,2)::text,'saldo',greatest(u.total-(SELECT v.abonado FROM valid v)-(SELECT coalesce(sum(i.importe),0) FROM inserted i),0)::numeric(19,2)::text,'version',u.version,'version_pedido',p.version,'pagos',coalesce((SELECT jsonb_agg(jsonb_build_object('id',i.id,'medio',i.medio,'medio_id',i.medio_pago_id,'medio_nombre_snapshot',i.medio_nombre_snapshot,'medio_clase_snapshot',i.medio_clase_snapshot,'importe',i.importe::text,'propina',(SELECT t.importe::text FROM tips t WHERE t.pago_id=i.id),'efectivo_recibido',i.efectivo_recibido::text,'vuelto',i.vuelto::text) ORDER BY i.id) FROM inserted i),'[]'::jsonb)) FROM updated u JOIN updated_pedido p ON p.id=u.pedido_id;
