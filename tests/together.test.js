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
    const eras = fs.readFileSync(require.resolve('../db/eras.sql'),'utf8').replace('BEGIN;','').replace('COMMIT;','');
    await pool.query(eras);
    await pool.query(eras);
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
  const recuerdos = (i, params='') => pedir(i, undefined, 'recuerdos?' + params);
  test('la máquina del tiempo solo entrega recuerdos autorizados por fecha', async () => {
    const base = { ...item, tipo:'recuerdo', fecha:'2024-02-29', texto:'Solo A' };
    await pedir(0, base);
    await pedir(0, { ...base, compartir:true, texto:'Juntos' });
    await pedir(1, { ...base, texto:'Solo B' });
    await pedir(0, { ...base, tipo:'mensaje', texto:'Fuera' });
    await pedir(1, { ...base, fecha:'2024-03-01', texto:'Otro día' });
    const rango = 'desde=2024-02-29&hasta=2024-02-29';
    const respuesta = await recuerdos(1,rango+'&usuario=1');
    expect(respuesta.headers.get('cache-control')).toContain('no-store');
    expect((await respuesta.json()).entradas.map(e=>e.texto)).toEqual(['Solo B','Juntos']);
    const compartidos = await (await recuerdos(0,rango+'&vista=compartidos')).json();
    expect(compartidos.entradas.map(e=>e.texto)).toEqual(['Juntos']);
    expect(compartidos.entradas[0].nombre).toBe('Uno');
    expect((await recuerdos(2)).status).toBe(401);
  });
  test('aniversarios excluye hoy y el futuro según la zona del dúo', async () => {
    await pool.query(`INSERT INTO app_private.duo_entries(autor,tipo,categoria,spotify_id,texto,fecha)
      SELECT 1,'recuerdo','canciones',repeat('a',22),'fecha-'||i,
        (now() AT TIME ZONE 'America/Panama')::date + make_interval(years=>i)
      FROM unnest(ARRAY[-4,0,4]) i`);
    const {entradas} = await (await recuerdos(0,'vista=hoy')).json();
    expect(entradas.filter(e=>e.texto.startsWith('fecha-')).map(e=>e.texto)).toEqual(['fecha--4']);
  });
  test('paginación estable incluso con muchos recuerdos el mismo día', async () => {
    await pool.query(`INSERT INTO app_private.duo_entries(autor,tipo,categoria,spotify_id,texto,fecha)
      SELECT 1,'recuerdo','canciones',repeat('a',22),'carta-'||i,'2001-01-01' FROM generate_series(1,45) i`);
    const inicio = await (await recuerdos(0,'hasta=2001-01-01')).json();
    expect(inicio.siguiente).toBeTruthy();
    const fin = await (await recuerdos(0,'hasta=2001-01-01&antes='+inicio.siguiente)).json();
    expect(fin.siguiente).toBeNull();
    expect(new Set([...inicio.entradas,...fin.entradas].map(e=>e.texto)).size).toBe(45);
  });
  test.each(['desde=2025-02-29','desde=2024-01-01&hasta=2023-01-01','vista=ajenos','antes=mal','hasta=a&hasta=b'])('rechaza %s',async query=>{
    expect((await recuerdos(0,query)).status).toBe(400);
  });
  test('eras privadas, edición sin borrar originales y control de versiones', async () => {
    const guardar = async (i, body) => pedir(i,body,'eras');
    const listaEras = async i => (await pedir(i,undefined,'eras')).json();
    const insertar = async (texto,autor,destino=null,tipo='recuerdo') => {
      const { rows } = await pool.query(`INSERT INTO app_private.duo_entries(autor,destino,tipo,categoria,spotify_id,texto)
        VALUES ($1,$2,$3,'canciones',repeat('a',22),$4) RETURNING id`,[autor,destino,tipo,texto]);
      return rows[0].id;
    };
    const uno = await insertar('Uno',1);
    const otro = await insertar('Dos',2,1);
    const privado = await insertar('Secreto',2);
    const mensaje = await insertar('Mensaje',2,1,'mensaje');
    const datos = {titulo:'Verano',color:'mar',recuerdos:[uno,otro]};
    expect((await guardar(2,datos)).status).toBe(401);
    for (const recuerdos of [[],[uno,uno],[privado],[mensaje],[uno,privado],['1'],Array(101).fill(uno)]) {
      expect((await guardar(0,{...datos,recuerdos})).status).toBe(400);
    }
    expect((await guardar(0,{...datos,color:'url()'})).status).toBe(400);
    expect((await guardar(0,{...datos,titulo:'  '})).status).toBe(400);
    expect((await guardar(0,{...datos,autor:2})).status).toBe(201);
    const [era] = await listaEras(0);
    expect(era).toMatchObject(datos);
    expect(await listaEras(1)).toEqual([]);
    const ruta='era='+era.id;
    expect((await (await recuerdos(1,ruta)).json()).entradas).toEqual([]);
    expect((await (await recuerdos(0,ruta)).json()).entradas.map(e=>e.texto)).toEqual(['Dos','Uno']);
    expect((await guardar(1,{...era,recuerdos:[otro]})).status).toBe(409);
    await pool.query('UPDATE app_private.duo_entries SET destino=NULL WHERE id=$1',[otro]);
    expect((await (await recuerdos(0,ruta)).json()).entradas.map(e=>e.texto)).toEqual(['Uno']);
    const cambio = {...era,titulo:'Invierno',recuerdos:[uno]};
    expect((await guardar(0,cambio)).status).toBe(204);
    expect((await guardar(0,cambio)).status).toBe(409);
    expect((await listaEras(0))[0].titulo).toBe('Invierno');
    expect((await pool.query('SELECT texto FROM app_private.duo_entries WHERE id=$1',[otro])).rows[0].texto).toBe('Dos');
    expect((await recuerdos(0,'era=abc')).status).toBe(400);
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
  test('el servidor puede abrir sesiones con RLS sin poder borrar recuerdos ni eras',async()=>{
    await pool.query('CREATE ROLE duo_runtime_test NOLOGIN NOBYPASSRLS; GRANT USAGE ON SCHEMA app_private TO duo_runtime_test');
    const permisos = fs.readFileSync(require.resolve('../db/updates/duo-access.sql'),'utf8')
      .replace('BEGIN;','').replace('COMMIT;','').replaceAll('duo_runtime','duo_runtime_test');
    await pool.query(permisos);
    await pool.query(permisos);
    await pool.query('SET LOCAL ROLE duo_runtime_test');
    try {
      const res = {cookie:jest.fn(),redirect:jest.fn()};
      await duo.iniciar(res,1);
      expect(res.redirect).toHaveBeenCalledWith('/#duo');
      const digest = createHash('sha256').update(res.cookie.mock.calls[0][1]).digest('hex');
      expect((await pool.query('SELECT usuario FROM app_private.duo_sessions WHERE digest=$1',[digest])).rows).toEqual([{usuario:1}]);
      for (const tabla of ['app_private.duo_entries','app_private.duo_eras']) {
        const {rows} = await pool.query("SELECT has_table_privilege($1,'DELETE') AS borrar, has_column_privilege($1,'autor','UPDATE') AS reasignar",[tabla]);
        expect(rows[0]).toEqual({borrar:false,reasignar:false});
      }
    } finally { await pool.query('RESET ROLE'); }
  });
});
