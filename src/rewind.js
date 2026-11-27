const db = require('./db');
const { ZONA_HORARIA } = require('./config');
const { relojLocal, resolverRango } = require('./rango');
const { calcularRacha } = require('./activityStats');
const { calcularMusicMatch } = require('./musicMatch');
const { calcularRecords } = require('./records');

const SQL_HORAS = `
  SELECT r.usuario_id, to_char(r.reproducido_en AT TIME ZONE $3, 'YYYY-MM-DD') AS dia,
    EXTRACT(HOUR FROM r.reproducido_en AT TIME ZONE $3)::int AS hora,
    COUNT(*)::int AS reproducciones,
    COUNT(c.duracion_ms)::int AS con_duracion, COALESCE(SUM(c.duracion_ms), 0) AS milisegundos
  FROM reproducciones r JOIN canciones c ON c.id = r.cancion_id
  WHERE r.reproducido_en >= $1 AND r.reproducido_en <= $2 AND r.usuario_id = ANY($4::int[])
  GROUP BY r.usuario_id, dia, hora
`;

const SQL_DESCUBRIMIENTOS = `
  WITH primeras AS (
    SELECT r.usuario_id, ca.artista_id, MIN(r.reproducido_en) AS primera_vez
    FROM reproducciones r JOIN cancion_artistas ca ON ca.cancion_id = r.cancion_id
    WHERE r.usuario_id = ANY($3::int[]) AND r.reproducido_en <= $2
    GROUP BY r.usuario_id, ca.artista_id
  ), por_alcance AS (
    SELECT usuario_id, artista_id, primera_vez FROM primeras
    UNION ALL
    SELECT NULL, artista_id, MIN(primera_vez) FROM primeras GROUP BY artista_id
  )
  SELECT p.usuario_id, a.id, a.nombre
  FROM por_alcance p JOIN artistas a ON a.id = p.artista_id
  WHERE p.primera_vez >= $1
  ORDER BY p.primera_vez, a.id
`;

function resumirHoras(filas, fechaFin) {
  const horas = Array(24).fill(0);
  const dias = new Map();
  const meses = new Map();
  let reproducciones = 0, conDuracion = 0, milisegundos = 0;
  for (const fila of filas) {
    const { dia, hora, reproducciones: total } = fila;
    const mes = dia.slice(0, 7);
    horas[hora] += total;
    dias.set(dia, (dias.get(dia) || 0) + total);
    meses.set(mes, (meses.get(mes) || 0) + total);
    reproducciones += total;
    conDuracion += fila.con_duracion;
    milisegundos += Number(fila.milisegundos);
  }
  const maximo = (mapa) => [...mapa].sort(([a, n], [b, m]) => m - n || a.localeCompare(b))[0] || null;
  const detalle = (par) => par && { fecha: par[0], reproducciones: par[1] };
  return {
    reproducciones, con_duracion: conDuracion,
    minutos_estimados: conDuracion ? Math.round(milisegundos / 60000) : (reproducciones ? null : 0),
    horas, dia_mas_activo: detalle(maximo(dias)), mes_mas_activo: detalle(maximo(meses)),
    mejor_racha: calcularRacha([...dias.keys()], fechaFin).mejor_racha
  };
}

async function generarRewind({ anio, rango, parcial, consultarRanking, database }) {
  const { rows: usuarios } = await database.query('SELECT id, nombre_display FROM usuarios_spotify ORDER BY id LIMIT 2');
  const ids = usuarios.map((u) => u.id);
  const fechaFin = relojLocal(ZONA_HORARIA).local(rango.hasta).slice(0, 10);
  const [actividad, descubrimientos, music_match, records] = await Promise.all([
    database.query(SQL_HORAS, [rango.desde, rango.hasta, ZONA_HORARIA, ids]),
    database.query(SQL_DESCUBRIMIENTOS, [rango.desde, rango.hasta, ids]),
    calcularMusicMatch(365, database, rango, true),
    calcularRecords(365, database, rango)
  ]);

  // Un Rewind no usa tendencias. Evita contar de nuevo el año anterior para cada top.
  const ranking = { ...rango, desdePrev: null, hastaPrev: null };
  const resultados = await Promise.all([{ id: null, nombre_display: 'Dúo' }, ...usuarios].map(async (usuario) => {
    const { id } = usuario;
    const [canciones, artistas, albumes] = await Promise.all(['canciones', 'artistas', 'albumes']
      .map(async (tipo) => (await consultarRanking(tipo, ranking, id, 5, 0, null, database, ids)).rows));
    return {
      ...usuario, ...resumirHoras(actividad.rows.filter((r) => id === null || id === r.usuario_id), fechaFin),
      top: { canciones, artistas, albumes },
      numero_uno: { cancion: canciones[0] || null, artista: artistas[0] || null, album: albumes[0] || null },
      artistas_descubiertos: descubrimientos.rows.filter((r) => r.usuario_id === id)
        .map(({ id: artistaId, nombre }) => ({ id: artistaId, nombre }))
    };
  }));
  return { anio, parcial, zona_horaria: ZONA_HORARIA, combinado: resultados[0], usuarios: resultados.slice(1),
    music_match, shared_obsession: records.shared_obsession ?? null, night_owl: records.night_owl ?? null };
}

const porBase = new WeakMap();
async function obtenerRewind(anio, consultarRanking, database = db, ahora = new Date()) {
  const rango = resolverRango({ periodo: 'all', anio, ahora });
  anio = Number(anio);
  const parcial = Number(relojLocal(ZONA_HORARIA).local(ahora).slice(0, 4)) === anio;
  const clave = `rewind:${anio}`;
  if (!porBase.has(database)) porBase.set(database, new Map());
  const cache = porBase.get(database);
  const vigente = cache.get(clave);
  if (vigente?.parcial === parcial && vigente.hasta > +ahora) return vigente.promesa;

  const calcular = async () => {
    if (!parcial) {
      const { rows } = await database.query('SELECT valor FROM app_private.runtime WHERE clave=$1', [clave]);
      if (rows[0]?.valor) return rows[0].valor;
    }
    const valor = await generarRewind({ anio, rango, parcial, consultarRanking, database });
    if (!parcial) {
      await database.query('INSERT INTO app_private.runtime (clave, valor) VALUES ($1, $2::jsonb) ON CONFLICT (clave) DO NOTHING',
        [clave, JSON.stringify(valor)]);
    }
    return valor;
  };
  const entrada = { parcial, hasta: Infinity, promesa: calcular() };
  cache.set(clave, entrada);
  try {
    const valor = await entrada.promesa;
    if (parcial) entrada.hasta = +ahora + 60000;
    else if (cache.get(clave) === entrada) cache.delete(clave);
    return valor;
  } catch (err) {
    if (cache.get(clave) === entrada) cache.delete(clave);
    throw err;
  }
}

module.exports = { obtenerRewind, resumirHoras };
