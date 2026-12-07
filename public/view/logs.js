// A background session's latest output, as the logs view draws it.
// No DOM in view/: it runs in Node and is unit-tested there.

import { fold } from './text.js';

// Marks Claude Code draws in its terminal that the dot fonts have no glyph for, as the
// nearest they do have. Anything else undrawable becomes "?" (text.js fold).
const MARKS = { '⏺': '●', '⎿': ' ', '✻': '*', '✳': '*', '✢': '*', '✶': '*', '✽': '*', '✗': '×', '│': '|', '─': '-', '╭': ' ', '╮': ' ', '╰': ' ', '╯': ' ' };

/** Lines of output as the small caps font draws them: marks swapped, then folded; blank lines kept. */
export function logView(lines, { max = 60 } = {}) {
  return lines.slice(-max).map((line) => fold(String(line).toUpperCase().replace(/[⏺⎿✻✳✢✶✽✗│─╭╮╰╯]/gu, (mark) => MARKS[mark]), 'small'));
}
