// When the page sends a notification, and what it says. The same moments as the Mac app's notifications
// (mac/Sources/SessionsBoard/Notifier.swift):
// - needs you, if it still does NEEDS_YOU_SETTLE_MS later (a prompt that clears itself at once
//   is not worth one);
// - finished, after a run of at least LONG_RUN_MS. A run is timed from when the session went
//   from idle to running: answering a prompt in the middle does not start it again;
// - never for what was already so when the page opened.
// No DOM here: the caller decides how to show one, so this can be tested in Node.

import { shortPath } from './text.js';

export const NEEDS_YOU_SETTLE_MS = 5000;
export const LONG_RUN_MS = 120_000;

/**
 * Returns `follow(sessions)`, to call with every snapshot. It calls
 * `send(session, { title, waiting })` when a notification is due.
 */
export function createAnnouncer(send, { now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let previous = null; // sessionId -> attention, from the snapshot before this one
  let latest = new Map(); // sessionId -> session, from the latest snapshot
  const runningSince = new Map(); // sessionId -> when its current run started, as seen here
  const waiting = new Map(); // sessionId -> timer of a needs-you notification not yet sent

  return function follow(sessions) {
    const current = new Map(sessions.map((session) => [session.sessionId, session.attention]));
    latest = new Map(sessions.map((session) => [session.sessionId, session]));
    for (const [sessionId, timer] of waiting) {
      if (current.get(sessionId) !== 'needs_you') {
        clearTimer(timer);
        waiting.delete(sessionId);
      }
    }
    for (const sessionId of runningSince.keys()) if (!current.has(sessionId)) runningSince.delete(sessionId);

    for (const session of sessions) {
      const { sessionId, attention } = session;
      const before = previous?.get(sessionId);
      if (!previous) continue; // what was so when the page opened has no known start
      if (attention === 'running' && before !== 'running' && before !== 'needs_you' && !runningSince.has(sessionId)) {
        runningSince.set(sessionId, now());
      }
      if (attention === 'needs_you' && before !== 'needs_you') {
        clearTimer(waiting.get(sessionId));
        waiting.set(sessionId, setTimer(() => {
          waiting.delete(sessionId);
          const still = latest.get(sessionId);
          if (still?.attention === 'needs_you') send(still, { title: `${still.name} needs you`, waiting: true });
        }, NEEDS_YOU_SETTLE_MS));
      } else if (attention === 'idle' && before && before !== 'idle') {
        const started = runningSince.get(sessionId);
        runningSince.delete(sessionId);
        const ran = started === undefined ? 0 : now() - started;
        if (ran >= LONG_RUN_MS) send(session, { title: `${session.name} finished after ${Math.round(ran / 60_000)}m`, waiting: false });
      }
    }
    previous = current;
  };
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
