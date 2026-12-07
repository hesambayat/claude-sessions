// The latest reading of the sessions, and the pages it is pushed to. Polling runs only while
// a page is open.

import { errorText } from '../lib/run.js';
import { readSessions } from '../lib/sessions.js';
import { HOME, POLL_MS } from './config.js';
import { currentHealth } from './health.js';

let snapshot = { sessions: [], error: null, home: HOME, polledAt: null, claudeVersion: null, health: { concerns: [] } };
let snapshotJson = JSON.stringify(snapshot);
let lastSent = null; // the last snapshot sent, without its time: an unchanged poll sends nothing
const clients = new Set();
let pollTimer = null;
let polling = null;

// Background sessions that have finished, sessionId -> short id, from the latest poll.
let endedBackground = new Map();

async function poll() {
  let next;
  try {
    const read = await readSessions();
    endedBackground = read.endedBackground;
    next = { sessions: read.sessions, error: null, claudeVersion: read.claudeVersion, health: currentHealth() };
  } catch (error) {
    const missing = error.code === 'ENOENT';
    next = {
      sessions: snapshot.sessions,
      claudeVersion: snapshot.claudeVersion,
      health: currentHealth(),
      error: missing
        ? 'The claude command was not found. Start this app from a shell where `claude` works.'
        : `Could not read sessions: ${errorText(error)}`,
    };
  }
  snapshot = { ...next, home: HOME, polledAt: Date.now() };
  // Compare without the timestamp so idle polls send nothing to the page.
  const comparable = JSON.stringify(next);
  if (comparable !== lastSent) {
    lastSent = comparable;
    snapshotJson = JSON.stringify(snapshot);
    for (const client of clients) client.write(`data: ${snapshotJson}\n\n`);
  }
}

// One poll at a time; callers that arrive mid-poll share its result.
export function pollOnce() {
  polling ??= poll().finally(() => {
    polling = null;
    if (again) {
      again = false;
      pollOnce();
    }
  });
  return polling;
}

// A poke (POST /api/poke, sent by a Claude Code hook): a session just changed state, so the page
// hears of it now rather than at the next poll.
// Invariant: each poke is followed by a read that starts after it. A read already running may
// have started before the change, so it is followed by one more. And one more a second later:
// the hook can fire just before Claude Code records the new state that `claude agents` reports.
const POKE_RECHECK_MS = 1000;
let again = false;

function readAfter() {
  if (polling) again = true;
  else pollOnce();
}

export function poke() {
  if (clients.size === 0) return; // no page open: nobody to tell, and actions read for themselves
  readAfter();
  setTimeout(readAfter, POKE_RECHECK_MS);
}

// Polling costs a CLI start each time, so it only runs while a page is open.
function schedule() {
  if (pollTimer || clients.size === 0) return;
  pollTimer = setTimeout(async () => {
    pollTimer = null;
    await pollOnce();
    schedule();
  }, POLL_MS);
}

/** The latest snapshot: { sessions, error, home, polledAt }. */
export function currentSnapshot() {
  return snapshot;
}

/** A session the latest poll saw live, or undefined. */
export function liveSession(sessionId) {
  return snapshot.sessions.find((candidate) => candidate.sessionId === sessionId);
}

/** The short id of a background session that has finished, or undefined. */
export function endedBackgroundId(sessionId) {
  return endedBackground.get(sessionId);
}

/** Streams every new snapshot to `res` (server-sent events) until the request closes. */
export async function subscribe(req, res) {
  clients.add(res);
  req.on('close', () => clients.delete(res));
  await pollOnce();
  res.write(`data: ${snapshotJson}\n\n`);
  schedule();
}
