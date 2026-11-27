const { resolverRango, relojLocal } = require('../src/rango');

const zona = 'America/Panama';
const añoActual = Number(relojLocal(zona).local(new Date()).slice(0, 4));
const ene4 = new Date(Date.UTC(añoActual, 0, 4, 17));
const resolver = (periodo, anio, ahora = ene4) => resolverRango({ periodo, anio, ahora, zona });

test.each([['hoy', 1], ['7d', 7], ['30d', 30], ['1y', 365]])('%s conserva la duración de la ventana móvil', (periodo, dias) => {
  const rango = resolver(periodo);
  expect(+rango.hasta - +rango.desde).toBe(dias * 86400000);
  expect(rango.hastaPrev).toEqual(rango.desde);
});
test('enero cruza años sin filtro y se recorta con año', () => {
  expect(resolver('7d').desde.getUTCFullYear()).toBe(añoActual - 1);
  const inicio = new Date(Date.UTC(añoActual, 0, 1, 5));
  expect(resolver('7d', añoActual).desde).toEqual(inicio);
  expect(resolver('all', añoActual).desde).toEqual(inicio);
  expect(resolver('all')).toMatchObject({ desde: null, desdePrev: null, hastaPrev: null });
});
test('un año cerrado se ancla al último milisegundo en Panamá', () => {
  const medianoche = new Date(Date.UTC(añoActual, 0, 1, 5));
  const ultimo = new Date(+medianoche - 1);
  expect(resolver('7d', añoActual - 1).hasta).toEqual(ultimo);
  expect(() => resolver('all', añoActual, ultimo)).toThrow(RangeError);
  expect(resolver('all', añoActual, medianoche).desde).toEqual(medianoche);
});
test('el tramo bisiesto se compara con el 28 de febrero del año anterior', () => {
  const bisiesto = Math.ceil(añoActual / 4) * 4;
  const ahora = new Date(Date.UTC(bisiesto, 1, 29, 17));
  const rango = resolver('all', bisiesto, ahora);
  expect(rango.hastaPrev).toEqual(new Date(Date.UTC(bisiesto - 1, 1, 28, 17, 0, 0, 1)));
});
test.each(['2y', 'constructor', ['7d']])('rechaza periodo inválido %s', (periodo) => {
  expect(() => resolver(periodo)).toThrow(RangeError);
});
test('rechaza años fuera de rango o que no sean enteros', () => {
  for (const anio of [1999, añoActual + 1, [], null, añoActual - 0.5]) {
    expect(() => resolver('all', anio)).toThrow(RangeError);
  }
});
