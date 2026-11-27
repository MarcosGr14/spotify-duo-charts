const { ZONA_HORARIA } = require('./config');

const DIAS = Object.freeze({ hoy: 1, '7d': 7, '30d': 30, '1y': 365, all: null });

function relojLocal(zona) {
  const formato = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3, hourCycle: 'h23'
  });
  const local = (fecha) => {
    const p = Object.fromEntries(formato.formatToParts(fecha).map(({ type, value }) => [type, value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}.${p.fractionalSecond}`;
  };
  const aUTC = (fechaCivil) => {
    const civil = fechaCivil.getTime();
    const desfase = (instante) => Date.parse(local(instante) + 'Z') - instante;
    const temprano = civil - desfase(civil - 86400000);
    const tarde = civil - desfase(civil + 86400000);
    return new Date(Date.parse(local(temprano) + 'Z') === civil ? temprano
      : Date.parse(local(tarde) + 'Z') === civil ? tarde : Math.max(temprano, tarde));
  };
  return { local, aUTC };
}

function resolverRango({ periodo, anio, ahora = new Date(), zona = ZONA_HORARIA }) {
  if (typeof periodo !== 'string' || !Object.hasOwn(DIAS, periodo)) {
    throw new RangeError('Periodo inválido. Usa hoy, 7d, 30d, 1y o all.');
  }
  const { local, aUTC } = relojLocal(zona);
  const actual = Number(local(ahora).slice(0, 4));
  let inicioAnio = null;
  let hasta = new Date(ahora);
  if (anio !== undefined) {
    if (!(typeof anio === 'number' || (typeof anio === 'string' && /^\d{4}$/.test(anio)))
        || !Number.isInteger(Number(anio)) || Number(anio) < 2000 || Number(anio) > actual) {
      throw new RangeError('El año debe ser un entero entre 2000 y el año actual.');
    }
    anio = Number(anio);
    inicioAnio = aUTC(new Date(Date.UTC(anio, 0, 1)));
    const finAnio = aUTC(new Date(Date.UTC(anio + 1, 0, 1)));
    hasta = new Date(Math.min(hasta, finAnio - 1));
  }

  const finCivil = new Date(local(hasta) + 'Z');
  const inicioCivil = new Date(finCivil);
  inicioCivil.setUTCDate(inicioCivil.getUTCDate() - DIAS[periodo]);
  let desde = periodo === 'all' ? inicioAnio : aUTC(inicioCivil);
  if (inicioAnio && desde < inicioAnio) desde = inicioAnio;
  let desdePrev = null;
  let hastaPrev = null;
  if (desde && periodo !== 'all') {
    hastaPrev = desde;
    desdePrev = new Date(+desde - Math.max(1, +hasta - +desde));
  } else if (inicioAnio) {
    desdePrev = aUTC(new Date(Date.UTC(anio - 1, 0, 1)));
    const ultimoDiaPrevio = new Date(Date.UTC(anio - 1, finCivil.getUTCMonth() + 1, 0)).getUTCDate();
    finCivil.setUTCDate(Math.min(finCivil.getUTCDate(), ultimoDiaPrevio));
    finCivil.setUTCFullYear(anio - 1);
    hastaPrev = new Date(+aUTC(finCivil) + 1);
  }
  const formato = new Intl.DateTimeFormat('es-PA', { timeZone: zona, day: 'numeric', month: 'short', year: 'numeric' });
  const etiqueta = desde ? formato.formatRange(desde, hasta) : 'Todo el historial';
  return { desde, hasta, desdePrev, hastaPrev, etiqueta };
}

function rangoDeConsulta(req, res, periodoPredeterminado = '7d') {
  if (req.query.periodo === undefined && req.query.anio === undefined) return null;
  try {
    return resolverRango({ periodo: req.query.periodo ?? periodoPredeterminado, anio: req.query.anio });
  } catch (err) {
    if (!(err instanceof RangeError)) throw err;
    res.status(400).json({ error: err.message });
    return null;
  }
}

module.exports = { resolverRango, rangoDeConsulta, relojLocal };
