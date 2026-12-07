// The app: one window with the full board, and a menu bar item with the count of sessions
// that need you and a small board in its dropdown. Closing the window keeps the app in the
// menu bar; quitting stops its server.

import AppKit
import Combine
import SwiftUI

@main
struct SessionsApp: App {
  @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate
  @StateObject private var model = BoardModel.shared

  var body: some Scene {
    Window("Sessions", id: "board") {
      BoardWindow(model: model)
    }
    .defaultSize(width: 1280, height: 820)

    MenuBarExtra {
      MenuBoard(model: model)
    } label: {
      MenuLabel(model: model)
    }
    .menuBarExtraStyle(.window)
  }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
  /// The notification delegate is set before launch finishes, so a click on a notification
  /// that launched the app is not lost (BoardModel.focus keeps it until the server is up).
  func applicationWillFinishLaunching(_ notification: Notification) {
    MainActor.assumeIsolated {
      Notifier.shared.setUp()
      Notifier.shared.onOpen = { BoardModel.shared.focus($0) }
      Notifier.shared.boardInFront = { NSApp.isActive && BoardModel.shared.boardPage.window?.isKeyWindow == true }
      DistributedNotificationCenter.default().addObserver(
        forName: Notification.Name("io.github.claude-sessions.board.test"), object: nil, queue: .main
      ) { _ in Task { @MainActor in await Notifier.shared.sendTest() } }
    }
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    Task { @MainActor in await BoardModel.shared.start() }
  }

  func applicationWillTerminate(_ notification: Notification) {
    MainActor.assumeIsolated { BoardModel.shared.server.stopAtQuit() }
  }

  // The menu bar item stays; the board window opens again from there or the Dock.
  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
}

struct BoardWindow: View {
  @ObservedObject var model: BoardModel

  var body: some View {
    ZStack {
      if !model.phase.isReady { DotScreen().ignoresSafeArea() }
      switch model.phase {
      case .ready:
        PageView(page: model.boardPage)
      case .starting:
        Starting()
      case .failed(let message):
        Failure(message: message, model: model)
      }
    }
    .frame(minWidth: 420, minHeight: 360)
  }
}

struct MenuBoard: View {
  @ObservedObject var model: BoardModel
  @Environment(\.openWindow) private var openWindow

  var body: some View {
    VStack(spacing: 0) {
      ZStack {
        if !model.phase.isReady { DotScreen() }
        switch model.phase {
        case .ready: PageView(page: model.menuPage)
        case .starting: Starting()
        case .failed(let message): Failure(message: message, model: model)
        }
      }
      .frame(width: 380, height: 520)

      Divider()
      HStack {
        Button("Open Board") {
          openWindow(id: "board")
          NSApp.activate(ignoringOtherApps: true)
        }
        Button("Test Notification") { Task { await Notifier.shared.sendTest() } }
        Spacer()
        Button("Quit") { NSApp.terminate(nil) }
      }
      .padding([.horizontal, .top], 10)
      HStack {
        Toggle("Open at Login", isOn: Binding(get: { model.openAtLogin }, set: { model.setOpenAtLogin($0) }))
        // Adds or removes a Claude Code hook in ~/.claude/settings.json (README, Instant updates).
        Toggle("Instant Updates", isOn: Binding(get: { model.instantUpdates }, set: { model.setInstantUpdates($0) }))
          .help("Adds a Claude Code hook to ~/.claude/settings.json, so a session that needs you shows at once. Sessions started from then on include it.")
        Spacer()
      }
      .toggleStyle(.checkbox)
      .padding(10)
      if let error = model.loginError {
        Text(error).font(.caption).foregroundStyle(.red).padding([.horizontal, .bottom], 10)
      }
      if let note = model.instantNote {
        Text(note).font(.caption).foregroundStyle(.secondary).padding([.horizontal, .bottom], 10)
      }
    }
    .onAppear {
      model.refreshOpenAtLogin()
      Task { await model.refreshInstantUpdates() }
    }
  }
}

/// The menu bar shows the mascot of the most urgent state, waving with a count when sessions need
/// you. It steps between its two frames as the cards' mascots do, and holds still on the first
/// with Reduce Motion on. A plain state change drives it: that is what redraws a menu bar label.
struct MenuLabel: View {
  @ObservedObject var model: BoardModel
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var frame = 0

  /// The cards' frame time (public/ui/mascots.js MASCOT_FRAME_MS).
  private let tick = Timer.publish(every: 0.7, on: .main, in: .common).autoconnect()

  var body: some View {
    Group {
      if case .failed = model.phase {
        Image(systemName: "exclamationmark.triangle")
      } else if model.needsYou > 0 {
        HStack(spacing: 3) {
          Image(nsImage: Glyph.needsYou.image(frame: frame))
          Text("\(model.needsYou)")
        }
      } else {
        Image(nsImage: (model.running > 0 ? Glyph.running : Glyph.idle).image(frame: frame))
      }
    }
    .onReceive(tick) { _ in
      // With Reduce Motion the frame stays 0, and an unchanged state redraws nothing.
      frame = reduceMotion ? 0 : 1 - frame
    }
  }
}

/// The board's empty screen until the server is up: the same unlit dots on the same blue
/// (styles/base.css: --screen, --unlit, 3 px pitch, dots 0.72 of it), so the page lands without a
/// change of colour. Shown only while there is no page, and drawn as one tile repeated.
struct DotScreen: View {
  /// One 3 pt cell with its dot, drawn at whatever resolution the screen asks for.
  @MainActor private static let tile = NSImage(size: NSSize(width: 3, height: 3), flipped: false) { rect in
    NSColor.boardScreen.setFill()
    rect.fill()
    NSColor(red: 0x14 / 255, green: 0x24 / 255, blue: 0x5e / 255, alpha: 1).setFill()
    NSBezierPath(ovalIn: rect.insetBy(dx: rect.width * 0.14, dy: rect.height * 0.14)).fill()
    return true
  }

  var body: some View {
    Rectangle().fill(ImagePaint(image: Image(nsImage: Self.tile)))
  }
}

/// Quiet while the server starts: one line of dim monospaced text, no spinner.
struct Starting: View {
  var body: some View {
    Text("starting…")
      .font(.system(size: 12, weight: .regular, design: .monospaced))
      .foregroundStyle(Color(red: 0xa8 / 255, green: 0xb4 / 255, blue: 0xd8 / 255).opacity(0.6))
  }
}

struct Failure: View {
  let message: String
  @ObservedObject var model: BoardModel

  var body: some View {
    VStack(spacing: 12) {
      Text(message).foregroundStyle(.white).multilineTextAlignment(.center)
      Button("Try Again") { Task { await model.restart() } }
    }
    .padding(24)
  }
}
