const { estadoSync } = require('../public/spotifyStatus');
const ahora = Date.parse('2026-01-01T00:00:00Z');
const reciente = { ultima_sincronizacion_en: new Date(ahora).toISOString() };

test('distingue sincronización de cobertura histórica y prioriza incidentes', () => {
  expect(estadoSync({ ...reciente, posibles_huecos: 1 }, ahora)).toBe('Al día');
  expect(estadoSync({}, ahora)).toBe('Sin primera sincronización');
  expect(estadoSync(reciente, ahora + 16 * 60000)).toBe('Con retraso');
  expect(estadoSync({ ...reciente, elementos_fallidos: 2 }, ahora)).toBe('Registro parcial');
  expect(estadoSync({ ...reciente, ultimo_error_sync: 'SYNC_FAILED' }, ahora)).toBe('Error de sincronización');
  expect(estadoSync({ ...reciente, ultimo_error_sync: 'SPOTIFY_PAUSED' }, ahora)).toBe('En pausa');
  expect(estadoSync({ ...reciente, necesita_reconexion: true }, ahora)).toBe('Reconectar Spotify');
});

test('solo genera enlaces oficiales al elemento correspondiente', () => {
  const { urlSpotify } = require('../public/spotifyStatus');
  const id = '1234567890123456789012';
  for (const [tipo, ruta] of Object.entries({ canciones: 'track', albumes: 'album', artistas: 'artist' })) {
    expect(urlSpotify(tipo, id)).toBe('https://open.spotify.com/' + ruta + '/' + id);
  }
  expect(urlSpotify('canciones', '../')).toBe('');
  expect(urlSpotify('constructor', id)).toBe('');
});
