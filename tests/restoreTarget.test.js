const { verificar } = require('../scripts/backup');

test.each([
  'postgresql://127.0.0.1/duo_restore_test_copy',
  'postgresql://127.0.0.1/duo_restore_test?host=example.invalid',
  'postgresql://127.0.0.1/duo_restore_test?dbname=other',
  'postgresql://example.invalid/duo_restore_test'
])('rechaza destinos ambiguos antes de leer el respaldo (%s)', async destino => {
  const anterior = process.env.RESTORE_TEST_DATABASE_URL;
  try {
    process.env.RESTORE_TEST_DATABASE_URL = destino;
    await expect(verificar('no-existe.duobak')).rejects.toThrow(/solo admite/);
  } finally {
    if (anterior === undefined) delete process.env.RESTORE_TEST_DATABASE_URL;
    else process.env.RESTORE_TEST_DATABASE_URL = anterior;
  }
});
