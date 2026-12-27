const express = require('express');
const { Pool } = require('pg');
const fs = require('node:fs');
const router = require('../src/chartsApi');

jest.mock('../src/db', () => ({ query: jest.fn() }));
const db = require('../src/db');
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Filtros HTTP con PostgreSQL temporal', () => {
  let pool, server, base, anio;
  beforeAll(async () => {
    pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await pool.query(fs.readFileSync(require.resolve('../db/schema.sql'), 'utf8'));
    await pool.query(`INSERT INTO usuarios_spotify (spotify_user_id,nombre_display,access_token,refresh_token,token_expira_en)
      VALUES ('one','Uno','test','test',NOW()),('two','Dos','test','test',NOW());
      INSERT INTO albumes (spotify_album_id,nombre) VALUES ('album','Álbum');
      INSERT INTO canciones (spotify_track_id,nombre,album_id) VALUES ('song','Canción',1);
      INSERT INTO artistas (spotify_artist_id,nombre) VALUES ('artist','Artista');
      INSERT INTO cancion_artistas (cancion_id,artista_id) VALUES (1,1);
      INSERT INTO reproducciones (usuario_id,cancion_id,reproducido_en) VALUES
        (1,1,NOW()-interval '1 year'),(1,1,NOW()-interval '1 second'),(2,1,NOW()-interval '1 second');`);
    db.query.mockImplementation((...args) => pool.query(...args));
    anio = Number((await pool.query("SELECT EXTRACT(YEAR FROM NOW() AT TIME ZONE 'America/Panama') AS anio")).rows[0].anio);
    const app = express().use(router);
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    base = 'http://127.0.0.1:' + server.address().port;
  });
  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool?.end();
  });
  test.each(['canciones', 'artistas', 'albumes'])('ranking %s usa el año y conserva la comparación', async (tipo) => {
    const res = await fetch(base + '/charts?periodo=all&anio=' + anio + '&tipo=' + tipo);
    expect(res.status).toBe(200);
    expect((await res.json())[0]).toMatchObject({ veces_escuchada: 2, posicion: 1 });
  });
  test.each(['/anios', '/rango?periodo=1y', '/activity?periodo=all', '/records?periodo=1y',
    '/music-match?periodo=7d', '/historial-item?id=1&periodo=all'])('%s devuelve datos', async (ruta) => {
    expect((await fetch(base + ruta)).status).toBe(200);
  });
  test("catálogo por nombre sin depender del periodo", async () => {
    const respuesta = await fetch(base + "/catalogo?q=ART");
    expect((await respuesta.json())[0]).toMatchObject({tipo:"artistas",nombre:"Artista"});
    expect(await (await fetch(base + "/catalogo?q=%25%25")).json()).toEqual([]);
    expect((await fetch(base + "/catalogo?q=a")).status).toBe(400);
  });
  test('rechaza un filtro inválido', async () => {
    expect((await fetch(base + '/charts?periodo=2y')).status).toBe(400);
  });
  test('Rewind calcula totales, artistas, top y caché con PostgreSQL', async () => {
    await pool.query('UPDATE canciones SET duracion_ms=180000 WHERE id=1');
    const actual = await fetch(base + '/rewind?anio=' + anio);
    expect(actual.status).toBe(200);
    const datos = await actual.json();
    expect(datos.parcial).toBe(true);
    expect(datos.combinado).toMatchObject({ reproducciones: 2, minutos_estimados: 6, mejor_racha: 1 });
    expect(datos.combinado.numero_uno.cancion.nombre).toBe('Canción');
    expect(datos.combinado.artistas_descubiertos).toEqual([]);
    expect(datos.usuarios[1].artistas_descubiertos).toEqual([{ id: 1, nombre: 'Artista' }]);
    expect(datos.music_match.top_compartidas).toHaveLength(1);
    expect(datos.music_match.artista_principal.spotify_id).toBe('artist');
    expect(datos.music_match.track_principal.spotify_id).toBe('song');
    expect(datos.shared_obsession.spotify_id).toBe('song');
    expect(datos.combinado.numero_uno.album.spotify_id).toBe('album');
    expect(datos.shared_obsession.reproducciones_totales).toBe(2);
    const cerrado = base + '/rewind?anio=' + (anio - 1);
    const primero = await fetch(cerrado);
    expect(primero.status).toBe(200);
    const previo = await primero.json();
    expect(previo).toMatchObject({ parcial: false, combinado: { reproducciones: 1 } });
    const cache = await pool.query('SELECT valor FROM app_private.runtime WHERE clave=$1', ['rewind:' + (anio - 1)]);
    expect(cache.rows[0].valor).toEqual(previo);
    expect(await (await fetch(cerrado)).json()).toEqual(previo);
  });
});
