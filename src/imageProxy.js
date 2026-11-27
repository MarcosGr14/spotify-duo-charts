const HOSTS = new Set(['i.scdn.co', 'mosaic.scdn.co', 'image-cdn-ak.spotifycdn.com', 'image-cdn-fa.spotifycdn.com']);
const MAX_BYTES = 4 * 1024 * 1024;
const TIPOS = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);

function urlDeSpotify(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && HOSTS.has(url.hostname) &&
      !url.username && !url.password && !url.port && !url.hash ? url : null;
  } catch {
    return null;
  }
}

function crearProxyImagen(pedir = fetch) {
  let pendientes = 0;
  return async (req, res) => {
    const url = urlDeSpotify(req.query.u);
    if (!url) return res.status(400).json({ error: 'La URL de imagen no está permitida.' });
    if (pendientes >= 8) return res.status(503).json({ error: 'Inténtalo de nuevo en unos segundos.' });
    pendientes++;
    try {
      const respuesta = await pedir(url, {
        redirect: 'error', signal: AbortSignal.timeout(5000), headers: { Accept: 'image/*' }
      });
      const tipo = respuesta.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
      if (!respuesta.ok || !respuesta.body || !TIPOS.has(tipo) || Number(respuesta.headers.get('content-length')) > MAX_BYTES) {
        await respuesta.body?.cancel();
        return res.status(502).json({ error: 'La imagen no está disponible.' });
      }

      const reader = respuesta.body.getReader();
      const partes = [];
      let bytes = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > MAX_BYTES) {
            await reader.cancel();
            return res.status(502).json({ error: 'La imagen supera el tamaño permitido.' });
          }
          partes.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      res.set('Cache-Control', 'public, max-age=86400');
      res.set('X-Content-Type-Options', 'nosniff');
      return res.type(tipo).send(Buffer.concat(partes, bytes));
    } catch {
      return res.status(502).json({ error: 'No se pudo obtener la imagen.' });
    } finally {
      pendientes--;
    }
  };
}

module.exports = { crearProxyImagen };
