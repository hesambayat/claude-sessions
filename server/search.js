// GET /api/search: past sessions matching a query, each with its live state if it has one.

import { DEMO_FINISHED_BACKGROUND, demoPast, demoSnapshot } from '../lib/demo.js';
import { diskDetails } from '../lib/disk.js';
import { pastSessions } from '../lib/past.js';
import { searchTranscripts } from '../lib/search.js';
import { HOME } from './config.js';
import { currentSnapshot, endedBackgroundId, pollOnce } from './snapshot.js';

/** The answer to a search. `demo` is the page's ?demo=<scene>, or null. */
export async function searchAnswer(searchParams, demo) {
  // The query is only ever compared with text: it never reaches a command or a path.
  const query = (searchParams.get('q') || '').slice(0, 200);
  const entries = demo !== null ? demoPast() : await pastSessions();
  if (demo === null && !currentSnapshot().polledAt) await pollOnce(); // the live state needs one reading
  const running = new Map((demo !== null ? demoSnapshot(demo) : currentSnapshot()).sessions.map((item) => [item.sessionId, item]));
  const { total, results } = searchTranscripts(entries, query);
  // Sizes as the cards show them: memory only while a process runs; disk for every
  // session that still has its transcript (measured for the shown results only).
  const ended = results.filter((result) => !running.has(result.sessionId)).map((result) => result.sessionId);
  const disks = demo !== null ? new Map(entries.map((entry) => [entry.sessionId, entry.diskBytes])) : await diskDetails(ended);
  return {
    total,
    indexed: entries.length,
    home: demo !== null ? '/Users/demo' : HOME,
    results: results.map((result) => {
      const session = running.get(result.sessionId);
      return {
        ...result,
        live: Boolean(session),
        attention: session?.attention ?? null, // its state now, as its card shows it
        background: session?.kind === 'background', // running under the background service
        // An ended background session: it reopens with attach and can be cleared off the list.
        finishedBackground: !session && (demo !== null ? DEMO_FINISHED_BACKGROUND.has(result.sessionId) : Boolean(endedBackgroundId(result.sessionId))),
        memoryBytes: session?.memoryBytes ?? null,
        diskBytes: session ? (session.diskBytes ?? null) : (disks.get(result.sessionId) ?? null),
      };
    }),
  };
}
