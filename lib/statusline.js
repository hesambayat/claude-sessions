// Context percent, from the files the status line script writes (see README, "Context
// percent"). Claude Code itself computes the number, so it is exact for the session's window.

import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { SESSION_ID } from './ids.js';

const STATUS_DIR = process.env.CS_STATUS_DIR || join(homedir(), '.claude-sessions', 'status');
// Context percent per session, from the files the status line script writes. A session whose
// status line has not drawn yet (or a setup without the script change) is simply absent.
export async function statusDetails(sessionIds) {
  const statuses = new Map();
  await Promise.all(
    sessionIds.map(async (sessionId) => {
      if (!SESSION_ID.test(sessionId)) return;
      const text = await readFile(join(STATUS_DIR, `${sessionId}.json`), 'utf8').catch(() => null);
      const status = text && readStatusFile(text);
      if (status) statuses.set(sessionId, status);
    }),
  );
  return statuses;
}

// Reads the file the status line script writes for a session (see README, "Context percent").
// Claude Code itself computes the percentage, so it is exact for whatever window the session has.
export function readStatusFile(text) {
  let status;
  try {
    status = JSON.parse(text);
  } catch {
    return null; // caught mid-write or damaged: treated as absent
  }
  const percent = status?.context_window?.used_percentage;
  if (typeof percent !== 'number' || !Number.isFinite(percent)) return null;
  return { contextPercent: Math.min(100, Math.max(0, Math.round(percent))) };
}
