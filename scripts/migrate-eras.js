const { Client } = require('pg');
const { pgConnection } = require('../src/pgConnection');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
async function apply(client) {
  const sql = fs.readFileSync('db/updates/duo-access.sql','utf8');
  if (!sql.trim().endsWith('COMMIT;')) throw Error();
  const counts = async () => (await client.query(`SELECT
    (SELECT count(*) FROM public.usuarios_spotify) AS cuentas,
    (SELECT count(*) FROM public.reproducciones) AS historial,
    (SELECT count(*) FROM public.canciones) AS canciones,
    (SELECT count(*) FROM public.artistas) AS artistas,
    (SELECT count(*) FROM public.albumes) AS albumes,
    (SELECT count(*) FROM app_private.duo_entries) AS recuerdos`)).rows[0];
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  try {
    await client.query("SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='30s'; SET LOCAL search_path=public,pg_catalog");
    const before = await counts();
    if (before.cuentas !== '2' || before.historial === '0') throw Error();
    console.log('Verified Duo dataset and target');
    await client.query(sql.split('BEGIN;')[1].split('COMMIT;')[0]);
    const checks = await client.query(`SELECT relrowsecurity AS rls,
       NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated')
        AND has_table_privilege(rolname,c.oid,'SELECT,INSERT,UPDATE,DELETE')) AS private,
       (SELECT count(*)=1 AND bool_and(polroles=ARRAY['duo_runtime'::regrole::oid] AND polcmd='*'
         AND pg_get_expr(polqual,polrelid)='true' AND pg_get_expr(polwithcheck,polrelid)='true')
         FROM pg_policy WHERE polrelid=c.oid) AS scoped,
       has_table_privilege('duo_runtime',c.oid,'SELECT') AS readable,
       (has_table_privilege('duo_runtime',c.oid,'DELETE')=(c.relname='duo_sessions')) AS limited,
       NOT has_table_privilege('duo_runtime',c.oid,'TRUNCATE') AS safe,
       pg_get_userbyid(relowner)=current_user AS owned
       FROM pg_class c WHERE oid IN ('app_private.duo_sessions'::regclass,'app_private.duo_entries'::regclass,'app_private.duo_eras'::regclass)`);
    if (checks.rowCount!==3 || !checks.rows.every(row=>Object.values(row).every(Boolean))) throw Error();
    const access = await client.query(`SELECT NOT rolbypassrls AND NOT rolsuper
      AND has_schema_privilege('duo_runtime','app_private','USAGE')
      AND NOT has_table_privilege('duo_runtime','public.reproducciones','DELETE')
      AND has_column_privilege('duo_runtime','app_private.duo_sessions','digest','INSERT')
      AND has_column_privilege('duo_runtime','app_private.duo_sessions','usuario','INSERT')
      AND has_column_privilege('duo_runtime','app_private.duo_eras','titulo','UPDATE')
      AND has_column_privilege('duo_runtime','app_private.duo_entries','texto','INSERT')
      AND NOT has_column_privilege('duo_runtime','app_private.duo_entries','autor','UPDATE')
      AND NOT has_column_privilege('duo_runtime','app_private.duo_eras','autor','UPDATE') AS ok,
      pg_has_role(current_user,'duo_runtime','SET') AS can_test
      FROM pg_roles WHERE rolname='duo_runtime'`);
    if(!access.rows[0]?.ok) throw Error();
    console.log('Restricted grants checked');
    const cols = { duo_sessions:['digest','usuario'],duo_entries:['autor','destino','tipo','categoria','spotify_id','texto','fecha','puntos'], duo_eras:['autor','titulo','color','recuerdos'] };
    for(const [table,columns] of Object.entries(cols)){
      const {rows}=await client.query("SELECT bool_and(has_column_privilege('duo_runtime',$1,c,'INSERT')) AS ok FROM unnest($2::text[]) c",['app_private.'+table,columns]);
      if(!rows[0].ok) throw Error();
    }
    if(access.rows[0].can_test){
      console.log('Check 0');
      await client.query('SET LOCAL ROLE duo_runtime');
      console.log('Check 1');
      await client.query('SELECT digest,usuario,expires_at FROM app_private.duo_sessions LIMIT 0');
      console.log('Check 2');
      await client.query('SELECT * FROM app_private.duo_entries,app_private.duo_eras LIMIT 0');
      console.log('Check 3');
      await client.query('EXPLAIN INSERT INTO app_private.duo_sessions(digest,usuario) VALUES ($1,1)', ['test']);
      console.log('Check 4');
      await client.query('EXPLAIN DELETE FROM app_private.duo_sessions WHERE expires_at <= now()');
      console.log('Check 5');
      await client.query('RESET ROLE');
      console.log('Server role plans verified');
    }
    if (JSON.stringify(before)!==JSON.stringify(await counts())) throw Error();
    await client.query('COMMIT');
    console.log('Committed. Checked RLS, ownership, access and unchanged history and catalog counts.');
    const after = await counts();
    if (Object.keys(before).some(k=>BigInt(after[k])<BigInt(before[k]))) throw Error();
    console.log('Post-commit counts verified');
  } catch (e) { await client.query('ROLLBACK'); throw e; }
}
async function run() {
  const url = new URL(process.env.BACKUP_DATABASE_URL);
  const project = url.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/)?.[1] ||
    (/\.pooler\.supabase\.com$/.test(url.hostname) && decodeURIComponent(url.username).split('.').at(-1));
  if (!project || createHash('sha256').update(project).digest('hex')!=='28301ade7def963ded1a0b4a15796f8d854bdc49b78c470c4d37f21cfa419931' || url.pathname!=='/postgres') throw Error();
  url.search='';
  const client = new Client({...pgConnection(url.href),connectionTimeoutMillis:15000});
  try { await client.connect(); await apply(client); } finally { await client.end(); }
}
module.exports=apply;
if (require.main===module) run().catch(e=>{
  console.error('Migration stopped',/^[A-Z0-9]{5}$/.test(e.code)?e.code:'validation');
  process.exitCode=1;
});
