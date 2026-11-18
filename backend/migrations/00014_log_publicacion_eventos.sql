-- +goose Up
-- Same publisher as 00005; a failing row is now logged with its type and error message.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION publicar_eventos(p_limite integer DEFAULT 100) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE e record; numero bigint; procesados integer := 0; demora double precision;
BEGIN
 IF p_limite IS NULL OR p_limite < 1 OR p_limite > 100 THEN
  RAISE EXCEPTION 'invalid batch size' USING ERRCODE='22023';
 END IF;
 FOR e IN SELECT id,comercio_id,tipo,intentos FROM public.evento_salida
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
   RAISE LOG 'event publication failed: event %, type %, attempt %, SQLSTATE %: %', e.id, e.tipo, e.intentos+1, SQLSTATE, SQLERRM;
   demora := LEAST(300.0, power(2.0, LEAST(e.intentos,9)) * (1.0 + random()*0.25));
   UPDATE public.evento_salida SET intentos=intentos+1,
    siguiente_intento=clock_timestamp()+demora*interval '1 second' WHERE id=e.id;
  END;
 END LOOP;
 RETURN procesados;
END;
$$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION publicar_eventos(p_limite integer DEFAULT 100) RETURNS integer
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
