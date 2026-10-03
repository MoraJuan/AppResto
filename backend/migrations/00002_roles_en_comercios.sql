-- +goose Up
-- A session can list only its own active memberships without selecting a commerce.
-- Other memberships still require a selected commerce and owner authorization.
DROP POLICY miembro_read ON miembro_comercio;
CREATE POLICY miembro_read ON miembro_comercio FOR SELECT TO app_resto_app
USING (
 acceso_comercio(comercio_id) AND (
  (comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid
   AND (usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid OR acceso_comercio(comercio_id,true)))
  OR (nullif(current_setting('app.comercio_id',true),'') IS NULL
      AND usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid)
 )
);

-- +goose Down
DROP POLICY miembro_read ON miembro_comercio;
CREATE POLICY miembro_read ON miembro_comercio FOR SELECT TO app_resto_app
USING (comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid
 AND acceso_comercio(comercio_id)
 AND (usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid OR acceso_comercio(comercio_id,true)));
