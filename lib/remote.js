// Whether Remote Control is on in a session, from the file Claude Code keeps per running
// process: ~/.claude/sessions/<pid>.json. While Remote Control is on it holds the session's
// claude.ai/code id as `bridgeSessionId`. That file is internal to Claude Code and may
// change; all knowledge of it is here.

import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const SESSIONS_DIR = process.env.CS_CLAUDE_SESSIONS_DIR || join(homedir(), '.claude', 'sessions');
const BRIDGE_ID = /^session_[A-Za-z0-9]+$/;

// pid -> the claude.ai/code address of the session, for the sessions with Remote Control on.
export async function remoteDetails(pids) {
  const remote = new Map();
  await Promise.all(
    pids.map(async (pid) => {
      if (!Number.isInteger(pid) || pid <= 0) return;
      const text = await readFile(join(SESSIONS_DIR, `${pid}.json`), 'utf8').catch(() => null);
      const url = text && readRemoteUrl(text);
      if (url) remote.set(pid, url);
    }),
  );
  return remote;
}

// The claude.ai/code address in a session file, or null when Remote Control is off (or the
// file is caught mid-write). Built here from a checked id, never taken from the file whole.
export function readRemoteUrl(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    return null;
  }
  const id = file?.bridgeSessionId;
  return typeof id === 'string' && BRIDGE_ID.test(id) ? `https://claude.ai/code/${id}` : null;
}
