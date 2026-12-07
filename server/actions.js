// What each POST does. The page only names which session it means: pid, tty and pane always
// come from a poll the server has just made.

import { stopSession } from '../lib/claude.js';
import { pastSessions } from '../lib/past.js';
import { attachSession, focusSession, resumeSession } from '../lib/windows.js';
import { currentSnapshot, endedBackgroundId, liveSession, pollOnce } from './snapshot.js';

// sessionId -> when a window was opened for it (resume or attach). Until the new process or
// attach client shows up in a poll, a second click would otherwise open a second one.
const openedAt = new Map();
const OPEN_GRACE_MS = 30_000;

// Opens a window at most once per OPEN_GRACE_MS for a session. `open` resolves to a result
// with `started` once a window exists.
async function openOnce(sessionId, open) {
  if (Date.now() - (openedAt.get(sessionId) || 0) < OPEN_GRACE_MS) {
    return { ok: false, message: 'That session is already opening.' };
  }
  openedAt.set(sessionId, Date.now());
  let result;
  try {
    result = await open();
  } catch (error) {
    openedAt.delete(sessionId); // nothing opened: a retry must not be told it is opening
    throw error;
  }
  if (!result.started) openedAt.delete(sessionId);
  return { ok: result.ok, message: result.message };
}

// What a press on a live session does: its own terminal comes to the front. A background
// session that no terminal is showing opens in a new tmux window with `claude attach`.
function bringForward(session) {
  if (session.kind !== 'background' || session.tty) return focusSession(session);
  return openOnce(session.sessionId, () => attachSession(session));
}

// Each action: what it says for a demo session, and what it does, given a session id the
// server has just re-read the sessions for. run() resolves to [status, { ok, message }].
export const actions = {
  // Brings a live session's terminal to the front.
  '/api/focus': {
    demo: 'Demo session: its terminal would come to the front.',
    async run(sessionId) {
      const session = liveSession(sessionId);
      if (!session) return [404, { ok: false, message: 'That session is no longer running.' }];
      return [200, await bringForward(session)];
    },
  },
  // Opens a session from search. A session with a live process is only brought to the front,
  // exactly like a card; only one with none is started again with --resume.
  '/api/resume': {
    demo: 'Demo session: it would open in a new tmux window.',
    async run(sessionId) {
      const running = liveSession(sessionId);
      if (running) return [200, await bringForward(running)];
      // Without a good reading, "not running" is not known: a resume could start a second process.
      if (currentSnapshot().error) return [503, { ok: false, message: `Cannot tell whether it is running: ${currentSnapshot().error}` }];
      const entry = (await pastSessions()).find((candidate) => candidate.sessionId === sessionId);
      // A finished background session is reopened the way its stop message says: attach.
      const id = endedBackgroundId(sessionId);
      if (id) {
        return [200, await openOnce(sessionId, () => attachSession({ id, cwd: entry?.cwd }))];
      }
      if (!entry) return [404, { ok: false, message: 'No transcript is left for that session.' }];
      return [200, await openOnce(sessionId, () => resumeSession(entry))];
    },
  },
  // Stops a background session (`claude stop`). Only one the server itself just saw live and
  // running in the background; its conversation is kept.
  '/api/stop': {
    demo: 'Demo session: it would stop now.',
    async run(sessionId) {
      const session = liveSession(sessionId);
      if (!session) return [404, { ok: false, message: 'That session is no longer running.' }];
      if (session.kind !== 'background') {
        return [200, { ok: false, message: 'Only background sessions can be stopped from here.' }];
      }
      const result = await stopSession(session);
      await pollOnce(); // the card goes at once instead of on the next poll
      return [200, result];
    },
  },
};
