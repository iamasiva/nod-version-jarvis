import Carbon.HIToolbox
import Cocoa
import WebKit

let jarvisPage = "\(nodAddress)/jarvis"
let chromeIdentifier = "com.google.Chrome"

let splashPage = """
<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:radial-gradient(120% 90% at 50% 0%,#f3f6f9,#e9eef2 55%,#dfe6ec);color:#0e2433;font-family:-apple-system,"Space Grotesk",sans-serif;overflow:hidden;-webkit-user-select:none;cursor:default}
main{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px}
.orb{position:relative;width:200px;height:200px}
.ring{position:absolute;inset:0;border-radius:50%;border:2px solid transparent;border-top-color:var(--tone);border-right-color:color-mix(in srgb,var(--tone) 35%,transparent);animation:spin 2.4s linear infinite}
.ring:nth-child(2){inset:18px;animation-duration:1.6s;animation-direction:reverse;border-width:1px;opacity:.7}
.ring:nth-child(3){inset:-10px;animation-duration:6s;border-style:dashed;border-width:1px;opacity:.5}
.core{position:absolute;inset:62px;border-radius:50%;background:radial-gradient(circle at 42% 38%,#fff 0%,color-mix(in srgb,var(--tone) 35%,#fff) 38%,var(--tone) 78%,color-mix(in srgb,var(--tone) 70%,#0e2433) 100%);box-shadow:0 0 50px color-mix(in srgb,var(--tone) 45%,transparent);animation:pulse 1.6s ease-in-out infinite}
:root{--tone:#0098c7}
body.off{--tone:#7c93a3}
h1{margin:0;font-weight:500;font-size:18px;letter-spacing:.32em}
p{margin:0;min-height:1.4em;color:#4b6678;font:12px ui-monospace,"IBM Plex Mono",monospace;letter-spacing:.08em}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes pulse{50%{transform:scale(1.06)}}
</style></head><body><main><div class="orb"><i class="ring"></i><i class="ring"></i><i class="ring"></i><i class="core"></i></div>
<h1 id="title">ENCENDIENDO JARVIS…</h1><p id="status">Preparando</p></main>
<script>function setStatus(text){document.getElementById('status').textContent=text}
function setTitle(text,off){document.getElementById('title').textContent=text;document.body.classList.toggle('off',!!off)}</script></body></html>
"""

func environment() -> [String: String] {
  var values = ProcessInfo.processInfo.environment
  values["PATH"] = toolPath
  values["COREPACK_ENABLE_DOWNLOAD_PROMPT"] = "0"
  return values
}

@discardableResult
func run(_ path: String, _ arguments: [String], timeout: Double = 30) -> (
  status: Int32, output: String
) {
  let process = Process()
  process.executableURL = URL(fileURLWithPath: path)
  process.arguments = arguments
  process.environment = environment()
  let pipe = Pipe()
  process.standardOutput = pipe
  process.standardError = FileHandle.nullDevice
  do {
    try process.run()
  } catch {
    return (-1, "")
  }
  DispatchQueue.global().asyncAfter(deadline: .now() + timeout) {
    if process.isRunning { process.terminate() }
  }
  let data = pipe.fileHandleForReading.readDataToEndOfFile()
  process.waitUntilExit()
  return (process.terminationStatus, String(data: data, encoding: .utf8) ?? "")
}

func nodReady() -> Bool {
  var request = URLRequest(url: URL(string: "\(nodAddress)/api/privacy")!, timeoutInterval: 1.5)
  request.cachePolicy = .reloadIgnoringLocalCacheData
  let done = DispatchSemaphore(value: 0)
  var ready = false
  URLSession.shared.dataTask(with: request) { _, response, _ in
    ready = (response as? HTTPURLResponse)?.statusCode == 200
    done.signal()
  }.resume()
  _ = done.wait(timeout: .now() + 2)
  return ready
}

func dockerReady() -> Bool { run(dockerPath, ["info"], timeout: 8).status == 0 }

func nodProcesses() -> [Int32] {
  run("/usr/bin/pgrep", ["-f", "^node scripts/start\\.mjs --production$"]).output
    .split(separator: "\n").compactMap { Int32($0.trimmingCharacters(in: .whitespaces)) }
}

let dockerApplications = ["com.docker.docker", "com.electron.dockerdesktop"]

func dockerRunning() -> Bool {
  NSWorkspace.shared.runningApplications.contains {
    dockerApplications.contains($0.bundleIdentifier ?? "")
  }
}

func waitUntil(_ seconds: Double, _ condition: () -> Bool) -> Bool {
  let deadline = Date().addingTimeInterval(seconds)
  while Date() < deadline {
    if condition() { return true }
    Thread.sleep(forTimeInterval: 0.7)
  }
  return condition()
}

// Pregunta a Nod si ya hay una ventana de JARVIS viva (late cada 2,5 s).
func jarvisAlive() -> Bool {
  var request = URLRequest(url: URL(string: "\(nodAddress)/api/jarvis/alive")!, timeoutInterval: 1.5)
  request.cachePolicy = .reloadIgnoringLocalCacheData
  let done = DispatchSemaphore(value: 0)
  var alive = false
  URLSession.shared.dataTask(with: request) { data, _, _ in
    if let data, let text = String(data: data, encoding: .utf8) { alive = text.contains("\"alive\":true") }
    done.signal()
  }.resume()
  _ = done.wait(timeout: .now() + 2)
  return alive
}

func openJarvisWindow() {
  if NSWorkspace.shared.runningApplications.contains(where: { $0.bundleIdentifier == chromeIdentifier }) {
    let script = """
      tell application id "\(chromeIdentifier)"
        repeat with candidate in windows
          try
            set position to 0
            repeat with page in tabs of candidate
              set position to position + 1
              if (URL of page) starts with "\(jarvisPage)" then
                set active tab index of candidate to position
                set index of candidate to 1
                activate
                return "found"
              end if
            end repeat
          end try
        end repeat
      end tell
      return "missing"
      """
    var failure: NSDictionary?
    if NSAppleScript(source: script)?.executeAndReturnError(&failure).stringValue == "found" { return }
  }
  // Si ya hay un JARVIS abierto (aunque Chrome no deje verlo por AppleScript
  // o esté en otro perfil), solo se trae Chrome al frente: nunca otra ventana.
  // Tras un reinicio de Nod las ventanas tardan unos segundos en volver a latir.
  for _ in 0..<8 {
    if jarvisAlive() {
      run("/usr/bin/open", ["-a", "Google Chrome"])
      return
    }
    Thread.sleep(forTimeInterval: 0.75)
  }
  run("/usr/bin/open", ["-na", "Google Chrome", "--args", "--app=\(jarvisPage)"])
}

func notify(_ text: String) {
  run("/usr/bin/osascript", ["-e", "display notification \"\(text)\" with title \"JARVIS\""])
}

final class Splash: NSObject, WKNavigationDelegate {
  let window: NSWindow
  let web: WKWebView
  private var loaded = false
  private var latest: String?

  init(title: String, off: Bool) {
    window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 380, height: 400),
      styleMask: [.titled, .fullSizeContentView, .closable],
      backing: .buffered, defer: false)
    web = WKWebView(frame: window.contentView!.bounds)
    super.init()
    window.titlebarAppearsTransparent = true
    window.titleVisibility = .hidden
    window.isMovableByWindowBackground = true
    window.isReleasedWhenClosed = false
    window.backgroundColor = NSColor(red: 0.914, green: 0.933, blue: 0.949, alpha: 1)
    web.autoresizingMask = [.width, .height]
    web.setValue(false, forKey: "drawsBackground")
    web.navigationDelegate = self
    window.contentView?.addSubview(web)
    web.loadHTMLString(
      splashPage
        .replacingOccurrences(of: "ENCENDIENDO JARVIS…", with: title)
        .replacingOccurrences(of: "<body>", with: off ? "<body class=\"off\">" : "<body>"),
      baseURL: nil)
    window.center()
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    loaded = true
    if let latest { apply(latest) }
  }

  private func apply(_ text: String) {
    let literal = String(data: try! JSONSerialization.data(withJSONObject: [text]), encoding: .utf8)!
    web.evaluateJavaScript("setStatus(\(literal)[0])")
  }

  func status(_ text: String) {
    DispatchQueue.main.async {
      self.latest = text
      if self.loaded { self.apply(text) }
    }
  }

  func failed(_ text: String) {
    DispatchQueue.main.async {
      self.web.evaluateJavaScript("setTitle('NO SE PUDO ENCENDER',true)")
      self.latest = text
      if self.loaded { self.apply(text) }
    }
  }
}

final class Launcher: NSObject, NSApplicationDelegate {
  var splash: Splash?
  var hotKey: EventHotKeyRef?
  let mode = Bundle.main.object(forInfoDictionaryKey: "JARVISMode") as? String ?? "start"

  func applicationDidFinishLaunching(_ notification: Notification) {
    switch mode {
    case "hotkey": registerHotKey()
    case "stop": stop()
    default: start()
    }
  }

  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
    if mode == "start" && splash == nil { start() }
    return true
  }

  func finish() {
    DispatchQueue.main.async {
      self.splash?.window.close()
      NSApp.terminate(nil)
    }
  }

  func fail(_ text: String) {
    splash?.failed(text)
  }

  func start() {
    if nodReady() {
      openJarvisWindow()
      finish()
      return
    }
    splash = Splash(title: "ENCENDIENDO JARVIS…", off: false)
    DispatchQueue.global(qos: .userInitiated).async {
      if !dockerReady() {
        self.splash?.status("Abriendo Docker…")
        run("/usr/bin/open", ["-gja", "Docker"])
        guard waitUntil(240, dockerReady) else {
          return self.fail("Docker no respondió. Ábrelo y vuelve a intentarlo.")
        }
      }
      if nodProcesses().isEmpty {
        self.splash?.status("Arrancando Nod…")
        run("/bin/mkdir", ["-p", "\(nodProject)/.local/logs"])
        run(
          "/bin/zsh",
          [
            "-c",
            "cd \"\(nodProject)\" && (nohup pnpm start 2>&1 | /usr/bin/perl -MPOSIX -pe 'BEGIN { $| = 1 } s/#access=\\S+/#access=…/g; $_ = strftime(\"%Y-%m-%d %H:%M:%S \", localtime) . $_' >> .local/logs/nod-server.log) >/dev/null 2>&1 &",
          ])
      } else {
        self.splash?.status("Nod ya está arrancando…")
      }
      self.splash?.status("Esperando a Nod…")
      guard waitUntil(420, nodReady) else {
        return self.fail("Nod no arrancó. Revisa .local/logs/nod-server.log.")
      }
      self.splash?.status("Abriendo JARVIS…")
      DispatchQueue.main.async {
        openJarvisWindow()
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { self.finish() }
      }
    }
  }

  func stop() {
    splash = Splash(title: "APAGANDO JARVIS…", off: true)
    DispatchQueue.global(qos: .userInitiated).async {
      let processes = nodProcesses()
      if !processes.isEmpty {
        self.splash?.status("Deteniendo Nod…")
        for process in processes { kill(process, SIGTERM) }
        if !waitUntil(40, { nodProcesses().isEmpty }) {
          for process in nodProcesses() { kill(process, SIGKILL) }
        }
      }
      if dockerRunning() {
        self.splash?.status("Cerrando Docker…")
        for identifier in dockerApplications {
          run("/usr/bin/osascript", ["-e", "quit app id \"\(identifier)\""], timeout: 15)
        }
        if !waitUntil(45, { !dockerRunning() }) {
          run(dockerPath, ["desktop", "stop"], timeout: 40)
          _ = waitUntil(20) { !dockerRunning() }
        }
      }
      notify("Nod y Docker están apagados.")
      self.finish()
    }
  }

  func registerHotKey() {
    NSApp.setActivationPolicy(.prohibited)
    var pressed = EventTypeSpec(
      eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
    InstallEventHandler(
      GetApplicationEventTarget(),
      { _, _, _ in
        let configuration = NSWorkspace.OpenConfiguration()
        configuration.activates = true
        NSWorkspace.shared.openApplication(
          at: URL(fileURLWithPath: jarvisApplication), configuration: configuration)
        return noErr
      }, 1, &pressed, nil, nil)
    let status = RegisterEventHotKey(
      UInt32(kVK_ANSI_J), UInt32(controlKey | optionKey),
      EventHotKeyID(signature: OSType(0x4A52_5653), id: 1), GetApplicationEventTarget(), 0,
      &hotKey)
    try? "Control-Option-J: \(status == noErr ? "registrado" : "error \(status)")\n"
      .write(
        toFile: (Bundle.main.bundlePath as NSString).deletingLastPathComponent + "/atajo.txt",
        atomically: true, encoding: .utf8)
  }
}

let application = NSApplication.shared
let launcher = Launcher()
application.delegate = launcher
application.run()
