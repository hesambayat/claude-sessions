// A terminal's screen, replayed from what was written to it. `claude logs` prints a background
// session's raw terminal output: redraws that move the cursor around ("row 41, column 20, write
// 9"), not lines. Read as lines, that is noise; replayed, it is the screen the session showed.
// Invariant: a cell holds the last character written to it, as a terminal would show it.
// Not handled, as nothing seen needs it: wide characters (each counts as one cell), scroll
// regions, and the alternate screen. Pure.

const TAB = 8;
// A control sequence (ESC [ params final), an OSC string (ESC ] ... BEL or ESC \), a
// character set choice (ESC ( B), or another two-character escape.
const SEQUENCE = /^\x1b(?:\[([0-?]*)[ -/]*([@-~])|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[ -/]+[0-~]|[@-_]?)/;

/** The screen left by `text`, as lines without trailing spaces. */
export function screenLines(text) {
  const rows = [];
  let row = 0;
  let col = 0;
  const line = (at) => (rows[at] ??= []);
  const numbers = (params) => params.replace(/^\?/, '').split(';').map((part) => Number.parseInt(part, 10));
  const input = String(text);
  for (let index = 0; index < input.length; ) {
    const char = input[index];
    if (char === '\x1b') {
      const match = SEQUENCE.exec(input.slice(index, index + 64));
      index += match ? Math.max(match[0].length, 1) : 1;
      if (!match?.[2]) continue;
      const [first, second] = numbers(match[1]);
      const count = first > 0 ? first : 1;
      switch (match[2]) {
        case 'H':
        case 'f':
          row = (first || 1) - 1;
          col = (second || 1) - 1;
          break;
        case 'A': row = Math.max(0, row - count); break;
        case 'B': row += count; break;
        case 'C': col += count; break;
        case 'D': col = Math.max(0, col - count); break;
        case 'E': row += count; col = 0; break;
        case 'F': row = Math.max(0, row - count); col = 0; break;
        case 'G': col = count - 1; break;
        case 'd': row = count - 1; break;
        case 'J':
          // 2 and 3: the whole screen; 0 (the default): from the cursor on; 1: up to it.
          if (first === 2 || first === 3) rows.length = 0;
          else if (first === 1) {
            for (let at = 0; at < row; at += 1) rows[at] = [];
            line(row).fill(' ', 0, col + 1);
          } else {
            line(row).length = Math.min(line(row).length, col);
            rows.length = Math.min(rows.length, row + 1);
          }
          break;
        case 'K':
          if (first === 2) rows[row] = [];
          else if (first === 1) line(row).fill(' ', 0, col + 1);
          else line(row).length = Math.min(line(row).length, col);
          break;
        default: // colours, modes and the rest change nothing on the screen's text
      }
      continue;
    }
    const code = input.codePointAt(index);
    const symbol = String.fromCodePoint(code);
    index += symbol.length;
    if (char === '\r') col = 0;
    else if (char === '\n') { row += 1; col = 0; }
    else if (char === '\b') col = Math.max(0, col - 1);
    else if (char === '\t') col = (Math.floor(col / TAB) + 1) * TAB;
    else if (code < 0x20 || code === 0x7f) continue;
    else {
      const cells = line(row);
      while (cells.length < col) cells.push(' ');
      cells[col] = symbol;
      col += 1;
    }
  }
  return Array.from(rows, (cells) => (cells ?? []).map((cell) => cell ?? ' ').join('').trimEnd());
}
