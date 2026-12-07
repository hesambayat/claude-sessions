// Moving a session's transcript to the Trash (`claude-sessions rm`). The files are the
// transcript (<id>.jsonl) and its folder (<id>/: subagent transcripts, large tool results), in
// the project folder it ran in. Put Back in Finder restores them.
// Invariant: only the files of exactly one session, found by a prefix of its id at least
// MIN_PREFIX long, and never while it runs: Claude Code would keep writing into the Trash.

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { errorText, run } from './run.js';
import { PROJECTS_DIR } from './transcripts.js';

export const MIN_PREFIX = 8; // as long as the short ids the board shows
const FULL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TRASH_BIN = '/usr/bin/trash'; // macOS 15 and newer

/**
 * The sessions whose id starts with `prefix`, from a listing of each project folder
 * ({ dir, names }): sessionId -> the paths that are its files.
 */
export function sessionFiles(listings, prefix) {
  const found = new Map();
  const wanted = prefix.toLowerCase();
  for (const { dir, names } of listings) {
    for (const name of names) {
      const id = name.endsWith('.jsonl') ? name.slice(0, -'.jsonl'.length) : name;
      if (!FULL_ID.test(id) || !id.toLowerCase().startsWith(wanted)) continue;
      found.set(id, [...(found.get(id) ?? []), join(dir, name)]);
    }
  }
  return found;
}

async function projectListings() {
  const dirs = await readdir(PROJECTS_DIR, { withFileTypes: true }).catch(() => []);
  return Promise.all(
    dirs
      .filter((entry) => entry.isDirectory())
      .map(async (entry) => {
        const dir = join(PROJECTS_DIR, entry.name);
        return { dir, names: await readdir(dir).catch(() => []) };
      }),
  );
}

/**
 * Moves one session's files to the Trash. `isLive(sessionId)` says whether it runs now.
 * Resolves to { ok, message }.
 */
export async function trashSession(prefix, isLive) {
  if (!/^[0-9a-f-]+$/i.test(prefix) || prefix.replace(/-/g, '').length < MIN_PREFIX) {
    return { ok: false, message: `not a session id (at least ${MIN_PREFIX} characters of one): ${prefix}` };
  }
  const found = sessionFiles(await projectListings(), prefix);
  if (found.size === 0) return { ok: false, message: `not found: ${prefix}` };
  if (found.size > 1) return { ok: false, message: `${prefix} matches ${found.size} sessions: ${[...found.keys()].join(', ')}` };
  const [[sessionId, paths]] = found;
  if (isLive(sessionId)) return { ok: false, message: `still running, not trashed: ${sessionId}` };
  try {
    await run(TRASH_BIN, paths);
  } catch (error) {
    return { ok: false, message: `could not trash ${sessionId}: ${errorText(error)}` };
  }
  return { ok: true, message: `trashed: ${sessionId}` };
}
