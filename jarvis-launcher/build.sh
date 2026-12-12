#!/bin/zsh
set -euo pipefail
here="${0:A:h}"
project="${here:h}"
for tool in node pnpm docker swiftc; do
  command -v "$tool" >/dev/null || { echo "Falta $tool. Instálalo y vuelve a ejecutar este script." >&2; exit 1; }
done
build="$here/build"
apps="$HOME/Applications"
support="$HOME/Library/Application Support/JARVIS"
agent="$HOME/Library/LaunchAgents/local.jarvis.hotkey.plist"
node_bin="$(dirname "$(command -v node)")"
pnpm_bin="$(dirname "$(command -v pnpm)")"
docker_bin="$(command -v docker)"
mkdir -p "$build" "$apps" "$support"

cat > "$build/Config.swift" <<SWIFT
let nodProject = "$project"
let nodAddress = "http://localhost:4310"
let dockerPath = "$docker_bin"
let toolPath = "$node_bin:$pnpm_bin:${docker_bin:h}:/usr/bin:/bin:/usr/sbin:/sbin"
let jarvisApplication = "$apps/JARVIS.app"
SWIFT

swiftc -O -o "$build/JARVIS" "$here/main.swift" "$build/Config.swift" \
  -framework Cocoa -framework WebKit -framework Carbon

icon() {
  local name=$1 set="$build/$1.iconset"
  rm -rf "$set" && mkdir -p "$set"
  cp "$here/icons/$name.png" "$build/$name.png"
  for px in 16 32 128 256 512; do
    sips -z $px $px "$build/$name.png" --out "$set/icon_${px}x${px}.png" >/dev/null
    sips -z $((px * 2)) $((px * 2)) "$build/$name.png" --out "$set/icon_${px}x${px}@2x.png" >/dev/null
  done
  iconutil -c icns "$set" -o "$build/$name.icns"
}
icon AppIcon
icon StopIcon

bundle() {
  local target=$1 identifier=$2 name=$3 mode=$4 icon=$5 background=$6
  rm -rf "$target"
  mkdir -p "$target/Contents/MacOS" "$target/Contents/Resources"
  cp "$build/JARVIS" "$target/Contents/MacOS/JARVIS"
  cp "$build/$icon.icns" "$target/Contents/Resources/AppIcon.icns"
  cat > "$target/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>$identifier</string>
<key>CFBundleName</key><string>$name</string>
<key>CFBundleDisplayName</key><string>$name</string>
<key>CFBundleExecutable</key><string>JARVIS</string>
<key>CFBundleIconFile</key><string>AppIcon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>LSUIElement</key><$background/>
<key>NSHighResolutionCapable</key><true/>
<key>NSAppleEventsUsageDescription</key><string>JARVIS trae al frente su ventana de Chrome y cierra Docker al apagar.</string>
<key>JARVISMode</key><string>$mode</string>
</dict></plist>
PLIST
  codesign --force --sign - "$target" >/dev/null 2>&1
}
bundle "$apps/JARVIS.app" local.jarvis.launcher JARVIS start AppIcon false
bundle "$apps/Apagar JARVIS.app" local.jarvis.stop "Apagar JARVIS" stop StopIcon false
bundle "$support/JARVIS Atajo.app" local.jarvis.hotkey "JARVIS Atajo" hotkey AppIcon true
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$apps/JARVIS.app" "$apps/Apagar JARVIS.app" "$support/JARVIS Atajo.app"
mdimport "$apps/JARVIS.app" "$apps/Apagar JARVIS.app" 2>/dev/null || true

cat > "$agent" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>local.jarvis.hotkey</string>
<key>ProgramArguments</key><array><string>$support/JARVIS Atajo.app/Contents/MacOS/JARVIS</string></array>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
<key>ProcessType</key><string>Interactive</string>
</dict></plist>
PLIST
launchctl bootout "gui/$(id -u)/local.jarvis.hotkey" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$agent"

shortcut() {
  local name=$1 identifier=$2 app=$3 color=$4
  /usr/bin/python3 - "$build/$name.shortcut" "$identifier" "$app" "$color" <<'PY'
import plistlib, sys
path, identifier, app, color = sys.argv[1:]
workflow = {
    'WFWorkflowActions': [{
        'WFWorkflowActionIdentifier': 'is.workflow.actions.openapp',
        'WFWorkflowActionParameters': {
            'WFAppIdentifier': identifier,
            'WFSelectedApp': {'BundleIdentifier': identifier, 'Name': app, 'TeamIdentifier': '0000000000'},
        },
    }],
    'WFWorkflowClientVersion': '2607.0.2',
    'WFWorkflowMinimumClientVersion': 900,
    'WFWorkflowMinimumClientVersionString': '900',
    'WFWorkflowIcon': {'WFWorkflowIconStartColor': int(color), 'WFWorkflowIconGlyphNumber': 59511},
    'WFWorkflowImportQuestions': [],
    'WFWorkflowInputContentItemClasses': [],
    'WFWorkflowOutputContentItemClasses': [],
    'WFWorkflowTypes': [],
    'WFWorkflowHasOutputFallback': False,
    'WFWorkflowHasShortcutInputVariables': False,
    'WFQuickActionSurfaces': [],
}
with open(path, 'wb') as handle:
    plistlib.dump(workflow, handle, fmt=plistlib.FMT_BINARY)
PY
  mkdir -p "$build/Atajos"
  shortcuts sign --mode anyone --input "$build/$name.shortcut" --output "$build/Atajos/$name.shortcut" 2>/dev/null
}
shortcut "Abre Jarvis" local.jarvis.launcher JARVIS 431817727
shortcut "Apaga Jarvis" local.jarvis.stop "Apagar JARVIS" 2071128575
echo "Listo: $apps/JARVIS.app, $apps/Apagar JARVIS.app, atajo Ctrl+Opción+J y atajos firmados en $build/Atajos"
