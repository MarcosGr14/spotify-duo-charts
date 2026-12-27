-- Requiere db/together.sql. Las referencias se validan al guardar y al leer.
BEGIN;
CREATE TABLE IF NOT EXISTS app_private.duo_eras (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  autor integer NOT NULL REFERENCES usuarios_spotify(id),
  titulo varchar(60) NOT NULL CHECK (btrim(titulo) <> ''),
  color text NOT NULL CHECK (color IN ('coral','lila','mar','menta','ambar')),
  recuerdos integer[] NOT NULL CHECK (cardinality(recuerdos) BETWEEN 1 AND 100),
  version integer NOT NULL DEFAULT 1
);
ALTER TABLE app_private.duo_eras ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.duo_eras FROM PUBLIC;
COMMIT;
