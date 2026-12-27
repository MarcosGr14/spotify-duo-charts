const crypto = require('node:crypto');
const express = require('express');
const db = require('./db');
const { SPOTIFY_REDIRECT_URI, ZONA_HORARIA } = require('./config');
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const cookie = { httpOnly: true, secure: process.env.NODE_ENV === 'production' || SPOTIFY_REDIRECT_URI?.startsWith('https:'), sameSite: 'lax', path: '/api/duo' };
const router = express.Router();

async function iniciar(res, usuario) {
  const token = crypto.randomBytes(32).toString('hex');
  await db.query('DELETE FROM app_private.duo_sessions WHERE expires_at <= now()');
  await db.query('INSERT INTO app_private.duo_sessions(digest,usuario) VALUES ($1,$2)', [digest(token),usuario]);
  res.cookie('duo_session', token, { ...cookie, maxAge: 604800000 });
  res.redirect('/#duo');
}

router.use(async (req,res,next) => {
  res.set('Cache-Control','private, no-store');
  if (req.method !== 'GET' && (req.get('X-Duo') !== '1' || !req.is('application/json') ||
    (req.get('Sec-Fetch-Site') && req.get('Sec-Fetch-Site') !== 'same-origin'))) return res.sendStatus(403);
  const token = req.cookies?.duo_session;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return res.sendStatus(401);
  req.sessionDigest = digest(token);
  const { rows } = await db.query(`SELECT u.id,u.nombre_display, EXTRACT(EPOCH FROM (s.expires_at-now())) AS segundos FROM app_private.duo_sessions s
    JOIN usuarios_spotify u ON u.id=s.usuario WHERE s.digest=$1 AND s.expires_at>now()
    AND NOT u.necesita_reconexion`, [req.sessionDigest]);
  if (!rows.length) return res.sendStatus(401);
  req.cuenta = rows[0];
  next();
});
router.use(express.json({ limit: '6kb' }));
router.post('/salir', async (req,res) => {
  await db.query('DELETE FROM app_private.duo_sessions WHERE digest=$1',[req.sessionDigest]);
  res.clearCookie('duo_session',cookie).sendStatus(204);
});

const catalogo = {
  canciones: 'SELECT spotify_track_id FROM canciones WHERE spotify_track_id=$1',
  artistas: 'SELECT spotify_artist_id FROM artistas WHERE spotify_artist_id=$1',
  albumes: 'SELECT spotify_album_id FROM albumes WHERE spotify_album_id=$1'
};

function fechaValida(fecha) {
  return typeof fecha === 'string' && /^[1-9]\d{3}-\d\d-\d\d$/.test(fecha) &&
    Number.isFinite(Date.parse(fecha)) && new Date(fecha).toISOString().slice(0,10) === fecha;
}

const enteroPositivo = n => Number.isInteger(n) && n > 0 && n <= 2147483647;

router.get('/eras', async (req,res) => {
  const { rows } = await db.query(`
    SELECT id,titulo,color,version,recuerdos FROM app_private.duo_eras
    WHERE autor=$1 ORDER BY id DESC`, [req.cuenta.id]);
  res.json(rows);
});

router.post('/eras', async (req,res) => {
  const { id, version, titulo, color, recuerdos } = req.body || {};
  const editar = id !== undefined;
  if ((editar && (!enteroPositivo(id) || !enteroPositivo(version))) ||
      typeof titulo !== 'string' || !titulo.trim() || titulo.length > 60 ||
      !['coral','lila','mar','menta','ambar'].includes(color) ||
      !Array.isArray(recuerdos) || !recuerdos.length || recuerdos.length > 100 ||
      !recuerdos.every(enteroPositivo) || new Set(recuerdos).size !== recuerdos.length) {
    return res.sendStatus(400);
  }

  // Validación y escritura en una sola sentencia. Nunca modifica los recuerdos.
  const operacion = editar
    ? `UPDATE app_private.duo_eras SET titulo=$2,color=$3,recuerdos=$4,version=version+1
       WHERE autor=$1 AND id=$5 AND version=$6 AND (SELECT ok FROM acceso)`
    : `INSERT INTO app_private.duo_eras(autor,titulo,color,recuerdos)
       SELECT $1,$2,$3,$4 WHERE (SELECT ok FROM acceso)`;
  const { rows: [resultado] } = await db.query(`
    WITH acceso AS (
      SELECT count(*)=cardinality($4::int[]) AS ok FROM app_private.duo_entries
      WHERE id=ANY($4) AND tipo='recuerdo' AND (autor=$1 OR destino=$1)
    ), escritura AS (${operacion} RETURNING id)
    SELECT ok, EXISTS (SELECT 1 FROM escritura) AS guardado FROM acceso`,
    [req.cuenta.id,titulo.trim(),color,recuerdos,...(editar ? [id,version] : [])]);
  if (!resultado.ok) return res.sendStatus(400);
  if (!resultado.guardado) return res.sendStatus(409);
  res.sendStatus(editar ? 204 : 201);
});

// El orden depende de las fechas escritas en Dúo.
// El catálogo aporta el título del enlace después de filtrar por destinatario.
router.get('/recuerdos', async (req,res) => {
  const { desde=null, hasta=null, antes=null, era, vista='todos' } = req.query;
  const cursor = typeof antes === 'string' && /^(\d{4}-\d\d-\d\d):([1-9]\d{0,9})$/.exec(antes);
  if (era !== undefined && (typeof era !== 'string' || !/^\d{1,10}$/.test(era) || !enteroPositivo(Number(era)))) {
    return res.sendStatus(400);
  }
  // Sin era la consulta original no necesita acceder a la tabla nueva.
  const filtroEra = era === undefined ? '' :
    'AND e.id IN (SELECT unnest(recuerdos) FROM app_private.duo_eras WHERE autor=$1 AND id=$8)';
  if (![desde,hasta].every(f => f === null || fechaValida(f)) ||
      (desde && hasta && desde > hasta) ||
      !['todos','compartidos','hoy'].includes(vista) ||
      (antes !== null && (!cursor || !fechaValida(cursor[1]) || Number(cursor[2]) > 2147483647))) {
    return res.sendStatus(400);
  }
  const { rows } = await db.query(`
    WITH calendario AS (SELECT (now() AT TIME ZONE $7)::date AS hoy),
    seleccion AS (
      SELECT e.id,e.fecha,e.texto,e.categoria,e.spotify_id,e.autor=$1 AS propio,
        e.destino IS NOT NULL AS compartido
      FROM app_private.duo_entries e CROSS JOIN calendario
      WHERE e.tipo='recuerdo' AND (e.autor=$1 OR e.destino=$1)
        ${filtroEra}
        AND ($2::date IS NULL OR e.fecha >= $2)
        AND ($3::date IS NULL OR e.fecha <= $3)
        AND ($4::text <> 'compartidos' OR e.destino IS NOT NULL)
        AND ($4 <> 'hoy' OR (e.fecha < hoy AND to_char(e.fecha,'MM-DD')=to_char(hoy,'MM-DD')))
        AND ($5::date IS NULL OR (e.fecha,e.id) < ($5::date,$6::int))
      ORDER BY e.fecha DESC,e.id DESC LIMIT 41
    )
    SELECT s.id,to_char(s.fecha,'YYYY-MM-DD') AS fecha,s.texto,s.categoria,s.spotify_id,
      s.propio,s.compartido,COALESCE(c.nombre,a.nombre,l.nombre) AS nombre
    FROM seleccion s
    LEFT JOIN canciones c ON s.categoria='canciones' AND c.spotify_track_id=s.spotify_id
    LEFT JOIN artistas a ON s.categoria='artistas' AND a.spotify_artist_id=s.spotify_id
    LEFT JOIN albumes l ON s.categoria='albumes' AND l.spotify_album_id=s.spotify_id
    ORDER BY s.fecha DESC,s.id DESC`, [
    req.cuenta.id, desde, hasta, vista, cursor?.[1] ?? null, cursor?.[2] ?? null, ZONA_HORARIA, ...(era === undefined ? [] : [era])
  ]);
  const entradas = rows.slice(0,40);
  const ultimo = entradas.at(-1);
  res.json({ entradas, siguiente: rows.length > 40 ? `${ultimo.fecha}:${ultimo.id}` : null });
});

router.get('/', async (req,res) => {
  const { antes } = req.query;
  if (antes !== undefined && (typeof antes !== 'string' || !/^\d{1,9}$/.test(antes))) return res.sendStatus(400);
  const { rows } = await db.query(`SELECT e.id,e.tipo,e.categoria,e.spotify_id,e.texto,e.puntos,e.escuchada,e.respuesta,
    to_char(e.fecha,'YYYY-MM-DD') AS fecha,e.autor=$1 AS propio,e.destino IS NOT NULL AS compartido,
    u.nombre_display AS autor, d.nombre_display AS destino,COALESCE(c.nombre,a.nombre,l.nombre) AS nombre,
    COALESCE(al.imagen_url,a.imagen_url,l.imagen_url) AS portada
    FROM app_private.duo_entries e JOIN usuarios_spotify u ON e.autor=u.id
    LEFT JOIN usuarios_spotify d ON d.id=e.destino
    LEFT JOIN canciones c ON e.categoria='canciones' AND c.spotify_track_id=e.spotify_id
    LEFT JOIN albumes al ON al.id=c.album_id
    LEFT JOIN albumes l ON e.categoria='albumes' AND l.spotify_album_id=e.spotify_id
    LEFT JOIN artistas a ON e.categoria='artistas' AND a.spotify_artist_id=e.spotify_id
    WHERE (e.autor=$1 OR e.destino=$1) AND ($2::int IS NULL OR e.id<$2)
    ORDER BY e.id DESC LIMIT 41`,[req.cuenta.id,antes || null]);
  res.json({ segundos:Number(req.cuenta.segundos), nombre:req.cuenta.nombre_display, entradas:rows.slice(0,40), mas:rows.length>40 });
});

router.post('/', async (req,res) => {
  const { tipo,categoria,id,texto='',fecha=null,puntos=null,compartir=false } = req.body || {};
  if (!['recuerdo','mensaje','favorito','nota'].includes(tipo) ||
      typeof categoria !== 'string' || !Object.hasOwn(catalogo,categoria) ||
      typeof id !== 'string' || !/^[A-Za-z0-9]{22}$/.test(id) ||
      typeof texto !== 'string' || texto.length>600 || (tipo==='recuerdo' && !texto.trim()) ||
      typeof compartir !== 'boolean' ||
      (tipo==='nota' ? !Number.isInteger(puntos) || puntos<1 || puntos>10 : puntos!==null) ||
      (fecha !== null && !fechaValida(fecha))) return res.sendStatus(400);
  if (!(await db.query(catalogo[categoria],[id])).rowCount) return res.sendStatus(404);
  let destino = null;
  if (tipo==='mensaje' || (tipo==='recuerdo' && compartir)) {
    const otros = await db.query('SELECT id FROM usuarios_spotify WHERE id<>$1 LIMIT 2',[req.cuenta.id]);
    if (otros.rowCount!==1) return res.sendStatus(409);
    destino = otros.rows[0].id;
  }
  await db.query(`INSERT INTO app_private.duo_entries(autor,destino,tipo,categoria,spotify_id,texto,fecha,puntos)
    VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::date,(now() AT TIME ZONE 'America/Panama')::date),$8)
    ON CONFLICT (autor,tipo,categoria,spotify_id) WHERE tipo IN ('favorito','nota')
    DO UPDATE SET puntos=EXCLUDED.puntos`,[req.cuenta.id,destino,tipo,categoria,id,texto.trim(),fecha,puntos]);
  res.sendStatus(201);
});

router.post('/:id/responder', async (req,res) => {
  const { respuesta, escuchada } = req.body || {};
  if (!/^\d{1,9}$/.test(req.params.id) || typeof respuesta!=='string' || respuesta.length>300 ||
    typeof escuchada!=='boolean') return res.sendStatus(400);
  const result = await db.query(`UPDATE app_private.duo_entries SET respuesta=$1,escuchada=$2
    WHERE id=$3 AND destino=$4 AND tipo='mensaje'`,[respuesta.trim(),escuchada,req.params.id,req.cuenta.id]);
  res.sendStatus(result.rowCount ? 204 : 404);
});
router.use((err,req,res,next) => res.sendStatus(err.type==='entity.parse.failed' ? 400 : 503));
module.exports = { router, iniciar };
