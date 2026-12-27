const express = require('express');
const Sentry = require('@sentry/node');
const db = require('./db');
const { resumenError } = require('./safeErrors');
const { calcularMusicMatch } = require('./musicMatch');
const { calcularRecords } = require('./records');
const { calcularActividad } = require('./activityStats');

const { ZONA_HORARIA } = require('./config');
const { obtenerRewind } = require('./rewind');
const { rangoDeConsulta, relojLocal } = require('./rango');
const router = express.Router();
router.get('/catalogo', require('./catalogSearch'));
router.get('/explorar/:tipo/:spotifyId', require('./explore')(db));
router.get('/img', require('./imageProxy').crearProxyImagen());

router.get('/anios', async (_req, res) => {
  try {
    const { rows: [fecha] } = await db.query(
      'SELECT EXTRACT(YEAR FROM MIN(reproducido_en) AT TIME ZONE $1)::int AS primero FROM reproducciones',
      [ZONA_HORARIA]
    );
    const actual = Number(relojLocal(ZONA_HORARIA).local(new Date()).slice(0, 4));
    const primero = Math.min(actual, Math.max(2000, fecha.primero ?? actual));
    res.json(Array.from({ length: actual - primero + 1 }, (_, i) => actual - i));
  } catch (err) {
    Sentry.captureException(err, { tags: { ruta: '/api/anios' } });
    res.status(500).json({ error: 'No se pudieron consultar los años.' });
  }
});

router.get('/rango', (req, res) => {
  const rango = rangoDeConsulta(req, res);
  if (!res.headersSent) res.json(rango);
});

// ------------------------------------------------------------
// GET /api/currently-playing
// Devuelve qué está sonando ahora mismo en cada cuenta
// ------------------------------------------------------------
router.get('/currently-playing', async (_req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const { rows } = await db.query(`
      SELECT
        u.id AS usuario_id,
        u.nombre_display,
        u.imagen_url AS usuario_imagen,
        u.necesita_reconexion,
        u.ultima_sincronizacion_en, u.ultimo_error_sync,
        c.nombre AS cancion,
        c.spotify_track_id AS spotify_id,
        al.nombre AS album,
        al.imagen_url AS portada,
        c.duracion_ms,
        ra.empezo_en,
        ra.actualizado_en,
        string_agg(DISTINCT ar.nombre, ', ') AS artistas
      FROM usuarios_spotify u
      LEFT JOIN reproduccion_actual ra ON ra.usuario_id = u.id
      LEFT JOIN canciones c ON c.id = ra.cancion_id
      LEFT JOIN albumes al ON al.id = c.album_id
      LEFT JOIN cancion_artistas ca ON ca.cancion_id = c.id
      LEFT JOIN artistas ar ON ar.id = ca.artista_id
      GROUP BY u.id, u.nombre_display, u.imagen_url, u.necesita_reconexion, c.spotify_track_id, c.nombre, al.nombre, al.imagen_url, c.duracion_ms, ra.empezo_en, ra.actualizado_en
      ORDER BY u.id
    `);

    const DOS_MINUTOS = 2 * 60 * 1000;
    const resultado = rows.map((r) => ({
      ...r,
      sonando: r.actualizado_en
        ? Date.now() - new Date(r.actualizado_en).getTime() < DOS_MINUTOS
        : false
    }));

    res.json(resultado);
  } catch (err) {
    console.error('Error en /api/currently-playing:', resumenError(err));
    Sentry.captureException(err, { tags: { ruta: '/api/currently-playing' } });
    res.status(500).json({ error: 'No se pudo consultar el estado actual.' });
  }
});

// ------------------------------------------------------------
// Consultas SQL por tipo de ranking.
// ------------------------------------------------------------
const QUERY_CANCIONES = `
  WITH periodo_actual AS (
    SELECT r.cancion_id, COUNT(*)::int AS plays
    FROM reproducciones r
    WHERE r.reproducido_en >= now() - make_interval(days => $1)
      AND ($2::int IS NULL OR r.usuario_id = $2::int)
    GROUP BY r.cancion_id
  ),
  periodo_anterior AS (
    SELECT r.cancion_id, COUNT(*)::int AS plays
    FROM reproducciones r
    WHERE r.reproducido_en >= now() - make_interval(days => $1 * 2)
      AND r.reproducido_en < now() - make_interval(days => $1)
      AND ($2::int IS NULL OR r.usuario_id = $2::int)
    GROUP BY r.cancion_id
  ),
  rank_actual AS (
    SELECT cancion_id, plays, RANK() OVER (ORDER BY plays DESC)::int AS posicion
    FROM periodo_actual
  ),
  rank_anterior AS (
    SELECT cancion_id, RANK() OVER (ORDER BY plays DESC)::int AS posicion
    FROM periodo_anterior
  )
  SELECT
    c.id AS id,
    c.spotify_track_id AS spotify_id,
    c.nombre AS nombre,
    string_agg(DISTINCT ar.nombre, ', ') AS subtitulo,
    al.imagen_url AS portada,
    ra.posicion AS posicion,
    ra.plays AS veces_escuchada,
    ran.posicion AS posicion_anterior
  FROM rank_actual ra
  JOIN canciones c ON c.id = ra.cancion_id
  LEFT JOIN albumes al ON al.id = c.album_id
  LEFT JOIN cancion_artistas ca ON ca.cancion_id = c.id
  LEFT JOIN artistas ar ON ar.id = ca.artista_id
  LEFT JOIN rank_anterior ran ON ran.cancion_id = ra.cancion_id
  WHERE $5::text IS NULL
     OR c.nombre ILIKE '%' || $5 || '%'
     OR al.nombre ILIKE '%' || $5 || '%'
     OR EXISTS (
       SELECT 1 FROM cancion_artistas ca2
       JOIN artistas ar2 ON ar2.id = ca2.artista_id
       WHERE ca2.cancion_id = c.id AND ar2.nombre ILIKE '%' || $5 || '%'
     )
  GROUP BY c.id, c.nombre, al.imagen_url, ra.posicion, ra.plays, ran.posicion
  ORDER BY ra.posicion, c.id
  LIMIT $3 OFFSET $4
`;

const QUERY_ARTISTAS = `
  WITH periodo_actual AS (
    SELECT ca.artista_id, COUNT(*)::int AS plays
    FROM reproducciones r
    JOIN cancion_artistas ca ON ca.cancion_id = r.cancion_id
    WHERE r.reproducido_en >= now() - make_interval(days => $1)
      AND ($2::int IS NULL OR r.usuario_id = $2::int)
    GROUP BY ca.artista_id
  ),
  periodo_anterior AS (
    SELECT ca.artista_id, COUNT(*)::int AS plays
    FROM reproducciones r
    JOIN cancion_artistas ca ON ca.cancion_id = r.cancion_id
    WHERE r.reproducido_en >= now() - make_interval(days => $1 * 2)
      AND r.reproducido_en < now() - make_interval(days => $1)
      AND ($2::int IS NULL OR r.usuario_id = $2::int)
    GROUP BY ca.artista_id
  ),
  rank_actual AS (
    SELECT artista_id, plays, RANK() OVER (ORDER BY plays DESC)::int AS posicion
    FROM periodo_actual
  ),
  rank_anterior AS (
    SELECT artista_id, RANK() OVER (ORDER BY plays DESC)::int AS posicion
    FROM periodo_anterior
  )
  SELECT
    a.id AS id,
    a.spotify_artist_id AS spotify_id,
    a.nombre AS nombre,
    NULL AS subtitulo,
    a.imagen_url AS portada,
    ra.posicion AS posicion,
    ra.plays AS veces_escuchada,
    ran.posicion AS posicion_anterior
  FROM rank_actual ra
  JOIN artistas a ON a.id = ra.artista_id
  LEFT JOIN rank_anterior ran ON ran.artista_id = ra.artista_id
  WHERE $5::text IS NULL OR a.nombre ILIKE '%' || $5 || '%'
  ORDER BY ra.posicion, a.id
  LIMIT $3 OFFSET $4
`;

const QUERY_ALBUMES = `
  WITH periodo_actual AS (
    SELECT c.album_id, COUNT(*)::int AS plays
    FROM reproducciones r
    JOIN canciones c ON c.id = r.cancion_id
    WHERE c.album_id IS NOT NULL
      AND r.reproducido_en >= now() - make_interval(days => $1)
      AND ($2::int IS NULL OR r.usuario_id = $2::int)
    GROUP BY c.album_id
  ),
  periodo_anterior AS (
    SELECT c.album_id, COUNT(*)::int AS plays
    FROM reproducciones r
    JOIN canciones c ON c.id = r.cancion_id
    WHERE c.album_id IS NOT NULL
      AND r.reproducido_en >= now() - make_interval(days => $1 * 2)
      AND r.reproducido_en < now() - make_interval(days => $1)
      AND ($2::int IS NULL OR r.usuario_id = $2::int)
    GROUP BY c.album_id
  ),
  rank_actual AS (
    SELECT album_id, plays, RANK() OVER (ORDER BY plays DESC)::int AS posicion
    FROM periodo_actual
  ),
  rank_anterior AS (
    SELECT album_id, RANK() OVER (ORDER BY plays DESC)::int AS posicion
    FROM periodo_anterior
  )
  SELECT
    al.id AS id,
    al.spotify_album_id AS spotify_id,
    al.nombre AS nombre,
    string_agg(DISTINCT ar.nombre, ', ') AS subtitulo,
    al.imagen_url AS portada,
    ra.posicion AS posicion,
    ra.plays AS veces_escuchada,
    ran.posicion AS posicion_anterior
  FROM rank_actual ra
  JOIN albumes al ON al.id = ra.album_id
  LEFT JOIN canciones c3 ON c3.album_id = al.id
  LEFT JOIN cancion_artistas ca3 ON ca3.cancion_id = c3.id
  LEFT JOIN artistas ar ON ar.id = ca3.artista_id
  LEFT JOIN rank_anterior ran ON ran.album_id = ra.album_id
  WHERE $5::text IS NULL
     OR al.nombre ILIKE '%' || $5 || '%'
     OR EXISTS (
       SELECT 1 FROM canciones c4
       JOIN cancion_artistas ca4 ON ca4.cancion_id = c4.id
       JOIN artistas ar4 ON ar4.id = ca4.artista_id
       WHERE c4.album_id = al.id AND ar4.nombre ILIKE '%' || $5 || '%'
     )
  GROUP BY al.id, al.nombre, al.imagen_url, ra.posicion, ra.plays, ran.posicion
  ORDER BY ra.posicion, al.id
  LIMIT $3 OFFSET $4
`;

const QUERIES_POR_TIPO = {
  canciones: QUERY_CANCIONES,
  artistas: QUERY_ARTISTAS,
  albumes: QUERY_ALBUMES
};

const QUERIES_CON_RANGO = Object.fromEntries(Object.entries(QUERIES_POR_TIPO).map(([tipo, sql]) => [
  tipo,
  sql.replace('r.reproducido_en >= now() - make_interval(days => $1 * 2)', 'r.reproducido_en >= $6::timestamptz')
    .replace('r.reproducido_en < now() - make_interval(days => $1)', 'r.reproducido_en < $7::timestamptz')
    .replace('r.reproducido_en >= now() - make_interval(days => $1)',
      '($1::timestamptz IS NULL OR r.reproducido_en >= $1) AND r.reproducido_en <= $8::timestamptz')
]));

router.get('/rewind', async (req, res) => {
  if (req.query.anio === undefined) return res.status(400).json({ error: 'Indica el año del Rewind.' });
  const rango = rangoDeConsulta(req, res, 'all');
  if (!rango) return;
  try {
    res.set('Cache-Control', 'private, no-store');
    res.json(await obtenerRewind(req.query.anio, consultarRanking));
  } catch (err) {
    Sentry.captureException(err, { tags: { ruta: '/api/rewind' } });
    res.status(500).json({ error: 'No se pudo cargar Rewind.' });
  }
});

function consultarRanking(tipo, rango, usuarioId, limit, offset, busqueda, database = db, ids = null) {
  const sql = ids ? QUERIES_CON_RANGO[tipo].replaceAll('AND ($2::int',
    'AND r.usuario_id = ANY($9::int[]) AND ($2::int') : QUERIES_CON_RANGO[tipo];
  return database.query(sql, [
    rango.desde, usuarioId, limit, offset, busqueda, rango.desdePrev, rango.hastaPrev, rango.hasta, ...(ids ? [ids] : [])
  ]);
}

// ------------------------------------------------------------
// GET /api/charts
// ------------------------------------------------------------
router.get('/charts', async (req, res) => {
  const dias = parseInt(req.query.dias, 10) || 7;
  const scope = req.query.scope === 'individual' ? 'individual' : 'global';
  const usuarioId =
    scope === 'individual' && req.query.usuario_id
      ? parseInt(req.query.usuario_id, 10)
      : null;
  const tipo = Object.hasOwn(QUERIES_POR_TIPO, req.query.tipo) ? req.query.tipo : 'canciones';
  // El dashboard usa 20 por página; CSV puede pedir hasta 5001 para
  // detectar y comunicar si se alcanza su límite de exportación (5000).
  const limiteSolicitado = Number.parseInt(req.query.limit, 10);
  const limit = Number.isInteger(limiteSolicitado) && limiteSolicitado > 0
    ? Math.min(limiteSolicitado, 5001)
    : 20;
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  const busqueda = typeof req.query.busqueda === 'string' ? req.query.busqueda.trim() || null : null;

  const rango = rangoDeConsulta(req, res);
  if (res.headersSent) return;
  try {
    const { rows } = rango ? await consultarRanking(tipo, rango, usuarioId, limit, offset, busqueda)
      : await db.query(QUERIES_POR_TIPO[tipo], [dias, usuarioId, limit, offset, busqueda]);

    const resultado = rows.map((r) => ({
      ...r,
      cambio: r.posicion_anterior ? r.posicion_anterior - r.posicion : null
    }));

    res.json(resultado);
  } catch (err) {
    console.error('Error en /api/charts:', resumenError(err));
    Sentry.captureException(err, { tags: { ruta: '/api/charts' } });
    res.status(500).json({ error: 'No se pudo calcular el ranking.' });
  }
});

// ------------------------------------------------------------
// GET /api/usuarios
// ------------------------------------------------------------
router.get('/usuarios', async (_req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const { rows } = await db.query(
      'SELECT id, nombre_display, imagen_url, necesita_reconexion, ultima_sincronizacion_en, ultimo_intento_en, ultimo_error_sync, posibles_huecos, elementos_fallidos FROM usuarios_spotify ORDER BY id'
    );
    res.json(rows);
  } catch (err) {
    console.error('Error en /api/usuarios:', resumenError(err));
    Sentry.captureException(err, { tags: { ruta: '/api/usuarios' } });
    res.status(500).json({ error: 'No se pudo consultar los usuarios.' });
  }
});

// ------------------------------------------------------------
// GET /api/historial-item
// ------------------------------------------------------------
const QUERY_HISTORIAL_CANCION = `
  SELECT gs::date AS fecha, COALESCE(cnt.plays, 0) AS plays
  FROM generate_series(now()::date - interval '13 days', now()::date, interval '1 day') gs
  LEFT JOIN (
    SELECT date_trunc('day', reproducido_en) AS dia, COUNT(*)::int AS plays
    FROM reproducciones
    WHERE cancion_id = $1 AND ($2::int IS NULL OR usuario_id = $2::int)
    GROUP BY dia
  ) cnt ON cnt.dia = gs
  ORDER BY gs
`;

const QUERY_HISTORIAL_ARTISTA = `
  SELECT gs::date AS fecha, COALESCE(cnt.plays, 0) AS plays
  FROM generate_series(now()::date - interval '13 days', now()::date, interval '1 day') gs
  LEFT JOIN (
    SELECT date_trunc('day', r.reproducido_en) AS dia, COUNT(*)::int AS plays
    FROM reproducciones r
    JOIN cancion_artistas ca ON ca.cancion_id = r.cancion_id
    WHERE ca.artista_id = $1 AND ($2::int IS NULL OR r.usuario_id = $2::int)
    GROUP BY dia
  ) cnt ON cnt.dia = gs
  ORDER BY gs
`;

const QUERY_HISTORIAL_ALBUM = `
  SELECT gs::date AS fecha, COALESCE(cnt.plays, 0) AS plays
  FROM generate_series(now()::date - interval '13 days', now()::date, interval '1 day') gs
  LEFT JOIN (
    SELECT date_trunc('day', r.reproducido_en) AS dia, COUNT(*)::int AS plays
    FROM reproducciones r
    JOIN canciones c ON c.id = r.cancion_id
    WHERE c.album_id = $1 AND ($2::int IS NULL OR r.usuario_id = $2::int)
    GROUP BY dia
  ) cnt ON cnt.dia = gs
  ORDER BY gs
`;

const QUERIES_HISTORIAL = {
  canciones: QUERY_HISTORIAL_CANCION,
  artistas: QUERY_HISTORIAL_ARTISTA,
  albumes: QUERY_HISTORIAL_ALBUM
};

router.get('/historial-item', async (req, res) => {
  const tipo = Object.hasOwn(QUERIES_HISTORIAL, req.query.tipo) ? req.query.tipo : 'canciones';
  const id = parseInt(req.query.id, 10);
  const scope = req.query.scope === 'individual' ? 'individual' : 'global';
  const usuarioId =
    scope === 'individual' && req.query.usuario_id
      ? parseInt(req.query.usuario_id, 10)
      : null;

  if (!id) {
    return res.status(400).json({ error: 'Falta el id del ítem.' });
  }

  const rango = rangoDeConsulta(req, res);
  if (res.headersSent) return;
  try {
    const sql = QUERIES_HISTORIAL[tipo];
    const conRango = sql.replace("now()::date - interval '13 days', now()::date",
      "GREATEST(($4::timestamptz AT TIME ZONE $5)::date - 13, ($3::timestamptz AT TIME ZONE $5)::date), ($4 AT TIME ZONE $5)::date")
      .replace(/date_trunc\('day', (r\.)?reproducido_en\)/, (_, alias = '') => "date_trunc('day', " + alias + 'reproducido_en AT TIME ZONE $5)')
      .replace('GROUP BY dia', 'AND ($3::timestamptz IS NULL OR reproducido_en >= $3) AND reproducido_en <= $4 GROUP BY dia');
    const { rows } = rango ? await db.query(conRango, [id, usuarioId, rango.desde, rango.hasta, ZONA_HORARIA])
      : await db.query(sql, [id, usuarioId]);
    res.json(rango ? rows : rows.map((fila) => ({ ...fila, plays: String(fila.plays) })));
  } catch (err) {
    console.error('Error en /api/historial-item:', resumenError(err));
    Sentry.captureException(err, { tags: { ruta: '/api/historial-item' } });
    res.status(500).json({ error: 'No se pudo calcular el historial.' });
  }
});

// ------------------------------------------------------------
// GET /api/music-match?dias=7
// ------------------------------------------------------------
router.get('/music-match', async (req, res) => {
  const dias = parseInt(req.query.dias, 10) || 7;

  const rango = rangoDeConsulta(req, res);
  if (res.headersSent) return;
  try {
    const resultado = await calcularMusicMatch(dias, db, rango);
    res.json(resultado);
  } catch (err) {
    console.error('Error en /api/music-match:', resumenError(err));
    Sentry.captureException(err, { tags: { ruta: '/api/music-match' } });
    res.status(500).json({ error: 'No se pudo calcular el Music Match.' });
  }
});

// ------------------------------------------------------------
// GET /api/records?dias=7
// Insights históricos del dúo: Most Obsessed Track, Night Owl y
// Shared Obsession. Ver src/records.js para las definiciones
// exactas y los criterios de desempate documentados.
// ------------------------------------------------------------
router.get('/records', async (req, res) => {
  const diasParseado = parseInt(req.query.dias, 10);
  const dias = Number.isFinite(diasParseado) && diasParseado > 0 ? diasParseado : 7;

  const rango = rangoDeConsulta(req, res);
  if (res.headersSent) return;
  try {
    const resultado = await calcularRecords(dias, db, rango);
    res.json(resultado);
  } catch (err) {
    console.error('Error en /api/records:', resumenError(err));
    Sentry.captureException(err, { tags: { ruta: '/api/records' } });
    res.status(500).json({ error: 'No se pudieron calcular los records.' });
  }
});

// GET /api/activity?month=YYYY-MM&scope=global|individual&usuario_id=1
// Estadísticas derivadas del historial existente; no modifica reproducciones.
router.get('/activity', async (req, res) => {
  const rango = rangoDeConsulta(req, res);
  if (res.headersSent) return;
  const mes = req.query.month;
  if (mes && !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) {
    return res.status(400).json({ error: 'El mes debe tener formato YYYY-MM.' });
  }

  const scope = req.query.scope === 'individual' ? 'individual' : 'global';
  const usuarioId = scope === 'individual' ? Number.parseInt(req.query.usuario_id, 10) : null;

  try {
    const resultado = await calcularActividad({
      mes, rango,
      usuarioId: Number.isInteger(usuarioId) ? usuarioId : null
    });
    res.json(resultado);
  } catch (err) {
    console.error('Error en /api/activity:', resumenError(err));
    Sentry.captureException(err, { tags: { ruta: '/api/activity' } });
    res.status(500).json({ error: 'No se pudieron calcular las estadísticas de escucha.' });
  }
});

router.consultarRanking = consultarRanking;
router.QUERIES_POR_TIPO = QUERIES_POR_TIPO;
router.QUERIES_HISTORIAL = QUERIES_HISTORIAL;

module.exports = router;
