-- name: Mesas :one
SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'numero',m.numero,'capacidad',m.capacidad,'estado_servicio',m.estado_servicio,'activo',m.activo,'pedido_abierto_id',(SELECT p.id FROM pedido p WHERE p.comercio_id=m.comercio_id AND p.sucursal_id=m.sucursal_id AND p.mesa_id=m.id AND p.estado='abierto' LIMIT 1),'ocupada',EXISTS(SELECT 1 FROM pedido p WHERE p.comercio_id=m.comercio_id AND p.sucursal_id=m.sucursal_id AND p.mesa_id=m.id AND p.estado='abierto')) ORDER BY m.numero,m.id),'[]'::jsonb)
FROM mesa m WHERE m.comercio_id=sqlc.arg(comercio_id)::uuid AND m.sucursal_id=sqlc.arg(sucursal_id)::uuid;

-- name: ObtenerMesa :one
SELECT jsonb_build_object('id',m.id,'numero',m.numero,'capacidad',m.capacidad,'estado_servicio',m.estado_servicio,'activo',m.activo,'pedido_abierto_id',(SELECT p.id FROM pedido p WHERE p.comercio_id=m.comercio_id AND p.sucursal_id=m.sucursal_id AND p.mesa_id=m.id AND p.estado='abierto' LIMIT 1),'ocupada',EXISTS(SELECT 1 FROM pedido p WHERE p.comercio_id=m.comercio_id AND p.sucursal_id=m.sucursal_id AND p.mesa_id=m.id AND p.estado='abierto'))
FROM mesa m WHERE m.comercio_id=sqlc.arg(comercio_id)::uuid AND m.sucursal_id=sqlc.arg(sucursal_id)::uuid AND m.id=sqlc.arg(id)::uuid;

-- name: SucursalActiva :one
SELECT EXISTS(SELECT 1 FROM sucursal WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(sucursal_id)::uuid AND activo)::boolean AS activa;

-- name: CrearMesa :one
INSERT INTO mesa(id,comercio_id,sucursal_id,numero,capacidad,estado_servicio,activo) VALUES(sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid,sqlc.arg(numero)::integer,sqlc.arg(capacidad)::integer,sqlc.arg(estado_servicio)::text,sqlc.arg(activo)::boolean)
RETURNING jsonb_build_object('id',id,'numero',numero,'capacidad',capacidad,'estado_servicio',estado_servicio,'activo',activo,'pedido_abierto_id',NULL,'ocupada',false);

-- name: ActualizarMesa :one
UPDATE mesa SET numero=coalesce(sqlc.narg(numero)::integer,numero),capacidad=coalesce(sqlc.narg(capacidad)::integer,capacidad),estado_servicio=coalesce(sqlc.narg(estado_servicio)::text,estado_servicio),activo=coalesce(sqlc.narg(activo)::boolean,activo),actualizado_en=now()
WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND id=sqlc.arg(id)::uuid
RETURNING jsonb_build_object('id',id,'numero',numero,'capacidad',capacidad,'estado_servicio',estado_servicio,'activo',activo,'pedido_abierto_id',(SELECT p.id FROM pedido p WHERE p.comercio_id=mesa.comercio_id AND p.sucursal_id=mesa.sucursal_id AND p.mesa_id=mesa.id AND p.estado='abierto' LIMIT 1),'ocupada',EXISTS(SELECT 1 FROM pedido p WHERE p.comercio_id=mesa.comercio_id AND p.sucursal_id=mesa.sucursal_id AND p.mesa_id=mesa.id AND p.estado='abierto'));

-- name: SiguienteNumeroPedido :one
SELECT siguiente_numero_pedido(sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid)::bigint AS ultimo;

-- name: CrearPedido :one
INSERT INTO pedido(id,comercio_id,sucursal_id,mesa_id,creado_por_id,numero,canal,nombre_contacto,telefono_contacto,observaciones,dia_operativo)
SELECT sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid,sqlc.narg(mesa_id)::uuid,sqlc.arg(actor_id)::uuid,sqlc.arg(numero)::bigint,sqlc.arg(canal)::text,sqlc.narg(nombre_contacto)::text,sqlc.narg(telefono_contacto)::text,sqlc.narg(observaciones)::text,CASE WHEN (now() AT TIME ZONE s.zona_horaria)::time < s.corte_dia_operativo THEN (now() AT TIME ZONE s.zona_horaria)::date-1 ELSE (now() AT TIME ZONE s.zona_horaria)::date END
FROM sucursal s WHERE s.comercio_id=sqlc.arg(comercio_id)::uuid AND s.id=sqlc.arg(sucursal_id)::uuid AND s.activo
AND (sqlc.arg(canal)::text<>'salon' OR (sqlc.narg(mesa_id)::uuid IS NOT NULL AND EXISTS(SELECT 1 FROM mesa m WHERE m.comercio_id=s.comercio_id AND m.sucursal_id=s.id AND m.id=sqlc.narg(mesa_id)::uuid AND m.activo AND m.estado_servicio='habilitada')))
AND (sqlc.arg(canal)::text='salon' OR sqlc.narg(mesa_id)::uuid IS NULL)
RETURNING id;

-- name: DetallePedido :one
SELECT jsonb_build_object('id',p.id,'numero',p.numero,'canal',p.canal,'estado',p.estado,'mesa_id',p.mesa_id,'version',p.version,'total',coalesce((SELECT to_char(round(sum(i.importe),2),'FM99999999999999990.00') FROM item_pedido i WHERE i.comercio_id=p.comercio_id AND i.sucursal_id=p.sucursal_id AND i.pedido_id=p.id AND i.estado='activo'),'0.00'),'nombre_contacto',p.nombre_contacto,'telefono_contacto',p.telefono_contacto,'observaciones',p.observaciones,'items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',i.id,'variante_id',i.variante_id,'descripcion_snapshot',i.descripcion_snapshot,'cantidad',i.cantidad::text,'precio_unitario',i.precio_unitario::text,'importe',i.importe::text,'observaciones',i.observaciones,'estado',i.estado,'estado_cocina',i.estado_cocina) ORDER BY i.creado_en,i.id) FROM item_pedido i WHERE i.comercio_id=p.comercio_id AND i.sucursal_id=p.sucursal_id AND i.pedido_id=p.id),'[]'::jsonb))
FROM pedido p WHERE p.comercio_id=sqlc.arg(comercio_id)::uuid AND p.sucursal_id=sqlc.arg(sucursal_id)::uuid AND p.id=sqlc.arg(id)::uuid;

-- name: Pedidos :one
SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'numero',p.numero,'canal',p.canal,'estado',p.estado,'mesa_id',p.mesa_id,'version',p.version,'total',coalesce((SELECT to_char(round(sum(i.importe),2),'FM99999999999999990.00') FROM item_pedido i WHERE i.comercio_id=p.comercio_id AND i.sucursal_id=p.sucursal_id AND i.pedido_id=p.id AND i.estado='activo'),'0.00'),'nombre_contacto',p.nombre_contacto,'telefono_contacto',p.telefono_contacto,'observaciones',p.observaciones,'items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',i.id,'variante_id',i.variante_id,'descripcion_snapshot',i.descripcion_snapshot,'cantidad',i.cantidad::text,'precio_unitario',i.precio_unitario::text,'importe',i.importe::text,'observaciones',i.observaciones,'estado',i.estado,'estado_cocina',i.estado_cocina) ORDER BY i.creado_en,i.id) FROM item_pedido i WHERE i.comercio_id=p.comercio_id AND i.sucursal_id=p.sucursal_id AND i.pedido_id=p.id),'[]'::jsonb)) ORDER BY p.creado_en DESC,p.id),'[]'::jsonb)
FROM pedido p WHERE p.comercio_id=sqlc.arg(comercio_id)::uuid AND p.sucursal_id=sqlc.arg(sucursal_id)::uuid AND (sqlc.narg(estado)::text IS NULL OR p.estado=sqlc.narg(estado)::text) AND (sqlc.narg(canal)::text IS NULL OR p.canal=sqlc.narg(canal)::text) AND (sqlc.narg(mesa_id)::uuid IS NULL OR p.mesa_id=sqlc.narg(mesa_id)::uuid);

-- name: ActualizarDatosPedido :execrows
UPDATE pedido SET nombre_contacto=CASE WHEN sqlc.arg(set_nombre)::boolean THEN sqlc.narg(nombre_contacto)::text ELSE nombre_contacto END,telefono_contacto=CASE WHEN sqlc.arg(set_telefono)::boolean THEN sqlc.narg(telefono_contacto)::text ELSE telefono_contacto END,observaciones=CASE WHEN sqlc.arg(set_observaciones)::boolean THEN sqlc.narg(observaciones)::text ELSE observaciones END,version=version+1,actualizado_en=now()
WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND id=sqlc.arg(id)::uuid AND estado='abierto' AND version=sqlc.arg(version_esperada)::bigint;

-- name: IncrementarVersionPedido :execrows
UPDATE pedido SET version=version+1,actualizado_en=now() WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND id=sqlc.arg(id)::uuid AND estado='abierto' AND version=sqlc.arg(version_esperada)::bigint;

-- name: AgregarItemPedido :one
INSERT INTO item_pedido(id,comercio_id,sucursal_id,pedido_id,variante_id,descripcion_snapshot,cantidad,precio_unitario,importe,observaciones)
SELECT sqlc.arg(id)::uuid,p.comercio_id,p.sucursal_id,p.id,v.id,pr.nombre || ' - ' || v.nombre,sqlc.arg(cantidad)::text::numeric,o.precio,round(sqlc.arg(cantidad)::text::numeric*o.precio,2),sqlc.narg(observaciones)::text
FROM pedido p JOIN oferta_sucursal o ON o.comercio_id=p.comercio_id AND o.sucursal_id=p.sucursal_id AND o.variante_id=sqlc.arg(variante_id)::uuid
JOIN variante_producto v ON v.comercio_id=o.comercio_id AND v.id=o.variante_id AND v.activo JOIN producto pr ON pr.comercio_id=v.comercio_id AND pr.id=v.producto_id AND pr.activo
JOIN categoria_producto c ON c.comercio_id=pr.comercio_id AND c.id=pr.categoria_id AND c.activo
WHERE p.comercio_id=sqlc.arg(comercio_id)::uuid AND p.sucursal_id=sqlc.arg(sucursal_id)::uuid AND p.id=sqlc.arg(pedido_id)::uuid AND p.estado='abierto' AND o.disponible
RETURNING id;

-- name: ActualizarCantidadItem :execrows
UPDATE item_pedido SET cantidad=sqlc.arg(cantidad)::text::numeric,importe=round(sqlc.arg(cantidad)::text::numeric*precio_unitario,2),observaciones=CASE WHEN sqlc.arg(set_observaciones)::boolean THEN sqlc.narg(observaciones)::text ELSE observaciones END,actualizado_en=now()
WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND pedido_id=sqlc.arg(pedido_id)::uuid AND id=sqlc.arg(item_id)::uuid AND estado='activo' AND estado_cocina='sin_enviar';

-- name: AnularItemPedido :execrows
UPDATE item_pedido SET estado='anulado',estado_cocina='cancelado',actualizado_en=now() WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND pedido_id=sqlc.arg(pedido_id)::uuid AND id=sqlc.arg(item_id)::uuid AND estado='activo';

-- name: CancelarPedido :execrows
UPDATE pedido SET estado='cancelado',version=version+1,actualizado_en=now() WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND id=sqlc.arg(id)::uuid AND estado='abierto' AND version=sqlc.arg(version_esperada)::bigint;

-- name: CancelarItemsPedido :execrows
UPDATE item_pedido SET estado='anulado',estado_cocina='cancelado',actualizado_en=now() WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND pedido_id=sqlc.arg(id)::uuid AND estado='activo';

-- name: RegistrarAuditoriaPedido :exec
INSERT INTO auditoria(id,comercio_id,sucursal_id,actor_id,accion,entidad,entidad_id,antes,despues,motivo)
VALUES(sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid,sqlc.arg(actor_id)::uuid,sqlc.arg(accion)::text,sqlc.arg(entidad)::text,sqlc.arg(entidad_id)::uuid,sqlc.narg(antes)::jsonb,sqlc.narg(despues)::jsonb,sqlc.narg(motivo)::text);
