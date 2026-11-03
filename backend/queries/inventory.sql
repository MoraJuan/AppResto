-- name: StockBalances :one
SELECT coalesce(jsonb_agg(jsonb_build_object('id',s.id,'variante_id',s.variante_id,'insumo_id',s.insumo_id,'nombre',coalesce(p.nombre||' - '||v.nombre,i.nombre),'tipo',CASE WHEN s.insumo_id IS NULL THEN p.tipo ELSE 'ingrediente' END,'unidad',coalesce(v.unidad,i.unidad_base),'controla_stock',coalesce(v.controla_stock,true),'stock_minimo',coalesce(i.stock_minimo,0)::numeric(20,6)::text,'saldo',coalesce(m.saldo,0)::numeric(20,6)::text) ORDER BY coalesce(p.nombre||' - '||v.nombre,i.nombre),s.id),'[]'::jsonb)
FROM item_stock s LEFT JOIN variante_producto v ON v.comercio_id=s.comercio_id AND v.id=s.variante_id LEFT JOIN producto p ON p.comercio_id=v.comercio_id AND p.id=v.producto_id LEFT JOIN insumo i ON i.comercio_id=s.comercio_id AND i.id=s.insumo_id LEFT JOIN LATERAL(SELECT sum(cantidad) saldo FROM movimiento_stock x WHERE x.comercio_id=s.comercio_id AND x.sucursal_id=s.sucursal_id AND x.item_stock_id=s.id) m ON true
WHERE s.comercio_id=sqlc.arg(comercio_id)::uuid AND s.sucursal_id=sqlc.arg(sucursal_id)::uuid AND (sqlc.narg(busqueda)::text IS NULL OR coalesce(p.nombre||' - '||v.nombre,i.nombre) ILIKE '%'||sqlc.narg(busqueda)::text||'%') AND (sqlc.narg(tipo)::text IS NULL OR CASE WHEN s.insumo_id IS NULL THEN p.tipo ELSE 'ingrediente' END=sqlc.narg(tipo)::text) AND (sqlc.narg(solo_controlados)::boolean IS NULL OR coalesce(v.controla_stock,true)=sqlc.narg(solo_controlados)::boolean);

-- name: ListStockBalances :many
SELECT s.id::text, coalesce(s.variante_id::text,'') AS variante_id, coalesce(s.insumo_id::text,'') AS insumo_id, coalesce(p.nombre||' - '||v.nombre,i.nombre) nombre, CASE WHEN s.insumo_id IS NULL THEN p.tipo ELSE 'ingrediente' END tipo, coalesce(v.unidad,i.unidad_base) unidad, coalesce(v.controla_stock,true) controla_stock, coalesce(i.stock_minimo,0)::numeric(20,6)::text stock_minimo, coalesce(sum(m.cantidad),0)::numeric(20,6)::text saldo
FROM item_stock s LEFT JOIN variante_producto v ON v.comercio_id=s.comercio_id AND v.id=s.variante_id LEFT JOIN producto p ON p.comercio_id=v.comercio_id AND p.id=v.producto_id LEFT JOIN insumo i ON i.comercio_id=s.comercio_id AND i.id=s.insumo_id LEFT JOIN movimiento_stock m ON m.comercio_id=s.comercio_id AND m.sucursal_id=s.sucursal_id AND m.item_stock_id=s.id
WHERE s.comercio_id=sqlc.arg(comercio_id)::uuid AND s.sucursal_id=sqlc.arg(sucursal_id)::uuid AND (sqlc.narg(busqueda)::text IS NULL OR coalesce(p.nombre||' - '||v.nombre,i.nombre) ILIKE '%'||sqlc.narg(busqueda)::text||'%') AND (sqlc.narg(tipo)::text IS NULL OR CASE WHEN s.insumo_id IS NULL THEN p.tipo ELSE 'ingrediente' END=sqlc.narg(tipo)::text) AND (sqlc.narg(solo_controlados)::boolean IS NULL OR coalesce(v.controla_stock,true)=sqlc.narg(solo_controlados)::boolean) AND (sqlc.narg(cursor_id)::uuid IS NULL OR s.id>sqlc.narg(cursor_id)::uuid)
GROUP BY s.id,v.id,i.id,p.nombre,i.nombre,v.nombre,v.unidad,i.unidad_base,i.stock_minimo,v.controla_stock,p.tipo ORDER BY s.id LIMIT sqlc.arg(limite)::integer;

-- name: ListStockMovements :many
SELECT m.id,m.item_stock_id,m.tipo,m.cantidad::text,m.motivo,m.fecha,m.origen_id,m.item_pedido_id,m.componente_id,m.movimiento_original_id,m.costo_unitario::text,coalesce(p.nombre||' - '||v.nombre,i.nombre) nombre,coalesce(v.unidad,i.unidad_base) unidad
FROM movimiento_stock m JOIN item_stock s ON s.comercio_id=m.comercio_id AND s.sucursal_id=m.sucursal_id AND s.id=m.item_stock_id LEFT JOIN variante_producto v ON v.comercio_id=s.comercio_id AND v.id=s.variante_id LEFT JOIN producto p ON p.comercio_id=v.comercio_id AND p.id=v.producto_id LEFT JOIN insumo i ON i.comercio_id=s.comercio_id AND i.id=s.insumo_id
WHERE m.comercio_id=sqlc.arg(comercio_id)::uuid AND m.sucursal_id=sqlc.arg(sucursal_id)::uuid AND (sqlc.narg(variante_id)::uuid IS NULL OR s.variante_id=sqlc.narg(variante_id)::uuid) AND (sqlc.narg(insumo_id)::uuid IS NULL OR s.insumo_id=sqlc.narg(insumo_id)::uuid) AND (sqlc.narg(origen_id)::uuid IS NULL OR m.origen_id=sqlc.narg(origen_id)::uuid) AND (sqlc.narg(tipo)::text IS NULL OR m.tipo=sqlc.narg(tipo)::text) AND (sqlc.narg(desde)::date IS NULL OR m.dia_operativo>=sqlc.narg(desde)::date) AND (sqlc.narg(hasta)::date IS NULL OR m.dia_operativo<=sqlc.narg(hasta)::date) AND (sqlc.narg(cursor_fecha)::timestamptz IS NULL OR (m.fecha,m.id)<(sqlc.narg(cursor_fecha)::timestamptz,sqlc.narg(cursor_id)::uuid))
ORDER BY m.fecha DESC,m.id DESC LIMIT sqlc.arg(limite)::integer;

-- name: CreateStockItemForVariant :one
WITH ins AS (INSERT INTO item_stock(id,comercio_id,sucursal_id,variante_id) SELECT sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid,v.id FROM variante_producto v WHERE v.comercio_id=sqlc.arg(comercio_id)::uuid AND v.id=sqlc.arg(variante_id)::uuid AND v.activo ON CONFLICT(comercio_id,sucursal_id,variante_id) WHERE variante_id IS NOT NULL DO NOTHING RETURNING id)
SELECT coalesce((SELECT id FROM ins),(SELECT id FROM item_stock WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND variante_id=sqlc.arg(variante_id)::uuid))::uuid;

-- name: CreateStockItemForIngredient :one
WITH ins AS (INSERT INTO item_stock(id,comercio_id,sucursal_id,insumo_id) SELECT sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid,i.id FROM insumo i WHERE i.comercio_id=sqlc.arg(comercio_id)::uuid AND i.id=sqlc.arg(insumo_id)::uuid AND i.activo ON CONFLICT(comercio_id,sucursal_id,insumo_id) WHERE insumo_id IS NOT NULL DO NOTHING RETURNING id)
SELECT coalesce((SELECT id FROM ins),(SELECT id FROM item_stock WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND insumo_id=sqlc.arg(insumo_id)::uuid))::uuid;

-- name: EnableVariantStock :one
WITH flag AS (UPDATE variante_producto SET controla_stock=sqlc.arg(controla_stock)::boolean,actualizado_en=now() WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(variante_id)::uuid RETURNING id), item AS (
 INSERT INTO item_stock(id,comercio_id,sucursal_id,variante_id) SELECT sqlc.arg(stock_id)::uuid,sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid,id FROM flag WHERE sqlc.arg(controla_stock)::boolean ON CONFLICT(comercio_id,sucursal_id,variante_id) WHERE variante_id IS NOT NULL DO NOTHING RETURNING id)
SELECT jsonb_build_object('variante_id',flag.id,'controla_stock',sqlc.arg(controla_stock)::boolean,'stock_item_id',CASE WHEN sqlc.arg(controla_stock)::boolean THEN coalesce((SELECT id FROM item),(SELECT id FROM item_stock WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND variante_id=flag.id)) ELSE NULL END) FROM flag;

-- name: InsertManualStockMovement :one
WITH s AS (SELECT * FROM item_stock WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND id=sqlc.arg(item_stock_id)::uuid)
INSERT INTO movimiento_stock(id,comercio_id,sucursal_id,item_stock_id,tipo,cantidad,motivo,registrado_por_id,dia_operativo)
SELECT sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid,s.id,sqlc.arg(tipo)::text,CASE WHEN sqlc.arg(tipo)::text='entrada' OR (sqlc.arg(tipo)::text='ajuste' AND sqlc.arg(direccion)::text='entrada') THEN sqlc.arg(cantidad)::text::numeric ELSE -sqlc.arg(cantidad)::text::numeric END,sqlc.arg(motivo)::text,sqlc.arg(actor_id)::uuid,(now() AT TIME ZONE br.zona_horaria)::date
FROM s JOIN sucursal br ON br.comercio_id=sqlc.arg(comercio_id)::uuid AND br.id=sqlc.arg(sucursal_id)::uuid
RETURNING jsonb_build_object('id',id,'item_stock_id',item_stock_id,'tipo',tipo,'cantidad',cantidad::text,'motivo',motivo,'fecha',fecha);

-- name: InsertStockReversal :one
INSERT INTO movimiento_stock(id,comercio_id,sucursal_id,item_stock_id,tipo,cantidad,motivo,movimiento_original_id,registrado_por_id,dia_operativo)
SELECT sqlc.arg(id)::uuid,m.comercio_id,m.sucursal_id,m.item_stock_id,'reversion',sqlc.arg(cantidad)::text::numeric,sqlc.arg(motivo)::text,m.id,sqlc.arg(actor_id)::uuid,(now() AT TIME ZONE br.zona_horaria)::date FROM movimiento_stock m JOIN sucursal br ON br.comercio_id=m.comercio_id AND br.id=m.sucursal_id WHERE m.comercio_id=sqlc.arg(comercio_id)::uuid AND m.sucursal_id=sqlc.arg(sucursal_id)::uuid AND m.id=sqlc.arg(movimiento_id)::uuid AND m.cantidad<0
RETURNING jsonb_build_object('id',id,'item_stock_id',item_stock_id,'tipo',tipo,'cantidad',cantidad::text,'motivo',motivo,'movimiento_original_id',movimiento_original_id,'fecha',fecha);

-- name: ListIngredients :many
SELECT id::text,nombre,unidad_base,stock_minimo::numeric(20,6)::text stock_minimo,activo,creado_en FROM insumo WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND (sqlc.narg(busqueda)::text IS NULL OR nombre ILIKE '%'||sqlc.narg(busqueda)::text||'%') AND (sqlc.narg(activo)::boolean IS NULL OR activo=sqlc.narg(activo)::boolean) AND (sqlc.narg(cursor_id)::uuid IS NULL OR id>sqlc.narg(cursor_id)::uuid) ORDER BY id LIMIT sqlc.arg(limite)::integer;
-- name: CreateIngredient :one
WITH i AS (INSERT INTO insumo(id,comercio_id,nombre,unidad_base,stock_minimo) VALUES(sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,sqlc.arg(nombre)::text,sqlc.arg(unidad_base)::text,sqlc.arg(stock_minimo)::text::numeric) RETURNING *)
SELECT jsonb_build_object('id',i.id,'nombre',i.nombre,'unidad_base',i.unidad_base,'stock_minimo',i.stock_minimo::text,'activo',i.activo) FROM i;
-- name: UpdateIngredient :one
UPDATE insumo SET nombre=coalesce(sqlc.narg(nombre)::text,nombre),stock_minimo=coalesce(sqlc.narg(stock_minimo)::text::numeric,stock_minimo),activo=coalesce(sqlc.narg(activo)::boolean,activo),actualizado_en=now() WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(id)::uuid RETURNING jsonb_build_object('id',id,'nombre',nombre,'unidad_base',unidad_base,'stock_minimo',stock_minimo::text,'activo',activo);

-- name: ListRecipes :one
SELECT coalesce(jsonb_agg(jsonb_build_object('id',rv.id,'variante_id',rv.variante_id,'numero_version',rv.numero_version,'activa',rv.activa,'creado_en',rv.creado_en,'componentes',coalesce((SELECT jsonb_agg(jsonb_build_object('id',rc.id,'insumo_id',rc.insumo_id,'nombre',i.nombre,'unidad',i.unidad_base,'cantidad_por_unidad',rc.cantidad_por_unidad::text) ORDER BY rc.id) FROM receta_componente rc JOIN insumo i ON i.comercio_id=rc.comercio_id AND i.id=rc.insumo_id WHERE rc.comercio_id=rv.comercio_id AND rc.receta_id=rv.id),'[]'::jsonb)) ORDER BY rv.variante_id,rv.numero_version DESC),'[]'::jsonb) FROM receta_version rv WHERE rv.comercio_id=sqlc.arg(comercio_id)::uuid AND (sqlc.narg(variante_id)::uuid IS NULL OR rv.variante_id=sqlc.narg(variante_id)::uuid);
-- name: LockRecipeVariant :one
SELECT id FROM variante_producto WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(variante_id)::uuid FOR UPDATE;
-- name: DeactivateRecipeVersions :exec
UPDATE receta_version SET activa=false WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND variante_id=sqlc.arg(variante_id)::uuid AND activa;
-- name: CreateRecipeVersion :one
INSERT INTO receta_version(id,comercio_id,variante_id,numero_version,creado_por_id) VALUES(sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,sqlc.arg(variante_id)::uuid,(SELECT coalesce(max(numero_version)+1,1) FROM receta_version WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND variante_id=sqlc.arg(variante_id)::uuid),sqlc.arg(actor_id)::uuid) RETURNING jsonb_build_object('id',id,'variante_id',variante_id,'numero_version',numero_version,'activa',activa);
-- name: InsertRecipeComponents :execrows
INSERT INTO receta_componente(id,comercio_id,receta_id,insumo_id,cantidad_por_unidad)
SELECT x.id,sqlc.arg(comercio_id)::uuid,sqlc.arg(receta_id)::uuid,x.insumo_id,x.cantidad::text::numeric FROM jsonb_to_recordset(sqlc.arg(componentes)::jsonb) x(id uuid,insumo_id uuid,cantidad text);

-- name: PreviewRoundStock :one
WITH req AS (
 SELECT st.id stock_id,p.nombre||' - '||v.nombre nombre,v.unidad,-i.cantidad qty,i.id item_id,NULL::uuid componente_id FROM item_pedido i JOIN variante_producto v ON v.comercio_id=i.comercio_id AND v.id=i.variante_id AND v.controla_stock JOIN producto p ON p.comercio_id=v.comercio_id AND p.id=v.producto_id AND p.tipo='reventa' JOIN item_stock st ON st.comercio_id=i.comercio_id AND st.sucursal_id=i.sucursal_id AND st.variante_id=v.id WHERE i.comercio_id=sqlc.arg(comercio_id)::uuid AND i.sucursal_id=sqlc.arg(sucursal_id)::uuid AND i.ronda_id=sqlc.arg(ronda_id)::uuid AND i.estado='activo'
 UNION ALL SELECT st.id,i.nombre,i.unidad_base,-(it.cantidad*c.cantidad_por_unidad),it.id,c.id FROM item_pedido it JOIN receta_version rv ON rv.comercio_id=it.comercio_id AND rv.variante_id=it.variante_id AND rv.activa JOIN receta_componente c ON c.comercio_id=rv.comercio_id AND c.receta_id=rv.id JOIN item_stock st ON st.comercio_id=it.comercio_id AND st.sucursal_id=it.sucursal_id AND st.insumo_id=c.insumo_id JOIN insumo i ON i.comercio_id=c.comercio_id AND i.id=c.insumo_id WHERE it.comercio_id=sqlc.arg(comercio_id)::uuid AND it.sucursal_id=sqlc.arg(sucursal_id)::uuid AND it.ronda_id=sqlc.arg(ronda_id)::uuid AND it.estado='activo'
) SELECT coalesce(jsonb_agg(jsonb_build_object('item_stock_id',x.stock_id,'nombre',x.nombre,'unidad',x.unidad,'requerido',(-x.requerido)::text,'disponible',x.saldo::text,'faltante',greatest(0,-x.requerido-x.saldo)::text) ORDER BY x.nombre,x.stock_id),'[]'::jsonb) FROM (SELECT r.stock_id,r.nombre,r.unidad,sum(r.qty) requerido,coalesce(sum(m.cantidad),0) saldo FROM req r LEFT JOIN movimiento_stock m ON m.comercio_id=sqlc.arg(comercio_id)::uuid AND m.sucursal_id=sqlc.arg(sucursal_id)::uuid AND m.item_stock_id=r.stock_id GROUP BY r.stock_id,r.nombre,r.unidad) x;
-- name: ConsumirStockRonda :one
SELECT consumir_stock_ronda(sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid,sqlc.arg(ronda_id)::uuid)::integer AS movimientos;

-- name: ConsumirStockComboRonda :one
SELECT consumir_stock_combo_ronda(sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid,sqlc.arg(ronda_id)::uuid)::integer AS movimientos;

