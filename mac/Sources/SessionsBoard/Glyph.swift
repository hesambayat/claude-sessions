// The menu bar mascot: the creature that leads each card's state line on the board, in the
// same drawings (public/matrix/mascot.js GLYPHS_MASCOT; test/public/mascot.test.js checks
// they match), drawn as solid pixels. Two frames per state, shown in turn like the cards'.
// Template images, so macOS tints them for a light or dark menu bar.

import AppKit

enum Glyph {
  case needsYou, running, idle

  /// Each frame: its rows on a 7-row grid, "#" lit.
  private var frames: [[String]] {
    switch self {
    case .idle: // asleep, a z drifting up
      return [
        ["............", ".........###", ".#######..#.", ".#..#..#.###", ".#######....", "#########...", ".#.#.#.#...."],
        [".........###", "..........#.", ".#######.###", ".#..#..#....", ".#######....", "#########...", ".#.#.#.#...."],
      ]
    case .running: // at work, arms bobbing and legs stepping
      return [
        [".#######..#.", ".#.###.#.###", ".#.###.#..#.", "#########...", ".#######....", ".#.#.#.#....", ".#...#......"],
        [".#######.#.#", ".#.###.#..#.", ".#.###.#.#.#", ".#######....", "#########...", ".#.#.#.#....", "...#...#...."],
      ]
    case .needsYou: // waving one arm
      return [
        [".#######..", ".#.###.#.#", ".#.###.##.", "########..", ".#######..", ".#.#.#.#..", ".#.#.#.#.."],
        [".#######..", ".#.###.#..", ".#.###.#..", "##########", ".#######..", ".#.#.#.#..", ".#.#.#.#.."],
      ]
    }
  }

  /// Frame 0 or 1, drawn once and kept.
  @MainActor func image(frame: Int) -> NSImage {
    let key = "\(self)-\(frame % 2)"
    if let cached = Glyph.cache[key] { return cached }
    let image = Glyph.draw(frames[frame % 2])
    Glyph.cache[key] = image
    return image
  }

  @MainActor private static var cache: [String: NSImage] = [:]
  private static let widest = 12 // columns of the widest frame

  private static func draw(_ rows: [String]) -> NSImage {
    // Solid square pixels, not the board's round dots: at menu bar size dots read as too faint.
    // 2.5 pt is 5 whole pixels on a Retina screen, so the edges stay sharp; 7 rows make about
    // 17.5 pt, the height of a menu bar symbol.
    let cell: CGFloat = 2.5
    // One width for every state, so the menu bar item does not change width when the state
    // does (the waving frames are drawn narrower; they keep blank room on the right).
    let size = NSSize(width: cell * CGFloat(widest), height: cell * 7)
    let image = NSImage(size: size, flipped: true) { _ in
      NSColor.black.setFill()
      for (row, line) in rows.enumerated() {
        for (column, mark) in line.enumerated() where mark == "#" {
          NSRect(x: CGFloat(column) * cell, y: CGFloat(row) * cell, width: cell, height: cell).fill()
        }
      }
      return true
    }
    image.isTemplate = true
    return image
  }
}
