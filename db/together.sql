-- Aplicar una vez antes de habilitar Dúo. No altera las tablas del historial.
BEGIN;
CREATE TABLE IF NOT EXISTS app_private.duo_sessions (
  digest text PRIMARY KEY,
  usuario integer NOT NULL REFERENCES usuarios_spotify(id),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days'
);
CREATE TABLE IF NOT EXISTS app_private.duo_entries (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  autor integer NOT NULL REFERENCES usuarios_spotify(id),
  destino integer REFERENCES usuarios_spotify(id),
  tipo text NOT NULL CHECK (tipo IN ('recuerdo','mensaje','favorito','nota')),
  categoria text NOT NULL CHECK (categoria IN ('canciones','artistas','albumes')),
  spotify_id varchar(22) NOT NULL,
  texto varchar(600) NOT NULL DEFAULT '',
  fecha date NOT NULL DEFAULT current_date,
  puntos smallint CHECK (puntos BETWEEN 1 AND 10),
  escuchada boolean NOT NULL DEFAULT false,
  respuesta varchar(300) NOT NULL DEFAULT '',
  creado timestamptz DEFAULT now(),
  CHECK (destino IS NULL OR destino <> autor),
  CHECK (tipo <> 'mensaje' OR destino IS NOT NULL),
  CHECK ((tipo = 'nota') = (puntos IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS duo_single ON app_private.duo_entries
  (autor,tipo,categoria,spotify_id) WHERE tipo IN ('favorito','nota');
ALTER TABLE app_private.duo_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_private.duo_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.duo_sessions, app_private.duo_entries FROM PUBLIC;
COMMIT;
