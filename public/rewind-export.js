(() => {
  const dialogo = document.getElementById('rewind-dialog');
  const png = document.getElementById('rewind-png');
  const todas = document.getElementById('rewind-all');
  const compartir = document.getElementById('rewind-share');
  const video = document.getElementById('rewind-video');
  const status = document.getElementById('rewind-export-status');
  const n = new Intl.NumberFormat('es-PA');
  compartir.hidden = !navigator.share || !navigator.canShare;
  const opcionesVideo = [
    'video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm',
    'video/mp4;codecs=avc1.42001E', 'video/mp4'
  ];
  const formatoVideo = typeof HTMLCanvasElement.prototype.captureStream === 'function'
    && typeof MediaRecorder !== 'undefined' && opcionesVideo.find((tipo) => MediaRecorder.isTypeSupported(tipo));
  let actual, ocupado = false, captura;

  function canvasRewind() {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1920;
    return canvas;
  }

  async function portada(url, signal) {
    if (!url) return null;
    try {
      const timeout = AbortSignal.timeout(6500);
      const res = await fetch('/api/img?u=' + encodeURIComponent(url),
        { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      if (res.ok) return await createImageBitmap(await res.blob());
    } catch {}
    return null;
  }

  function dibujar(canvas, slide, anio, fondo) {
    const ctx = canvas.getContext('2d');
    const [base, banda, acento] = slide.paleta;
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = banda;
    ctx.beginPath();
    ctx.moveTo(0, 485);
    ctx.lineTo(canvas.width, 70);
    ctx.lineTo(canvas.width, 1050);
    ctx.lineTo(0, 1465);
    ctx.fill();
    if (fondo) {
      const escala = Math.max((canvas.width + 360) / fondo.width, (canvas.height + 360) / fondo.height);
      const ancho = fondo.width * escala, alto = fondo.height * escala;
      ctx.save();
      ctx.filter = 'blur(85px) saturate(1.2)';
      ctx.drawImage(fondo, (canvas.width - ancho) / 2, (canvas.height - alto) / 2, ancho, alto);
      ctx.restore();
      const velo = ctx.createLinearGradient(0, 0, 0, canvas.height);
      velo.addColorStop(0, 'rgba(15,13,20,.24)');
      velo.addColorStop(.85, 'rgba(15,13,20,.82)');
      ctx.fillStyle = velo;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    function texto(valor, y, size, color, peso = 600, lineas = 3) {
      const max = 900;
      ctx.font = `${peso} ${size}px Manrope, system-ui, sans-serif`;
      ctx.fillStyle = color;
      let linea = '';
      for (const palabra of String(valor).split(/\s+/)) {
        if (linea && ctx.measureText(linea + ' ' + palabra).width > max) {
          if (!--lineas) {
            ctx.fillText(linea + '…', 90, y, max);
            return y + size * 1.2;
          }
          ctx.fillText(linea, 90, y, max);
          y += size * 1.2;
          linea = '';
        }
        linea += (linea ? ' ' : '') + palabra;
      }
      ctx.fillText(linea, 90, y, max);
      return y + size * 1.2;
    }
    texto('DUO CHARTS · REWIND ' + anio, 160, 36, acento);
    texto('Datos musicales de Spotify', 220, 30, '#f7f4f6');
    let y = 510;
    if (slide.imagen && fondo) {
      const corto = Math.min(fondo.width, fondo.height);
      ctx.drawImage(fondo, (fondo.width - corto) / 2, (fondo.height - corto) / 2, corto, corto, 90, 260, 480, 480);
      y = 890;
    }
    y = texto(slide.titulo, y, 55, acento, 700, 2) + 36;
    if (slide.valor !== undefined || slide.numero != null) y = texto(slide.valor ?? n.format(slide.numero), y, 94, '#f7f4f6', 800) + 30;
    if (slide.lista) {
      for (const [i, item] of slide.lista.entries()) y = texto((i + 1) + '. ' + item, y, 43, '#f7f4f6', 600, 2) + 15;
      if (!slide.lista.length) y = texto('Sin artistas registrados', y, 43, '#f7f4f6');
    }
    if (slide.barras) {
      const max = Math.max(1, ...slide.barras);
      ctx.fillStyle = acento;
      slide.barras.forEach((valor, i) => ctx.fillRect(90 + i * 38, y + 240 * (1 - valor / max), 29, 240 * valor / max));
      y += 290;
    }
    if (slide.detalle) texto(slide.detalle, y + 20, 43, '#d8cdd7');
  }

  async function crearPNG(slide, anio, i) {
    const canvas = canvasRewind();
    const imagen = await portada(slide.fondo);
    try {
      dibujar(canvas, slide, anio, imagen);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('PNG vacío');
      return new File([blob], `rewind-${anio}-${String(i + 1).padStart(2, '0')}.png`, { type: blob.type });
    } finally {
      imagen?.close();
    }
  }

  function descargar(blob, nombre) {
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = nombre;
    enlace.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function bytesZip(tamano, campos) {
    const vista = new DataView(new ArrayBuffer(tamano));
    for (const [offset, valor, largo] of campos) {
      if (largo === 2) vista.setUint16(offset, valor, true);
      else vista.setUint32(offset, valor, true);
    }
    return vista.buffer;
  }

  async function zipPNGs(files) {
    // Los PNG ya vienen comprimidos. El ZIP almacena los bytes y su CRC32.
    const tabla = Array.from({ length: 256 }, (_, i) => {
      for (let b = 0; b < 8; b++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
      return i;
    });
    const cuerpos = [], directorio = [];
    let inicio = 0, tamanoDirectorio = 0;
    for (const archivo of files) {
      const nombre = new TextEncoder().encode(archivo.name);
      const datos = new Uint8Array(await archivo.arrayBuffer());
      let crc = -1;
      for (const octeto of datos) crc = (crc >>> 8) ^ tabla[(crc ^ octeto) & 255];
      crc ^= -1;
      const largo = datos.length;
      cuerpos.push(bytesZip(30, [[0, 0x04034b50], [4, 20, 2], [12, 33, 2],
        [14, crc], [18, largo], [22, largo], [26, nombre.length, 2]]), nombre, datos);
      directorio.push(bytesZip(46, [[0, 0x02014b50], [4, 20, 2], [6, 20, 2], [14, 33, 2],
        [16, crc], [20, largo], [24, largo], [28, nombre.length, 2], [42, inicio]]), nombre);
      inicio += 30 + nombre.length + largo;
      tamanoDirectorio += 46 + nombre.length;
    }
    const fin = bytesZip(22, [[0, 0x06054b50], [8, files.length, 2], [10, files.length, 2],
      [12, tamanoDirectorio], [16, inicio]]);
    return new Blob([...cuerpos, ...directorio, fin], { type: 'application/zip' });
  }

  function actualizarBotones() {
    for (const boton of [png, todas, compartir, video]) boton.disabled = ocupado || !actual?.slide;
  }

  async function exportar(fn) {
    if (ocupado || !actual?.slide) return;
    ocupado = true;
    actualizarBotones();
    status.textContent = 'Preparando archivo…';
    try {
      await fn(actual);
      status.textContent = '';
    } catch (err) {
      status.textContent = err.name === 'AbortError' ? '' : (err.userMessage || 'No se pudo preparar el archivo.');
    } finally {
      ocupado = false;
      actualizarBotones();
    }
  }

  dialogo.addEventListener('rewind:slide', (evento) => {
    actual = evento.detail;
    actualizarBotones();
  });
  png.addEventListener('click', () => exportar(async ({ slide, anio, indice }) => {
    const archivo = await crearPNG(slide, anio, indice);
    descargar(archivo, archivo.name);
  }));
  todas.addEventListener('click', () => exportar(async ({ slides, anio }) => {
    const files = [];
    for (const [i, slide] of slides.entries()) {
      status.textContent = `Preparando imagen ${i + 1} de ${slides.length}…`;
      files.push(await crearPNG(slide, anio, i));
    }
    descargar(await zipPNGs(files), `rewind-${anio}.zip`);
  }));

  function grabar(canvas, slides, anio, imagenes, signal) {
    const duracion = 2600;
    const stream = canvas.captureStream(30);
    return new Promise((resolve, reject) => {
      let recorder, cuadro;
      const trozos = [];
      const ctx = canvas.getContext('2d');
      const limpiar = () => {
        cancelAnimationFrame(cuadro);
        stream.getTracks().forEach((track) => track.stop());
        signal.removeEventListener('abort', cancelar);
      };
      function cancelar() {
        if (recorder?.state === 'recording') recorder.stop();
        limpiar();
        reject(signal.reason);
      }

      try {
        recorder = new MediaRecorder(stream, { mimeType: formatoVideo, videoBitsPerSecond: 4500000 });
        recorder.ondataavailable = ({ data }) => { if (data.size) trozos.push(data); };
        recorder.onerror = () => {
          limpiar();
          reject(new Error('Error del grabador'));
        };
        recorder.onstop = () => {
          limpiar();
          const blob = new Blob(trozos, { type: recorder.mimeType || formatoVideo });
          if (blob.size) resolve(blob);
          else reject(new Error('Video vacío'));
        };
        signal.throwIfAborted();
        signal.addEventListener('abort', cancelar, { once: true });
        recorder.start(1000);
        const primero = performance.now();
        let indiceAnterior = -1;
        const animar = (ahora) => {
          if (recorder.state !== 'recording') return;
          try {
            const transcurrido = Math.max(0, ahora - primero);
            if (transcurrido >= slides.length * duracion) {
              recorder.stop();
              return;
            }
            const indice = Math.floor(transcurrido / duracion);
            if (indice !== indiceAnterior) {
              dibujar(canvas, slides[indice], anio, imagenes.get(slides[indice].fondo));
              status.textContent = `Grabando historia ${indice + 1} de ${slides.length}…`;
              indiceAnterior = indice;
            }
            ctx.fillStyle = '#4a3442';
            ctx.fillRect(90, 1820, 900, 6);
            ctx.fillStyle = '#ff8e98';
            ctx.fillRect(90, 1820, 900 * transcurrido / (slides.length * duracion), 6);
            cuadro = requestAnimationFrame(animar);
          } catch (err) {
            limpiar();
            reject(err);
          }
        };
        animar(primero);
      } catch (err) {
        limpiar();
        reject(err);
      }
    });
  }

  dialogo.addEventListener('close', () => captura?.abort());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && captura) {
      captura.abort(Object.assign(new Error(), { userMessage: 'La grabación se detuvo al salir de la pestaña. Inténtalo de nuevo con Rewind abierto.' }));
    }
  });

  video.addEventListener('click', () => exportar(async ({ slides, anio }) => {
    if (!formatoVideo) {
      throw Object.assign(new Error(), { userMessage: 'Este navegador no puede grabar video. Puedes descargar las imágenes.' });
    }
    captura = new AbortController();
    const imagenes = new Map();
    try {
      for (const slide of slides) {
        captura.signal.throwIfAborted();
        if (slide.fondo && !imagenes.has(slide.fondo)) {
          imagenes.set(slide.fondo, await portada(slide.fondo, captura.signal));
        }
      }
      const blob = await grabar(canvasRewind(), slides, anio, imagenes, captura.signal);
      const extension = blob.type.startsWith('video/mp4') ? 'mp4' : 'webm';
      descargar(blob, `rewind-${anio}.${extension}`);
    } finally {
      imagenes.forEach((imagen) => imagen?.close());
      captura = null;
    }
  }));

  // Compartir requiere activación del usuario. Si se pierde durante el render,
  // el segundo toque usa el archivo ya generado.
  let pendiente;
  compartir.addEventListener('click', () => {
    if (!actual?.slide) return;
    if (pendiente?.slide === actual.slide && pendiente.archivo) {
      const { archivo } = pendiente;
      navigator.share({ files: [archivo], title: 'Mi Rewind' }).catch((err) => {
        if (err.name !== 'AbortError') status.textContent = 'No se pudo compartir el PNG. Puedes descargarlo.';
      });
      return;
    }
    exportar(async ({ slide, anio, indice }) => {
      const archivo = await crearPNG(slide, anio, indice);
      if (!navigator.canShare({ files: [archivo] })) {
        throw Object.assign(new Error(), { userMessage: 'Este navegador no puede compartir archivos. Puedes descargar el PNG.' });
      }
      pendiente = { slide, archivo };
      if (navigator.userActivation?.isActive) await navigator.share({ files: [archivo], title: 'Mi Rewind' });
      else throw Object.assign(new Error(), { userMessage: 'El PNG está listo. Toca Compartir PNG de nuevo.' });
    });
  });
})();
