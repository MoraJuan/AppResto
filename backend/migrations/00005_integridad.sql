-- +goose Up
-- Rows are reserved and completed inside the same transaction as the mutation.
CREATE TABLE clave_idempotencia (
 comercio_id uuid NOT NULL REFERENCES comercio(id),
 actor_id uuid NOT NULL,
 metodo text NOT NULL CHECK (metodo IN ('POST','PATCH','PUT')),
 ruta text NOT NULL CHECK (length(ruta) BETWEEN 1 AND 2048),
 clave text NOT NULL CHECK (octet_length(clave) BETWEEN 1 AND 128 AND clave COLLATE "C" ~ '^[!-~]+$'),
 huella bytea NOT NULL CHECK (octet_length(huella)=32),
 estado_http integer CHECK (estado_http BETWEEN 200 AND 299),
 respuesta jsonb,
 creado_en timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (comercio_id,actor_id,metodo,ruta,clave),
 FOREIGN KEY (comercio_id,actor_id) REFERENCES miembro_comercio(comercio_id,id),
 CHECK ((estado_http IS NULL) = (respuesta IS NULL))
);
ALTER TABLE clave_idempotencia ENABLE ROW LEVEL SECURITY;
ALTER TABLE clave_idempotencia FORCE ROW LEVEL SECURITY;
CREATE POLICY clave_propia ON clave_idempotencia TO app_resto_app
 USING (comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid
  AND acceso_comercio(comercio_id)
  AND EXISTS (SELECT 1 FROM miembro_comercio m WHERE m.comercio_id=clave_idempotencia.comercio_id
   AND m.id=actor_id AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo))
 WITH CHECK (comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid
  AND acceso_comercio(comercio_id)
  AND EXISTS (SELECT 1 FROM miembro_comercio m WHERE m.comercio_id=clave_idempotencia.comercio_id
   AND m.id=actor_id AND m.usuario_id=nullif(current_setting('app.usuario_id',true),'')::uuid AND m.activo));
GRANT SELECT, INSERT ON clave_idempotencia TO app_resto_app;
GRANT UPDATE (estado_http,respuesta) ON clave_idempotencia TO app_resto_app;

-- The counter row lock is held until commit: a later cursor cannot become visible
-- before an earlier cursor, even with concurrent workers and late commits.
CREATE TABLE cursor_comercio (
 comercio_id uuid PRIMARY KEY REFERENCES comercio(id),
 ultimo bigint NOT NULL DEFAULT 0 CHECK (ultimo>=0)
);
CREATE TABLE evento_salida (
 id uuid PRIMARY KEY,
 comercio_id uuid NOT NULL REFERENCES comercio(id),
 sucursal_id uuid,
 auditoria_id uuid NOT NULL,
 tipo text NOT NULL,
 entidad text NOT NULL,
 entidad_id uuid NOT NULL,
 cursor bigint CHECK (cursor>0),
 creado_en timestamptz NOT NULL DEFAULT now(),
 publicado_en timestamptz,
 intentos integer NOT NULL DEFAULT 0 CHECK (intentos>=0),
 siguiente_intento timestamptz NOT NULL DEFAULT now(),
 UNIQUE (comercio_id,id), UNIQUE (comercio_id,cursor), UNIQUE (comercio_id,auditoria_id),
 FOREIGN KEY (comercio_id,sucursal_id) REFERENCES sucursal(comercio_id,id),
 FOREIGN KEY (comercio_id,auditoria_id) REFERENCES auditoria(comercio_id,id),
 CHECK ((cursor IS NULL) = (publicado_en IS NULL))
);
CREATE INDEX evento_salida_pendiente ON evento_salida(siguiente_intento,comercio_id,id) WHERE cursor IS NULL;
ALTER TABLE evento_salida ENABLE ROW LEVEL SECURITY;
ALTER TABLE evento_salida FORCE ROW LEVEL SECURITY;
CREATE POLICY evento_lectura ON evento_salida FOR SELECT TO app_resto_app
 USING (comercio_id=nullif(current_setting('app.comercio_id',true),'')::uuid
  AND acceso_comercio(comercio_id)
  AND (entidad <> 'miembro_comercio' OR acceso_comercio(comercio_id,true)));
GRANT SELECT (id,comercio_id,sucursal_id,tipo,entidad,entidad_id,cursor) ON evento_salida TO app_resto_app;

-- Each business audit row produces exactly one minimal invalidation event.
-- No snapshots, credentials or other audit data are copied to the event.
-- +goose StatementBegin
CREATE FUNCTION registrar_evento_auditoria() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.entidad IN ('comercio','sucursal','miembro_comercio','categoria_producto','producto','variante_producto','oferta_sucursal') THEN
  INSERT INTO public.evento_salida(id,comercio_id,sucursal_id,auditoria_id,tipo,entidad,entidad_id)
  VALUES(NEW.id,NEW.comercio_id,NEW.sucursal_id,NEW.id,NEW.accion,NEW.entidad,NEW.entidad_id);
 END IF;
 RETURN NEW;
END;
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION registrar_evento_auditoria() FROM PUBLIC;
CREATE TRIGGER auditoria_evento AFTER INSERT ON auditoria FOR EACH ROW EXECUTE FUNCTION registrar_evento_auditoria();

-- One bounded call is the entire worker capability. It exposes no row contents.
-- Retrying a failing row never discards it; jitter is applied below the cap.
-- +goose StatementBegin
CREATE FUNCTION publicar_eventos(p_limite integer DEFAULT 100) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE e record; numero bigint; procesados integer := 0; demora double precision;
BEGIN
 IF p_limite IS NULL OR p_limite < 1 OR p_limite > 100 THEN
  RAISE EXCEPTION 'invalid batch size' USING ERRCODE='22023';
 END IF;
 FOR e IN SELECT id,comercio_id,intentos FROM public.evento_salida
  WHERE cursor IS NULL AND siguiente_intento<=clock_timestamp()
  ORDER BY comercio_id,id FOR UPDATE SKIP LOCKED LIMIT p_limite
 LOOP
  BEGIN
   INSERT INTO public.cursor_comercio(comercio_id,ultimo) VALUES(e.comercio_id,1)
    ON CONFLICT(comercio_id) DO UPDATE SET ultimo=public.cursor_comercio.ultimo+1
    RETURNING ultimo INTO numero;
   UPDATE public.evento_salida SET cursor=numero,publicado_en=clock_timestamp(),intentos=intentos+1 WHERE id=e.id;
   procesados := procesados+1;
  EXCEPTION WHEN OTHERS THEN
   RAISE LOG 'event publication failed: event %, SQLSTATE %', e.id, SQLSTATE;
   demora := LEAST(300.0, power(2.0, LEAST(e.intentos,9)) * (1.0 + random()*0.25));
   UPDATE public.evento_salida SET intentos=intentos+1,
    siguiente_intento=clock_timestamp()+demora*interval '1 second' WHERE id=e.id;
  END;
 END LOOP;
 RETURN procesados;
END;
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION publicar_eventos(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION publicar_eventos(integer) TO app_resto_app;

-- +goose Down
DROP TRIGGER auditoria_evento ON auditoria;
DROP FUNCTION registrar_evento_auditoria(),publicar_eventos(integer);
DROP TABLE evento_salida,cursor_comercio,clave_idempotencia;
