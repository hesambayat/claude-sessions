// The menu bar marks, drawn as dots like the board's own glyphs (◆ ▶ ○ in the page's dot
// fonts, public/fonts.js). Template images, so macOS tints them for a light or dark menu bar.

import AppKit

enum Glyph {
  case needsYou, running, idle

  /// Rows of the glyph on a 7 x 7 grid, "#" lit.
  private var rows: [String] {
    switch self {
    case .needsYou:
      return ["...#...", "..###..", ".#####.", "#######", ".#####.", "..###..", "...#..."]
    case .running:
      return ["#......", "###....", "#####..", "#######", "#####..", "###....", "#......"]
    case .idle:
      return ["..###..", ".#...#.", "#.....#", "#.....#", "#.....#", ".#...#.", "..###.."]
    }
  }

  var image: NSImage {
    let cell: CGFloat = 2.2 // 7 cells: about 15 pt, the height of a menu bar symbol
    let side = cell * 7
    let image = NSImage(size: NSSize(width: side, height: side), flipped: true) { _ in
      NSColor.black.setFill()
      for (row, line) in rows.enumerated() {
        for (column, mark) in line.enumerated() where mark == "#" {
          let inset = cell * 0.12
          NSBezierPath(ovalIn: NSRect(x: CGFloat(column) * cell + inset, y: CGFloat(row) * cell + inset,
                                      width: cell - inset * 2, height: cell - inset * 2)).fill()
        }
      }
      return true
    }
    image.isTemplate = true
    return image
  }
}
