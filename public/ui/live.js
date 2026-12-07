// The connection to the server: snapshots arrive as server-sent events.

import { STATIC } from './state.js';

// A snapshot the page can show, or null. Checked before anything is stored, so a bad
// payload is ignored and the last good board stays up.
function parseSnapshot(data) {
  try {
    const snapshot = JSON.parse(data);
    const valid =
      snapshot !== null &&
      typeof snapshot === 'object' &&
      Array.isArray(snapshot.sessions) &&
      snapshot.sessions.every((session) => session !== null && typeof session === 'object' && typeof session.sessionId === 'string');
    return valid ? snapshot : null;
  } catch {
    return null;
  }
}

/** Connects, and calls `onSnapshot(snapshot)` for each valid one and `onLost(lost)` when the connection changes. */
export function connect({ onSnapshot, onLost }) {
  // The static demo has no server: the page makes its own snapshots.
  if (STATIC) {
    import('./static-demo.js').then((demo) => demo.connect({ onSnapshot, onLost }));
    return;
  }
  // The page's own ?demo=<scene> goes along, so the demo URL shows made-up sessions.
  const events = new EventSource(`/events${location.search}`);
  events.onopen = () => onLost(false);
  events.onmessage = (event) => {
    const snapshot = parseSnapshot(event.data);
    if (snapshot) onSnapshot(snapshot);
  };
  events.onerror = () => onLost(true);
}
