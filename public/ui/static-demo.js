// The server's demo answers, made in the page itself, for the static demo (GitHub Pages): no
// server runs there. Loaded only when index.html is marked <html data-static> (by
// scripts/build-pages.mjs, which also copies lib/demo.js and lib/search.js to demo/).

const DEMO_HOME = '/Users/demo';
const SNAPSHOT_MS = 2000; // as often as the server polls, so "active 3m ago" stays current

const modules = Promise.all([import('../demo/demo.js'), import('../demo/search.js')]).then(([demo, search]) => ({ ...demo, ...search }));
const scene = () => new URLSearchParams(location.search).get('demo') || 'mixed';

// What each action would do, as the server says it for a demo session.
const ACTIONS = {
  '/api/focus': 'its terminal would come to the front.',
  '/api/resume': 'it would open in a new tmux window.',
  '/api/fork': 'a copy of it would open in a new tmux window.',
  '/api/remote': 'its Remote Control would open, or be turned on.',
  '/api/stop': 'it would stop now.',
  '/api/remove': 'it would be cleared from the background list.',
  '/api/start': 'a new session would start.',
  '/api/respawn': 'the background sessions would restart on the installed Claude Code.',
};

/** Calls `onSnapshot` with a fresh demo snapshot now and every couple of seconds. */
export async function connect({ onSnapshot, onLost }) {
  const { demoSnapshot } = await modules;
  onLost(false);
  const send = () => onSnapshot(demoSnapshot(scene()));
  send();
  setInterval(send, SNAPSHOT_MS);
}

/** The answer a POST would get: words only. */
export async function post(path) {
  return { ok: true, message: `Demo: ${ACTIONS[path] || 'nothing happens here.'} Install claude-sessions to use it for real.` };
}

/** The answer a GET would get, as the server's demo branch gives it (server/search.js, logs.js, server.js). */
export async function get(path, params = {}) {
  const { demoSnapshot, demoPast, demoLogs, searchTranscripts, DEMO_FINISHED_BACKGROUND } = await modules;
  if (path === '/api/search') {
    const entries = demoPast();
    const running = new Map(demoSnapshot(scene()).sessions.map((item) => [item.sessionId, item]));
    const { total, results } = searchTranscripts(entries, String(params.q || '').slice(0, 200));
    const disks = new Map(entries.map((entry) => [entry.sessionId, entry.diskBytes]));
    return {
      total,
      indexed: entries.length,
      home: DEMO_HOME,
      results: results.map((result) => {
        const session = running.get(result.sessionId);
        return {
          ...result,
          live: Boolean(session),
          attention: session?.attention ?? null,
          background: session?.kind === 'background',
          finishedBackground: !session && DEMO_FINISHED_BACKGROUND.has(result.sessionId),
          memoryBytes: session?.memoryBytes ?? null,
          diskBytes: session ? (session.diskBytes ?? null) : (disks.get(result.sessionId) ?? null),
        };
      }),
    };
  }
  if (path === '/api/logs') return { ok: true, message: '', lines: demoLogs(params.sessionId) };
  if (path === '/api/folders') {
    const latest = new Map();
    for (const { cwd, lastAt } of demoPast()) if ((latest.get(cwd) ?? -1) < lastAt) latest.set(cwd, lastAt);
    const folders = [...latest].sort((a, b) => b[1] - a[1]).map(([cwd, lastAt]) => ({ cwd, lastAt }));
    return { folders, home: DEMO_HOME };
  }
  return { ok: false, message: 'Not in the demo.', failed: true };
}
