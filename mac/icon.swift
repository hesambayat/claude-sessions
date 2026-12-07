// Draws the app icon as one 1024 px PNG: the board's dot screen in a rounded square with one
// word lit across it in the board's 5x7 font, and nothing else: "idle" (grey) or "live"
// (green). build.sh makes the idle one the app's icon and keeps both for the Dock, where the
// app switches between them.
//   swift mac/icon.swift live|idle <out.png>

import AppKit

let arguments = Array(CommandLine.arguments.dropFirst())
let live = (arguments.first ?? "live") == "live"
let out = arguments.dropFirst().first ?? "icon.png"
let size = 1024.0

// Glyphs from public/matrix/glyphs.js (the 5x7 font the board writes names in), so the icon
// spells the word the way the board does.
let glyphs: [Character: [String]] = [
  "i": ["..#..", ".....", ".##..", "..#..", "..#..", "..#..", ".###."],
  "d": ["....#", "....#", ".##.#", "#..##", "#...#", "#...#", ".####"],
  "l": ["..#..", "..#..", "..#..", "..#..", "..#..", "..#.#", "...#."],
  "e": [".....", ".....", ".###.", "#...#", "#####", "#....", ".###."],
  "v": [".....", ".....", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
]
let word = live ? "live" : "idle"

func color(_ hex: UInt32, _ alpha: CGFloat = 1) -> CGColor {
  CGColor(srgbRed: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255,
          blue: CGFloat(hex & 255) / 255, alpha: alpha)
}

let space = CGColorSpace(name: CGColorSpace.sRGB)!
let context = CGContext(data: nil, width: Int(size), height: Int(size), bitsPerComponent: 8, bytesPerRow: 0,
                        space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!

// The macOS icon grid: an 824 px rounded square centred on the canvas, with a soft shadow.
let body = CGRect(x: 100, y: 100, width: 824, height: 824)
let corner = 185.0
let shape = CGPath(roundedRect: body, cornerWidth: corner, cornerHeight: corner, transform: nil)
context.saveGState()
context.setShadow(offset: CGSize(width: 0, height: -12), blur: 28, color: color(0x000000, 0.35))
context.addPath(shape)
context.setFillColor(color(0x050e30))
context.fillPath()
context.restoreGState()

context.saveGState()
context.addPath(shape)
context.clip()
// A little light from above, like a lit panel behind glass.
let shade = CGGradient(colorsSpace: space, colors: [color(0x0b1d5c), color(0x040b26)] as CFArray, locations: [0, 1])!
context.drawLinearGradient(shade, start: CGPoint(x: 0, y: body.maxY), end: CGPoint(x: 0, y: body.minY), options: [])

// The dot grid: 29 x 29 cells inside a plain margin (a bezel with no dots, so the screen
// does not run into the edge); the word sits in the middle with a wide margin round it.
let bezel = 64.0
let screen = body.insetBy(dx: bezel, dy: bezel)
let screenCorner = corner - bezel
let cells = 29
let pitch = screen.width / CGFloat(cells)
let radius = pitch * 0.44
// Dots are whole or absent, as on the board: one the rounded corner would cut is not drawn.
let inside = CGPath(roundedRect: screen.insetBy(dx: radius, dy: radius), cornerWidth: screenCorner - radius,
                    cornerHeight: screenCorner - radius, transform: nil)

var lit: [String: (fill: CGColor, glow: CGColor?)] = [:]
func light(_ column: Int, _ row: Int, _ fill: CGColor, glow: CGColor? = nil) { lit["\(column),\(row)"] = (fill, glow) }

// The word, centred: rows 11 to 17, one dark column between letters.
let ink = live ? color(0xb8ffd2) : color(0xffffff)
let inkGlow = live ? color(0x4fd67c, 0.9) : color(0xffffff, 0.6)
// Each letter trimmed to the columns it lights, so "i" and "l" take three dots, not five.
func trimmed(_ rows: [String]) -> [[Character]] {
  let grid = rows.map(Array.init)
  let used = (0..<grid[0].count).filter { column in grid.contains { $0[column] == "#" } }
  return grid.map { Array($0[used.first!...used.last!]) }
}
let letters = word.map { trimmed(glyphs[$0]!) }
let width = letters.reduce(-1) { $0 + $1[0].count + 1 }
var column = (cells - width) / 2
for letter in letters {
  for (row, line) in letter.enumerated() {
    for (offset, mark) in line.enumerated() where mark == "#" { light(column + offset, 11 + row, ink, glow: inkGlow) }
  }
  column += letter[0].count + 1
}

for row in 0..<cells {
  for column in 0..<cells {
    let center = CGPoint(x: screen.minX + (CGFloat(column) + 0.5) * pitch, y: screen.maxY - (CGFloat(row) + 0.5) * pitch)
    guard inside.contains(center) else { continue }
    // Unlit dots a step brighter than the board's own, so the screen still reads at icon size.
    let (fill, glow) = lit["\(column),\(row)"] ?? (color(0x24397f), nil)
    context.saveGState()
    if let glow { context.setShadow(offset: .zero, blur: pitch * 0.8, color: glow) }
    context.setFillColor(fill)
    context.fillEllipse(in: CGRect(x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2))
    context.restoreGState()
  }
}
context.restoreGState()

let rep = NSBitmapImageRep(cgImage: context.makeImage()!)
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
print("Wrote \(out)")
