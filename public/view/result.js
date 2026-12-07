// Everything one search result shows.
// No DOM in view/: it runs in Node and is unit-tested there.
//
// Invariant: a fact that is not known produces an empty string (or null), never a
// placeholder. The page hides a row whose string is empty.

import { usageOf } from './sizes.js';
import { stateOf, STATES } from './states.js';
import { ago, caps, fold, shortId, shortPath } from './text.js';

// The strings one search result shows. A result is a session that left a transcript: it may
// still be live, or have ended and open again with --resume.
// What a search result can do besides opening, left of its id button, in that order:
// - fork: continue it under a new id in a new tmux window; the original stays as it was;
// - clear: take a finished background session off Claude Code's list (asks first);
// - log: a running background session's latest output, without attaching (as on its card).
export function resultActions(result) {
  if (result.finishedBackground) return ['clear', 'fork'];
  if (result.live && result.background) return ['log', 'fork'];
  return ['fork'];
}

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
    actions: resultActions(result),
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
