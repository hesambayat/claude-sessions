// Text made drawable in the dot fonts, and the short forms of numbers, times, paths and ids.
// No DOM in view/: it runs in Node and is unit-tested there.
//
// Invariant: a fact that is not known produces an empty string (or null), never a
// placeholder. The page hides a row whose string is empty.

import { hasGlyph } from '../matrix/font.js';

const SUBSTITUTES = {
  '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '•': '·', 'ß': 'ss', 'ø': 'o', 'Ø': 'O', 'æ': 'ae', 'Æ': 'AE',
};
// Combining marks, the zero-width joiner and variation selectors: parts of a character, not
// characters of their own.
const MARKS = /[\p{M}‍︀-️]/gu;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

// Makes text drawable in a dot font. Works on what a reader sees as one character (a
// grapheme), so an accent typed as a separate mark and an emoji built from several code
// points each count once: a character the font cannot draw loses its accent (é -> e), and if
// that does not help it becomes a single "?".
export function fold(text, font = '5x7') {
  const drawable = (part) => part !== '' && Array.from(part).every((char) => hasGlyph(char, font));
  let out = '';
  for (const { segment } of graphemes.segment(String(text ?? '').normalize('NFC'))) {
    if (drawable(segment)) out += segment;
    else if (/^\s+$/u.test(segment)) out += ' ';
    else {
      const plain = SUBSTITUTES[segment] ?? segment.normalize('NFD').replace(MARKS, '');
      out += drawable(plain) ? plain : '?';
    }
  }
  return out;
}

// Text for the small caps-only font.
export function caps(text) {
  return fold(String(text ?? '').toUpperCase(), 'small');
}

// 218,227 -> "218K", 1,240,000 -> "1.2M"
export function compact(count) {
  if (count < 1000) return String(Math.round(count));
  if (count < 999_500) return `${Math.round(count / 1000)}K`;
  return `${(count / 1_000_000).toFixed(1)}M`;
}

// Bytes in binary units, as `ps` and `du` count them: 1536 -> "2K", 433,000,000 -> "413M",
// 1,288,490,189 -> "1.2G". Anything above zero shows at least "1K".
export function bytes(count) {
  const kib = count / 1024;
  if (kib < 999.5) return `${count > 0 ? Math.max(1, Math.round(kib)) : 0}K`;
  if (kib < 999.5 * 1024) return `${Math.round(kib / 1024)}M`;
  return `${(kib / 1024 / 1024).toFixed(1)}G`;
}

// "3m ago", "just now"; empty when the time is not known.
export function ago(timestamp, now) {
  if (!timestamp) return '';
  const minutes = Math.max(0, Math.round((now - timestamp) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export function shortPath(path, home) {
  const text = String(path ?? '');
  return home && (text === home || text.startsWith(`${home}/`)) ? `~${text.slice(home.length)}` : text;
}

// Greedy word wrap to lines of at most `maxChars` characters. A word longer than a line is
// cut, since dot text cannot shrink.
export function wrapText(text, maxChars) {
  const width = Math.max(1, Math.floor(maxChars) || 1);
  const lines = [];
  let line = '';
  for (let word of String(text ?? '').split(/\s+/).filter(Boolean)) {
    while (Array.from(word).length > width) {
      if (line) {
        lines.push(line);
        line = '';
      }
      const chars = Array.from(word);
      lines.push(chars.slice(0, width).join(''));
      word = chars.slice(width).join('');
    }
    if (!line) line = word;
    else if (Array.from(line).length + 1 + Array.from(word).length <= width) line += ` ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// Shares `total` dots between pieces of text that would like `wanted` dots each. When they
// do not all fit, the longest are cut down to a common width and the short ones stay whole.
export function allot(total, wanted) {
  const room = Math.max(0, Math.floor(total));
  if (wanted.reduce((sum, width) => sum + width, 0) <= room) return [...wanted];
  let cap = 0;
  for (let step = 1 << 20; step >= 1; step >>= 1) {
    if (wanted.reduce((sum, width) => sum + Math.min(width, cap + step), 0) <= room) cap += step;
  }
  return wanted.map((width) => Math.min(width, cap));
}

/** The first block of a session id, as its copy button shows it; the button copies all of it. */
export function shortId(sessionId) {
  return caps(String(sessionId || '').split('-')[0].slice(0, 7));
}
