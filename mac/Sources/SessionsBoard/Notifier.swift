// Native notifications: the page cannot keep web notification permission inside the app, so
// the app sends them itself, from the same live feed the menu bar uses. Switched on once
// (the page's NOTIFY ME button, or macOS asking) and remembered.
//
// When (the page's own notifications follow the same rules, public/view/notify.js createAnnouncer):
// - A session that starts to need you, and still does NEEDS_YOU_SETTLE later (a prompt that
//   clears itself at once is not worth a notification).
// - A running session that finishes after running at least LONG_RUN. Quick replies stay quiet.
// - Never for what was already so when the app started, never for a muted session, and not
//   while the board window is in front: you are looking at it.
//
// What: the session's name, why it waits (or how long it ran), the end of Claude's latest reply,
// and where it is with the id's first 7 characters. Buttons: Open (its terminal, as a card
// click), Copy ID, and Mute (no more from that session until it ends). Notifications from one
// folder stack together.

import AppKit
import Foundation
import UserNotifications

@MainActor
final class Notifier: NSObject, UNUserNotificationCenterDelegate {
  static let shared = Notifier()
  private let key = "notifications"
  private let category = "session"
  private static let needsYouSettle: UInt64 = 5_000_000_000 // 5 seconds
  private static let longRun: TimeInterval = 120

  private var previous: [String: String]? // sessionId -> attention, from the last snapshot
  private var latest: [String: Snapshot.Session] = [:]
  private var runningSince: [String: Date] = [:]
  private var waiting: [String: Task<Void, Never>] = [:] // needs-you notifications not yet sent
  private var muted: Set<String> = []

  /// Called with a session id when a notification or its Open button is clicked.
  var onOpen: ((String) -> Void)?
  /// True while the board window is in front; nothing is sent then.
  var boardInFront: () -> Bool = { false }

  var enabled: Bool { UserDefaults.standard.bool(forKey: key) }

  func setUp() {
    let center = UNUserNotificationCenter.current()
    center.delegate = self
    center.setNotificationCategories([
      UNNotificationCategory(identifier: category, actions: [
        UNNotificationAction(identifier: "open", title: "Open", options: [.foreground]),
        UNNotificationAction(identifier: "copy", title: "Copy ID", options: []),
        UNNotificationAction(identifier: "mute", title: "Mute This Session", options: [.destructive]),
      ], intentIdentifiers: []),
    ])
  }

  /// Asks macOS once; the answer is kept, and macOS keeps its own copy in System Settings.
  func enable() async -> Bool {
    let center = UNUserNotificationCenter.current()
    let granted: Bool
    do {
      granted = try await center.requestAuthorization(options: [.alert, .sound])
    } catch {
      NSLog("Sessions: notifications not authorized: %@", String(describing: error))
      granted = false
    }
    UserDefaults.standard.set(granted, forKey: key)
    return granted
  }

  func follow(_ sessions: [Snapshot.Session]) {
    var current: [String: String] = [:]
    for session in sessions { current[session.sessionId] = session.attention ?? "idle" }
    latest = Dictionary(sessions.map { ($0.sessionId, $0) }, uniquingKeysWith: { first, _ in first })
    // A session that ended: forget its mute and its timers.
    for id in Set(runningSince.keys).union(muted).union(waiting.keys) where current[id] == nil {
      runningSince[id] = nil
      muted.remove(id)
      waiting.removeValue(forKey: id)?.cancel()
    }
    let first = previous == nil
    defer { previous = current }
    for session in sessions {
      let id = session.sessionId
      let before = previous?[id]
      let now = session.attention ?? "idle"
      // A run already under way when the app started has no known start: it never counts as long.
      // A run is timed from idle: answering a prompt in the middle does not start it again.
      if now == "running" && before != "running" && before != "needs_you" && !first && runningSince[id] == nil {
        runningSince[id] = Date()
      }
      if now != "needs_you" { waiting.removeValue(forKey: id)?.cancel() }
      // A run ends on idle whether or not anything is sent, so the next run is timed afresh.
      var finishedRun: TimeInterval?
      if now == "idle", let before, before != "idle", let started = runningSince.removeValue(forKey: id) {
        finishedRun = Date().timeIntervalSince(started)
      }
      guard !first, enabled, !muted.contains(id) else { continue }

      if now == "needs_you" && before != "needs_you" {
        waiting[id]?.cancel()
        waiting[id] = Task { [weak self] in
          try? await Task.sleep(nanoseconds: Self.needsYouSettle)
          guard let self, !Task.isCancelled, let still = self.latest[id], still.attention == "needs_you",
                !self.muted.contains(id) else { return }
          self.waiting[id] = nil
          self.send(still, title: "\(still.name ?? "A session") needs you", subtitle: still.waitingFor ?? "")
        }
      } else if let ran = finishedRun, ran >= Self.longRun {
        send(session, title: "\(session.name ?? "A session") finished", subtitle: "after \(Self.duration(ran))")
      }
    }
  }

  /// A sample notification, built from the most recently active session (or a made-up one when
  /// there is none), to see what they look like. Sent from the menu bar dropdown, or by
  /// `DistributedNotificationCenter` name "io.github.claude-sessions.board.test" (only processes
  /// of this user on this Mac can post that).
  func sendTest() async {
    if !enabled { guard await enable() else { return } }
    let session = latest.values.first(where: { $0.lastText != nil }) ?? latest.values.first ?? Self.sample
    send(session, title: "\(session.name ?? "A session") needs you", subtitle: "Test notification", force: true)
  }

  /// The made-up session of a test with no sessions. Its Open does nothing.
  private static let sample = Snapshot.Session(
    sessionId: "00000000-test", name: "example", attention: "needs_you", waitingFor: "permission prompt",
    cwd: "~/Projects/example", branch: nil, lastText: "Should I run the migration on staging?")

  private func send(_ session: Snapshot.Session, title: String, subtitle: String, force: Bool = false) {
    guard force || !boardInFront() else { return }
    let content = UNMutableNotificationContent()
    content.title = title
    content.subtitle = subtitle
    content.body = [session.lastText ?? "", Self.whereText(session)].filter { !$0.isEmpty }.joined(separator: "\n")
    content.sound = .default
    content.categoryIdentifier = category
    content.threadIdentifier = session.cwd ?? "" // one stack per folder
    content.userInfo = ["sessionId": session.sessionId]
    // One notification per session: a newer one replaces the older.
    UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: session.sessionId, content: content, trigger: nil))
  }

  /// "~/Projects/backend · ⎇ main · id 4a1561a" (the id's first 7 characters), as the page writes
  /// it (public/view/notify.js notifyBody).
  static func whereText(_ session: Snapshot.Session) -> String {
    let home = FileManager.default.homeDirectoryForCurrentUser.path
    var folder = session.cwd ?? ""
    if folder == home || folder.hasPrefix(home + "/") { folder = "~" + folder.dropFirst(home.count) }
    let branch = (session.branch ?? "").isEmpty ? nil : "⎇ \(session.branch!)"
    return [folder.isEmpty ? nil : folder, branch, "id \(session.sessionId.prefix(7))"].compactMap { $0 }.joined(separator: " · ")
  }

  /// "4m", "1h 12m".
  static func duration(_ seconds: TimeInterval) -> String {
    let minutes = Int(seconds / 60)
    return minutes < 60 ? "\(max(1, minutes))m" : "\(minutes / 60)h \(minutes % 60)m"
  }

  // Shown even while the app is in front (unless the board window is): the board may be on
  // another screen.
  nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification)
    async -> UNNotificationPresentationOptions { [.banner, .list, .sound] }

  nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
    guard let sessionId = response.notification.request.content.userInfo["sessionId"] as? String else { return }
    let action = response.actionIdentifier
    await MainActor.run {
      switch action {
      case "copy":
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(sessionId, forType: .string)
      case "mute":
        self.muted.insert(sessionId)
        self.waiting.removeValue(forKey: sessionId)?.cancel()
      case UNNotificationDismissActionIdentifier:
        break
      default: // a click on the notification, or Open
        if sessionId != Self.sample.sessionId { self.onOpen?(sessionId) }
      }
    }
  }
}
