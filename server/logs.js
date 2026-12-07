// GET /api/logs: the latest terminal output of a background session, for the page's logs view.

import { readLogs } from '../lib/claude.js';
import { demoLogs, isDemoSessionId } from '../lib/demo.js';
import { sessionIdOf } from './http.js';
import { liveSession } from './snapshot.js';

/** [status, { ok, message, lines }] for ?sessionId=<id>. */
export async function logsAnswer(searchParams) {
  const sessionId = sessionIdOf(searchParams.get('sessionId'));
  if (!sessionId) return [400, { ok: false, message: 'Expected a sessionId.', lines: [] }];
  if (isDemoSessionId(sessionId)) return [200, { ok: true, message: '', lines: demoLogs(sessionId) }];
  // Only background sessions have output to read: Claude Code's background service keeps it.
  // A finished one has none left (`claude logs` says it is not found).
  const live = liveSession(sessionId);
  if (live?.kind !== 'background') return [404, { ok: false, message: 'Only a running background session has output to show.', lines: [] }];
  return [200, await readLogs(live.id)];
}
