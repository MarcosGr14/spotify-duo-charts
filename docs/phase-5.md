# Fase 5 · Revisión de producto

Revisión del 27 de diciembre de 2026. Spotify ha anunciado el [7 de enero de 2027 como fecha de aplicación para desarrolladores existentes](https://developer.spotify.com/blog/2026-12-08-updates-to-spotify-for-developers). Esta evaluación orienta el desarrollo. No representa una autorización de Spotify ni certifica el cumplimiento del producto.

| Propuesta | Decisión | Motivo |
| --- | --- | --- |
| Máquina del tiempo y aniversarios | Implementados en la rama de desarrollo | Selección por fecha escrita por la persona y visibilidad del recuerdo. No se deducen gustos. |
| Eras personales | Candidata para otra entrega | Permitir que una persona nombre una etapa y seleccione recuerdos explícitamente. No inferir etapas a partir de reproducciones. |
| Rewind de recuerdos | Recorrido manual implementado | Una carta por vez en la aplicación. Sin reproducción, audio, vídeo ni exportación. |
| Music Match 2.0, influencia, récords y evolución semanal | En pausa | Requieren derivar métricas o perfiles del historial. Revisar la [política de Spotify, apartado III.13](https://developer.spotify.com/policy). |
| Juegos y nuevas transferencias | En pausa | Revisar las restricciones específicas de los apartados III.2 y III.9 antes de plantear integraciones. |

## Antes de ampliar el producto en producción

- Revisar los rankings, el Music Match y el Rewind existentes frente a la prohibición de análisis. Ser una app personal no demuestra que exista una excepción. Solicitar aclaración formal sobre el uso concreto.
- Revisar qué datos se almacenan, su finalidad y su caducidad según los [términos de Spotify](https://developer.spotify.com/terms). La política I.2 establece un plazo de cinco días tras la desconexión o la petición de cese. El proceso manual y la retención de copias requieren revisión. Esta entrega no borra ni modifica historiales.
- Revisar la divulgación pública de actividad y las autorizaciones del dúo, los enlaces y el tratamiento de las portadas en las exportaciones conforme a las [directrices visuales](https://developer.spotify.com/documentation/design).
- Mantener separada la evaluación de transferencias entre servicios. Esta entrega no modifica la API de integraciones ni habilita datos para otros productos.

## Alcance técnico

La ruta privada de lectura `GET /api/duo/recuerdos` valida la sesión de Dúo. En cada página, el servidor exige que la cuenta sea autora o destinataria. Usa la fecha e identificador como cursor estable. La selección solo considera entradas de tipo recuerdo. El catálogo local aporta el texto del enlace a Spotify. No se consulta la tabla de reproducciones. El contenido no se guarda en almacenamiento del navegador ni se añade a los recursos de la PWA.
