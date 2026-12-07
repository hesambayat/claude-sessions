// The search picker's screen, as lines of text for a terminal. Pure: no terminal, no files,
// unit-tested in Node. bin/claude-sessions.js draws these lines and reads the keys.

import { ago, shortPath } from '../public/view/text.js';

const ESC = '\x1b[';
export const style = {
  bold: (text) => `${ESC}1m${text}${ESC}22m`,
  dim: (text) => `${ESC}2m${text}${ESC}22m`,
  inverse: (text) => `${ESC}7m${text}${ESC}27m`,
  green: (text) => `${ESC}32m${text}${ESC}39m`,
  yellow: (text) => `${ESC}33m${text}${ESC}39m`,
};

// Control characters (a transcript can hold any) would move the cursor or change colours.
const printable = (text) => String(text ?? '').replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');

/** `text` cut to at most `width` characters (code points), with … when cut. */
export function fit(text, width) {
  const chars = Array.from(printable(text));
  if (width <= 0) return '';
  return chars.length <= width ? chars.join('') : `${chars.slice(0, width - 1).join('')}…`;
}

const ROWS_PER_RESULT = 2;
const HEADER_ROWS = 2;

/** The first result shown, so the selected one is on screen: it scrolls a page at a time. */
export function firstShown(selected, height) {
  const fits = Math.max(1, Math.floor((height - HEADER_ROWS) / ROWS_PER_RESULT));
  return Math.floor(selected / fits) * fits;
}

/**
 * The picker's lines, each at most `width` characters wide, `height` lines at most.
 * `live`: sessionId -> its live state (attention), for those running now. `message`: a line
 * said in place of the key help (a failure, a hint).
 */
export function pickerLines({ query, results, total, indexed, selected, live, width, height, home, now, message }) {
  const lines = [`${style.bold('›')} ${fit(query, width - 3)}${style.inverse(' ')}`];
  const count = query.trim() ? `${total} of ${indexed} match` : `newest of ${indexed}`;
  const help = message || `${count} · ↑↓ move · enter open · ^f fork · esc quit`;
  lines.push(style.dim(fit(help, width)));
  const start = firstShown(selected, height);
  const fits = Math.max(1, Math.floor((height - HEADER_ROWS) / ROWS_PER_RESULT));
  results.slice(start, start + fits).forEach((result, offset) => {
    const index = start + offset;
    const mark = index === selected ? style.bold('▸ ') : '  ';
    const state = live.get(result.sessionId);
    const right = `${state ? `● ${state} · ` : ''}${ago(result.lastAt, now)}`;
    const title = fit(result.title || result.sessionId.slice(0, 8), width - 3 - Array.from(right).length);
    const gap = ' '.repeat(Math.max(1, width - 2 - Array.from(title).length - Array.from(right).length));
    const titleText = index === selected ? style.bold(title) : title;
    lines.push(`${mark}${titleText}${gap}${state ? style.green(right) : style.dim(right)}`);
    lines.push(`  ${detailLine(result, width - 2, home)}`);
  });
  if (results.length === 0) lines.push(style.dim(query.trim() ? '  No session matches.' : '  No sessions yet.'));
  return lines.slice(0, height);
}

// Folder and branch, then the match in its context, with the match picked out.
function detailLine(result, width, home) {
  const where = [shortPath(result.cwd, home), result.branch].filter(Boolean).join(' · ');
  const snippet = result.snippet;
  if (!snippet) return style.dim(fit(where, width));
  // The folder takes at most half the line: the match is what was searched for.
  const head = `${fit(where, Math.max(0, Math.floor(width / 2) - 3))} · `;
  const room = width - Array.from(head).length;
  const match = fit(snippet.match, room);
  const afterRoom = room - Array.from(match).length;
  const before = Array.from(printable(snippet.before));
  const beforeRoom = Math.floor(afterRoom / 2);
  const shownBefore = before.length > beforeRoom ? `…${before.slice(before.length - beforeRoom + 1).join('')}` : before.join('');
  const after = fit(snippet.after, afterRoom - Array.from(shownBefore).length);
  return `${style.dim(head)}${style.dim(beforeRoom > 0 ? shownBefore : '')}${style.yellow(match)}${style.dim(after)}`;
}

/** One plain row for `--list`: id, when, title, folder; tab-separated for cut and awk. */
export function listRow(result, { home, now }) {
  return [result.sessionId, ago(result.lastAt, now), printable(result.title), shortPath(result.cwd, home)].join('\t');
}
