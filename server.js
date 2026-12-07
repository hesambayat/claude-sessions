#!/usr/bin/env node
// Local dashboard for Claude Code sessions. Listens on 127.0.0.1 only.
//
// The routes are here; what each one does lives in server/: files.js (the page), snapshot.js
// (polling and the event stream), search.js, logs.js, folders.js, health.js (claude doctor),
// actions.js (the POSTs), http.js (request checks).

import http from 'node:http';
import { demoPast, demoSnapshot, isDemoSessionId } from './lib/demo.js';
import { instantState, setInstant } from './lib/hooks.js';
import { pastSessions } from './lib/past.js';
import { errorText } from './lib/run.js';
import { actions } from './server/actions.js';
import { HOST, PORT } from './server/config.js';
import { servePageFile } from './server/files.js';
import { knownFolders, latestFolders } from './server/folders.js';
import { startHealthChecks } from './server/health.js';
import { isCrossSite, isLocalRequest, isTrustedPost, readJson, sendJson } from './server/http.js';
import { logsAnswer } from './server/logs.js';
import { searchAnswer } from './server/search.js';
import { currentSnapshot, poke, pollOnce, subscribe } from './server/snapshot.js';

const INDEX_WARM_DELAY_MS = 2000; // after start, once the first page has its sessions

const server = http.createServer(async (req, res) => {
  try {
    if (!isLocalRequest(req)) return sendJson(res, 403, { ok: false, message: 'Forbidden' });
    const { pathname, searchParams } = new URL(req.url, `http://${HOST}:${PORT}`);

    if (await servePageFile(req, res, pathname)) return;
    // Page files are open to a link from anywhere; what reads or acts on sessions is not.
    if (isCrossSite(req)) return sendJson(res, 403, { ok: false, message: 'Forbidden' });

    // ?demo=<scene> swaps real sessions for made-up ones (see lib/demo.js).
    const demo = searchParams.get('demo');

    if (req.method === 'GET' && pathname === '/api/sessions') {
      if (demo !== null) return sendJson(res, 200, demoSnapshot(demo));
      await pollOnce();
      return sendJson(res, 200, currentSnapshot());
    }

    if (req.method === 'GET' && pathname === '/events') {
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store',
        connection: 'keep-alive',
      });
      if (demo !== null) return res.write(`data: ${JSON.stringify(demoSnapshot(demo))}\n\n`);
      await subscribe(req, res); // awaited, so a failure reaches the catch below
      return;
    }

    if (req.method === 'GET' && pathname === '/api/search') {
      return sendJson(res, 200, await searchAnswer(searchParams, demo));
    }

    if (req.method === 'GET' && pathname === '/api/logs') {
      const [status, body] = await logsAnswer(searchParams);
      return sendJson(res, status, body);
    }

    if (req.method === 'GET' && pathname === '/api/folders') {
      const folders =
        demo !== null
          ? latestFolders(demoPast().map((entry) => ({ cwd: entry.cwd, at: entry.lastAt }))).map(([cwd, lastAt]) => ({ cwd, lastAt }))
          : await knownFolders();
      return sendJson(res, 200, { folders, home: demo !== null ? '/Users/demo' : currentSnapshot().home });
    }

    // A Claude Code hook says a session changed state (README: Instant updates). Answered at once,
    // so the hook never waits on a read.
    if (req.method === 'POST' && pathname === '/api/poke') {
      if (!isTrustedPost(req)) return sendJson(res, 403, { ok: false, message: 'Forbidden' });
      poke();
      return sendJson(res, 202, { ok: true });
    }

    // Instant updates: whether the hook is in ~/.claude/settings.json, and adding or removing it
    // (the Mac app's Instant Updates switch; lib/hooks.js).
    if (pathname === '/api/instant') {
      if (req.method === 'GET') return sendJson(res, 200, await instantState());
      if (req.method === 'POST') {
        if (!isTrustedPost(req)) return sendJson(res, 403, { ok: false, message: 'Forbidden' });
        const body = await readJson(req);
        if (typeof body?.on !== 'boolean') return sendJson(res, 400, { ok: false, message: 'Expected JSON with on: true or false.' });
        return sendJson(res, 200, await setInstant(body.on));
      }
    }

    const action = req.method === 'POST' && actions[pathname];
    if (action) {
      if (!isTrustedPost(req)) return sendJson(res, 403, { ok: false, message: 'Forbidden' });
      const body = await readJson(req);
      const input = body && action.input(body);
      if (!input) return sendJson(res, 400, { ok: false, message: action.expects || 'Expected JSON with a sessionId.' });
      // A demo page asks with demo: true, or names a demo session: it is answered in words only.
      if (body.demo === true || isDemoSessionId(input.sessionId)) return sendJson(res, 200, { ok: true, message: action.demo });
      await pollOnce();
      const [status, answer] = await action.run(input);
      return sendJson(res, status, answer);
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
  // A changed doctor report goes out with the next snapshot, at once.
  startHealthChecks(() => pollOnce());
});
