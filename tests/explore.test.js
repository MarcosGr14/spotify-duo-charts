const { Pool } = require('pg');
const fs = require('node:fs');
const express = require('express');
const explorar = require('../src/explore');

const conDB = process.env.TEST_DATABASE_URL ? describe : describe.skip;
conDB('Fichas de catálogo', () => {
  let pool, server, base;
  const id = letra => letra.repeat(22);
  const consultar = (tipo, letra, seccion, offset = 0) =>
    fetch(base + '/' + tipo + '/' + id(letra) + '?seccion=' + seccion + '&offset=' + offset);

  beforeAll(async () => {
    pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 1 });
    await pool.query('BEGIN');
    await pool.query('CREATE SCHEMA explore_test; SET LOCAL search_path TO explore_test');
    await pool.query(fs.readFileSync(require.resolve('../db/schema.sql'), 'utf8'));
    await pool.query(`INSERT INTO artistas(spotify_artist_id,nombre) VALUES
      (repeat('a',22),'Artista'), (repeat('b',22),'Invitada');
      INSERT INTO albumes(spotify_album_id,nombre,fecha_lanzamiento) VALUES (repeat('l',22),'Disco','2021-04-03');
      INSERT INTO canciones(spotify_track_id,nombre,album_id) VALUES (repeat('t',22),'Aurora',1);
      INSERT INTO canciones(spotify_track_id,nombre,album_id)
        SELECT lpad(i::text,22,'0'),'Pista '||i,1 FROM generate_series(1,24) i;
      INSERT INTO cancion_artistas SELECT id,1,true FROM canciones;
      INSERT INTO cancion_artistas VALUES (1,2,false);`);
    const app = express().get('/:tipo/:spotifyId', explorar(pool));
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = 'http://127.0.0.1:' + server.address().port;
  });
  afterAll(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    await pool.query('ROLLBACK');
    await pool.end();
  });

  test('créditos, año y álbum de origen', async () => {
    const datos = await (await consultar('canciones','t','artistas')).json();
    expect(datos.item).toMatchObject({ anio: 2021, creditos: 'Artista, Invitada' });
    expect(datos.relacionados.map(a => a.es_principal)).toEqual([true,false]);
    const disco = await (await consultar('canciones','t','albumes')).json();
    expect(disco.relacionados[0].spotify_id).toBe(id('l'));
  });
  test('un álbum por artista y colaboradores sin duplicar', async () => {
    expect((await (await consultar('artistas','a','albumes')).json()).relacionados).toHaveLength(1);
    expect((await (await consultar('albumes','l','artistas')).json()).relacionados).toHaveLength(2);
  });
  test.each([['artistas','a'],['albumes','l']])('paginación estable de %s', async (tipo, letra) => {
    const inicio = await (await consultar(tipo,letra,'canciones')).json();
    const fin = await (await consultar(tipo,letra,'canciones',24)).json();
    expect(inicio.hayMas).toBe(true);
    expect(fin.hayMas).toBe(false);
    expect(new Set([...inicio.relacionados,...fin.relacionados].map(c => c.spotify_id)).size).toBe(25);
  });
  test('rechaza consultas inválidas y distingue fichas ausentes', async () => {
    expect((await consultar('constructor','a','albumes')).status).toBe(400);
    expect((await consultar('artistas','a','cabecera')).status).toBe(400);
    expect((await consultar('artistas','a','albumes',-1)).status).toBe(400);
    expect((await consultar('artistas','x','albumes')).status).toBe(404);
  });
});
