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

## Sincronización y privacidad

En **Perfil → Sincronización y privacidad** se muestra el último intento y el último éxito de cada cuenta en hora de Panamá. Se indica retraso al superar 15 minutos sin éxito. Los avisos de posibles huecos son acumulativos y no equivalen a un número de escuchas perdidas. **Actualizar estado** vuelve a consultar el servidor sin iniciar una sincronización con Spotify.

La web y la API de consulta tienen acceso público en la configuración actual. Consulta [Privacidad y permisos](public/privacidad.html) para conocer los datos guardados, los proveedores y el procedimiento de desconexión. El enlace a [Aplicaciones de Spotify](https://www.spotify.com/account/apps/) permite gestionar los permisos de la cuenta iniciada en Spotify. La revocación externa requiere gestionar por separado los datos conservados en Duo Charts. Esta versión no implementa borrado automático.

La canción en vivo y los nombres del podio enlazan a Spotify cuando existe un identificador válido. En las demás filas del ranking, expande el detalle para abrir el enlace.

## Explorar el catálogo

Pulsa **Ver ficha** en el podio o abre la tendencia de una fila del ranking para encontrar el botón. En Perfil, usa la flecha junto a cada favorito. El título enlazado sigue abriendo Spotify.

- **Artista** muestra canciones y álbumes registrados, incluidas colaboraciones.
- **Canción** reúne duración, créditos y álbum de origen cuando están disponibles.
- **Álbum** muestra los artistas acreditados y las canciones registradas en orden alfabético. Puede faltar parte del disco.

Las fichas consultan el catálogo conjunto sin filtrar por cuenta o periodo. No solicitan permisos adicionales. El año corresponde al lanzamiento del álbum. Usa la flecha para volver a la ficha anterior o cierra con × o Escape para recuperar el ranking.

## Dúo y navegación

En móvil, la barra inferior da acceso a Inicio, Rankings, Explorar, Dúo y Perfil. Rankings conserva la última categoría durante la visita. El buscador de Explorar consulta por nombre todo el catálogo registrado desde dos caracteres, con hasta ocho resultados por categoría. En Perfil puedes elegir el primer bloque de Inicio en este navegador.

En una ficha, pulsa **Guardar o enviar**. Inicia sesión con una cuenta de Spotify ya vinculada. El cambio de perfil público no autentica a nadie. La sesión privada dura siete días y puede cerrarse desde Dúo.

- Los recuerdos con fecha son privados de forma predeterminada. Al compartir uno se registra la otra cuenta como destinataria.
- Las recomendaciones admiten un mensaje. Solo quien lo recibe puede confirmar que lo escuchó y guardar una respuesta.
- Los favoritos y valoraciones de 1 a 10 son personales. Repetir un favorito no lo duplica. Puntuar otra vez actualiza la valoración.
- La bandeja carga 40 registros por página. Los filtros se aplican a las páginas cargadas.

### Instalación de Dúo

Con el esquema base instalado, se necesita la migración independiente [db/together.sql](db/together.sql). No se ejecuta durante el arranque. Antes de publicarla, verificar el destino de Duo Charts y disponer de una copia recuperable. Aplicar la migración en una transacción con el rol propietario de la aplicación. Verificar que el servidor accede a ambas tablas y que los roles públicos no pueden consultarlas. Las tablas usan RLS sin políticas públicas dentro de app_private. No se requieren permisos adicionales de Spotify.

La aplicación guarda el resumen criptográfico de cada sesión. Los registros personales se almacenan en el servidor y los incluye el respaldo cifrado de app_private. No se publican en la API de integraciones. Validar el retorno OAuth en la PWA de ambos dispositivos, el aislamiento entre cuentas y el cierre de sesión. Para revertir el despliegue, volver a la versión anterior de la aplicación y conservar las tablas. No borrar datos para revertir.

## Máquina del tiempo

En **Dúo → Máquina del tiempo** puedes leer tus recuerdos privados y los que compartieron contigo. Elige **Compartidos** para consultar solo los que ambas personas pueden ver. Filtra por fechas, ambos extremos incluidos, o usa **Tal día como hoy** para volver al mismo día y mes de años anteriores en la zona horaria configurada. El 29 de febrero solo coincide con otro 29 de febrero.

**Leer uno a uno** abre un recorrido manual. Los recuerdos siguen la fecha que ingresaste, aunque los hayas escrito después. Los filtros abarcan todos los recuerdos accesibles, con páginas de 40. No se añaden permisos, tablas, métricas ni consultas a la API de Spotify. Consulta la [revisión de la fase 5](docs/phase-5.md) antes de ampliar el análisis musical.

## Mis eras musicales

En **Dúo → Mis eras musicales → Crear era**, escribe un título, elige un color y marca de 1 a 100 recuerdos. Puedes filtrar por fechas sin perder la selección y usar un mismo recuerdo en distintas eras. La colección es privada incluso cuando incluye recuerdos compartidos. Editar su nombre, color o selección no modifica los recuerdos originales.

La lista solo se consulta al entrar en Mis eras o después de guardar. La lectura reutiliza la Máquina del tiempo y su paginación. No hay trabajos programados, nuevas llamadas a Spotify ni cargas de imágenes para las eras.

Para publicar, aplicar [db/eras.sql](db/eras.sql) después de [db/together.sql](db/together.sql) con el propietario de la aplicación, tras comprobar destino y respaldo. Después, aplicar [db/updates/duo-access.sql](db/updates/duo-access.sql) para habilitar al rol de Railway `duo_runtime` en sesiones, entradas y eras. RLS permanece activo y el servidor comprueba la identidad y la autoría en cada solicitud. No se ejecuta en el arranque. Para revertir el código, conservar la tabla.
