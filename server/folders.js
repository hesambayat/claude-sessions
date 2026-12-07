// The folders a new session can start in: those a live or past session ran in. The page can
// only pick from these, so a folder name typed into the page never reaches a command line.

import { stat } from 'node:fs/promises';
import { pastSessions } from '../lib/past.js';
import { currentSnapshot } from './snapshot.js';

const MAX_FOLDERS = 40;

/** Each folder once, at its latest use, most recent first: [[cwd, lastAt]]. */
export function latestFolders(uses) {
  const latest = new Map();
  for (const { cwd, at } of uses) {
    if (cwd && (latest.get(cwd) ?? -1) < (at || 0)) latest.set(cwd, at || 0);
  }
  return [...latest].sort((a, b) => b[1] - a[1]);
}

/** Known folders that still exist, most recently used first: [{ cwd, lastAt }]. */
export async function knownFolders() {
  const sorted = latestFolders([
    ...currentSnapshot().sessions.map((session) => ({ cwd: session.cwd, at: session.lastActiveAt || Date.now() })),
    ...(await pastSessions()).map((entry) => ({ cwd: entry.cwd, at: entry.lastAt })),
  ]).slice(0, MAX_FOLDERS * 2);
  const present = await Promise.all(sorted.map(([cwd]) => stat(cwd).then((s) => s.isDirectory(), () => false)));
  return sorted.filter((_, index) => present[index]).slice(0, MAX_FOLDERS).map(([cwd, lastAt]) => ({ cwd, lastAt }));
}
