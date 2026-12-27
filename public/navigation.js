(() => {
  const dock = document.querySelector('#dock');
  const catalogo = document.querySelector('#catalog');
  const campo = catalogo.querySelector('input');
  const resultados = document.querySelector('#catalog-results');
  let ultimaLista = 'songs';
  let espera, consulta;

  function actualizar() {
    if (VISTA_A_TIPO[state.view]) ultimaLista = state.view;
    const vista = VISTA_A_TIPO[state.view] ? 'charts' : state.view;
    dock.querySelectorAll('button').forEach(b => {
      if (vista === b.dataset.go) b.setAttribute('aria-current','page');
      else b.removeAttribute('aria-current');
    });
  }
  new MutationObserver(actualizar).observe(el.mainNav, { subtree:true, attributeFilter:['aria-current'] });
  actualizar();
  dock.addEventListener('click', e => {
    const destino = e.target.closest('button')?.dataset.go;
    if (!destino) return;
    if (destino==='duo' || destino==='catalog') document.getElementById(destino+'-open').click();
    else {
      const vista = destino==='charts' ? ultimaLista : destino;
      if (vista!==state.view) switchView(vista);
      window.scrollTo(0,0);
    }
  });

  function buscar() {
    clearTimeout(espera);
    consulta?.abort();
    const q = campo.value.trim();
    if (q.length<2) {
      resultados.textContent = 'Busca por nombre en todo el catálogo del dúo. Escribe al menos dos caracteres.';
      return;
    }
    resultados.textContent = 'Buscando…';
    consulta = new AbortController();
    const {signal} = consulta;
    espera = setTimeout(async () => {
      try {
        const res = await fetch('/api/catalogo?q='+encodeURIComponent(q),{signal});
        if (!res.ok) throw new Error();
        const datos = await res.json();
        if (signal.aborted) return;
        const grupos = {artistas:'Artistas', canciones:'Canciones', albumes:'Álbumes'};
        resultados.innerHTML = Object.entries(grupos).map(([tipo,titulo]) => {
          const filas = datos.filter(item => item.tipo===tipo && urlSpotify(tipo,item.spotify_id));
          if (!filas.length) return '';
          return `<h3>${titulo}</h3>` + filas.map(item =>
            `<button type="button" data-ex="${tipo}" data-key="${item.spotify_id}">
              <img loading="lazy" alt="" src="${imagenSegura(item.portada)}">
              <span>${escaparHTML(item.nombre)}</span> ›</button>`).join('');
        }).join('') || 'Sin resultados. Prueba con otro nombre.';
      } catch {
        if (!signal.aborted) resultados.textContent = 'No se pudo buscar. Vuelve a intentarlo.';
      }
    }, 280);
  }
  campo.oninput = buscar;
  document.getElementById('catalog-open').onclick = () => {
    catalogo.showModal();
    campo.focus();
    buscar();
  };
  catalogo.querySelector('header button').onclick = () => catalogo.close();
  catalogo.onclose = () => { clearTimeout(espera); consulta?.abort(); };
})();

(() => {
  const selector = document.getElementById('home-first');
  const orden = Array.from(selector.options, o => document.getElementById(o.value));
  const insertar = () => {
    const primero = document.getElementById(selector.value);
    const perfil = document.getElementById('profile-section');
    perfil.before(primero, ...orden.filter(elemento => elemento !== primero));
  };
  try {
    const guardado = localStorage.getItem('duo-home-first');
    if (orden.some(elemento => elemento.id === guardado)) {
      selector.value = guardado;
      insertar();
    }
  } catch { /* Preferencia opcional. */ }
  selector.onchange = () => {
    insertar();
    try { localStorage.setItem('duo-home-first',selector.value); } catch { /* Solo en esta pestaña. */ }
  };
})();
