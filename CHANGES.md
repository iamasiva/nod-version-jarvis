# Cambios frente al Nod original

Nod versión Jarvis parte del commit [`4369bb1`](https://github.com/n8n-io/nod/commit/4369bb17aba67fd6e395598fdf33fd39b1d91f3b) de [n8n-io/nod](https://github.com/n8n-io/nod). Todo lo que sigue se añadió o cambió en diciembre de 2026. Los archivos del original que cambiaron llevan al inicio el aviso «Modified for Nod versión Jarvis».

## Sección JARVIS (nueva)

- Entrada **JARVIS** al final de la barra lateral y página `/jarvis`, con su pantalla en español.
- Bola en WebGL con un shader propio: núcleo, anillos en varios ejes, partículas que reaccionan al audio y cuatro estados (en espera, escuchando, pensando, hablando). Se pausa cuando la pestaña no está visible.
- Tablero con datos reales de Nod: en curso, esperando aprobación, programadas, uso de hoy, apps conectadas y la conversación (SOLICITUD y JARVIS). Cada tarjeta muestra un estado vacío cuando no hay datos.
- Arranque animado, líneas con pulsos hacia la bola, franja con modelo, voz, motor de escucha y tiempo de la última respuesta.
- Diseño sin scroll: tres columnas, tablero que escala en ventanas medianas y modo angosto con la bola, el micrófono y el recuadro de texto.
- Tipografías Space Grotesk e IBM Plex Mono empaquetadas en `public/fonts`.

## Escucha y turnos

- Micrófono abierto con detección de voz propia (AudioWorklet).
- Transcripción por defecto con el reconocimiento de voz de Chrome (es-CO, resultados parciales). Whisper local como respaldo y como opción.
- Envío tras un silencio configurable (2 a 10 segundos, 3 por defecto), con un aro que se llena alrededor de la bola. Las frases que suenan a medias esperan 4 segundos más.
- Órdenes habladas «espera», «un momento» y «envíalo», que no se incluyen en el mensaje.
- Al cerrar el micrófono se envía lo que ya se había captado.
- Lo que se dice mientras Nod trabaja se suma a la tarea en curso.
- Recuadro para escribir, pegar y adjuntar archivos (también arrastrándolos a la bola), con modo dictado.

## Respuesta con voz

- Los mensajes de JARVIS se responden siempre en español.
- El primer párrafo de cada respuesta es un resumen hablado de hasta 300 caracteres. Nod lo sintetiza por frases mientras el texto se escribe, y el texto dicho aparece al ritmo de la voz.
- Cada respuesta de JARVIS es un solo mensaje en el chat: el audio arriba y el texto completo debajo.
- Frases de espera («Déjame revisar») solo si la respuesta tarda más de 3 segundos, y aviso hablado cuando algo nuevo necesita aprobación.
- Razonamiento más ligero para los mensajes de JARVIS que no son tareas.

## Voz y transcripción de Nod

- La transcripción acepta un idioma forzado; JARVIS usa el de la voz elegida.
- El modelo local de transcripción pasa de Whisper base a `onnx-community/whisper-small` (q8, unos 252 MB).
- Nuevo ajuste **Voice speed** (velocidad de la voz) para voces locales y de OpenAI.
- Nuevos ajustes en **Settings → Voice & audio**: **JARVIS listening** y **JARVIS sends after**.
- Nod guarda los últimos 10 audios de JARVIS con su transcripción en `.local/jarvis-samples`.

## Tiempos límite

- Guardar una nota de memoria: 15 segundos. En JARVIS se guarda en segundo plano y la respuesta no espera.
- Revisión de permisos de una acción: 15 segundos. Si se agota, la acción no se ejecuta y queda pendiente de aprobación; nunca se aprueba por tiempo.
- Redactar la pregunta de aprobación: 30 segundos. Si se agota, Nod usa una pregunta genérica.
- Guardar una habilidad: 30 segundos. Si se agota, no se guarda y queda anotado en el registro.

## Lanzador para macOS (nuevo)

- Carpeta `jarvis-launcher`: código Swift y script para construir las apps **JARVIS** y **Apagar JARVIS**, el atajo Ctrl + Opción + J y los atajos para Siri.
- El registro del servidor queda en `.local/logs/nod-server.log` con la llave de acceso oculta.

## Documentación y pruebas

- La guía de chat documenta JARVIS; las de memoria, aprobaciones y configuración reflejan los tiempos límite y los tamaños de descarga.
- Pruebas nuevas para la voz por frases, las reglas de turno, la burbuja única, el idioma forzado, los límites de tiempo y las rutas de JARVIS.
- `README.md` pasa a estar en español; el del original se conserva como `README.original.md`.

## Base de datos

- Columna `messages.jarvis` y columna `preferences.speech_speed`. Se crean solas al arrancar.

## Automatizaciones del original

- Se quitó `.github/dependabot.yml` para que este repositorio no reciba actualizaciones automáticas de dependencias.
- Los flujos de GitHub Actions del original se conservan en `.github/workflows`, pero dependen de la infraestructura de n8n. En este repositorio GitHub Actions está desactivado.
