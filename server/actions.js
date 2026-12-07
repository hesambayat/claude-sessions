// What each POST does. The page names what it means (a session id, a folder it was shown, a
// prompt); everything a command needs beyond that (pid, tty, pane, short id, whether a session
// is still alive) comes from a poll the server has just made.
//
// Invariant: nothing from the page reaches a command line except a session id that matches
// SESSION_ID, a folder the server already knows (a live or past session's), and a prompt
// passed as one argument after `--`.

import { removeSession, respawnAll, startBackground, stopSession } from '../lib/claude.js';
import { pastSessions } from '../lib/past.js';
import { errorText, run } from '../lib/run.js';
import { attachSession, focusSession, remoteControlInPane, resumeSession, startInWindow } from '../lib/windows.js';
import { knownFolders } from './folders.js';
import { sessionIdOf } from './http.js';
import { currentSnapshot, endedBackgroundId, liveSession, pollOnce } from './snapshot.js';

// key -> when a window was opened for it (resume, fork or attach of one session). Until the
// new process or attach client shows up in a poll, a second click would open a second one.
const openedAt = new Map();
const OPEN_GRACE_MS = 30_000;

// Opens a window at most once per OPEN_GRACE_MS for a key. `open` resolves to a result
// with `started` once a window exists.
async function openOnce(key, open) {
  if (Date.now() - (openedAt.get(key) || 0) < OPEN_GRACE_MS) {
    return { ok: false, message: 'That session is already opening.' };
  }
  openedAt.set(key, Date.now());
  let result;
  try {
    result = await open();
  } catch (error) {
    openedAt.delete(key); // nothing opened: a retry must not be told it is opening
    throw error;
  }
  if (!result.started) openedAt.delete(key);
  return { ok: result.ok, message: result.message };
}

// What a press on a live session does: its own terminal comes to the front. A background
// session that no terminal is showing opens in a new window with `claude attach`.
function bringForward(session) {
  if (session.kind !== 'background' || session.tty) return focusSession(session);
  return openOnce(session.sessionId, () => attachSession(session));
}

// Without a good reading, "not running" is not known: acting on an ended session could start
// a second process on a live one. Null when the reading is good.
function unsure() {
  const { error } = currentSnapshot();
  return error ? [503, { ok: false, message: `Cannot tell whether it is running: ${error}` }] : null;
}

const pastEntry = async (sessionId) => (await pastSessions()).find((candidate) => candidate.sessionId === sessionId);
const notFound = [404, { ok: false, message: 'No transcript is left for that session.' }];
const notRunning = [404, { ok: false, message: 'That session is no longer running.' }];

// What a body must hold, for each kind of action. Each returns null for a body it cannot use.
const MAX_PROMPT_CHARS = 4000;
const inputs = {
  session: (body) => (sessionIdOf(body.sessionId) ? { sessionId: body.sessionId } : null),
  start: (body) =>
    typeof body.cwd === 'string' && body.cwd
      ? {
          cwd: body.cwd,
          prompt: typeof body.prompt === 'string' ? body.prompt.trim().slice(0, MAX_PROMPT_CHARS) : '',
          remote: body.remote === true,
          window: body.where === 'window',
        }
      : null,
  none: () => ({}),
};

// Each action: what its body must hold (`input`, and `expects` in words), what it says for a
// demo, and what it does. run() resolves to [status, { ok, message }].
export const actions = {
  // Brings a live session's terminal to the front.
  '/api/focus': {
    input: inputs.session,
    demo: 'Demo session: its terminal would come to the front.',
    async run({ sessionId }) {
      const session = liveSession(sessionId);
      if (!session) return notRunning;
      return [200, await bringForward(session)];
    },
  },
  // Opens a session from search. A session with a live process is only brought to the front,
  // exactly like a card; only one with none is started again with --resume.
  '/api/resume': {
    input: inputs.session,
    demo: 'Demo session: it would open in a new window.',
    async run({ sessionId }) {
      const running = liveSession(sessionId);
      if (running) return [200, await bringForward(running)];
      const doubt = unsure();
      if (doubt) return doubt;
      const entry = await pastEntry(sessionId);
      // A finished background session is reopened the way its stop message says: attach.
      const id = endedBackgroundId(sessionId);
      if (id) return [200, await openOnce(sessionId, () => attachSession({ id, cwd: entry?.cwd }))];
      if (!entry) return notFound;
      return [200, await openOnce(sessionId, () => resumeSession(entry))];
    },
  },
  // Continues a session under a new id in a new window (--fork-session). The original is
  // left as it is, so this is safe whether or not it is running.
  '/api/fork': {
    input: inputs.session,
    demo: 'Demo session: a copy of it would open in a new window.',
    async run({ sessionId }) {
      const entry = await pastEntry(sessionId);
      if (!entry) return notFound;
      return [200, await openOnce(`fork:${sessionId}`, () => resumeSession(entry, { fork: true }))];
    },
  },
  // Remote Control of a live interactive session. When it is on: opens the session's
  // claude.ai/code page. When it is off and the session is in tmux or cmux: types /remote-control into
  // it, only while it is idle.
  '/api/remote': {
    input: inputs.session,
    demo: 'Demo session: its Remote Control would open, or be turned on.',
    async run({ sessionId }) {
      const session = liveSession(sessionId);
      if (!session) return notRunning;
      if (session.remoteUrl) {
        // The address is built by lib/remote.js from a checked id, never sent by the page.
        try {
          await run('open', [session.remoteUrl]);
          return [200, { ok: true, message: `Opened ${session.name} at ${session.remoteUrl}.` }];
        } catch (error) {
          return [200, { ok: false, message: `Could not open it: ${errorText(error)}` }];
        }
      }
      if (session.kind === 'background') return [200, { ok: false, message: 'Remote Control is for interactive sessions.' }];
      if (session.attention !== 'idle') {
        return [200, { ok: false, message: `${session.name} is busy or waiting on a prompt: try again when it is idle.` }];
      }
      return [200, await openOnce(`remote:${sessionId}`, async () => ({ ...(await remoteControlInPane(session)), started: true }))];
    },
  },
  // Stops a background session (`claude stop`). Only one the server itself just saw live and
  // running in the background; its conversation is kept.
  '/api/stop': {
    input: inputs.session,
    demo: 'Demo session: it would stop now.',
    async run({ sessionId }) {
      const session = liveSession(sessionId);
      if (!session) return notRunning;
      if (session.kind !== 'background') {
        return [200, { ok: false, message: 'Only background sessions can be stopped from here.' }];
      }
      const result = await stopSession(session);
      await pollOnce(); // the card goes at once instead of on the next poll
      return [200, result];
    },
  },
  // Takes a finished background session off Claude Code's list (`claude rm`). Its conversation
  // stays, so search still finds it and it opens again with --resume.
  '/api/remove': {
    input: inputs.session,
    demo: 'Demo session: it would be cleared from the background list.',
    async run({ sessionId }) {
      const id = endedBackgroundId(sessionId);
      if (!id) return [200, { ok: false, message: 'Only a finished background session can be cleared.' }];
      const entry = await pastEntry(sessionId);
      const result = await removeSession({ id, name: entry?.title || id });
      await pollOnce();
      return [200, result];
    },
  },
  // Starts a new session in a folder the page was shown: in the background (`claude --bg`), or
  // in a new window (cmux, else tmux, else Terminal.app), which Remote Control needs (it is for
  // interactive sessions).
  '/api/start': {
    input: inputs.start,
    expects: 'Expected JSON with a cwd.',
    demo: 'Demo: a new session would start.',
    async run({ cwd, prompt, remote, window }) {
      if (!(await knownFolders()).some((folder) => folder.cwd === cwd)) {
        return [400, { ok: false, message: 'Only a folder a session has run in can be used.' }];
      }
      const result = window || remote ? await startInWindow({ cwd, prompt, remote }) : await startBackground({ cwd, prompt });
      await pollOnce();
      return [200, { ok: result.ok, message: result.message }];
    },
  },
  // Restarts every background session on the installed Claude Code (`claude respawn --all`).
  '/api/respawn': {
    input: inputs.none,
    demo: 'Demo: the background sessions would restart on the installed Claude Code.',
    async run() {
      const result = await respawnAll();
      await pollOnce();
      return [200, result];
    },
  },
};
