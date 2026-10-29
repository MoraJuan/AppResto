-- name: CatalogGetCategory :one
SELECT to_jsonb(t)::jsonb AS data FROM categoria_producto t WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(id)::uuid;

-- name: CatalogCreateCategory :one
INSERT INTO categoria_producto(id,comercio_id,nombre,orden,activo) VALUES(sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,(sqlc.arg(data)::jsonb->>'nombre')::text,(sqlc.arg(data)::jsonb->>'orden')::integer,(sqlc.arg(data)::jsonb->>'activo')::boolean) RETURNING to_jsonb(categoria_producto)::jsonb AS result;

-- name: CatalogUpdateCategory :one
UPDATE categoria_producto SET nombre=(sqlc.arg(data)::jsonb->>'nombre')::text,orden=(sqlc.arg(data)::jsonb->>'orden')::integer,activo=(sqlc.arg(data)::jsonb->>'activo')::boolean,actualizado_en=now() WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(id)::uuid RETURNING to_jsonb(categoria_producto)::jsonb AS result;

-- name: CatalogGetProduct :one
SELECT to_jsonb(t)::jsonb AS data FROM producto t WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(id)::uuid;

-- name: CatalogCreateProduct :one
INSERT INTO producto(id,comercio_id,categoria_id,nombre,descripcion,tipo,activo) VALUES(sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,(sqlc.arg(data)::jsonb->>'categoria_id')::uuid,(sqlc.arg(data)::jsonb->>'nombre')::text,(sqlc.arg(data)::jsonb->>'descripcion')::text,(sqlc.arg(data)::jsonb->>'tipo')::text,(sqlc.arg(data)::jsonb->>'activo')::boolean) RETURNING to_jsonb(producto)::jsonb AS result;

-- name: CatalogUpdateProduct :one
UPDATE producto SET categoria_id=(sqlc.arg(data)::jsonb->>'categoria_id')::uuid,nombre=(sqlc.arg(data)::jsonb->>'nombre')::text,descripcion=(sqlc.arg(data)::jsonb->>'descripcion')::text,tipo=(sqlc.arg(data)::jsonb->>'tipo')::text,activo=(sqlc.arg(data)::jsonb->>'activo')::boolean,actualizado_en=now() WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(id)::uuid RETURNING to_jsonb(producto)::jsonb AS result;

-- name: CatalogGetVariant :one
SELECT to_jsonb(t)::jsonb AS data FROM variante_producto t WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(id)::uuid;

-- name: CatalogCreateVariant :one
INSERT INTO variante_producto(id,comercio_id,producto_id,nombre,sku,unidad,activo) VALUES(sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,(sqlc.arg(data)::jsonb->>'producto_id')::uuid,(sqlc.arg(data)::jsonb->>'nombre')::text,(sqlc.arg(data)::jsonb->>'sku')::text,(sqlc.arg(data)::jsonb->>'unidad')::text,(sqlc.arg(data)::jsonb->>'activo')::boolean) RETURNING to_jsonb(variante_producto)::jsonb AS result;

-- name: CatalogUpdateVariant :one
UPDATE variante_producto SET nombre=(sqlc.arg(data)::jsonb->>'nombre')::text,sku=(sqlc.arg(data)::jsonb->>'sku')::text,unidad=(sqlc.arg(data)::jsonb->>'unidad')::text,activo=(sqlc.arg(data)::jsonb->>'activo')::boolean,actualizado_en=now() WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(id)::uuid RETURNING to_jsonb(variante_producto)::jsonb AS result;

-- name: CatalogCategories :one
SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.orden,c.nombre,c.id),'[]'::jsonb)::jsonb AS data FROM categoria_producto c WHERE comercio_id=sqlc.arg(comercio_id)::uuid;
-- name: CatalogProducts :one
SELECT coalesce(jsonb_agg(to_jsonb(p) || jsonb_build_object('variantes',(SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY v.creado_en,v.id),'[]'::jsonb) FROM variante_producto v WHERE v.comercio_id=p.comercio_id AND v.producto_id=p.id)) ORDER BY p.nombre,p.id),'[]'::jsonb)::jsonb AS data FROM producto p WHERE comercio_id=sqlc.arg(comercio_id)::uuid;
-- name: CatalogSerialize :exec
SELECT pg_advisory_xact_lock(hashtextextended(sqlc.arg(comercio_id)::text,0));
-- name: CatalogBranch :one
SELECT (to_jsonb(s) - 'ultimo_numero_pedido')::jsonb AS data FROM sucursal s WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(id)::uuid AND activo;
-- name: CatalogOffers :one
SELECT coalesce(jsonb_agg(to_jsonb(o) || jsonb_build_object('precio',o.precio::text,'disponibilidad_efectiva',o.disponible AND v.activo AND p.activo AND c.activo AND s.activo) ORDER BY o.variante_id),'[]'::jsonb)::jsonb AS data
FROM oferta_sucursal o JOIN variante_producto v ON v.comercio_id=o.comercio_id AND v.id=o.variante_id
JOIN producto p ON p.comercio_id=v.comercio_id AND p.id=v.producto_id
JOIN categoria_producto c ON c.comercio_id=p.comercio_id AND c.id=p.categoria_id
JOIN sucursal s ON s.comercio_id=o.comercio_id AND s.id=o.sucursal_id
WHERE o.comercio_id=sqlc.arg(comercio_id)::uuid AND o.sucursal_id=sqlc.arg(sucursal_id)::uuid;
-- name: CatalogGetOffer :one
SELECT coalesce((SELECT to_jsonb(o) || jsonb_build_object('precio',o.precio::text) FROM oferta_sucursal o WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND variante_id=sqlc.arg(variante_id)::uuid),'null'::jsonb)::jsonb AS data;
-- name: CatalogSaveOffer :one
INSERT INTO oferta_sucursal(id,comercio_id,sucursal_id,variante_id,precio,disponible)
VALUES(sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid,sqlc.arg(variante_id)::uuid,sqlc.arg(precio)::text::numeric,sqlc.arg(disponible)::boolean)
ON CONFLICT(comercio_id,sucursal_id,variante_id) DO UPDATE SET precio=excluded.precio,disponible=excluded.disponible,actualizado_en=now()
RETURNING (to_jsonb(oferta_sucursal) || jsonb_build_object('precio',precio::text))::jsonb AS data;
