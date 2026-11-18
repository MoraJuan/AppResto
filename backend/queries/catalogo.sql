-- name: CatalogGetCategory :one
SELECT to_jsonb(t)::jsonb AS data FROM categoria_producto t WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(id)::uuid;

-- name: CatalogCreateCategory :one
INSERT INTO categoria_producto(id,comercio_id,nombre,orden,activo,categoria_padre_id) VALUES(sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,(sqlc.arg(data)::jsonb->>'nombre')::text,(sqlc.arg(data)::jsonb->>'orden')::integer,(sqlc.arg(data)::jsonb->>'activo')::boolean,nullif(sqlc.arg(data)::jsonb->>'categoria_padre_id','')::uuid) RETURNING to_jsonb(categoria_producto)::jsonb AS result;

-- name: CatalogUpdateCategory :one
UPDATE categoria_producto SET nombre=(sqlc.arg(data)::jsonb->>'nombre')::text,orden=(sqlc.arg(data)::jsonb->>'orden')::integer,activo=(sqlc.arg(data)::jsonb->>'activo')::boolean,categoria_padre_id=nullif(sqlc.arg(data)::jsonb->>'categoria_padre_id','')::uuid,actualizado_en=now() WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(id)::uuid RETURNING to_jsonb(categoria_producto)::jsonb AS result;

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

-- name: CatalogProductsForBranch :one
SELECT coalesce(jsonb_agg(to_jsonb(p)||jsonb_build_object(
 'categoria_padre_id',cat.categoria_padre_id,
 'variantes',(SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY v.creado_en,v.id),'[]'::jsonb) FROM variante_producto v WHERE v.comercio_id=p.comercio_id AND v.producto_id=p.id),
 'sector_id',sm.sector_id,'sector_nombre',sc.nombre,'sector_version',coalesce(sm.version,0),
 'favorito',EXISTS(SELECT 1 FROM favorito_producto f WHERE f.comercio_id=p.comercio_id AND f.sucursal_id=sqlc.arg(sucursal_id)::uuid AND f.miembro_id=sqlc.arg(miembro_id)::uuid AND f.producto_id=p.id),
 'combo_version',coalesce(pc.version,0),
 'componentes_combo',coalesce((SELECT jsonb_agg(jsonb_build_object('variante_id',v.id,'nombre',pr.nombre||' - '||v.nombre,'cantidad',cc.cantidad_por_combo::text) ORDER BY pr.nombre,v.nombre,v.id) FROM producto_combo_componente cc JOIN variante_producto v ON v.comercio_id=cc.comercio_id AND v.id=cc.variante_id JOIN producto pr ON pr.comercio_id=v.comercio_id AND pr.id=v.producto_id WHERE cc.comercio_id=p.comercio_id AND cc.producto_combo_id=p.id),'[]'::jsonb)
 ) ORDER BY p.nombre,p.id),'[]'::jsonb)::jsonb AS data
FROM producto p JOIN categoria_producto cat ON cat.comercio_id=p.comercio_id AND cat.id=p.categoria_id
LEFT JOIN producto_sector_cocina sm ON sm.comercio_id=p.comercio_id AND sm.sucursal_id=sqlc.arg(sucursal_id)::uuid AND sm.producto_id=p.id
LEFT JOIN sector_cocina sc ON sc.comercio_id=sm.comercio_id AND sc.sucursal_id=sm.sucursal_id AND sc.id=sm.sector_id
LEFT JOIN producto_combo pc ON pc.comercio_id=p.comercio_id AND pc.producto_id=p.id
WHERE p.comercio_id=sqlc.arg(comercio_id)::uuid;

-- name: CatalogModifierGroupsForBranch :one
SELECT coalesce(jsonb_agg(jsonb_build_object('id',g.id,'producto_id',g.producto_id,'nombre',g.nombre,'orden',g.orden,'min_selecciones',g.min_selecciones,'max_selecciones',g.max_selecciones,'version',g.version,'opciones',coalesce((SELECT jsonb_agg(jsonb_build_object('id',o.id,'nombre',o.nombre,'adicional',coalesce(ps.adicional,0)::text,'activo',o.activo AND coalesce(ps.disponible,true),'orden',o.orden) ORDER BY o.orden,o.nombre,o.id) FROM opcion_modificador o LEFT JOIN precio_opcion_modificador_sucursal ps ON ps.comercio_id=o.comercio_id AND ps.sucursal_id=sqlc.arg(sucursal_id)::uuid AND ps.opcion_id=o.id WHERE o.comercio_id=g.comercio_id AND o.producto_id=g.producto_id AND o.grupo_id=g.id),'[]'::jsonb)) ORDER BY g.producto_id,g.orden,g.id),'[]'::jsonb)::jsonb AS data FROM grupo_modificador g WHERE g.comercio_id=sqlc.arg(comercio_id)::uuid AND g.activo;

-- name: CatalogSetFavorite :one
WITH p AS MATERIALIZED(SELECT id FROM producto WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(producto_id)::uuid), changed AS (
 INSERT INTO favorito_producto(comercio_id,sucursal_id,miembro_id,producto_id)
 SELECT sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid,sqlc.arg(miembro_id)::uuid,p.id FROM p WHERE sqlc.arg(favorito)::boolean
 ON CONFLICT(comercio_id,sucursal_id,miembro_id,producto_id) DO NOTHING RETURNING producto_id
), removed AS (DELETE FROM favorito_producto f USING p WHERE NOT sqlc.arg(favorito)::boolean AND f.comercio_id=sqlc.arg(comercio_id)::uuid AND f.sucursal_id=sqlc.arg(sucursal_id)::uuid AND f.miembro_id=sqlc.arg(miembro_id)::uuid AND f.producto_id=p.id RETURNING f.producto_id)
SELECT jsonb_build_object('producto_id',p.id,'favorito',sqlc.arg(favorito)::boolean) FROM p;

-- name: CatalogSaveComboComponents :one
WITH p AS MATERIALIZED(SELECT id,comercio_id FROM producto WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(producto_id)::uuid AND tipo='combo'), created AS (
 INSERT INTO producto_combo(comercio_id,producto_id,version) SELECT p.comercio_id,p.id,1 FROM p WHERE sqlc.arg(version_esperada)::bigint=0 ON CONFLICT DO NOTHING RETURNING comercio_id,producto_id,version
), updated AS (
 UPDATE producto_combo pc SET version=pc.version+1,actualizado_en=now() FROM p WHERE pc.comercio_id=p.comercio_id AND pc.producto_id=p.id AND pc.version=sqlc.arg(version_esperada)::bigint AND sqlc.arg(version_esperada)::bigint>0 RETURNING pc.comercio_id,pc.producto_id,pc.version
), changed AS (SELECT * FROM created UNION ALL SELECT * FROM updated), removed AS (
 DELETE FROM producto_combo_componente cc USING changed ch WHERE cc.comercio_id=ch.comercio_id AND cc.producto_combo_id=ch.producto_id RETURNING cc.variante_id
), inserted AS (
 INSERT INTO producto_combo_componente(comercio_id,producto_combo_id,variante_id,cantidad_por_combo)
 SELECT sqlc.arg(comercio_id)::uuid,sqlc.arg(producto_id)::uuid,(x.value->>'variante_id')::uuid,(x.value->>'cantidad')::numeric(20,6) FROM jsonb_array_elements(sqlc.arg(componentes)::jsonb) x(value) CROSS JOIN changed
 RETURNING variante_id
)
SELECT jsonb_build_object('producto_id',p.id,'combo_version',ch.version,'componentes',coalesce((SELECT jsonb_agg(jsonb_build_object('variante_id',v.id,'nombre',pr.nombre||' - '||v.nombre,'cantidad',cc.cantidad_por_combo::text) ORDER BY pr.nombre,v.nombre,v.id) FROM producto_combo_componente cc JOIN variante_producto v ON v.comercio_id=cc.comercio_id AND v.id=cc.variante_id JOIN producto pr ON pr.comercio_id=v.comercio_id AND pr.id=v.producto_id WHERE cc.comercio_id=p.comercio_id AND cc.producto_combo_id=p.id),'[]'::jsonb)) FROM p JOIN changed ch ON ch.producto_id=p.id WHERE (SELECT count(*) FROM jsonb_array_elements(sqlc.arg(componentes)::jsonb))=(SELECT count(*) FROM inserted);

-- name: CatalogSetProductSector :one
WITH p AS MATERIALIZED(SELECT id,comercio_id FROM producto WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND id=sqlc.arg(producto_id)::uuid FOR UPDATE), changed AS (
 INSERT INTO producto_sector_cocina(comercio_id,sucursal_id,producto_id,sector_id,version)
 SELECT p.comercio_id,sqlc.arg(sucursal_id)::uuid,p.id,sqlc.narg(sector_id)::uuid,1 FROM p WHERE sqlc.arg(version_esperada)::bigint=0
 ON CONFLICT(comercio_id,sucursal_id,producto_id) DO UPDATE SET sector_id=excluded.sector_id,version=producto_sector_cocina.version+1,actualizado_en=now()
 WHERE producto_sector_cocina.version=sqlc.arg(version_esperada)::bigint AND sqlc.arg(version_esperada)::bigint>0
 RETURNING producto_id,sector_id,version
)
SELECT jsonb_build_object('producto_id',ch.producto_id,'sector',CASE WHEN ch.sector_id IS NULL THEN NULL ELSE jsonb_build_object('id',ch.sector_id,'nombre',s.nombre) END,'version',ch.version)
FROM changed ch LEFT JOIN sector_cocina s ON s.comercio_id=sqlc.arg(comercio_id)::uuid AND s.sucursal_id=sqlc.arg(sucursal_id)::uuid AND s.id=ch.sector_id;

-- name: CatalogKitchenSectors :one
SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'nombre',nombre,'activo',activo,'version',version) ORDER BY nombre,id),'[]'::jsonb)::jsonb AS data FROM sector_cocina WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid;

-- name: CatalogCreateKitchenSector :one
INSERT INTO sector_cocina(id,comercio_id,sucursal_id,nombre,activo) VALUES(sqlc.arg(id)::uuid,sqlc.arg(comercio_id)::uuid,sqlc.arg(sucursal_id)::uuid,sqlc.arg(nombre)::text,sqlc.arg(activo)::boolean) RETURNING jsonb_build_object('id',id,'nombre',nombre,'activo',activo,'version',version);

-- name: CatalogUpdateKitchenSector :one
UPDATE sector_cocina SET nombre=coalesce(sqlc.narg(nombre)::text,nombre),activo=coalesce(sqlc.narg(activo)::boolean,activo),version=version+1,actualizado_en=now() WHERE comercio_id=sqlc.arg(comercio_id)::uuid AND sucursal_id=sqlc.arg(sucursal_id)::uuid AND id=sqlc.arg(id)::uuid AND version=sqlc.arg(version_esperada)::bigint RETURNING jsonb_build_object('id',id,'nombre',nombre,'activo',activo,'version',version);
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
