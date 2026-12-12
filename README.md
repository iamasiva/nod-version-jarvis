# Nod versión Jarvis

Nod, el agente personal de código abierto de n8n, con una interfaz **JARVIS** de voz en español: una bola de energía que escucha, piensa y habla, sobre el mismo chat, memoria, herramientas y permisos de Nod.

> **Versión modificada y no oficial.** Este proyecto no tiene relación con n8n ni está respaldado por n8n. «Nod» y «n8n» son nombres de sus respectivos dueños.
>
> - Original: [github.com/n8n-io/nod](https://github.com/n8n-io/nod)
> - Commit base: [`4369bb1`](https://github.com/n8n-io/nod/commit/4369bb17aba67fd6e395598fdf33fd39b1d91f3b)
> - Licencia: Apache 2.0, igual que el original. Lee [LICENSE](LICENSE) y [NOTICE](NOTICE).
> - Qué cambia frente al original: [CHANGES.md](CHANGES.md)
> - README del original: [README.original.md](README.original.md)

## Qué trae

- **JARVIS** como sección propia en la barra lateral de Nod: bola en WebGL con cuatro estados (en espera, escuchando, pensando, hablando), tablero con datos reales de Nod y pantalla que nunca hace scroll.
- **Voz en español** de ida y vuelta: tu frase se escribe en pantalla mientras hablas, y Nod responde con un resumen hablado que empieza a sonar en cuanto está lista la primera frase.
- **Turnos naturales:** envía tras unos segundos de silencio (configurable), espera más si la frase suena a medias y obedece «espera» y «envíalo».
- **Texto y archivos:** recuadro para escribir, pegar y adjuntar, con dictado.
- **Un clic:** app de macOS que enciende Docker y Nod y abre JARVIS en su propia ventana, más otra para apagarlo todo.

## Requisitos

| Necesitas                 | Detalle                                                          |
| ------------------------- | ---------------------------------------------------------------- |
| Mac                       | macOS 13 o posterior. Probado en un M1 con 8 GB.                 |
| Google Chrome             | Para la ventana de JARVIS y el reconocimiento de voz.            |
| Docker Desktop            | Abierto y funcionando.                                           |
| Node.js                   | 24.21.0 o posterior.                                             |
| pnpm                      | 10.34.5, activado con Corepack.                                  |
| Modelo de IA              | Una cuenta o llave de un servicio de modelos compatible con Nod. |
| Xcode (línea de comandos) | Solo para construir la app de un clic: `xcode-select --install`. |

## Instalación

1. Clona el repositorio en una carpeta que **no** esté en iCloud (por ejemplo `~/Proyectos`, no Escritorio ni Documentos):

   ```bash
   git clone https://github.com/iamasiva/nod-version-jarvis.git ~/Proyectos/nod-version-jarvis
   ```

2. Entra en la carpeta y activa pnpm:

   ```bash
   cd ~/Proyectos/nod-version-jarvis && corepack enable
   ```

3. Abre Docker Desktop y espera a que esté listo.

4. Arranca Nod. La primera vez instala dependencias y construye los contenedores, así que tarda varios minutos:

   ```bash
   pnpm start
   ```

5. Abre **en Chrome** el enlace que imprime al final (`http://localhost:4310/#access=…`). Ese enlace lleva tu llave de acceso: no lo compartas. Chrome guarda la sesión y no hace falta volver a usarlo.

6. Sigue la configuración inicial de Nod y conecta tu modelo de IA.

7. Activa la voz gratis: **Settings → Voice & audio → Voice → Free voices → Download** (unos 350 MB, una sola vez) y elige **Alex · Spanish**.

8. Entra en **JARVIS**, el último elemento de la barra lateral, y pulsa **Abrir micrófono**.

## Abrir JARVIS con un clic

Con Nod ya configurado, construye el lanzador:

```bash
./jarvis-launcher/build.sh
```

Deja en `~/Applications` las apps **JARVIS** y **Apagar JARVIS**, el atajo **Ctrl + Opción + J** y dos atajos para la app Atajos y Siri. Los detalles están en [jarvis-launcher/README.md](jarvis-launcher/README.md).

## Voz y privacidad

- **Lo que dices:** por defecto JARVIS usa el reconocimiento de voz de Chrome en español, así que **el audio pasa por Google** para transcribirse. Para que todo quede en tu computador, elige **Settings → Voice & audio → JARVIS listening → On this computer**: usa Whisper local (unos 250 MB), que tarda más en transcribir.
- **Lo que responde:** la voz gratis **Alex · Spanish** se genera en tu computador. Puedes cambiar su velocidad en **Voice speed**.
- **Muestras:** Nod guarda los últimos 10 audios de JARVIS con su transcripción en `.local/jarvis-samples` para comparar; los más antiguos se borran.
- **Tus datos:** la llave de acceso, la base de datos, la memoria y los registros viven en `.local` y en Docker, y git los ignora. No los subas a ningún repositorio.

## Lo que no debes hacer

- **No instales en carpetas de iCloud** (Escritorio o Documentos sincronizados). macOS saca del disco archivos del proyecto y Nod se cuelga al leerlos.
- **No subas la memoria de Docker en un Mac de 8 GB.** Deja el valor por defecto: Nod, la voz local y Chrome necesitan el resto.
- **No compartas el enlace con `#access=`** ni la carpeta `.local`.
- **No abras un segundo `pnpm start`** si ya lo arrancó la app JARVIS.

## Licencias

- El código de Nod y estas modificaciones se distribuyen bajo [Apache 2.0](LICENSE). Los archivos del original que cambiamos llevan un aviso al inicio.
- [NOTICE](NOTICE) conserva los avisos del original, incluido el componente de pronunciación bajo GPL-3.0-or-later.
- Las tipografías Space Grotesk e IBM Plex Mono se incluyen bajo la SIL Open Font License 1.1: [SpaceGrotesk-OFL.txt](public/fonts/SpaceGrotesk-OFL.txt) e [IBMPlexMono-OFL.txt](public/fonts/IBMPlexMono-OFL.txt).
