const { pulseLab } = require('../scripts/pulse-lab');
const { randomBytes, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const key = randomBytes(32).toString('hex');
const body = { requestId: randomUUID(), date: '2026-12-14', songs: ['duet'] };
let server;

beforeAll(async () => {
  server = pulseLab(key).listen(0, '127.0.0.1');
  await once(server, 'listening');
});
afterAll(() => new Promise(resolve => server.close(resolve)));

function send(data, token = key) {
  return fetch('http://127.0.0.1:' + server.address().port + '/lab/v1/day', {
    method: 'POST', body: JSON.stringify(data),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
  });
}

test('requiere clave independiente antes de procesar datos', async () => {
  expect(() => pulseLab('')).toThrow();
  for (const token of ['', randomBytes(32).toString('hex')]) {
    expect((await send(body, token)).status).toBe(401);
  }
});
test('solo devuelve totales solicitados, sin caché', async () => {
  const res = await send(body);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(await res.json()).toEqual({
    requestId: body.requestId, date: body.date, zone: 'America/Panama',
    completeA: true, completeB: true, revision: 'sample-1', rows: [{ song: 'duet', a: 2, b: 1 }],
  });
});
test('rechaza solicitudes fuera del contrato y estrenos anticipados', async () => {
  for (const patch of [{ songs: [] }, { songs: ['late'] }, { songs: ['duet','duet'] },
    { songs: ['outside'] }, { date: '2026-12-21' }, { requestId: '' }, { user: 'A' }]) {
    expect((await send({ ...body, ...patch })).status).toBe(400);
  }
});
