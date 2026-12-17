// Local synthetic provider only. Never mounted by src/index.js.
const express = require('express');
const { timingSafeEqual } = require('node:crypto');

const dates = Array.from({ length: 7 }, (_, i) => '2026-12-' + (14 + i));
const catalog = new Map([['duet', dates[0]], ['late', dates[6]]]);
// Synthetic events stay on this side of the socket. Two aliases share one recording.
const aliases = new Map([['one', 'duet'], ['two', 'duet'], ['three', 'late']]);
const events = [
  ['A', 'one', '2026-12-14T04:59:59Z'],
  ['A', 'one', '2026-12-14T05:00:00Z'],
  ['A', 'two', '2026-12-14T05:00:00Z'],
  ['A', 'two', '2026-12-14T05:01:00Z'],
  ['B', 'two', '2026-12-14T05:00:00Z'],
  ['C', 'one', '2026-12-14T05:00:00Z'],
  ['A', 'outside', '2026-12-15T07:00:00Z'],
  ['A', 'three', '2026-12-20T04:59:00Z'],
  ['B', 'three', '2026-12-21T04:59:59Z'],
  ['B', 'three', '2026-12-21T05:00:00Z'],
];

function dailyTotals(date, songs) {
  const start = Date.parse(date + 'T00:00:00-05:00');
  const totals = new Map(songs.map(song => [song, { A: new Set(), B: new Set() }]));
  for (const [slot, track, time] of events) {
    const instant = Date.parse(time);
    if (instant < start || instant >= start + 86400000) continue;
    const counts = totals.get(aliases.get(track));
    if (counts && (slot === 'A' || slot === 'B')) counts[slot].add(instant);
  }
  return Array.from(totals, ([song, counts]) => ({ song, a: counts.A.size, b: counts.B.size }));
}

function pulseLab(key, scenario = 'normal') {
  if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) throw new Error('Clave de ensayo inválida');
  const expected = Buffer.from('Bearer ' + key);
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  let interrupted = false;
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const actual = Buffer.from(req.headers.authorization || '');
    if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) return res.sendStatus(401);
    next();
  });
  app.post('/lab/v1/day', express.json({ limit: '16kb', inflate: false }), (req, res) => {
    const { requestId, date, songs } = req.body || {};
    if (Object.keys(req.body || {}).length !== 3 ||
        typeof requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId) ||
        !dates.includes(date) || !Array.isArray(songs) || !songs.length ||
        new Set(songs).size !== songs.length ||
        !songs.every(song => catalog.has(song) && catalog.get(song) <= date)) return res.sendStatus(400);
    if (date === dates[3]) {
      if (scenario === 'revoked') return res.sendStatus(403);
      if (scenario === 'unavailable') return res.sendStatus(503);
      if (scenario === 'disconnect' && !interrupted) {
        interrupted = true;
        return req.socket.destroy();
      }
    }
    const completeB = !(scenario === 'gap' && date === dates[6]);
    const rows = completeB ? dailyTotals(date, songs) : [];
    res.json({
      requestId, date, zone: 'America/Panama', completeA: true, completeB, rows,
      revision: scenario === 'changed' && date === dates[6] ? 'sample-2' : 'sample-1',
    });
  });
  app.use((_error, _req, res, _next) => res.sendStatus(400));
  return app;
}

module.exports = { pulseLab };
if (require.main === module) {
  if (!process.send || process.env.NODE_ENV !== 'test' || process.env.RAILWAY_ENVIRONMENT_ID) {
    throw new Error('Solo disponible como proceso hijo de pruebas');
  }
  process.once('message', ({ socket, key, scenario }) => {
    if (!/^\/tmp\/pulse-duo-[a-zA-Z0-9]{6}\/source.sock$/.test(socket)) throw new Error('Ruta inválida');
    process.umask(0o077);
    const server = pulseLab(key, scenario).listen(socket, () => process.send('ready'));
    process.once('disconnect', () => server.close());
  });
}
