// A session's state (needs you, running, idle), which sessions get a card, and in what order.
// No DOM in view/: it runs in Node and is unit-tested there.
//
// Invariant: a fact that is not known produces an empty string (or null), never a
// placeholder. The page hides a row whose string is empty.

export const STATES = {
  // mascot: its two frames in the mascot font (public/matrix/mascot.js GLYPHS_MASCOT), shown in turn.
  needs_you: { word: 'NEEDS YOU', mascot: ['\uE020', '\uE021'], plain: 'Needs you' },
  running: { word: 'RUNNING', mascot: ['\uE010', '\uE011'], plain: 'Running' },
  idle: { word: 'IDLE', mascot: ['\uE000', '\uE001'], plain: 'Idle' },
};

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
