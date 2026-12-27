function estadoSync(cuenta, ahora = Date.now()) {
  if (cuenta.necesita_reconexion) return 'Reconectar Spotify';
  if (cuenta.ultimo_error_sync === 'SPOTIFY_PAUSED') return 'En pausa';
  if (cuenta.ultimo_error_sync && cuenta.ultimo_error_sync !== 'ITEMS_FAILED') return 'Error de sincronización';
  if (cuenta.elementos_fallidos > 0 || cuenta.ultimo_error_sync) return 'Registro parcial';
  const ultima = Date.parse(cuenta.ultima_sincronizacion_en);
  if (!Number.isFinite(ultima)) return 'Sin primera sincronización';
  // Tres ciclos normales de consulta del historial.
  return ahora - ultima > 15 * 60000 ? 'Con retraso' : 'Al día';
}

function urlSpotify(tipo, id) {
  const rutas = { canciones: 'track', artistas: 'artist', albumes: 'album' };
  if (!Object.hasOwn(rutas, tipo) || typeof id !== 'string' || !/^[A-Za-z0-9]{22}$/.test(id)) return '';
  return `https://open.spotify.com/${rutas[tipo]}/${id}`;
}

if (typeof module !== 'undefined') module.exports = { estadoSync, urlSpotify };
