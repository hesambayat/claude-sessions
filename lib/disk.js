// Disk use per session, as `du` would count it.

import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { findTranscript } from './transcripts.js';

// A session's disk use is its transcript plus the folder of the same name beside it
// (subagent transcripts, saved tool results), counted as allocated blocks, like `du`.
// Only file metadata is read, never contents, and symbolic links are counted as themselves,
// never followed, so nothing outside the folder is reached.

const FOLDER_MAX_AGE_MS = 60_000;
const folderCache = new Map(); // folder path -> { stamp, at, bytes }

const onDisk = (stats) => (stats.blocks ?? 0) * 512;

async function folderBytes(folder) {
  let bytes = 0;
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) bytes += onDisk(await lstat(path).catch(() => ({}))) + (await folderBytes(path));
    else bytes += onDisk(await lstat(path).catch(() => ({})));
  }
  return bytes;
}

// Adding or removing a file changes the mtime of the folder that holds it, and Claude Code
// writes one level of subfolders (subagents/, tool-results/), so their mtimes are a cheap stamp
// that catches new files. A file that only grows (a subagent still writing) changes no folder
// mtime: the walk is repeated at least once a minute to catch that.
async function folderStamp(folder) {
  const entries = await readdir(folder, { withFileTypes: true });
  const dirs = entries.filter((entry) => entry.isDirectory()).map((entry) => join(folder, entry.name));
  const times = await Promise.all([folder, ...dirs].map((path) => lstat(path).then((s) => s.mtimeMs, () => 0)));
  return `${entries.length}:${times.join(',')}`;
}

async function sessionFolderBytes(folder) {
  // No folder is normal: a session with no subagents and no saved tool results. A link in its
  // place is not followed.
  const own = await lstat(folder).catch(() => null);
  if (!own?.isDirectory()) return 0;
  const stamp = await folderStamp(folder).catch(() => null);
  if (stamp === null) return 0;
  const cached = folderCache.get(folder);
  if (cached && cached.stamp === stamp && Date.now() - cached.at < FOLDER_MAX_AGE_MS) return cached.bytes;
  const bytes = onDisk(own) + (await folderBytes(folder));
  folderCache.set(folder, { stamp, at: Date.now(), bytes });
  return bytes;
}

// Bytes on disk per session. A session whose transcript cannot be found is absent.
export async function diskDetails(sessionIds) {
  const disks = new Map();
  await Promise.all(
    sessionIds.map(async (sessionId) => {
      try {
        const path = await findTranscript(sessionId);
        if (!path) return;
        const folder = path.slice(0, -'.jsonl'.length);
        disks.set(sessionId, onDisk(await lstat(path)) + (await sessionFolderBytes(folder)));
      } catch {
        // Gone meanwhile: the card shows without it.
      }
    }),
  );
  // Search measures ended sessions too, so the cache is kept by age rather than by this call.
  const now = Date.now();
  for (const [folder, cached] of folderCache) if (now - cached.at > FOLDER_MAX_AGE_MS * 10) folderCache.delete(folder);
  return disks;
}
