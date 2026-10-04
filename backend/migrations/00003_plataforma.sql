-- +goose Up
CREATE TABLE administrador_plataforma (
 id uuid PRIMARY KEY, nombre text NOT NULL CHECK(length(btrim(nombre)) BETWEEN 1 AND 120),
 email text NOT NULL UNIQUE CHECK(email=lower(btrim(email)) AND length(email)<=254),
 password_hash text NOT NULL, estado text NOT NULL DEFAULT 'activo' CHECK(estado IN ('activo','inactivo')),
 creado_en timestamptz NOT NULL DEFAULT now(), actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sesion_plataforma (
 id uuid PRIMARY KEY, usuario_id uuid NOT NULL REFERENCES administrador_plataforma(id),
 token_hash bytea NOT NULL UNIQUE CHECK(octet_length(token_hash)=32), vence_en timestamptz NOT NULL,
 revocada_en timestamptz, creado_en timestamptz NOT NULL DEFAULT now(), CHECK(vence_en>creado_en)
);
CREATE INDEX sesion_plataforma_usuario ON sesion_plataforma(usuario_id);
CREATE TABLE auditoria_plataforma (
 id uuid PRIMARY KEY, actor_id uuid NOT NULL REFERENCES administrador_plataforma(id),
 comercio_id uuid NOT NULL REFERENCES comercio(id), accion text NOT NULL,
 antes jsonb, despues jsonb, motivo text, fecha timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auditoria_plataforma_fecha ON auditoria_plataforma(comercio_id,fecha);
ALTER TABLE administrador_plataforma ENABLE ROW LEVEL SECURITY;
ALTER TABLE administrador_plataforma FORCE ROW LEVEL SECURITY;
ALTER TABLE sesion_plataforma ENABLE ROW LEVEL SECURITY;
ALTER TABLE sesion_plataforma FORCE ROW LEVEL SECURITY;
ALTER TABLE auditoria_plataforma ENABLE ROW LEVEL SECURITY;
ALTER TABLE auditoria_plataforma FORCE ROW LEVEL SECURITY;

-- +goose StatementBegin
CREATE FUNCTION plataforma_credentials(p_email text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('id',id,'nombre',nombre,'email',email,'estado',estado,'password_hash',password_hash)
 FROM public.administrador_plataforma WHERE email=p_email;
$$;
CREATE FUNCTION plataforma_session(p_hash bytea) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('sesion_id',s.id,'id',a.id,'nombre',a.nombre,'email',a.email,'estado',a.estado)
 FROM public.sesion_plataforma s JOIN public.administrador_plataforma a ON a.id=s.usuario_id
 WHERE s.token_hash=p_hash AND s.revocada_en IS NULL AND s.vence_en>now() AND a.estado='activo';
$$;
CREATE FUNCTION plataforma_create_session(p_id uuid,p_user uuid,p_hash bytea,p_expiry timestamptz) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 PERFORM 1 FROM public.administrador_plataforma WHERE id=p_user AND estado='activo' FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO public.sesion_plataforma(id,usuario_id,token_hash,vence_en) VALUES(p_id,p_user,p_hash,p_expiry);
 RETURN true;
END;
$$;
CREATE FUNCTION plataforma_revoke_session(p_hash bytea) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 UPDATE public.sesion_plataforma SET revocada_en=now() WHERE token_hash=p_hash AND revocada_en IS NULL;
 RETURN FOUND;
END;
$$;
CREATE FUNCTION plataforma_operacion(p_hash bytea,p_accion text,p_datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid; cid uuid; uid uuid; bid uuid; mid uuid; prior jsonb; result jsonb; existing_user public.usuario;
BEGIN
 SELECT a.id INTO actor FROM public.administrador_plataforma a JOIN public.sesion_plataforma s ON s.usuario_id=a.id
 WHERE s.token_hash=p_hash AND s.revocada_en IS NULL AND s.vence_en>now() AND a.estado='activo' FOR SHARE OF a,s;
 IF actor IS NULL THEN RAISE EXCEPTION 'platform session required' USING ERRCODE='42501'; END IF;
 IF p_accion='listar' THEN
  SELECT jsonb_build_object('comercios',COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM (
   SELECT c.id,c.nombre,c.slug,c.moneda,c.estado,c.creado_en FROM public.comercio c
   WHERE (p_datos->>'estado'='' OR c.estado=p_datos->>'estado')
   AND (strpos(lower(c.nombre),lower(p_datos->>'q'))>0 OR strpos(c.slug,lower(p_datos->>'q'))>0)
   ORDER BY c.creado_en DESC,c.id LIMIT (p_datos->>'limite')::int OFFSET ((p_datos->>'pagina')::int-1)*(p_datos->>'limite')::int
  ) t),'[]'::jsonb),'total',(SELECT count(*) FROM public.comercio c
   WHERE (p_datos->>'estado'='' OR c.estado=p_datos->>'estado')
   AND (strpos(lower(c.nombre),lower(p_datos->>'q'))>0 OR strpos(c.slug,lower(p_datos->>'q'))>0))) INTO result;
  RETURN result;
 END IF;
 IF p_accion='crear' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_datos->>'email',0));
  SELECT * INTO existing_user FROM public.usuario WHERE email=p_datos->>'email' FOR SHARE;
  IF p_datos->>'modo'='existente' THEN
   IF NOT FOUND THEN RAISE EXCEPTION 'user not found' USING ERRCODE='P0002'; END IF;
   IF existing_user.estado<>'activo' THEN RAISE EXCEPTION 'inactive user' USING ERRCODE='22023'; END IF;
   uid:=existing_user.id;
  ELSE
   IF FOUND THEN RAISE EXCEPTION 'existing user' USING ERRCODE='23505'; END IF;
   uid:=(p_datos->>'usuario_id')::uuid;
   INSERT INTO public.usuario(id,nombre,email,password_hash) VALUES(uid,p_datos->>'nombre',p_datos->>'email',p_datos->>'password_hash');
  END IF;
  cid:=(p_datos->>'comercio_id')::uuid; bid:=(p_datos->>'sucursal_id')::uuid; mid:=(p_datos->>'miembro_id')::uuid;
  INSERT INTO public.comercio(id,nombre,slug,moneda) VALUES(cid,p_datos->>'comercio',p_datos->>'slug',p_datos->>'moneda');
  INSERT INTO public.sucursal(id,comercio_id,nombre,zona_horaria,corte_dia_operativo)
   VALUES(bid,cid,p_datos->>'sucursal',p_datos->>'zona_horaria',(p_datos->>'corte')::time);
  INSERT INTO public.miembro_comercio(id,comercio_id,usuario_id,rol) VALUES(mid,cid,uid,'propietario');
  result:=jsonb_build_object('comercio_id',cid,'sucursal_id',bid,'usuario_id',uid,'miembro_id',mid);
  INSERT INTO public.auditoria_plataforma(id,actor_id,comercio_id,accion,despues)
   VALUES((p_datos->>'auditoria_id')::uuid,actor,cid,'comercio.crear',result || jsonb_build_object('nombre',p_datos->>'comercio','slug',p_datos->>'slug','estado','activo'));
  RETURN result;
 END IF;
 cid:=(p_datos->>'id')::uuid;
 IF p_accion='detalle' THEN
  SELECT to_jsonb(c) || jsonb_build_object('sucursales',COALESCE((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.nombre,s.id) FROM public.sucursal s WHERE s.comercio_id=cid),'[]'::jsonb),
   'propietarios',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',m.id,'usuario_id',u.id,'nombre',u.nombre,'email',u.email,'activo',m.activo,'estado_usuario',u.estado) ORDER BY u.nombre,u.id)
   FROM public.miembro_comercio m JOIN public.usuario u ON u.id=m.usuario_id WHERE m.comercio_id=cid AND m.rol='propietario'),'[]'::jsonb))
   INTO result FROM public.comercio c WHERE c.id=cid;
  IF result IS NULL THEN RAISE EXCEPTION 'commerce not found' USING ERRCODE='P0002'; END IF;
  RETURN result;
 END IF;
 IF p_accion='estado' THEN
  SELECT to_jsonb(c) INTO prior FROM public.comercio c WHERE c.id=cid FOR UPDATE;
  IF prior IS NULL THEN RAISE EXCEPTION 'commerce not found' USING ERRCODE='P0002'; END IF;
  IF prior->>'estado'<>p_datos->>'estado_esperado' THEN RAISE EXCEPTION 'state conflict' USING ERRCODE='23505'; END IF;
  IF prior->>'estado'=p_datos->>'estado' THEN RETURN prior; END IF;
  IF length(btrim(COALESCE(p_datos->>'motivo','')))=0 THEN RAISE EXCEPTION 'reason required' USING ERRCODE='22023'; END IF;
  UPDATE public.comercio SET estado=p_datos->>'estado',actualizado_en=now() WHERE id=cid RETURNING to_jsonb(comercio.*) INTO result;
  INSERT INTO public.auditoria_plataforma(id,actor_id,comercio_id,accion,antes,despues,motivo)
   VALUES((p_datos->>'auditoria_id')::uuid,actor,cid,'comercio.estado',prior,result,p_datos->>'motivo');
  RETURN result;
 END IF;
 RAISE EXCEPTION 'invalid operation' USING ERRCODE='22023';
END;
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION plataforma_credentials(text),plataforma_session(bytea),plataforma_create_session(uuid,uuid,bytea,timestamptz),plataforma_revoke_session(bytea),plataforma_operacion(bytea,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plataforma_credentials(text),plataforma_session(bytea),plataforma_create_session(uuid,uuid,bytea,timestamptz),plataforma_revoke_session(bytea),plataforma_operacion(bytea,text,jsonb) TO app_resto_app;

-- +goose Down
DROP FUNCTION plataforma_operacion(bytea,text,jsonb);
DROP FUNCTION plataforma_revoke_session(bytea);
DROP FUNCTION plataforma_create_session(uuid,uuid,bytea,timestamptz);
DROP FUNCTION plataforma_session(bytea);
DROP FUNCTION plataforma_credentials(text);
DROP TABLE auditoria_plataforma;
DROP TABLE sesion_plataforma;
DROP TABLE administrador_plataforma;
