// The `claude` command: listing sessions, and acting on background ones. Its JSON output is
// read here and nowhere else.

import { SESSION_ID } from './ids.js';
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
