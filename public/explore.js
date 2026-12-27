(() => {
  const dialogo = document.getElementById('explore');
  const contenido = document.getElementById('ex-content');
  const volver = document.getElementById('ex-back');
  const cerrar = document.getElementById('ex-close');
  const tipos = {
    artistas: ['Artista', 'Artistas', ['canciones', 'albumes']],
    canciones: ['Canción', 'Canciones', ['artistas', 'albumes']],
    albumes: ['Álbum', 'Álbumes', ['canciones', 'artistas']]
  };
  const historial = [];
  let actual, solicitud;

  function portada(item, tipo) {
    const imagen = item.portada ? `<img src="${imagenSegura(item.portada)}" alt="">` : '';
    return `<span class="ex-art ${tipo}"><span aria-hidden="true">${escaparHTML(Array.from(item.nombre)[0])}</span>${imagen}</span>`;
  }

  function fila(item, tipo) {
    const enAlbum = actual.tipo === 'albumes' && tipo === 'canciones';
    const info = (enAlbum ? item.creditos : item.album) || (item.es_principal === false ? 'Colaboración' :
      item.es_principal ? 'Artista principal' : item.anio);
    return `<button type="button" class="ex-row" data-ex="${tipo}" data-key="${escaparHTML(item.spotify_id)}">
      ${enAlbum ? '' : portada(item, tipo)}
      <span class="ex-label"><b>${escaparHTML(item.nombre)}</b>${info ? `<small>${escaparHTML(info)}</small>` : ''}</span>
      ${item.duracion_ms ? `<small class="mono">${formatearTiempo(item.duracion_ms)}</small>` : ''}
      <span aria-hidden="true">›</span></button>`;
  }

  function pintar() {
    const { tipo, id, item, seccion, filas, hayMas } = actual;
    const datos = [item.creditos, item.album, item.anio, item.duracion_ms && formatearTiempo(item.duracion_ms)].filter(Boolean);
    const nota = seccion === 'canciones' && tipo === 'albumes' ? 'Canciones registradas · A–Z' :
      seccion === 'albumes' && tipo === 'canciones' ? 'Álbum de origen' :
      seccion === 'artistas' ? 'Créditos registrados' : 'En el catálogo del dúo';
    contenido.innerHTML = `<section class="ex-hero">
      ${portada(item, tipo)}
      <div class="ex-title"><small class="mono">${tipos[tipo][0]}</small>
      <h2>${escaparHTML(item.nombre)}</h2>
      ${datos.length ? `<p>${datos.map(escaparHTML).join(' · ')}</p>` : ''}
      ${enlaceSpotify(tipo, id, 'Abrir en Spotify ↗')}<button class="duo-save" data-category="${tipo}" data-id="${id}" type="button">♡ Guardar o enviar</button></div>
      </section>
      <section class="ex-body">
        <div class="ex-tabs">${tipos[tipo][2].map(t => `<button type="button" data-section="${t}" aria-pressed="${t === seccion}">${tipos[t][1]}</button>`).join('')}</div>
        <p class="ex-note">${nota}</p>
        ${filas.map(i => fila(i, seccion)).join('') || '<p>Aún no hay registros en esta sección.</p>'}
        ${hayMas ? '<button class="ex-more" type="button">Mostrar más</button>' : ''}
      </section>`;
    const hero = contenido.querySelector('.ex-hero');
    extraerColorPromedio(item.portada).then(color => {
      if (color) hero.style.setProperty('--tinta', color);
    });
    contenido.scrollTop = actual.scroll;
  }

  async function cargar(mas = false) {
    solicitud?.abort();
    solicitud = new AbortController();
    const { signal } = solicitud;
    const { tipo, id, seccion, filas } = actual;
    const offset = mas ? filas.length : 0;
    if (mas) {
      actual.scroll = contenido.scrollTop;
      contenido.querySelector('.ex-more').disabled = true;
    } else {
      contenido.innerHTML = '<p class="ex-message" role="status">Cargando ficha…</p>';
    }
    try {
      const resp = await fetch(`/api/explorar/${tipo}/${id}?seccion=${seccion}&offset=${offset}`, { signal });
      if (!resp.ok) throw new Error();
      const data = await resp.json();
      if (signal.aborted) return;
      actual.item = data.item;
      actual.filas = mas ? filas.concat(data.relacionados) : data.relacionados;
      actual.hayMas = data.hayMas;
      pintar();
      if (mas) contenido.querySelectorAll('.ex-row')[offset]?.focus();
      else contenido.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
    } catch {
      if (signal.aborted) return;
      if (mas) {
        const boton = contenido.querySelector('.ex-more');
        boton.disabled = false;
        boton.textContent = 'Reintentar carga';
      } else contenido.innerHTML = '<div class="ex-message" role="alert">No pudimos abrir la ficha. <button class="ex-retry">Reintentar</button></div>';
    }
  }

  document.addEventListener('click', e => {
    const boton = e.target.closest('[data-ex]');
    if (!boton) return;
    const { ex: tipo, key: id } = boton.dataset;
    if (!urlSpotify(tipo, id)) return;
    if (dialogo.open) {
      actual.scroll = contenido.scrollTop;
      actual.foco = Array.from(contenido.querySelectorAll('.ex-row')).indexOf(boton);
      historial.push(actual);
      if (historial.length > 20) historial.shift();
    } else {
      historial.length = 0;
      dialogo.showModal();
    }
    volver.hidden = !historial.length;
    actual = { tipo, id, seccion: tipos[tipo][2][0], filas: [], scroll: 0 };
    cargar();
  });
  contenido.addEventListener('click', e => {
    const seccion = e.target.dataset.section;
    if (seccion && seccion !== actual.seccion) {
      actual.seccion = seccion;
      actual.scroll = 0;
      cargar();
    } else if (e.target.matches('.ex-more')) cargar(true);
    else if (e.target.matches('.ex-retry')) cargar();
  });
  contenido.addEventListener('error', e => {
    if (e.target.matches('img')) e.target.remove();
  }, true);
  volver.onclick = () => {
    solicitud?.abort();
    actual = historial.pop();
    volver.hidden = !historial.length;
    pintar();
    contenido.querySelectorAll('.ex-row')[actual.foco]?.focus({ preventScroll: true });
  };
  cerrar.onclick = () => dialogo.close();
  dialogo.onclose = () => {
    if (dialogo.open) return;
    solicitud?.abort();
    historial.length = 0;
    actual = null;
    contenido.replaceChildren();
  };
})();
