(() => {
  const dialogo = document.querySelector('#together');
  const cuerpo = document.querySelector('#duo-content');
  const estado = document.querySelector('#duo-status');
  const etiquetas = { recuerdo: 'Recuerdo', mensaje: 'Recomendación', favorito: 'Favorito', nota: 'Valoración' };
  const html = escaparHTML;
  let vencimiento;
  const canal = typeof BroadcastChannel === 'function' ? new BroadcastChannel('duo-privado') : null;
  if (canal) canal.onmessage = () => dialogo.close();
  window.addEventListener('pagehide', () => dialogo.close());
  let objetivo, controlador, filtro = '', entradas = [], mas, nombre;
  const hoy = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Panama' }).format(new Date());

  async function api(ruta, datos) {
    const signal = controlador.signal;
    const res = await fetch('/api/duo/' + ruta, {
      signal, cache: 'no-store',
      ...(datos && { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Duo': '1' }, body: JSON.stringify(datos) })
    });
    if (!res.ok) throw new Error(String(res.status));
    const valor = datos ? null : await res.json();
    signal.throwIfAborted();
    return valor;
  }

  function fallo(error) {
    if (error.name === 'AbortError') return;
    if (error.message === '401') {
      entradas = [];
      cuerpo.innerHTML = `<h3>Un espacio para dos</h3>
        <p>Entra con una de las dos cuentas vinculadas para guardar recuerdos, recomendar música y valorar tus favoritos.</p>
        <a class="duo-primary" href="/login/duo?intent=together">Entrar con Spotify ↗</a>
        <p>La sesión dura siete días. Ciérrala al terminar si compartes el dispositivo.</p>
        <a href="/privacidad.html">Privacidad y permisos</a>`;
      estado.textContent = '';
    } else estado.textContent = error.message === '409' ? 'Se necesitan dos cuentas vinculadas para compartir.' :
      'No se pudo completar la operación. Vuelve a intentarlo.';
  }

  function formulario(tipo) {
    const recuerdo = tipo === 'recuerdo';
    cuerpo.innerHTML = `<small>${html(nombre)}</small><h3>${html(objetivo.nombre)}</h3>
      <div class="duo-options">${Object.entries(etiquetas).map(([clave,titulo]) =>
        `<button type="button" data-kind="${clave}" aria-pressed="${clave===tipo}">${titulo}</button>`).join('')}</div>
      <form data-type="${tipo}">
        ${recuerdo ? `<label>Fecha del recuerdo<input type="date" name="fecha" required value="${hoy()}"></label>` : ''}
        ${tipo==='nota' ? '<label>Tu valoración del 1 al 10<input type="number" min="1" max="10" required name="puntos"></label>' : ''}
        ${recuerdo || tipo==='mensaje' ? `<label>${recuerdo ? '¿Qué quieres recordar?' : 'Mensaje para la otra persona (opcional)'}
          <textarea rows="3" name="texto" maxlength="600" ${recuerdo ? 'required' : ''}></textarea></label>` : ''}
        ${recuerdo ? '<label><input type="checkbox" name="compartir"> Compartir con la otra cuenta</label>' : ''}
        <p>${tipo==='mensaje' ? 'Llegará a la bandeja de la otra cuenta.' : recuerdo ? 'Solo tú lo verás salvo que elijas compartirlo.' : 'Solo tú puedes verlo.'}</p>
        <button class="duo-primary">${tipo==='mensaje' ? 'Enviar recomendación' : 'Guardar'}</button>
      </form>`;
  }

  function tarjeta(e) {
    const recibido = e.tipo==='mensaje' && !e.propio;
    return `<article>
      <small>${etiquetas[e.tipo]} · ${html(e.fecha)} · ${e.compartido ? html(e.autor)+' → '+html(e.destino) : 'Solo tú'}</small>
      <h3>${enlaceSpotify(e.categoria,e.spotify_id,e.nombre || 'Spotify')}${e.puntos ? ' · '+Number(e.puntos)+'/10' : ''}</h3>
      ${e.texto ? `<p>${html(e.texto)}</p>` : ''}
      ${e.tipo==='mensaje' ? `<small>${e.escuchada ? 'Escuchada' : 'Pendiente'}</small>
        ${e.respuesta ? `<p>Respuesta · ${html(e.respuesta)}</p>` : ''}` : ''}
      ${recibido ? `<details><summary>Responder</summary><form data-reply="${Number(e.id)}">
        <label><input type="checkbox" name="escuchada" ${e.escuchada ? 'checked' : ''}> Ya la escuché</label>
        <textarea aria-label="Respuesta" name="respuesta" maxlength="300">${html(e.respuesta)}</textarea>
        <button>Guardar respuesta</button></form></details>` : ''}
    </article>`;
  }

  const fechaLarga = new Intl.DateTimeFormat('es-PA', { dateStyle:'long', timeZone:'UTC' });
  function diario() {
    cuerpo.innerHTML = `<div class="duo-user"><button id="diario-volver">← Bandeja</button><button id="duo-logout">Cerrar sesión</button></div>
      <h3 class="diario-titulo">Máquina del tiempo</h3>
      <div class="diario-vistas" role="group" aria-label="Recuerdos">
        <button data-vista="todos" aria-pressed="true">Todos</button>
        <button data-vista="compartidos" aria-pressed="false">Compartidos</button>
        <button data-vista="hoy" aria-pressed="false">Tal día como hoy</button>
      </div>
      <div id="diario-rango">
        <label>Desde<input id="diario-desde" type="date" min="1000-01-01" max="9999-12-31"></label>
        <label>Hasta<input id="diario-hasta" type="date" min="1000-01-01" max="9999-12-31"></label>
      </div>
      <div class="duo-user" id="diario-acciones">
        <button id="diario-limpiar">Quitar fechas</button>
        <button id="diario-modo" aria-pressed="false">Leer uno a uno</button>
      </div>
      <div id="diario-lista"></div><div id="diario-pie"></div>`;
    dialogo.scrollTop = 0;
    estado.textContent = '';
    const rango = cuerpo.querySelector('#diario-rango');
    const desde = rango.querySelector('#diario-desde');
    const hasta = rango.querySelector('#diario-hasta');
    const limpiar = cuerpo.querySelector('#diario-limpiar');
    const modo = cuerpo.querySelector('#diario-modo');
    const lista = cuerpo.querySelector('#diario-lista');
    const pie = cuerpo.querySelector('#diario-pie');
    let vista = 'todos', recuerdos = [], siguiente, indice = 0, individual = false, solicitud = 0;

    function pagina(e) {
      const autor = !e.compartido ? 'Solo tú' : e.propio ? 'Lo compartiste' : 'Compartido contigo';
      const fecha = fechaLarga.format(new Date(e.fecha+'T12:00:00Z'));
      return `<article class="diario-carta">
        <time datetime="${html(e.fecha)}">${html(fecha)}</time>
        <small>${autor}</small>
        <p>${html(e.texto)}</p>
        <span class="diario-musica">Spotify · ${enlaceSpotify(e.categoria,e.spotify_id,e.nombre || 'Abrir en Spotify')} ↗</span>
      </article>`;
    }

    function pintar() {
      modo.disabled = !recuerdos.length;
      modo.textContent = individual ? 'Ver cronología' : 'Leer uno a uno';
      modo.setAttribute('aria-pressed', String(individual));
      if (!recuerdos.length) {
        lista.textContent = vista==='hoy' ? 'Todavía no hay recuerdos de este día en años anteriores.' :
          'No hay recuerdos en esta selección. Puedes crear uno desde una ficha con «Guardar o enviar».';
        pie.replaceChildren();
        return;
      }
      lista.innerHTML = individual ? pagina(recuerdos[indice]) : recuerdos.map(pagina).join('');
      pie.innerHTML = individual ? `<button data-paso="-1" ${indice===0?'disabled':''}>← Más reciente</button>
        <button data-paso="1" ${indice===recuerdos.length-1 && !siguiente?'disabled':''}>Más antiguo →</button>`
        : siguiente ? '<button id="diario-mas">Cargar más recuerdos</button>' : '';
    }

    async function consultar(ampliar=false) {
      const turno = ++solicitud;
      const params = new URLSearchParams({vista});
      if (!ampliar) {
        recuerdos = [];
        indice = 0;
        siguiente = null;
        lista.textContent = 'Buscando recuerdos…';
      }
      modo.disabled = true;
      pie.replaceChildren();
      if (vista!=='hoy') {
        if (!desde.validity.valid || !hasta.validity.valid || (desde.value && hasta.value && desde.value>hasta.value)) {
          lista.textContent = 'Revisa las fechas. El inicio debe ser anterior o igual al final.';
          return;
        }
        if (desde.value) params.set('desde',desde.value);
        if (hasta.value) params.set('hasta',hasta.value);
      }
      if (ampliar) params.set('antes',siguiente);
      try {
        const datos = await api('recuerdos?'+params);
        if (turno!==solicitud || !lista.isConnected) return;
        if (ampliar && individual && datos.entradas.length) indice++;
        recuerdos.push(...datos.entradas);
        siguiente = datos.siguiente;
        pintar();
      } catch (err) {
        if (turno!==solicitud || !lista.isConnected || err.name==='AbortError') return;
        if (err.message==='401') return fallo(err);
        if (!ampliar) lista.textContent = 'No se pudieron leer los recuerdos.';
        pie.innerHTML = '<button>Reintentar</button>';
        pie.firstChild.onclick = () => consultar(ampliar);
      }
    }

    rango.onchange = () => consultar();
    limpiar.onclick = () => { desde.value = hasta.value = ''; consultar(); };
    cuerpo.querySelector('.diario-vistas').onclick = e => {
      if (!e.target.dataset.vista) return;
      vista = e.target.dataset.vista;
      for (const b of e.currentTarget.children) b.setAttribute('aria-pressed', String(b===e.target));
      rango.hidden = limpiar.hidden = vista==='hoy';
      consultar();
    };
    modo.onclick = () => { individual = !individual; indice = 0; pintar(); };
    pie.onclick = e => {
      if (e.target.id==='diario-mas') return consultar(true);
      if (!e.target.dataset.paso) return;
      const paso = Number(e.target.dataset.paso);
      if (indice+paso===recuerdos.length) return consultar(true);
      indice += paso;
      pintar();
      pie.querySelector(`[data-paso="${paso}"]:not(:disabled)`)?.focus({ preventScroll:true });
    };
    consultar();
  }

  function bandeja() {
    const visibles = entradas.filter(e => !filtro || e.tipo===filtro);
    cuerpo.innerHTML = `<div class="duo-user"><b>${html(nombre)}</b><button id="duo-logout">Cerrar sesión</button></div>
      <button id="diario-abrir">Máquina del tiempo <span aria-hidden="true">→</span></button>
      <label>Mostrar<select id="duo-filter"><option value="">Todo</option>
      ${Object.entries(etiquetas).map(([k,v])=>`<option value="${k}" ${k===filtro?'selected':''}>${v}</option>`).join('')}</select></label>
      ${visibles.map(tarjeta).join('') || '<p>Abre una ficha y pulsa «Guardar o enviar» para empezar.</p>'}
      ${mas ? '<button id="duo-more">Cargar más</button>' : ''}`;
  }

  async function leer(ampliar=false) {
    const datos = await api(ampliar ? '?antes='+entradas.at(-1).id : '');
    clearTimeout(vencimiento);
    vencimiento = setTimeout(() => dialogo.close(), datos.segundos * 1000);
    entradas = ampliar ? entradas.concat(datos.entradas) : datos.entradas;
    mas = datos.mas;
    nombre = datos.nombre;
    if (objetivo) formulario('recuerdo');
    else bandeja();
  }

  function abrir(item) {
    entradas = [];
    objetivo = item;
    filtro = '';
    controlador?.abort();
    clearTimeout(vencimiento);
    controlador = new AbortController();
    cuerpo.textContent = 'Cargando…';
    estado.textContent = '';
    dialogo.showModal();
    leer().catch(fallo);
  }

  document.querySelector('#duo-open').onclick = () => abrir(null);
  document.querySelector('#duo-close').onclick = () => dialogo.close();
  document.addEventListener('click', e => {
    const b = e.target.closest('.duo-save');
    if (b) abrir({ categoria:b.dataset.category, id:b.dataset.id, nombre:b.closest('.ex-title').querySelector('h2').textContent });
  });
  dialogo.onclose = () => {
    if (dialogo.open) return;
    clearTimeout(vencimiento);
    controlador.abort();
    entradas = [];
    cuerpo.replaceChildren();
    estado.textContent = '';
  };
  cuerpo.onchange = e => {
    if (e.target.id==='duo-filter') { filtro=e.target.value; bandeja(); }
  };
  cuerpo.onclick = async e => {
    const b = e.target;
    if (b.matches('a.duo-primary')) {
      try {
        if (objetivo) sessionStorage.setItem('duo-destino',JSON.stringify(objetivo));
        else sessionStorage.removeItem('duo-destino');
      } catch { /* La sesión sigue funcionando sin almacenamiento. */ }
    }
    if (b.id==='diario-abrir') return diario();
    if (b.id==='diario-volver') {
      bandeja();
      cuerpo.querySelector('#diario-abrir').focus();
      return;
    }
    if (b.dataset.kind) formulario(b.dataset.kind);
    if (!['duo-more','duo-logout'].includes(b.id)) return;
    b.disabled = true;
    try {
      if (b.id==='duo-more') await leer(true);
      else { await api('salir',{}); canal?.postMessage('salir'); dialogo.close(); }
    } catch (err) { fallo(err); }
    finally { b.disabled=false; }
  };
  cuerpo.onsubmit = async e => {
    e.preventDefault();
    const form = e.target;
    const valores = new FormData(form);
    const boton = form.querySelector('button');
    if (boton.disabled) return;
    boton.disabled = true;
    try {
      const reply = form.dataset.reply;
      if (reply) await api(reply+'/responder', { escuchada:valores.has('escuchada'), respuesta:valores.get('respuesta') });
      else await api('', { tipo:form.dataset.type, categoria:objetivo.categoria, id:objetivo.id,
        fecha:valores.get('fecha'), puntos:valores.has('puntos') ? Number(valores.get('puntos')) : null,
        compartir:valores.has('compartir'), texto:valores.get('texto') || '' });
      objetivo = null;
      cuerpo.textContent = '';
      estado.textContent = form.dataset.type==='mensaje' ? 'Recomendación enviada.' : 'Guardado.';
      await leer();
    } catch (err) { fallo(err); }
    finally { boton.disabled=false; }
  };
  if (location.hash==='#duo') {
    history.replaceState(null,'',location.pathname+location.search);
    canal?.postMessage('entrada');
    let destino;
    try {
      destino = JSON.parse(sessionStorage.getItem('duo-destino'));
      sessionStorage.removeItem('duo-destino');
    } catch { /* Abre la bandeja. */ }
    abrir(destino && urlSpotify(destino.categoria,destino.id) ? destino : null);
  }
})();
