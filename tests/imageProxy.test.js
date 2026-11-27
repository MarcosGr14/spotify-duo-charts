const express = require('express');
const { crearProxyImagen } = require('../src/imageProxy');

let server, ruta;
const pedir = jest.fn();
beforeAll(async () => {
  const app = express().get('/img', crearProxyImagen(pedir));
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  ruta = 'http://127.0.0.1:' + server.address().port + '/img?u=';
});
afterAll(() => new Promise((resolve) => server.close(resolve)));
beforeEach(() => pedir.mockReset());

test.each(['http://i.scdn.co/img', 'https://i.scdn.co.example/img', 'https://i.scdn.co@localhost/img',
  'https://i.scdn.co:8443/img', 'https://127.0.0.1/img'])('rechaza %s sin consultar la red', async (url) => {
  expect((await fetch(ruta + encodeURIComponent(url))).status).toBe(400);
  expect(pedir).not.toHaveBeenCalled();
});

const valida = () => fetch(ruta + encodeURIComponent('https://i.scdn.co/image/asset'));
test('sirve imágenes permitidas con caché y bloquea redirecciones', async () => {
  pedir.mockResolvedValueOnce(new Response(Buffer.from([1, 2, 3]), { headers: { 'Content-Type': 'image/png' } }));
  const res = await valida();
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('public, max-age=86400');
  expect(pedir).toHaveBeenCalledWith(expect.any(URL), expect.objectContaining({ redirect: 'error', signal: expect.any(AbortSignal) }));
});

test('rechaza MIME no permitido, redirecciones y exceso de tamaño sin Content-Length', async () => {
  pedir.mockResolvedValueOnce(new Response('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } }))
    .mockResolvedValueOnce(new Response(null, { status: 302, headers: { Location: 'https://localhost/img' } }))
    .mockResolvedValueOnce(new Response(new Uint8Array(4 * 1024 * 1024 + 1), { headers: { 'Content-Type': 'image/png' } }));
  expect((await valida()).status).toBe(502);
  expect((await valida()).status).toBe(502);
  expect((await valida()).status).toBe(502);
});
