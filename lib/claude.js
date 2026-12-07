// The `claude` command: listing sessions, and acting on background ones. Its JSON output is
// read here and nowhere else.

import { realpath, stat } from 'node:fs/promises';
import { basename, delimiter, join } from 'node:path';
import { SESSION_ID } from './ids.js';
import { screenLines } from './screen.js';
import { errorText, run } from './run.js';

export const CLAUDE_BIN = process.env.CS_CLAUDE_BIN || 'claude';

// `claude agents --json` is a research preview, so every field is read defensively
// and all knowledge of its shape stays in this one function.
export function normalizeAgent(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.sessionId !== 'string') return null;
  const waitingFor = typeof raw.waitingFor === 'string' && raw.waitingFor ? raw.waitingFor : null;
  const status = typeof raw.status === 'string' ? raw.status : 'unknown';
  const state = typeof raw.state === 'string' ? raw.state : null;

  let attention = 'idle';
  if (waitingFor || status === 'waiting' || state === 'blocked') attention = 'needs_you';
  else if (status === 'busy') attention = 'running';

  return {
    sessionId: raw.sessionId,
    // The short id `claude attach`, `stop` and `rm` take.
    id: typeof raw.id === 'string' && SESSION_ID.test(raw.id) ? raw.id : raw.sessionId.slice(0, 8),
    name: typeof raw.name === 'string' && raw.name ? raw.name : raw.sessionId.slice(0, 8),
    cwd: typeof raw.cwd === 'string' ? raw.cwd : '',
    kind: typeof raw.kind === 'string' ? raw.kind : 'unknown',
    pid: Number.isInteger(raw.pid) ? raw.pid : null,
    startedAt: typeof raw.startedAt === 'number' ? raw.startedAt : null,
    status,
    state,
    waitingFor,
    attention,
  };
}

// `--all` also lists background sessions that have finished: no process and state "done".
// The board shows live sessions only (an ended one is found and reopened through search).
const isEnded = (raw) => raw?.state === 'done' || (!Number.isInteger(raw?.pid) && typeof raw?.status !== 'string');

export function parseAgents(json) {
  const list = JSON.parse(json);
  if (!Array.isArray(list)) throw new Error('claude agents --json did not return a list');
  return list.filter((raw) => !isEnded(raw)).map(normalizeAgent).filter(Boolean);
}

// The background sessions that have finished, sessionId -> short id. Such a session is
// opened again with `claude attach <id>`, not `claude --resume`.
export function parseEndedBackground(json) {
  const ended = new Map();
  const list = JSON.parse(json);
  if (!Array.isArray(list)) return ended;
  for (const raw of list) {
    const agent = isEnded(raw) ? normalizeAgent(raw) : null;
    if (agent?.kind === 'background') ended.set(agent.sessionId, agent.id);
  }
  return ended;
}

// Live sessions, and the background sessions that have finished (sessionId -> short id).
export async function listAgents() {
  const output = await run(CLAUDE_BIN, ['agents', '--json', '--all'], 15000);
  return { agents: parseAgents(output), endedBackground: parseEndedBackground(output) };
}

// Stops a background session with `claude stop <id>`. Its conversation is kept.
export async function stopSession({ id, name }) {
  if (!SESSION_ID.test(String(id))) return { ok: false, message: 'Not a session id.' };
  try {
    await run(CLAUDE_BIN, ['stop', id], 15000);
    return { ok: true, message: `Stopped ${name}. Its conversation is kept: search finds it.` };
  } catch (error) {
    return { ok: false, message: `Could not stop ${name}: ${errorText(error, 200)}` };
  }
}

// ---- Background sessions --------------------------------------------------------------------
// Each takes the short id `claude agents` printed for the session, checked against SESSION_ID
// before it reaches the command line.

/** Starts a background session in `cwd` with `claude --bg`, with `prompt` as its first message. */
export async function startBackground({ cwd, prompt }) {
  try {
    // `--` ends the options: a prompt that starts with "-" is still a prompt.
    const output = await run(CLAUDE_BIN, ['--bg', ...(prompt ? ['--', prompt] : [])], 30000, { cwd });
    const said = plainText(output).split('\n').find((line) => line.trim()) || '';
    return { ok: true, message: `Started in the background.${said ? ` ${said.trim()}` : ''}` };
  } catch (error) {
    return { ok: false, message: `Could not start it: ${errorText(error, 200)}` };
  }
}

/** The latest terminal output of a background session (`claude logs`), as plain lines. */
export async function readLogs(id) {
  if (!SESSION_ID.test(String(id))) return { ok: false, message: 'Not a session id.', lines: [] };
  try {
    return { ok: true, message: '', lines: logLines(await run(CLAUDE_BIN, ['logs', id], 10000)) };
  } catch (error) {
    return { ok: false, message: `Could not read its output: ${errorText(error, 200)}`, lines: [] };
  }
}

/** Takes a finished background session off the list (`claude rm`). Its conversation is kept. */
export async function removeSession({ id, name }) {
  if (!SESSION_ID.test(String(id))) return { ok: false, message: 'Not a session id.' };
  try {
    await run(CLAUDE_BIN, ['rm', id], 30000);
    return { ok: true, message: `Cleared ${name} from the background list. Its conversation is kept.` };
  } catch (error) {
    // `claude rm` refuses when it is not safe (unpushed commits in its worktree) and says why.
    return { ok: false, message: `Not cleared: ${errorText(error, 240)}` };
  }
}

/** Restarts every background session on the installed Claude Code (`claude respawn --all`). */
export async function respawnAll() {
  try {
    await run(CLAUDE_BIN, ['respawn', '--all'], 120000);
    return { ok: true, message: 'Restarted the background sessions on the installed Claude Code.' };
  } catch (error) {
    return { ok: false, message: `Could not restart them: ${errorText(error, 200)}` };
  }
}

// ---- The installed Claude Code ----------------------------------------------------------------

/**
 * Where the `claude` this server runs lives, its version and when it was installed. The
 * native installer keeps one file per version and points `claude` at the newest, so a
 * session started before `installedAt` runs an older version. Null when it cannot be found.
 */
export async function installedClaude() {
  const candidates = CLAUDE_BIN.includes('/')
    ? [CLAUDE_BIN]
    : String(process.env.PATH || '').split(delimiter).filter(Boolean).map((dir) => join(dir, CLAUDE_BIN));
  for (const candidate of candidates) {
    try {
      const path = await realpath(candidate);
      const { mtimeMs } = await stat(path);
      const name = basename(path);
      return { installedAt: Math.round(mtimeMs), version: /^\d+\.\d+\.\d+$/.test(name) ? name : null };
    } catch {
      // Not in this folder of PATH.
    }
  }
  return null;
}

/** `claude doctor`'s report: the lines worth a look, none when it found nothing. */
export async function doctorReport() {
  // It prints its report and exits; a failing check can make it exit non-zero with the report.
  const output = await run(CLAUDE_BIN, ['doctor'], 60000).catch((error) => {
    if (error.stdout) return error.stdout;
    throw error;
  });
  return doctorConcerns(output);
}

// ---- Reading terminal output --------------------------------------------------------------------

// Escape sequences in a terminal's output: colours, cursor moves, window titles.
const ESCAPES = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]/g;

/** Terminal output as plain text: no escape sequences, and of a line redrawn with \r only its last state. */
export function plainText(text) {
  return String(text)
    .replace(ESCAPES, '')
    .split('\n')
    .map((line) => line.split('\r').filter(Boolean).pop() ?? '')
    .join('\n');
}

const LOG_LINES = 200;

/** The last LOG_LINES lines of a session's output, without trailing blank lines or control characters. */
export function logLines(text) {
  // `claude logs` is a screen's raw output (cursor moves, redraws): replayed, not split.
  const lines = screenLines(text);
  while (lines.length && !lines.at(-1)) lines.pop();
  return lines.slice(-LOG_LINES);
}

/**
 * The lines of a `claude doctor` report worth a look: checks that failed or warn. Its format is
 * for people and may change, so this reads it loosely, and a report it cannot read yields none.
 */
// Doctor's own verdict wins: when it says no issues were found, lines such as "Last update
// attempt: failed" are history, not a problem now, and nothing is shown.
export function doctorConcerns(text) {
  const plain = plainText(text);
  if (/no (installation )?issues found/i.test(plain)) return [];
  return plain
    .split('\n')
    .map((line) => line.replace(/^[\s\-•*]+/, '').trim())
    .filter((line) => /\b(fail(ed|s|ing)?|error|warning|outdated|missing|broken|invalid)\b/i.test(line));
}
