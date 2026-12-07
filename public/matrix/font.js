// Dot-matrix fonts and the pure layout step: text in, the dots to light out.
//
// Invariant: every dot the page shows sits on one shared grid. An element's box starts on a
// multiple of the pitch (the page guarantees that), so dot (col, row) is always centred at
// ((col + 0.5) * pitch, (row + 0.5) * pitch) from the element's own top-left corner, and
// every size set here is a whole multiple of the pitch.
//
// No DOM here: it runs in Node and is unit-tested there. The custom elements that draw it
// are in elements.js.

import { GLYPHS_5X7, GLYPHS_SMALL, TOFU_5X7, TOFU_SMALL } from './glyphs.js';
import { GLYPHS_MASCOT } from './mascot.js';

const ELLIPSIS = '…';

// Rows are stored as bitmasks, leftmost dot in the highest bit: compact, and walking the
// lit dots is a couple of shifts instead of string reads.
function toMasks(rows) {
  return rows.map((row) => parseInt(row.replaceAll('#', '1').replaceAll('.', '0'), 2));
}

// `w` is the cell width of a fixed-width font, or null for a proportional one, where every
// glyph is as wide as it was drawn. Malformed drawings throw at load: a font that is wrong
// should fail the tests, not render subtly shifted text.
function compileFont({ w, h, drawings, capsOnly, tofu }) {
  const proportional = w === null;
  const glyphs = Object.create(null); // no prototype: "constructor" must not look like a glyph
  const widths = Object.create(null);
  for (const [char, drawing] of Object.entries(drawings)) {
    const rows = drawing.split(' ');
    const width = rows[0].length;
    const wellFormed =
      rows.length === h &&
      (proportional || width === w) &&
      rows.every((row) => row.length === width && /^[#.]+$/.test(row));
    if (!wellFormed) throw new Error(`glyph ${JSON.stringify(char)} is malformed`);
    glyphs[char] = toMasks(rows);
    widths[char] = width;
  }
  const tofuRows = tofu.split(' ');
  return {
    w: proportional ? Math.max(...Object.values(widths)) : w, // widest glyph
    h,
    glyphs,
    widths,
    proportional,
    capsOnly,
    tofu: { masks: toMasks(tofuRows), width: tofuRows[0].length },
  };
}

const SMALL = compileFont({ w: null, h: 5, drawings: GLYPHS_SMALL, capsOnly: true, tofu: TOFU_SMALL });

// Each font: { w, h, glyphs, widths, proportional, capsOnly, tofu }.
// glyphs[char] is one bitmask per row, where bit (widths[char] - 1) is the leftmost dot.
// `w` is the cell width of a fixed font and the widest glyph of a proportional one.
export const FONTS = {
  '5x7': compileFont({ w: 5, h: 7, drawings: GLYPHS_5X7, capsOnly: false, tofu: TOFU_5X7 }),
  small: SMALL,
  mascot: compileFont({ w: null, h: 7, drawings: GLYPHS_MASCOT, capsOnly: false, tofu: TOFU_5X7 }),
};

// An unknown font name falls back to the default rather than throwing: a typo in an
// attribute should cost a wrong-looking label, not a blank page.

export function fontOf(name) {
  return Object.hasOwn(FONTS, name) ? FONTS[name] : FONTS['5x7'];
}

export function scaleOf(value) {
  const scale = Math.floor(Number(value));
  return Number.isFinite(scale) && scale >= 1 ? scale : 1;
}

// The glyph table key for a character (after caps mapping), or null when there is none.
function keyOf(face, char) {
  if (face.glyphs[char]) return char;
  const upper = face.capsOnly ? char.toUpperCase() : char;
  return face.glyphs[upper] ? upper : null;
}

// What to draw for a character: { masks, width }. Never fails; unknown characters get the tofu.
function cellOf(face, char) {
  const key = keyOf(face, char);
  return key === null ? face.tofu : { masks: face.glyphs[key], width: face.widths[key] };
}

// Text is handled per code point, so a character outside the basic plane is one tofu, not two.
function cellsOf(face, text) {
  return Array.from(String(text ?? ''), (char) => cellOf(face, char));
}

// Width in font pixels of a row of glyphs: one blank column between glyphs, none trailing.
function spanOf(cells) {
  return cells.reduce((sum, cell) => sum + cell.width + 1, -1) + (cells.length === 0 ? 1 : 0);
}

// Whether the font has a real glyph for the character (after caps mapping), not the tofu.
export function hasGlyph(char, font = '5x7') {
  return keyOf(fontOf(font), String(char)) !== null;
}

// The glyph as `h` strings, "#" lit and "." unlit. Each string is as wide as the glyph:
// always `w` in a fixed-width font, the glyph's own width in a proportional one.
export function glyphRows(char, font = '5x7') {
  const { masks, width } = cellOf(fontOf(font), String(char));
  return masks.map((mask) => mask.toString(2).padStart(width, '0').replaceAll('1', '#').replaceAll('0', '.'));
}

// Number of dot columns the text occupies.
export function measure(text, { font = '5x7', scale = 1 } = {}) {
  return spanOf(cellsOf(fontOf(font), text)) * scaleOf(scale);
}

// Lays text out on the dot grid.
// Returns { cols, rows, lit, text, truncated } where `lit` is a plain array of numbers holding
// x,y pairs in dot units ([x0, y0, x1, y1, ...], origin top-left), `text` is the string
// actually shown, and `truncated` says whether any of the input was dropped.
// `maxCols` that is missing, null, empty or not a finite number means "no limit".
export function layout(text, { font = '5x7', scale = 1, maxCols = Infinity, fit = 'clip' } = {}) {
  const face = fontOf(font);
  const size = scaleOf(scale);
  const given = maxCols === null || maxCols === '' ? NaN : Number(maxCols);
  const limit = Number.isFinite(given) ? given : Infinity;
  let chars = Array.from(String(text ?? ''));
  let truncated = false;

  if (fit !== 'none' && measure(text, { font, scale }) > limit) {
    truncated = true;
    // Keep as many whole glyphs as fit beside the ellipsis, from the end that matters.
    // Never a partial glyph: half a letter reads as a different letter on a dot grid.
    const budget = Math.floor(limit / size); // font pixels available
    const fromEnd = fit === 'clip-start';
    let used = cellOf(face, ELLIPSIS).width;
    let keep = 0;
    while (keep < chars.length) {
      const next = cellOf(face, chars[fromEnd ? chars.length - 1 - keep : keep]).width + 1;
      if (used + next > budget) break;
      used += next;
      keep += 1;
    }
    if (keep > 0) chars = fromEnd ? [ELLIPSIS, ...chars.slice(-keep)] : [...chars.slice(0, keep), ELLIPSIS];
    else chars = used <= budget ? [ELLIPSIS] : [];
  }

  const lit = [];
  let left = 0; // in font pixels
  for (const char of chars) {
    const { masks, width } = cellOf(face, char);
    for (let row = 0; row < face.h; row += 1) {
      for (let col = 0; col < width; col += 1) {
        if (!(masks[row] & (1 << (width - 1 - col)))) continue;
        for (let dy = 0; dy < size; dy += 1) {
          for (let dx = 0; dx < size; dx += 1) lit.push((left + col) * size + dx, row * size + dy);
        }
      }
    }
    left += width + 1;
  }

  return { cols: Math.max(0, left - 1) * size, rows: face.h * size, lit, text: chars.join(''), truncated };
}

// Lit cells of a meter for a 0-100 value. Only a true zero shows empty and only a true 100
// shows full; anything between is held off both ends so the bar never claims either.
// (With a single cell there is no in-between, so a partial value lights it.)
export function meterCells(value, cells) {
  const count = Math.max(0, Math.floor(Number(cells)) || 0);
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0 || count === 0) return 0;
  if (amount >= 100) return count;
  return Math.max(1, Math.min(count - 1, Math.round((amount / 100) * count)));
}
