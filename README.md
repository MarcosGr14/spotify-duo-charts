# Duo Charts

**Dos cuentas de Spotify, una historia musical compartida.**

Duo Charts es una aplicación personal que reúne las escuchas de dos personas en un mismo lugar. Muestra qué está sonando, conserva un historial propio y transforma las reproducciones en rankings, tendencias y estadísticas para descubrir tanto los gustos individuales como las coincidencias del dúo.

[Visitar Duo Charts](https://spotify-duo-charts-production.up.railway.app)

## Qué puedes ver

### Overview · La música del dúo

La vista principal combina la actividad en vivo con una mirada conjunta al historial:

- **Sonando ahora:** la canción que reproduce cada cuenta, con su artista y portada.
- **Music Match:** afinidad basada en los artistas compartidos, canciones en común y balance de escuchas entre ambas personas.
- **Hábitos y destacados:** patrones de escucha y favoritos del período.
- **Mapa de escucha:** actividad por días y horas para reconocer cuándo hay más música. Es un mapa de hábitos, no de ubicaciones.
- **Calendario mensual:** reproducciones por día y detalle de la canción más escuchada.
- **Descubrimientos:** canciones y artistas que aparecen por primera vez en el historial registrado.
- **Estadísticas del dúo:** días de actividad compartida y coincidencias musicales del mes.

### Songs, Artists y Albums · Los rankings

Tres vistas dedicadas a los tops de canciones, artistas y álbumes. Cada ranking permite consultar el total conjunto o una cuenta en particular, cambiar entre hoy, siete días, treinta días y todo el historial, y comparar posiciones con el período anterior.

La búsqueda encuentra canciones, artistas y álbumes del catálogo registrado. Los rankings también se pueden exportar en CSV.

### Perfil · Tu espacio personal

Cada persona tiene una vista con su racha actual, su mejor racha, los días con música y sus canciones, artistas y álbumes favoritos de todo el historial.

El perfil incluye una **tarjeta recap descargable como imagen**, con destacados de las escuchas recientes, cambios frente al período anterior y primeros registros. El color de acento se puede personalizar; el rojo es el predeterminado y la elección se guarda en el navegador.

## Cómo funciona

Las cuentas se vinculan mediante la autorización de Spotify. El servidor consulta la reproducción actual aproximadamente cada veinte segundos y recupera las últimas escuchas cada cinco minutos.

Los rankings se calculan a partir del historial de reproducciones que devuelve Spotify, con sus fechas originales. La vista de reproducción actual alimenta el widget en vivo: una canción no se cuenta repetidamente por seguir apareciendo en pantalla. La base de datos evita guardar dos veces la misma reproducción.

El catálogo relaciona canciones, álbumes y artistas, incluidos los colaboradores de cada canción. Las fotos de artistas se revisan por lotes pequeños y se programan para renovarse cada siete días. Si Spotify no responde o limita las solicitudes, se conserva la imagen anterior y se aplaza el siguiente intento.

## Sobre las estadísticas

Los datos representan **las escuchas que la aplicación ha podido registrar**, no necesariamente toda la actividad de una cuenta desde que se creó. La API de Spotify ofrece un historial reciente limitado; una interrupción prolongada puede dejar escuchas fuera del registro.

Por la misma razón, un «descubrimiento» significa la primera aparición en este historial, y «todo el tiempo» abarca los datos conservados por Duo Charts. El mapa, el calendario y las estadísticas horarias usan la zona horaria configurada para el dúo, actualmente Panamá.

Duo Charts es una herramienta de seguimiento y visualización: no reproduce música ni controla el reproductor de Spotify.

## Tecnología

| Parte | Tecnología |
| --- | --- |
| Interfaz | HTML, CSS y JavaScript |
| Servidor y API | Node.js y Express |
| Datos musicales | Spotify Web API |
| Base de datos | PostgreSQL en Supabase |
| Alojamiento | Railway |
| Seguimiento de errores | Sentry |

La interfaz consulta la API de la aplicación, mientras el servidor mantiene la conexión con Spotify y guarda el historial en PostgreSQL. Los tokens de las cuentas se almacenan cifrados. Una API de integración protegida permite compartir estadísticas de artistas con otras aplicaciones relacionadas.

---

Proyecto personal e independiente. No está afiliado a Spotify ni respaldado por Spotify.

## App instalable

Duo Charts también está preparada para instalarse como PWA, conservando la web y los mismos datos. Android ofrece la instalación desde Chrome; en iPhone se añade desde Compartir en Safari. Los rankings y las escuchas necesitan conexión. Consulta la [guía de instalación y mantenimiento](docs/PWA.md).

## Filtros de escucha y Rewind

El filtro de periodo y el selector de año se comparten entre las cinco vistas. La URL permite conservar la selección, como en `?periodo=7d&anio=2026`. Hoy conserva la ventana móvil de un día del dashboard. La ventana cruza años cuando se selecciona «Todos los años». Con un año concreto, los rankings se recortan a ese año y el calendario muestra un mes a la vez dentro del rango.

Rewind resume las dos cuentas y permite elegir una de ellas. Los minutos se estiman sumando la duración de las pistas con datos disponibles. Cada historia se puede descargar como PNG, o todas juntas como ZIP. El video se genera en el navegador, sin audio, mientras la pestaña está abierta. Compartir imágenes y grabar video dependen de las capacidades del navegador.

No hay variables de entorno nuevas ni migraciones para esta funcionalidad. Se reutilizan `canciones.duracion_ms`, el índice de usuario y fecha y `app_private.runtime`. El primer acceso a cada año cerrado guarda una instantánea en esa tabla. Si se incorpora historial de un año cerrado después de crear su Rewind, su instantánea seguirá mostrando el resumen anterior hasta que se invalide específicamente esa entrada.

## Ensayo privado con PULSE · 16 de diciembre de 2026

El [proveedor sintético](scripts/pulse-lab.js) calcula agregados diarios de dos grabaciones ficticias durante una semana de Panamá. Solo el ensayo de PULSE inicia este proceso por un socket Unix privado. No se monta en el servidor habitual, no importa la configuración de Spotify ni requiere migraciones. Las rutas por artista y su mecanismo de autenticación permanecen independientes.

Para probar el proveedor de forma aislada ejecutar `npm test -- pulseLab.test.js`. Para el ensayo entre repositorios situar PULSE y spotify-duo-charts en el mismo directorio padre y ejecutar `npm run test:duo --prefix infra` desde PULSE. La clave del ensayo se genera en memoria. No configurar credenciales de producción. Las pruebas completas de integración de Duo Charts requieren una base PostgreSQL local de pruebas desechable mediante `TEST_DATABASE_URL` porque recrean su esquema público.

El contrato de prueba limita las fechas, comprueba los estrenos y entrega totales por cuenta y grabación, incluidos ceros explícitos. Los escenarios de desconexión, indisponibilidad, cobertura incompleta, revocación y cambio de revisión son sintéticos. El servicio publicado no incorpora esta ruta.
