#!/usr/bin/env node
// Local dashboard for Claude Code sessions. Listens on 127.0.0.1 only.

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoPast, demoSnapshot, isDemoSessionId } from './lib/demo.js';
import { locate, searchTranscripts, SESSION_ID, withDetails } from './lib/sessions.js';
import {
  attachSession,
  diskDetails,
  errorText,
  focusSession,
  gitBranches,
  listAgents,
  pastSessions,
  processTable,
  resumeSession,
  statusDetails,
  stopSession,
  tmuxPanes,
  transcriptDetails,
} from './lib/system.js';

const HOST = '127.0.0.1';
const PORT = Number(process.env.CS_PORT) || 4317;
const POLL_MS = Math.max(1000, Number(process.env.CS_POLL_MS) || 3000);
// The folder the page is served from. Another folder can be tried without replacing the
// current page: CS_PUBLIC_DIR=<folder> npm start
const PUBLIC_DIR = resolve(fileURLToPath(new URL('.', import.meta.url)), process.env.CS_PUBLIC_DIR || 'public');
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

const HOME = homedir(); // lets the page show ~/Projects/x instead of the full path

let snapshot = { sessions: [], error: null, home: HOME, polledAt: null };
let snapshotJson = JSON.stringify(snapshot);
let lastSent = null; // the last snapshot sent, without its time: an unchanged poll sends nothing
const clients = new Set();
let pollTimer = null;
let polling = null;
// sessionId -> when a window was opened for it (resume or attach). Until the new process or
// attach client shows up in a poll, a second click would otherwise open a second one.
const openedAt = new Map();
const OPEN_GRACE_MS = 30_000;
const INDEX_WARM_DELAY_MS = 2000; // after start, once the first page has its sessions
// Background sessions that have finished, sessionId -> short id, from the latest poll.
let endedBackground = new Map();

async function poll() {
  let next;
  try {
    const listed = await listAgents();
    const { agents } = listed;
    endedBackground = listed.endedBackground;
    const sessionIds = agents.map((agent) => agent.sessionId);
    const pids = agents.map((agent) => agent.pid).filter(Boolean);
    const [{ ttys, attaches, memory }, panes, branches, transcripts, statuses, disks] = await Promise.all([
      processTable(pids),
      tmuxPanes(),
      gitBranches(agents.map((agent) => agent.cwd)),
      transcriptDetails(sessionIds),
      statusDetails(sessionIds),
      diskDetails(sessionIds),
    ]);
    const located = locate(agents, ttys, panes, attaches);
    // Unsorted: the page orders cards itself (public/view.js boardOrder).
    next = { sessions: withDetails(located, branches, transcripts, statuses, memory, disks), error: null };
  } catch (error) {
    const missing = error.code === 'ENOENT';
    next = {
      sessions: snapshot.sessions,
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

// One poll at a time; callers that arrive mid-poll share its result.
function pollOnce() {
  polling ??= poll().finally(() => {
    polling = null;
  });
  return polling;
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

function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

const MAX_BODY_BYTES = 10_000;

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) reject(new Error('Request too large'));
      else chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// A page on another site can make the browser send requests here. The Host check stops
// DNS rebinding; the JSON content type and custom header cannot be sent cross-site without
// a preflight, which this server never approves.
function isLocalRequest(req) {
  const host = req.headers.host;
  return host === `${HOST}:${PORT}` || host === `localhost:${PORT}`;
}

function isTrustedPost(req) {
  return (
    (req.headers['content-type'] || '').startsWith('application/json') && req.headers['x-claude-sessions'] === '1'
  );
}

// Browsers say where a request comes from. A GET from another site (an <img> pointing at
// /api/search, say) cannot read the answer, but would still make the server work: refuse it.
// Clients that are not browsers (the Mac app, curl) send no such header.
function isCrossSite(req) {
  const site = req.headers['sec-fetch-site'];
  return Boolean(site) && site !== 'same-origin' && site !== 'none';
}

// The session id a POST names, or null when the body is not JSON with a well-formed id.
async function readSessionId(req) {
  try {
    const { sessionId } = JSON.parse(await readBody(req));
    return typeof sessionId === 'string' && SESSION_ID.test(sessionId) ? sessionId : null;
  } catch {
    return null;
  }
}

// What each POST does, given a session id the server has just re-read the sessions for. The
// page only names which session it means: pid, tty and pane always come from that fresh poll.
const actions = {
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
      if (snapshot.error) return [503, { ok: false, message: `Cannot tell whether it is running: ${snapshot.error}` }];
      const entry = (await pastSessions()).find((candidate) => candidate.sessionId === sessionId);
      // A finished background session is reopened the way its stop message says: attach.
      if (endedBackground.has(sessionId)) {
        const id = endedBackground.get(sessionId);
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

function liveSession(sessionId) {
  return snapshot.sessions.find((candidate) => candidate.sessionId === sessionId);
}

const server = http.createServer(async (req, res) => {
  try {
    if (!isLocalRequest(req)) return sendJson(res, 403, { ok: false, message: 'Forbidden' });
    const { pathname, searchParams } = new URL(req.url, `http://${HOST}:${PORT}`);

    // Page files: a single file name directly inside PUBLIC_DIR, of a known type. The pattern
    // admits no slash, so a request can never reach outside that folder.
    const fileName = pathname === '/' ? 'index.html' : pathname.slice(1);
    const contentType = CONTENT_TYPES[extname(fileName)];
    if (req.method === 'GET' && contentType && /^[\w-][\w.-]*$/.test(fileName)) {
      const body = await readFile(resolve(PUBLIC_DIR, fileName)).catch(() => null);
      if (!body) return sendJson(res, 404, { ok: false, message: 'Not found' });
      res.writeHead(200, { 'content-type': contentType, 'cache-control': 'no-store' });
      return res.end(body);
    }
    // Page files are open to a link from anywhere; what reads or acts on sessions is not.
    if (isCrossSite(req)) return sendJson(res, 403, { ok: false, message: 'Forbidden' });

    // ?demo=<scene> swaps real sessions for made-up ones (see lib/demo.js).
    const demo = searchParams.get('demo');

    if (req.method === 'GET' && pathname === '/api/sessions') {
      if (demo !== null) return sendJson(res, 200, demoSnapshot(demo));
      await pollOnce();
      return sendJson(res, 200, snapshot);
    }

    if (req.method === 'GET' && pathname === '/events') {
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store',
        connection: 'keep-alive',
      });
      if (demo !== null) return res.write(`data: ${JSON.stringify(demoSnapshot(demo))}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      await pollOnce();
      res.write(`data: ${snapshotJson}\n\n`);
      return schedule();
    }

    if (req.method === 'GET' && pathname === '/api/search') {
      // The query is only ever compared with text: it never reaches a command or a path.
      const query = (searchParams.get('q') || '').slice(0, 200);
      const entries = demo !== null ? demoPast() : await pastSessions();
      if (demo === null && !snapshot.polledAt) await pollOnce(); // the live state needs one reading
      const running = new Map((demo !== null ? demoSnapshot(demo) : snapshot).sessions.map((item) => [item.sessionId, item]));
      const { total, results } = searchTranscripts(entries, query);
      // Sizes as the cards show them: memory only while a process runs; disk for every
      // session that still has its transcript (measured for the shown results only).
      const ended = results.filter((result) => !running.has(result.sessionId)).map((result) => result.sessionId);
      const disks = demo !== null ? new Map(entries.map((entry) => [entry.sessionId, entry.diskBytes])) : await diskDetails(ended);
      return sendJson(res, 200, {
        total,
        indexed: entries.length,
        home: demo !== null ? '/Users/demo' : HOME,
        results: results.map((result) => {
          const session = running.get(result.sessionId);
          return {
            ...result,
            live: Boolean(session),
            attention: session?.attention ?? null, // its state now, as its card shows it
            memoryBytes: session?.memoryBytes ?? null,
            diskBytes: session ? (session.diskBytes ?? null) : (disks.get(result.sessionId) ?? null),
          };
        }),
      });
    }

    const action = req.method === 'POST' && actions[pathname];
    if (action) {
      if (!isTrustedPost(req)) return sendJson(res, 403, { ok: false, message: 'Forbidden' });
      const sessionId = await readSessionId(req);
      if (!sessionId) return sendJson(res, 400, { ok: false, message: 'Expected JSON with a sessionId.' });
      if (isDemoSessionId(sessionId)) return sendJson(res, 200, { ok: true, message: action.demo });
      await pollOnce();
      const [status, body] = await action.run(sessionId);
      return sendJson(res, status, body);
    }

    return sendJson(res, 404, { ok: false, message: 'Not found' });
  } catch (error) {
    // A stream that already started cannot be turned into an error response: just close it.
    if (res.headersSent) return res.end();
    return sendJson(res, 500, { ok: false, message: errorText(error) });
  }
});

server.on('error', (error) => {
  console.error(
    error.code === 'EADDRINUSE'
      ? `Port ${PORT} is in use. Is the dashboard already running? Set CS_PORT to use another port.`
      : error.message,
  );
  process.exit(1);
});

// Started by the Mac app (mac/): stop when the app goes, even when it was force-quit and had
// no chance to stop this process. The app holds the other end of stdin; it closes with the app.
if (process.env.CS_EXIT_WITH_PARENT === '1') {
  process.stdin.on('end', () => process.exit(0));
  process.stdin.resume();
}

server.listen(PORT, HOST, () => {
  console.log(`Claude sessions dashboard: http://${HOST}:${PORT}`);
  // Read every transcript once in the background, so the first search does not wait for it.
  // Later searches read only what was added.
  setTimeout(() => pastSessions().catch(() => {}), INDEX_WARM_DELAY_MS).unref();
});
