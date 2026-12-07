// Starts and stops the dashboard's Node server.
//
// Invariants:
// - The app runs its own server, from its own copy of the code, on its own port (4319), so a
//   server started with `npm start` (port 4317) never stands in for it with older code. Nor
//   does anything else on 4319: the app only uses an answer while its own process runs.
// - That server lives exactly as long as the app: stopped on quit, and gone by itself when the
//   app is force-quit (it exits when the app's end of its stdin closes).
// - At most one server process is started by the app at a time; stop() returns only once it
//   has exited, so the next one finds the port free.
// - An exit that stop() did not ask for is reported once, through onUnexpectedExit.

import Foundation

enum ServerError: LocalizedError {
  case noNode
  case portTaken
  case exited(log: URL)
  case stopped(log: URL)
  case timeout(log: URL)

  var errorDescription: String? {
    switch self {
    case .noNode:
      return "Node was not found. Install Node 20 or newer, so that `node` works in your login shell."
    case .portTaken:
      return "Port \(ServerController.port) is taken by another program, so the dashboard server cannot start. Quit it and try again."
    case .exited(let log):
      return "The dashboard server stopped right after starting. Its log is at \(log.path)."
    case .stopped(let log):
      return "The dashboard server stopped. Its log is at \(log.path)."
    case .timeout(let log):
      return "The dashboard server did not answer in time. Its log is at \(log.path)."
    }
  }
}

@MainActor
final class ServerController {
  nonisolated static let port = 4319 // npm start uses 4317; the two never meet
  nonisolated let base = URL(string: "http://127.0.0.1:\(ServerController.port)/")!
  private var process: Process?
  private var lifeline: Pipe? // the server's stdin; it exits when this closes
  private var log: FileHandle? // the server's stdout and stderr, open while it runs

  /// Called when the app's server exits without stop() asking it to.
  var onUnexpectedExit: (() -> Void)?

  /// The server files copied into the app by build.sh.
  private var serverDirectory: URL {
    Bundle.main.resourceURL!.appendingPathComponent("server", isDirectory: true)
  }

  nonisolated let logFile: URL = {
    let folder = FileManager.default.homeDirectoryForCurrentUser
      .appendingPathComponent("Library/Logs/Sessions", isDirectory: true)
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    return folder.appendingPathComponent("server.log")
  }()

  /// Starts the app's server and returns the page's address once it answers.
  func ensureRunning() async throws -> URL {
    if process?.isRunning != true {
      // Something already answering on our port is not ours: never adopt it.
      if await answers() { throw ServerError.portTaken }
      try await launch()
    }
    for _ in 0..<75 { // up to 15 seconds: the first poll starts the claude CLI
      guard let process, process.isRunning else {
        // Ours died; if the port still answers, someone else holds it.
        throw await answers() ? ServerError.portTaken : ServerError.exited(log: logFile)
      }
      if await answers(), self.process === process, process.isRunning { return base }
      try await Task.sleep(nanoseconds: 200_000_000)
    }
    throw ServerError.timeout(log: logFile)
  }

  /// Stops the app's server and waits for it to exit: up to 3 seconds after SIGTERM, then SIGKILL.
  func stop() async {
    guard let process = release() else { return }
    process.terminate()
    if await !exits(process, within: 3) {
      kill(process.processIdentifier, SIGKILL)
      _ = await exits(process, within: 1)
    }
  }

  /// At quit there is no time to wait: ask it to stop. Closing its stdin stops it as well.
  func stopAtQuit() {
    release()?.terminate()
  }

  /// Lets go of the server process, its stdin and its log, and returns it. Its exit from then
  /// on is expected.
  @discardableResult
  private func release() -> Process? {
    let released = process
    process = nil
    try? lifeline?.fileHandleForWriting.close()
    lifeline = nil
    try? log?.close()
    log = nil
    return released
  }

  private func exits(_ process: Process, within seconds: Double) async -> Bool {
    let deadline = Date().addingTimeInterval(seconds)
    while process.isRunning && Date() < deadline {
      try? await Task.sleep(nanoseconds: 50_000_000)
    }
    return !process.isRunning
  }

  /// The terminationHandler, on the main actor. Only the current process counts: one released
  /// by stop() is expected to exit.
  private func exited(_ pid: Int32) {
    guard let process, process.processIdentifier == pid else { return }
    release()
    onUnexpectedExit?()
  }

  private func answers() async -> Bool {
    var request = URLRequest(url: base.appendingPathComponent("index.html"))
    request.timeoutInterval = 1
    guard let (_, response) = try? await URLSession.shared.data(for: request) else { return false }
    return (response as? HTTPURLResponse)?.statusCode == 200
  }

  /// Appends to the log, with a dated line at each launch, so an earlier crash stays readable.
  private func openLog() throws -> FileHandle {
    if !FileManager.default.fileExists(atPath: logFile.path) {
      FileManager.default.createFile(atPath: logFile.path, contents: nil)
    }
    let log = try FileHandle(forWritingTo: logFile)
    try log.seekToEnd()
    try log.write(contentsOf: Data("\n--- \(Date().formatted(.iso8601)) Sessions starts the server ---\n".utf8))
    return log
  }

  private func launch() async throws {
    // The login shell's PATH is still needed for claude, tmux and git. Node is the app's own
    // (build.sh puts it beside the app's binary); the shell's only for a build without one.
    let environment = await LoginEnvironment.read()
    guard let node = Bundle.main.path(forAuxiliaryExecutable: "node") ?? environment.node else { throw ServerError.noNode }
    let log = try openLog()

    let process = Process()
    process.executableURL = URL(fileURLWithPath: node)
    process.arguments = ["server.js"]
    process.currentDirectoryURL = serverDirectory
    var variables = ProcessInfo.processInfo.environment
    // An app opened from Finder gets a bare PATH; the server needs claude, tmux and git.
    if let path = environment.path { variables["PATH"] = path }
    variables["CS_PORT"] = String(Self.port)
    variables["CS_EXIT_WITH_PARENT"] = "1"
    process.environment = variables
    let lifeline = Pipe()
    process.standardInput = lifeline
    process.standardOutput = log
    process.standardError = log
    process.terminationHandler = { [weak self] ended in
      let pid = ended.processIdentifier
      Task { @MainActor in self?.exited(pid) }
    }
    do {
      try process.run()
    } catch {
      try? log.close()
      throw error
    }
    // Set before the main actor runs anything else, so the terminationHandler finds it.
    self.process = process
    self.lifeline = lifeline
    self.log = log
  }
}

/// PATH and node as the user's login shell sees them: the same tools a terminal finds.
///
/// Node is looked for in this order: what the login shell's `command -v node` prints, then
/// the usual install places (see fallbacks).
enum LoginEnvironment {
  struct Found {
    var path: String?
    var node: String?
  }

  static func read() async -> Found {
    guard let entry = getpwuid(getuid()), let shellPointer = entry.pointee.pw_shell else { return fallback() }
    let shell = String(cString: shellPointer)
    // Login and interactive, so .zshrc and .bashrc run too: nvm and fnm set PATH there. Works
    // the same in zsh, bash and fish. A shell that hangs must not hold the app: 10 seconds.
    let output = await ShellOutput.read(shell, ["-l", "-i", "-c", "printenv PATH; command -v node"], timeout: 10)
    let lines = output.split(separator: "\n").map(String.init).filter { $0.hasPrefix("/") }
    var found = Found(path: lines.first(where: { $0.contains(":") }), node: lines.last(where: { $0.hasSuffix("/node") }))
    if found.node == nil { found.node = fallback().node }
    return found
  }

  /// Common install places, for a shell that could not be asked or did not find node: Volta,
  /// the newest nvm version, fnm's default, mise's shims, then Homebrew on Apple silicon and Intel.
  private static func fallback() -> Found {
    let home = FileManager.default.homeDirectoryForCurrentUser.path
    let candidates = [
      "\(home)/.volta/bin/node",
      newestNvmNode(home),
      "\(home)/.local/share/fnm/aliases/default/bin/node",
      "\(home)/.local/share/mise/shims/node",
      "/opt/homebrew/bin/node",
      "/usr/local/bin/node",
    ].compactMap { $0 }
    return Found(path: nil, node: candidates.first { FileManager.default.isExecutableFile(atPath: $0) })
  }

  /// ~/.nvm/versions/node/<newest>/bin/node, comparing versions by number (v9 < v20).
  private static func newestNvmNode(_ home: String) -> String? {
    let folder = "\(home)/.nvm/versions/node"
    let versions = (try? FileManager.default.contentsOfDirectory(atPath: folder)) ?? []
    let number = { (name: String) in name.drop(while: { $0 == "v" }).split(separator: ".").map { Int($0) ?? 0 } }
    guard let newest = versions.max(by: { number($0).lexicographicallyPrecedes(number($1)) }) else { return nil }
    return "\(folder)/\(newest)/bin/node"
  }
}

/// Runs a short command and returns what it printed, without blocking a thread. It does not
/// wait for the end of the output once the command has exited: a background process started by
/// an rc file can keep stdout open forever. All state is touched only on `queue`.
private final class ShellOutput: @unchecked Sendable {
  private let queue = DispatchQueue(label: "SessionsBoard.ShellOutput")
  private let process = Process()
  private let pipe = Pipe()
  private var source: DispatchSourceRead?
  private var data = Data()
  private var continuation: CheckedContinuation<String, Never>?

  static func read(_ executable: String, _ arguments: [String], timeout: Double) async -> String {
    await ShellOutput().run(executable, arguments, timeout: timeout)
  }

  private func run(_ executable: String, _ arguments: [String], timeout: Double) async -> String {
    process.executableURL = URL(fileURLWithPath: executable)
    process.arguments = arguments
    process.standardInput = FileHandle.nullDevice // an interactive shell must not wait for input
    process.standardOutput = pipe
    process.standardError = FileHandle.nullDevice
    return await withCheckedContinuation { continuation in
      queue.async { self.start(continuation, timeout: timeout) }
    }
  }

  private func start(_ continuation: CheckedContinuation<String, Never>, timeout: Double) {
    self.continuation = continuation
    let descriptor = pipe.fileHandleForReading.fileDescriptor
    _ = fcntl(descriptor, F_SETFL, fcntl(descriptor, F_GETFL) | O_NONBLOCK)
    let source = DispatchSource.makeReadSource(fileDescriptor: descriptor, queue: queue)
    source.setEventHandler { [self] in if drain() { finish() } }
    source.setCancelHandler { [pipe] in try? pipe.fileHandleForReading.close() }
    self.source = source
    source.resume()
    process.terminationHandler = { [self] _ in queue.async { self.finish() } }
    do {
      try process.run()
    } catch {
      finish()
      return
    }
    queue.asyncAfter(deadline: .now() + timeout) { [self] in finish() }
  }

  /// Reads what is there now; true at the end of the output.
  private func drain() -> Bool {
    var buffer = [UInt8](repeating: 0, count: 4096)
    while true {
      let count = Foundation.read(pipe.fileHandleForReading.fileDescriptor, &buffer, buffer.count)
      if count > 0 { data.append(contentsOf: buffer[0..<count]) } else { return count == 0 }
    }
  }

  /// Once: at the end of the output, when the command exits, or at the timeout.
  private func finish() {
    guard let continuation else { return }
    self.continuation = nil
    _ = drain()
    source?.cancel()
    source = nil
    process.terminationHandler = nil
    if process.isRunning { process.terminate() }
    continuation.resume(returning: String(decoding: data, as: UTF8.self))
  }
}
