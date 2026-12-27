(() => {
  const dialogo = document.getElementById('rewind-dialog');
  const story = document.getElementById('rewind-story');
  const anio = document.getElementById('rewind-year');
  const cuenta = document.getElementById('rewind-account');
  const status = document.getElementById('rewind-status');
  const anterior = document.getElementById('rewind-prev');
  const siguiente = document.getElementById('rewind-next');
  const pausa = document.getElementById('rewind-pause');
  const progreso = dialogo.querySelector('.rewind-progress div');
  const movimiento = matchMedia('(prefers-reduced-motion: reduce)');
  const intervalo = 6500;
  const n = new Intl.NumberFormat('es-PA');
  let datos = null, slides = [], indice = 0, cuadro = 0, tiempo = 0, ultimo = 0;
  let pausado = false, pulsacion = null, consulta;

  function fecha(clave) {
    if (!clave) return 'Por descubrir';
    return new Intl.DateTimeFormat('es-PA', {
      timeZone: 'UTC', month: 'long', ...(clave.length > 7 ? { day: 'numeric' } : {})
    }).format(new Date(clave.length === 7 ? clave + '-01' : clave));
  }

  function armarSlides(data, escucha) {
    const destacado = (item) => item ? n.format(item.veces_escuchada) + ' reproducciones' : 'Sin escuchas registradas';
    const top = escucha.top;
    const [cancion] = top.canciones;
    const [album] = top.albumes;
    const hora = escucha.horas.indexOf(Math.max(...escucha.horas));
    const afinidad = data.music_match;
    const artista = top.artistas[0]?.portada;
    const paletas = [
      ['#502743', '#a43f66', '#ffe3ec'],
      ['#304452', '#427878', '#def7ee'],
      ['#493748', '#7d526f', '#f9dfeb'],
      ['#373155', '#6657a1', '#eee2ff'],
      ['#523441', '#ab5c69', '#ffebdf'],
      ['#343763', '#575fa9', '#e8eaff'],
      ['#66402e', '#a86451', '#ffe7cb'],
      ['#56365a', '#89557a', '#fae5fb'],
      ['#532e47', '#9d4b6f', '#ffe4ea'],
      ['#4d354b', '#8b526e', '#ffe6ee']
    ];
    return [
      { titulo: 'Tu año en Spotify', fondo: artista, destino: urlSpotify('artistas', top.artistas[0]?.spotify_id), valor: String(data.anio), detalle: escucha.nombre_display + (data.parcial ? ' · año en curso' : '') },
      { titulo: 'Minutos estimados', numero: escucha.minutos_estimados, valor: escucha.minutos_estimados === null ? 'Sin duración' : undefined,
        detalle: n.format(escucha.reproducciones) + ' reproducciones · ' + n.format(escucha.con_duracion) + ' con duración' },
      { titulo: 'La canción del año', valor: cancion?.nombre || 'Por descubrir', detalle: destacado(cancion), imagen: cancion?.portada, destino: urlSpotify('canciones', cancion?.spotify_id) },
      { titulo: 'Tus artistas más escuchados', destinos: top.artistas.map(a => urlSpotify('artistas', a.spotify_id)), lista: top.artistas.map((a) => a.nombre + ' · ' + n.format(a.veces_escuchada)), imagen: artista },
      { titulo: 'El álbum del año', valor: album?.nombre || 'Por descubrir', detalle: destacado(album), imagen: album?.portada, destino: urlSpotify('albumes', album?.spotify_id) },
      { titulo: 'Tu hora más musical', valor: escucha.reproducciones ? String(hora).padStart(2, '0') + ':00' : 'Por descubrir',
        detalle: data.zona_horaria, barras: escucha.horas },
      { titulo: 'El mes más activo', valor: fecha(escucha.mes_mas_activo?.fecha),
        detalle: escucha.dia_mas_activo ? 'Día con más escuchas: ' + fecha(escucha.dia_mas_activo.fecha) + ' · ' + n.format(escucha.dia_mas_activo.reproducciones) : '' },
      { titulo: 'La mejor racha', numero: escucha.mejor_racha, detalle: 'días consecutivos escuchando música' },
      { titulo: 'Music Match del dúo', valor: afinidad?.disponible ? afinidad.porcentaje + '%' : 'Por descubrir',
        detalle: data.shared_obsession ? 'Obsesión compartida: ' + data.shared_obsession.nombre : '', imagen: data.shared_obsession?.imagen_url, destino: urlSpotify('canciones', data.shared_obsession?.spotify_id) },
      { titulo: 'Hasta el próximo Rewind', fondo: artista, destino: urlSpotify('artistas', top.artistas[0]?.spotify_id), numero: escucha.artistas_descubiertos.length, detalle: 'artistas escuchados por primera vez' }
    ].map((slide, i) => ({ ...slide, fondo: slide.fondo || slide.imagen, paleta: paletas[i] }));
  }

  function elemento(tag, contenido, clase) {
    const nodo = document.createElement(tag);
    nodo.textContent = contenido;
    if (clase) nodo.className = clase;
    return nodo;
  }

  function vinculo(url, etiqueta) {
    const enlace = elemento('a', etiqueta, 'spotify-link');
    enlace.href = url;
    enlace.target = '_blank';
    enlace.rel = 'noopener noreferrer';
    return enlace;
  }

  function pintar() {
    const slide = slides[indice];
    anterior.disabled = !slide || indice === 0;
    siguiente.disabled = !slide || indice === slides.length - 1;
    story.replaceChildren();
    dialogo.dispatchEvent(new CustomEvent('rewind:slide', { detail: { slide, slides, indice, anio: datos?.anio } }));
    if (!slide) return;
    const panel = elemento('article', '', 'rewind-slide');
    const [base, contraste, texto] = slide.paleta;
    panel.style.setProperty('--story-base', base);
    panel.style.setProperty('--story-band', contraste);
    panel.style.setProperty('--story-accent', texto);
    function agregarImagen(src, clase) {
      if (!src) return;
      try {
        const url = new URL(src);
        if (url.protocol !== 'https:') return;
        const img = elemento('img', '', clase);
        img.alt = '';
        img.decoding = 'async';
        img.addEventListener('error', () => img.remove(), { once: true });
        if (clase === 'rewind-backdrop') img.addEventListener('load', () => panel.classList.add('has-art'), { once: true });
        img.src = url.href;
        panel.append(img);
      } catch {}
    }
    agregarImagen(slide.fondo, 'rewind-backdrop');
    agregarImagen(slide.imagen, 'rewind-cover');
    panel.append(elemento('h3', slide.titulo));
    if (slide.valor !== undefined || slide.numero != null) {
      panel.append(elemento('p', slide.valor ?? n.format(slide.numero), 'rewind-valor'));
    }
    if (slide.lista) {
      const lista = elemento('ol', '');
      slide.lista.forEach((item, i) => {
        const fila = elemento('li', item);
        if (slide.destinos[i]) fila.replaceChildren(vinculo(slide.destinos[i], item));
        lista.append(fila);
      });
      if (!slide.lista.length) lista.append(elemento('li', 'Sin artistas registrados'));
      panel.append(lista);
    }
    if (slide.barras) {
      const barras = elemento('div', '', 'rewind-barras');
      barras.setAttribute('aria-hidden', 'true');
      const max = Math.max(1, ...slide.barras);
      for (const barra of slide.barras) {
        const columna = elemento('i', '');
        columna.style.height = 100 * barra / max + '%';
        barras.append(columna);
      }
      panel.append(barras);
    }
    if (slide.detalle) panel.append(elemento('p', slide.detalle));
    story.append(panel);
    status.textContent = (indice + 1) + ' de ' + slides.length;
    if (slide.destino) status.append(' · ', vinculo(slide.destino, 'Abrir en Spotify'));
  }

  function cambiar(i) {
    indice = Math.max(0, Math.min(slides.length - 1, i));
    tiempo = 0;
    pintar();
  }

  function animar(ms) {
    if (!dialogo.open) return;
    if (!pausado && !pulsacion && !movimiento.matches && !document.hidden && slides.length) {
      tiempo = Math.min(intervalo, tiempo + Math.min(100, ms - (ultimo || ms)));
      if (tiempo >= intervalo && indice < slides.length - 1) cambiar(indice + 1);
    }
    ultimo = ms;
    const frac = slides.length ? (indice + tiempo / intervalo) / slides.length : 0;
    progreso.style.transform = 'scaleX(' + frac + ')';
    const numero = slides[indice]?.numero;
    const valor = story.querySelector('.rewind-valor');
    if (valor && numero != null) valor.textContent = n.format(movimiento.matches || pausado ? numero : Math.round(numero * Math.min(1, tiempo / 700)));
    cuadro = requestAnimationFrame(animar);
  }

  function seleccionarCuenta() {
    const escucha = datos.usuarios.find((u) => String(u.id) === cuenta.value) || datos.combinado;
    slides = armarSlides(datos, escucha);
    cambiar(0);
  }

  async function cargar() {
    consulta?.abort();
    consulta = new AbortController();
    const { signal } = consulta;
    datos = null;
    slides = [];
    pintar();
    cuenta.disabled = true;
    status.textContent = 'Cargando tu Rewind…';
    try {
      const res = await fetch('/api/rewind?anio=' + encodeURIComponent(anio.value), { signal });
      if (!res.ok) throw new Error('Rewind no disponible');
      const recibido = await res.json();
      if (signal.aborted) return;
      datos = recibido;
      cuenta.replaceChildren(new Option('Dúo', ''), ...datos.usuarios.map((u) => {
        const local = state.usuarios.find((item) => item.id === u.id);
        return new Option(local?.nombre_display || u.nombre_display, u.id);
      }));
      if (state.view === 'profile') cuenta.value = String(state.profileUserId);
      cuenta.disabled = false;
      seleccionarCuenta();
    } catch {
      if (!signal.aborted) status.textContent = 'No se pudo cargar el Rewind. Vuelve a intentarlo.';
    }
  }

  async function abrir() {
    if (dialogo.open) return;
    anio.replaceChildren(...[...filtroAnio.options].filter((o) => o.value).map((o) => new Option(o.text, o.value)));
    if (filtroAnio.value) anio.value = filtroAnio.value;
    dialogo.showModal();
    ultimo = 0;
    cuadro = requestAnimationFrame(animar);
    if (anio.value) cargar();
    else status.textContent = 'No hay años disponibles.';
  }

  dialogo.addEventListener('close', () => {
    consulta?.abort();
    cancelAnimationFrame(cuadro);
    pulsacion = null;
    slides = [];
    pintar();
  });
  document.querySelectorAll('.rewind-open').forEach((boton) => boton.addEventListener('click', abrir));
  cuenta.addEventListener('change', seleccionarCuenta);
  anio.addEventListener('change', cargar);
  anterior.addEventListener('click', () => cambiar(indice - 1));
  siguiente.addEventListener('click', () => cambiar(indice + 1));
  pausa.addEventListener('click', () => {
    pausado = !pausado;
    pausa.textContent = pausado ? 'Continuar' : 'Pausar';
    pausa.setAttribute('aria-pressed', pausado);
  });
  dialogo.addEventListener('keydown', (event) => {
    if (!slides.length || event.target.matches('select')) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      cambiar(indice + (event.key === 'ArrowLeft' ? -1 : 1));
    }
  });
  story.addEventListener('pointerdown', (event) => {
    if (event.target.closest('a') || !slides.length || !event.isPrimary || event.button !== 0) return;
    story.setPointerCapture(event.pointerId);
    pulsacion = { x: event.clientX, tiempo: performance.now() };
  });
  story.addEventListener('pointerup', (event) => {
    if (!event.isPrimary || !pulsacion) return;
    const diff = event.clientX - pulsacion.x;
    const duracionPulsacion = performance.now() - pulsacion.tiempo;
    pulsacion = null;
    if (Math.abs(diff) >= 35) cambiar(indice + (diff < 0 ? 1 : -1));
    else if (duracionPulsacion < 350) cambiar(indice + (event.clientX < story.getBoundingClientRect().left + story.clientWidth / 2 ? -1 : 1));
  });
  story.addEventListener('lostpointercapture', () => { pulsacion = null; });
})();
