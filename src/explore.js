// Proyecciones del catálogo. No se consultan cuentas ni reproducciones.
const artista = 'a.nombre, a.spotify_artist_id AS spotify_id, a.imagen_url AS portada';
const album = `al.nombre, al.spotify_album_id AS spotify_id, al.imagen_url AS portada,
  EXTRACT(YEAR FROM al.fecha_lanzamiento)::int AS anio`;
const cancion = `c.nombre, c.spotify_track_id AS spotify_id, c.duracion_ms, al.imagen_url AS portada,
  (SELECT string_agg(a.nombre, ', ' ORDER BY ca.es_principal DESC, a.nombre)
   FROM cancion_artistas ca JOIN artistas a ON a.id=ca.artista_id WHERE ca.cancion_id=c.id) AS creditos,
  EXTRACT(YEAR FROM al.fecha_lanzamiento)::int AS anio, al.nombre AS album`;
const canciones = 'canciones c LEFT JOIN albumes al ON al.id=c.album_id';
const creditos = 'cancion_artistas ca JOIN artistas a ON a.id=ca.artista_id';
const fichas = {
  artistas: {
    cabecera: `SELECT a.id, ${artista} FROM artistas a WHERE a.spotify_artist_id=$1`,
    canciones: `SELECT ${cancion} FROM ${canciones} JOIN cancion_artistas ca ON ca.cancion_id=c.id
      WHERE ca.artista_id=$1 ORDER BY al.fecha_lanzamiento DESC NULLS LAST, c.nombre, c.id`,
    albumes: `SELECT ${album} FROM albumes al JOIN canciones c ON c.album_id=al.id
      JOIN cancion_artistas ca ON ca.cancion_id=c.id WHERE ca.artista_id=$1
      GROUP BY al.id ORDER BY al.fecha_lanzamiento DESC NULLS LAST, al.id`
  },
  canciones: {
    cabecera: `SELECT c.id, ${cancion} FROM ${canciones} WHERE c.spotify_track_id=$1`,
    artistas: `SELECT ${artista}, ca.es_principal FROM ${creditos}
      WHERE ca.cancion_id=$1 ORDER BY ca.es_principal DESC, a.nombre, a.id`,
    albumes: `SELECT ${album} FROM albumes al JOIN canciones c ON c.album_id=al.id WHERE c.id=$1`
  },
  albumes: {
    cabecera: `SELECT al.id, ${album} FROM albumes al WHERE al.spotify_album_id=$1`,
    canciones: `SELECT ${cancion} FROM ${canciones} WHERE c.album_id=$1 ORDER BY c.nombre, c.id`,
    artistas: `SELECT ${artista} FROM ${creditos} JOIN canciones c ON c.id=ca.cancion_id
      WHERE c.album_id=$1 GROUP BY a.id ORDER BY bool_or(ca.es_principal) DESC, a.nombre, a.id`
  }
};

const pagina = 24;
module.exports = function explorar(db) {
  return async (req, res) => {
    const { tipo, spotifyId } = req.params;
    const { seccion, offset = '0' } = req.query;
    const ficha = Object.hasOwn(fichas, tipo) && fichas[tipo];
    if (!ficha || !/^[A-Za-z0-9]{22}$/.test(spotifyId) ||
        typeof seccion !== 'string' || !Object.hasOwn(fichas, seccion) || !Object.hasOwn(ficha, seccion) ||
        typeof offset !== 'string' || !/^\d{1,6}$/.test(offset)) return res.sendStatus(400);
    res.set('Cache-Control', 'private, no-store');
    try {
      const { rows: [registro] } = await db.query(ficha.cabecera, [spotifyId]);
      if (!registro) return res.sendStatus(404);
      const { id, ...item } = registro;
      const { rows } = await db.query(ficha[seccion] + ' LIMIT $2 OFFSET $3', [id, pagina + 1, Number(offset)]);
      res.json({ item, relacionados: rows.slice(0, pagina), hayMas: rows.length > pagina });
    } catch {
      res.status(500).json({ error: 'No se pudo consultar el catálogo.' });
    }
  };
};
