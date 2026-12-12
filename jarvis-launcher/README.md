# Lanzador de JARVIS para macOS

Construye dos apps y un atajo de teclado para abrir y apagar JARVIS con un clic. Todo se genera en tu Mac con las rutas de tu instalación; aquí solo está el código.

## Construir e instalar

Requisitos: macOS 13 o posterior, las herramientas de línea de comandos de Xcode (`xcode-select --install`), Google Chrome, Docker Desktop, Node.js y pnpm.

Desde la carpeta del repositorio:

```bash
./jarvis-launcher/build.sh
```

El script deja:

- **JARVIS** en `~/Applications/JARVIS.app`: abre Docker si está cerrado, arranca Nod en segundo plano desde esta carpeta y abre JARVIS en una ventana de app de Chrome. Si Nod ya corre, solo trae la ventana al frente.
- **Apagar JARVIS** en `~/Applications/Apagar JARVIS.app`: detiene Nod y cierra Docker para liberar memoria.
- **Ctrl + Opción + J**: abre JARVIS desde cualquier app. Lo atiende un ayudante que macOS arranca al iniciar sesión (`~/Library/LaunchAgents/local.jarvis.hotkey.plist`).
- **Atajos y Siri**: «Abre Jarvis» y «Apaga Jarvis», firmados en `jarvis-launcher/build/Atajos`. Ábrelos para añadirlos a la app Atajos y di «Oye Siri, abre Jarvis».

Si mueves la carpeta del repositorio, vuelve a ejecutar el script.

La primera vez que abras Nod, usa el enlace con la llave que imprime `pnpm start` para que Chrome guarde tu sesión. El lanzador nunca lee ni guarda esa llave, y la oculta en el registro `.local/logs/nod-server.log`.

## Íconos

Los íconos están en `icons/`. Para regenerarlos hace falta Python con `numpy` y `Pillow`:

```bash
python3 jarvis-launcher/icon.py jarvis-launcher/icons/AppIcon.png 0098c7
python3 jarvis-launcher/icon.py jarvis-launcher/icons/StopIcon.png 7c93a3
```

## Desinstalar

```bash
launchctl bootout "gui/$(id -u)/local.jarvis.hotkey"
rm -rf ~/Applications/JARVIS.app ~/Applications/"Apagar JARVIS.app" ~/Library/"Application Support"/JARVIS ~/Library/LaunchAgents/local.jarvis.hotkey.plist
```
