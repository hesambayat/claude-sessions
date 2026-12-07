// What the app knows: whether the server is up, and the counts the menu bar shows. The
// counts come from the server's live feed (/events), the same one the page uses, so the menu
// bar and the board never disagree.

import AppKit
import ServiceManagement
import SwiftUI
import WebKit

@MainActor
final class BoardModel: ObservableObject {
  static let shared = BoardModel()

  enum Phase: Equatable {
    case starting
    case ready(URL)
    case failed(String)

    var isReady: Bool { if case .ready = self { true } else { false } }
  }

  @Published private(set) var phase: Phase = .starting
  @Published private(set) var needsYou = 0
  @Published private(set) var running = 0
  @Published private(set) var openAtLogin = SMAppService.mainApp.status == .enabled
  @Published private(set) var loginError: String?
  /// Whether the instant-updates hook is in ~/.claude/settings.json, as the server reads it.
  @Published private(set) var instantUpdates = false
  /// What the last switch of Instant Updates said, or why the file could not be read.
  @Published private(set) var instantNote: String?

  let server = ServerController()
  private var feed: Task<Void, Never>?
  /// A notification's Open that came before the server was up: done once it is.
  private var pendingFocus: String?

  /// One page per place it is shown, kept for the life of the app: the menu bar dropdown is
  /// built again each time it opens, and a new page each time would flash and reconnect.
  private(set) lazy var boardPage = makePage()
  private(set) lazy var menuPage = makePage()
  private lazy var bridge = PageBridge(model: self)
  private let navigator = PageNavigator()

  private init() {
    server.onUnexpectedExit = { [weak self] in self?.serverStopped() }
  }

  func start() async {
    phase = .starting
    do {
      let base = try await server.ensureRunning()
      phase = .ready(base)
      boardPage.load(URLRequest(url: base))
      // The dropdown shows the compact board: smaller dots, short cards (styles/modes.css .compact).
      menuPage.load(URLRequest(url: URL(string: "?compact", relativeTo: base)!.absoluteURL))
      follow(base)
      if let sessionId = pendingFocus {
        pendingFocus = nil
        focus(sessionId)
      }
    } catch {
      phase = .failed(error.localizedDescription)
    }
  }

  func restart() async {
    feed?.cancel()
    await server.stop()
    await start()
  }

  /// The app's own server went away while the board showed it: say so (the failure view
  /// offers Try Again) instead of showing old counts.
  private func serverStopped() {
    guard phase.isReady else { return }
    feed?.cancel()
    phase = .failed(ServerError.stopped(log: server.logFile).localizedDescription)
    clearCounts()
  }

  /// Nothing known: no counts in the menu bar, the idle Dock icon.
  private func clearCounts() {
    needsYou = 0
    running = 0
    showDockIcon(busy: false)
  }

  func setOpenAtLogin(_ on: Bool) {
    do {
      if on { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
      loginError = nil
    } catch {
      loginError = error.localizedDescription
    }
    refreshOpenAtLogin()
    if on, SMAppService.mainApp.status == .requiresApproval { SMAppService.openSystemSettingsLoginItems() }
  }

  /// Read again each time the dropdown opens: it can be switched off in System Settings.
  func refreshOpenAtLogin() {
    let status = SMAppService.mainApp.status
    openAtLogin = status == .enabled
    if status == .requiresApproval {
      loginError = "Allow Sessions in System Settings, General, Login Items."
    } else if loginError != nil, status == .enabled || status == .notRegistered {
      loginError = nil
    }
  }

  private func follow(_ base: URL) {
    feed?.cancel()
    feed = Task { [weak self] in
      while !Task.isCancelled {
        do {
          var request = URLRequest(url: base.appendingPathComponent("events"))
          request.timeoutInterval = 24 * 3600
          let (bytes, _) = try await URLSession.shared.bytes(for: request)
          for try await line in bytes.lines where line.hasPrefix("data: ") {
            guard let data = line.dropFirst(6).data(using: .utf8),
                  let snapshot = try? JSONDecoder().decode(Snapshot.self, from: data) else { continue }
            self?.show(snapshot)
          }
        } catch {}
        self?.clearCounts()
        try? await Task.sleep(nanoseconds: 3_000_000_000) // the server restarts or comes back
      }
    }
  }

  private func show(_ snapshot: Snapshot) {
    needsYou = snapshot.sessions.filter { $0.attention == "needs_you" }.count
    running = snapshot.sessions.filter { $0.attention == "running" }.count
    showDockIcon(busy: needsYou + running > 0)
    Notifier.shared.follow(snapshot.sessions)
  }

  /// The page's NOTIFY ME button, inside the app: ask macOS, remember, tell both pages.
  func enableNotifications() async {
    let granted = await Notifier.shared.enable()
    for page in [boardPage, menuPage] {
      installScript(page)
      _ = try? await page.evaluateJavaScript("window.sessionsAppNotified && window.sessionsAppNotified(\(granted))")
    }
  }

  /// Read again each time the dropdown opens: the file can be changed by hand or by Claude Code.
  func refreshInstantUpdates() async {
    guard case .ready(let base) = phase,
      let (data, _) = try? await URLSession.shared.data(from: base.appendingPathComponent("api/instant")),
      let answer = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return }
    instantUpdates = answer["on"] as? Bool ?? false
    if let message = answer["message"] as? String { instantNote = message }
  }

  /// Adds or removes the hook. Only on the user's click: it writes their Claude Code settings.
  func setInstantUpdates(_ on: Bool) {
    guard case .ready(let base) = phase,
      let body = try? JSONSerialization.data(withJSONObject: ["on": on])
    else { return }
    var request = URLRequest(url: base.appendingPathComponent("api/instant"))
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "content-type")
    request.setValue("1", forHTTPHeaderField: "x-claude-sessions")
    request.httpBody = body
    Task {
      guard let (data, _) = try? await URLSession.shared.data(for: request),
        let answer = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
      else {
        instantNote = "Could not reach the server."
        return
      }
      instantUpdates = answer["on"] as? Bool ?? false
      instantNote = answer["message"] as? String
    }
  }

  /// Brings a session's terminal to the front, as a click on its card does.
  func focus(_ sessionId: String) {
    guard case .ready(let base) = phase else {
      pendingFocus = sessionId
      return
    }
    guard let body = try? JSONSerialization.data(withJSONObject: ["sessionId": sessionId]) else { return }
    var request = URLRequest(url: base.appendingPathComponent("api/focus"))
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "content-type")
    request.setValue("1", forHTTPHeaderField: "x-claude-sessions")
    request.httpBody = body
    URLSession.shared.dataTask(with: request).resume()
  }

  private var dockShowsBusy: Bool?

  /// The Dock icon spells "live" while any session runs or needs you, "idle" when all are
  /// idle. Finder keeps the idle icon from the bundle; only the running app's Dock tile changes.
  private func showDockIcon(busy: Bool) {
    guard dockShowsBusy != busy,
          let url = Bundle.main.url(forResource: busy ? "IconLive" : "IconIdle", withExtension: "png"),
          let image = NSImage(contentsOf: url) else { return }
    dockShowsBusy = busy
    NSApp.applicationIconImage = image
  }

  private func makePage() -> WKWebView {
    let page = WKWebView(frame: .zero)
    page.underPageBackgroundColor = .boardScreen
    page.navigationDelegate = navigator
    page.configuration.userContentController.add(bridge, name: "sessionsApp")
    installScript(page)
    return page
  }

  /// Tells the page it runs in the app (window.sessionsApp), and whether notifications are on,
  /// before any of its own code runs. Installed again when that changes, for the next load.
  private func installScript(_ page: WKWebView) {
    let controller = page.configuration.userContentController
    controller.removeAllUserScripts()
    let source = "window.sessionsApp = { notifications: \(Notifier.shared.enabled) };"
    controller.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
  }
}

/// The part of a snapshot the app reads. Everything else is the page's business.
struct Snapshot: Decodable {
  struct Session: Decodable {
    let sessionId: String
    let name: String?
    let attention: String?
    let waitingFor: String?
    let cwd: String?
    let branch: String?
    let lastText: String?
  }
  let sessions: [Session]
  let error: String?
}

/// True for the app's own server, http://127.0.0.1:4319: the only origin the pages may show.
private func isAppServer(scheme: String?, host: String?, port: Int?) -> Bool {
  scheme == "http" && host == "127.0.0.1" && port == ServerController.port
}

/// Messages from the page: "notify" (the NOTIFY ME button) and "copy:<session id>" (a session's
/// id button). Nothing else is understood, only from the app server's own top-level page, and
/// only a session id is ever copied.
final class PageBridge: NSObject, WKScriptMessageHandler {
  private weak var model: BoardModel?
  init(model: BoardModel) { self.model = model }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    let origin = message.frameInfo.securityOrigin
    guard message.frameInfo.isMainFrame,
          isAppServer(scheme: origin.protocol, host: origin.host, port: origin.port),
          let body = message.body as? String else { return }
    if body == "notify" {
      Task { @MainActor in await self.model?.enableNotifications() }
    } else if body.hasPrefix("copy:") {
      let id = String(body.dropFirst(5))
      guard !id.isEmpty, id.count <= 64, id.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" }) else { return }
      NSPasteboard.general.clearContents()
      NSPasteboard.general.setString(id, forType: .string)
    }
  }
}

/// Keeps both pages on the app's server. A link elsewhere opens in the default browser
/// instead; any other navigation away is dropped.
@MainActor
final class PageNavigator: NSObject, WKNavigationDelegate {
  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
               decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
    guard let url = action.request.url else { return decisionHandler(.cancel) }
    let port = url.port ?? (url.scheme == "http" ? 80 : nil)
    if isAppServer(scheme: url.scheme, host: url.host, port: port) { return decisionHandler(.allow) }
    if action.navigationType == .linkActivated, url.scheme == "http" || url.scheme == "https" {
      NSWorkspace.shared.open(url)
    }
    decisionHandler(.cancel)
  }
}

extension NSColor {
  /// --screen in styles/base.css, so nothing flashes white before the page draws.
  static let boardScreen = NSColor(red: 5 / 255, green: 14 / 255, blue: 48 / 255, alpha: 1)
}

struct PageView: NSViewRepresentable {
  let page: WKWebView
  func makeNSView(context: Context) -> WKWebView { page }
  func updateNSView(_ view: WKWebView, context: Context) {}
}
