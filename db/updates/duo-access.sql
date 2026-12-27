-- Después de together.sql y eras.sql. Solo el servidor verifica la sesión y la autoría.
BEGIN;
GRANT SELECT, INSERT (digest, usuario), DELETE ON app_private.duo_sessions TO duo_runtime;
GRANT SELECT, INSERT (autor,destino,tipo,categoria,spotify_id,texto,fecha,puntos),
  UPDATE (puntos,respuesta,escuchada) ON app_private.duo_entries TO duo_runtime;
GRANT SELECT, INSERT (autor,titulo,color,recuerdos),
  UPDATE (titulo,color,recuerdos,version) ON app_private.duo_eras TO duo_runtime;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['duo_sessions','duo_entries','duo_eras'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='app_private'
                   AND tablename=t AND policyname='duo_server') THEN
      EXECUTE format('CREATE POLICY duo_server ON app_private.%I TO duo_runtime USING (true) WITH CHECK (true)', t);
    END IF;
  END LOOP;
END $$;
COMMIT;
