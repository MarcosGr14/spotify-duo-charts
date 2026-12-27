const { Pool } = require('pg');
const express = require('express');
const fs = require('node:fs');
const { randomBytes,createHash } = require('node:crypto');
jest.mock('../src/db', () => ({ query:jest.fn() }));
const db = require('../src/db');
const duo = require('../src/together');

(process.env.TEST_DATABASE_URL ? describe : describe.skip)('Privacidad de Dúo', () => {
  let pool,server,base;
  const cookies = [0,1].map(()=>randomBytes(32).toString('hex'));
  const item = { categoria:'canciones',id:'a'.repeat(22) };
  function pedir(i,body,path='',header=true) {
    return fetch(base+path, { method:body?'POST':'GET', headers:{
      cookie:'duo_session='+cookies[i], 'Content-Type':'application/json', ...(header && {'X-Duo':'1'})
    },body:JSON.stringify(body) });
  }
  const lista = async i => (await (await pedir(i)).json()).entradas;
  beforeAll(async()=>{
    pool = new Pool({connectionString:process.env.TEST_DATABASE_URL,max:1});
    db.query.mockImplementation((...args)=>pool.query(...args));
    await pool.query('BEGIN; CREATE SCHEMA together_test; SET LOCAL search_path TO together_test');
    await pool.query(fs.readFileSync(require.resolve('../db/schema.sql'),'utf8'));
    const sql = fs.readFileSync(require.resolve('../db/together.sql'),'utf8').replace('BEGIN;','').replace('COMMIT;','');
    await pool.query(sql);
    await pool.query(sql);
    await pool.query(`INSERT INTO canciones(spotify_track_id,nombre) VALUES(repeat('a',22),'Uno');
      INSERT INTO usuarios_spotify(spotify_user_id,nombre_display,access_token,refresh_token,token_expira_en)
      VALUES ('1','A','x','x',now()),('2','B','x','x',now())`);
    for(const [i,cookie] of cookies.entries()) await pool.query('INSERT INTO app_private.duo_sessions(digest,usuario) VALUES ($1,$2)',[createHash('sha256').update(cookie).digest('hex'),i+1]);
    server = express().use(require('cookie-parser')()).use(duo.router).listen(0,'127.0.0.1');
    await new Promise(resolve=>server.once('listening',resolve));
    base='http://127.0.0.1:'+server.address().port+'/';
  });
  afterAll(async()=>{
    if(server) await new Promise(resolve=>server.close(resolve));
    await pool.query('ROLLBACK'); await pool.end();
  });
  test('rechaza anónimos, peticiones sin cabecera y datos inválidos',async()=>{
    expect((await pedir(2)).status).toBe(401);
    expect((await pedir(0,item,'',false)).status).toBe(403);
    expect((await pedir(0,{...item,tipo:'nota',puntos:11})).status).toBe(400);
    expect((await pedir(0,{...item,tipo:'recuerdo',texto:'a',fecha:'2026-02-31'})).status).toBe(400);
  });
  test('impide suplantar al autor y respeta el alcance del recuerdo',async()=>{
    const entrada={...item,tipo:'recuerdo',texto:'privado',autor:2,destino:2};
    expect((await pedir(0,entrada)).status).toBe(201);
    expect((await lista(0))[0].autor).toBe('A');
    expect(await lista(1)).toHaveLength(0);
    await pedir(0,{...entrada,texto:'compartido',compartir:true});
    expect((await lista(1)).map(e=>e.texto)).toEqual(['compartido']);
  });
  test('favoritos y valoraciones son privados y únicos',async()=>{
    for(const puntos of [5,8]){
      await pedir(0,{...item,tipo:'favorito'});
      await pedir(0,{...item,tipo:'nota',puntos});
    }
    const entradas=await lista(0);
    expect(entradas.filter(e=>e.tipo==='favorito')).toHaveLength(1);
    expect(entradas.filter(e=>e.tipo==='nota').map(e=>e.puntos)).toEqual([8]);
    expect((await lista(1)).some(e=>e.puntos || e.tipo==='favorito')).toBe(false);
  });
  test('solo responde quien recibe el mensaje',async()=>{
    await pedir(0,{...item,tipo:'mensaje'});
    const ruta=(await lista(1))[0].id+'/responder';
    const respuesta={escuchada:true,respuesta:'Me gusta'};
    expect((await pedir(0,respuesta,ruta)).status).toBe(404);
    expect((await pedir(1,respuesta,ruta)).status).toBe(204);
    expect((await lista(0))[0]).toMatchObject(respuesta);
  });
  test("una sesión caducada deja de dar acceso",async()=>{
    await pool.query("UPDATE app_private.duo_sessions SET expires_at=now() WHERE usuario=1");
    expect((await pedir(0)).status).toBe(401);
    await pool.query("UPDATE app_private.duo_sessions SET expires_at=now()+interval '1 day' WHERE usuario=1");
  });
  test('cerrar sesión no afecta a la otra cuenta',async()=>{
    expect((await pedir(0,{},'salir')).status).toBe(204);
    expect((await pedir(0)).status).toBe(401);
    expect((await pedir(1)).status).toBe(200);
  });
});
