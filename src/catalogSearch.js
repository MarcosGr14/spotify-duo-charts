const db = require('./db');
const fuentes = [
  ['artistas','artistas a','a','spotify_artist_id','a.imagen_url'],
  ['canciones','canciones c LEFT JOIN albumes al ON al.id=c.album_id','c','spotify_track_id','al.imagen_url'],
  ['albumes','albumes al','al','spotify_album_id','al.imagen_url']
];
// Solo se interpolan constantes locales. % y _ se buscan literalmente.
const consulta = fuentes.map(([tipo,tabla,alias,id,portada]) => `(
  SELECT '${tipo}' AS tipo, ${alias}.nombre, ${alias}.${id} AS spotify_id, ${portada} AS portada
  FROM ${tabla}
  WHERE strpos(lower(${alias}.nombre), lower($1))>0
  ORDER BY strpos(lower(${alias}.nombre), lower($1)), length(${alias}.nombre), ${alias}.id
  LIMIT 8)`).join(' UNION ALL ');

module.exports = async (req,res) => {
  res.set('Cache-Control','private, no-store');
  const q = req.query.q;
  if (typeof q !== 'string' || q.trim().length<2 || q.length>100) return res.sendStatus(400);
  try {
    const {rows} = await db.query(consulta,[q.trim()]);
    res.json(rows);
  } catch {
    res.sendStatus(503);
  }
};
