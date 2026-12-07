// Pure formatting: a session object in, the strings a card shows out. No DOM here, so it
// runs in Node and is unit-tested there.
//
// Invariant: a fact that is not known produces an empty string (or null), never a
// placeholder. The page hides a row whose string is empty.

import { hasGlyph } from './matrix.js';

export const STATES = {
  // mascot: its two frames in the mascot font (public/fonts.js GLYPHS_MASCOT), shown in turn.
  needs_you: { word: 'NEEDS YOU', mascot: ['\uE020', '\uE021'], plain: 'Needs you' },
  running: { word: 'RUNNING', mascot: ['\uE010', '\uE011'], plain: 'Running' },
  idle: { word: 'IDLE', mascot: ['\uE000', '\uE001'], plain: 'Idle' },
};

// A context this full is about to be compacted: the card marks it.
const CONTEXT_HOT_PERCENT = 85;

// Whether a press can bring the session forward: it has a terminal (its own, or for a
// background session one running `claude attach` on it), or it runs in the background, where
// a press opens one in a new tmux window. lib/sessions.js locate never hands a background
// session the terminal of Claude Code's background service, which no window shows.
export function canOpen(session) {
  return Boolean(session.tty) || session.kind === 'background';
}

// Whether a session gets a card. An idle one only when it can be opened: an idle session
// nothing can bring forward is not worth the room. It can still be found with search.
// Sessions that need you or are running always show.
export function onBoard(session) {
  return stateOf(session) !== 'idle' || canOpen(session);
}

// An unknown attention value is shown as idle: wrong but harmless, and never a broken card.
export function stateOf(session) {
  return Object.hasOwn(STATES, session.attention) ? session.attention : 'idle';
}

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

/**
 * A notification's text for a session: why it waits (if it does), the end of Claude's latest
 * reply, then where it is and the id's first 7 characters, e.g. "~/Projects/backend · ⎇ main ·
 * id 4a1561a". The Mac app writes the same (mac/Sources/SessionsBoard/Notifier.swift), with
 * the reason as a subtitle.
 */
export function notifyBody(session, { home = '', waiting = false } = {}) {
  const where = [
    shortPath(session.cwd || '', home),
    session.branch && `⎇ ${session.branch}`,
    session.sessionId && `id ${String(session.sessionId).slice(0, 7)}`,
  ].filter(Boolean).join(' · ');
  return [waiting && session.waitingFor, session.lastText, where].filter(Boolean).join('\n');
}

/** Board order: needs you, then running, then idle; within each, the most recently active first. */
export function boardOrder(sessions) {
  const rank = { needs_you: 0, running: 1, idle: 2 };
  return [...sessions].sort(
    (a, b) => rank[stateOf(a)] - rank[stateOf(b)] || (b.lastActiveAt || 0) - (a.lastActiveAt || 0),
  );
}

export function countStates(sessions) {
  const counts = { needs_you: 0, running: 0, idle: 0 };
  for (const session of sessions) counts[stateOf(session)] += 1;
  return counts;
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

// Everything one card shows. `name` and `stateText` are for the 5x7 font, the other lines
// for the small caps font. `full` is what the readout line shows: true case, never cut
// here. `label` is the card's whole content in plain words, for screen readers.
export function cardView(session, { home = '', now = Date.now() } = {}) {
  const state = stateOf(session);
  const { word, mascot, plain } = STATES[state];
  const canFocus = canOpen(session);
  // Background sessions run under Claude Code's background service: `claude stop` ends one.
  const stoppable = session.kind === 'background';
  const name = String(session.name || 'unnamed');
  const path = shortPath(session.cwd, home);
  const branch = session.branch ? String(session.branch) : '';
  const waiting = session.waitingFor ? String(session.waitingFor) : '';
  const model = session.model ? String(session.model).replace(/^claude-/, '') : '';
  const effort = session.effort ? String(session.effort) : '';
  const percent = Number.isFinite(session.contextPercent)
    ? Math.round(Math.min(100, Math.max(0, session.contextPercent)))
    : null;
  const tokens = Number.isFinite(session.contextTokens) ? compact(session.contextTokens) : '';
  const { usage, usagePlain, sizes } = usageOf(session);
  const background = session.kind && session.kind !== 'interactive' ? String(session.kind) : '';
  const active = ago(session.lastActiveAt, now);
  const started = ago(session.startedAt, now);
  const seen = active ? `active ${active}` : started ? `started ${started}` : '';
  const hot = percent !== null && percent >= CONTEXT_HOT_PERCENT;

  // Tokens sit left of the meter and the percent right of it. Without a percent there is
  // no meter, so a bare count says what it counts.
  const contextTokens = percent !== null ? tokens : tokens && `${tokens} tokens`;
  const contextPercent = percent !== null ? `${hot ? '▲' : ''}${percent}%` : '';
  const contextPlain = [percent !== null && `${percent}%`, tokens && `${tokens} tokens`].filter(Boolean).join(', ');

  const sentence = (text) => (text ? `${text}.` : '');
  // State and reason come first: that is what someone tabbing through the cards needs.
  const label = [
    sentence(`${plain}${waiting ? `, ${waiting}` : ''}: ${name}`),
    sentence([path && `Folder ${path}`, branch && `branch ${branch}`].filter(Boolean).join(', ')),
    sentence([model && `Model ${model}`, effort && `effort ${effort}`].filter(Boolean).join(', ')),
    sentence(contextPlain && `Context ${contextPlain}${hot ? ', nearly full' : ''}`),
    sentence(usagePlain && usagePlain[0].toUpperCase() + usagePlain.slice(1)),
    sentence(
      [session.location ? `Runs in ${session.location}` : 'No terminal', background && `${background} session`]
        .filter(Boolean)
        .join(', '),
    ),
    sentence(seen && seen[0].toUpperCase() + seen.slice(1)),
    !canFocus
      ? 'It cannot be opened.'
      : session.tty
        ? 'Press to bring its terminal to the front.'
        : 'Press to open it in a new tmux window.',
    stoppable && 'Its stop button ends it; the conversation is kept.',
  ]
    .filter(Boolean)
    .join(' ');

  return {
    state,
    canFocus,
    stoppable,
    name: fold(name),
    mascot,
    // The reason a session waits is the most useful thing on its card, so it takes the
    // state line; its colour and the flooded tile already say "needs you".
    stateText: waiting ? fold(waiting.toUpperCase()) : word,
    path: caps(path),
    branch: branch ? caps(`⎇ ${branch}`) : '',
    spec: caps([model, effort].filter(Boolean).join(' · ')),
    percent,
    hot,
    contextTokens: caps(contextTokens),
    contextPercent: caps(contextPercent),
    usage,
    sizes,
    shortId: shortId(session.sessionId),
    where: caps(
      [!canFocus ? '× no terminal' : session.tty ? session.location || '' : 'opens in tmux', background]
        .filter(Boolean)
        .join(' · '),
    ),
    seen: caps(seen),
    full: { name: fold(name), path: fold(path), branch: branch ? fold(`⎇ ${branch}`) : '' },
    label,
  };
}

// Memory and disk as a card or a search result shows them, drawn and in words. ▦ and 🖴 are
// drawn as a chip and a drive (fonts.js); the words are for the label.
function usageOf(session) {
  const memory = Number.isFinite(session.memoryBytes) ? bytes(session.memoryBytes) : '';
  const disk = Number.isFinite(session.diskBytes) ? bytes(session.diskBytes) : '';
  return {
    usage: caps([memory && `▦ ${memory}`, disk && `🖴 ${disk}`].filter(Boolean).join(' · ')),
    usagePlain: [memory && `memory ${memory}B`, disk && `disk ${disk}B`].filter(Boolean).join(', '),
    sizes: [
      memory && { text: caps(`▦ ${memory}`), level: sizeLevel(session.memoryBytes, MEMORY_LEVELS) },
      disk && { text: caps(`🖴 ${disk}`), level: sizeLevel(session.diskBytes, DISK_LEVELS) },
    ].filter(Boolean),
  };
}

// Where a size turns from low to mid and from mid to high: memory of a running process, and a
// session's files on disk. Colour coded on a search result.
const MEMORY_LEVELS = [512 * 2 ** 20, 1.5 * 2 ** 30];
const DISK_LEVELS = [50 * 2 ** 20, 500 * 2 ** 20];

export function sizeLevel(value, [mid, high]) {
  return value >= high ? 'high' : value >= mid ? 'mid' : 'low';
}

/** The first block of a session id, as its copy button shows it; the button copies all of it. */
export function shortId(sessionId) {
  return caps(String(sessionId || '').split('-')[0].slice(0, 7));
}

// The strings one search result shows. A result is a session that left a transcript: it may
// still be live, or have ended and open again with --resume.
export function resultView(result, { home = '', now = Date.now() } = {}) {
  const title = String(result.title || '').trim() || String(result.sessionId || '').slice(0, 8);
  const path = shortPath(result.cwd || '', home);
  const branch = result.branch ? String(result.branch) : '';
  const seen = ago(result.lastAt, now);
  const matches = result.matches > 1 ? `${result.matches} matches` : '';
  const snippet = result.snippet || null;
  // The three parts are drawn separately, and a drawn line loses a leading space: the space
  // after the match travels with the match instead.
  const gap = snippet && /^\s/.test(snippet.after) ? ' ' : '';
  const { usage, usagePlain, sizes } = usageOf(result);
  // A live session says what it is doing now, as its card does: needs you, running or idle.
  const state = result.live ? stateOf(result) : null;
  const doing = state && STATES[state].plain.toLowerCase();
  return {
    live: Boolean(result.live),
    state,
    name: fold(title),
    seen: caps(seen),
    usage,
    sizes,
    shortId: shortId(result.sessionId),
    before: snippet ? caps(snippet.before) : '',
    hit: snippet ? caps(snippet.match + gap) : '',
    after: snippet ? caps(snippet.after.trimStart()) : '',
    meta: caps([path, branch && `⎇ ${branch}`, matches, doing].filter(Boolean).join(' · ')),
    full: { name: fold(title), path: fold(path), branch: branch ? fold(`⎇ ${branch}`) : '' },
    label: [
      `${title}.`,
      state ? `${STATES[state].plain}: press to bring its terminal to the front.` : 'Ended: press to open it again in a new tmux window.',
      path && `Folder ${path}.`,
      seen && `Last active ${seen}.`,
      usagePlain && `${usagePlain[0].toUpperCase()}${usagePlain.slice(1)}.`,
      snippet && `Match: ${snippet.before}${snippet.match}${snippet.after}`,
    ]
      .filter(Boolean)
      .join(' '),
  };
}
