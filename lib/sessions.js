// The board's sessions: what `claude agents` lists, tied to the terminal that shows each one
// and given the details its card shows. One reading per poll.

import { installedClaude, listAgents } from './claude.js';
import { cmuxPanes } from './cmux.js';
import { diskDetails } from './disk.js';
import { gitBranches } from './git.js';
import { processTable } from './processes.js';
import { remoteDetails } from './remote.js';
import { statusDetails } from './statusline.js';
import { tmuxPanes } from './tmux.js';
import { transcriptDetails } from './transcripts.js';

// Live sessions, each with where it runs and its card details, and the background sessions
// that have finished (sessionId -> short id). Throws when `claude agents` cannot be read.
export async function readSessions() {
  const { agents, endedBackground } = await listAgents();
  const sessionIds = agents.map((agent) => agent.sessionId);
  const pids = agents.map((agent) => agent.pid).filter(Boolean);
  const [{ ttys, attaches, memory }, panes, cmux, branches, transcripts, statuses, disks, installed, remote] = await Promise.all([
    processTable(pids),
    tmuxPanes(),
    cmuxPanes(),
    gitBranches(agents.map((agent) => agent.cwd)),
    transcriptDetails(sessionIds),
    statusDetails(sessionIds),
    diskDetails(sessionIds),
    installedClaude(),
    remoteDetails(pids),
  ]);
  const located = locate(agents, ttys, panes, attaches, cmux);
  // Unsorted: the page orders cards itself (public/view/states.js boardOrder).
  const sessions = olderClaude(withDetails(located, branches, transcripts, statuses, memory, disks), installed).map((session) => ({
    ...session,
    remoteUrl: remote.get(session.pid) || null, // Remote Control is on: its claude.ai/code address
  }));
  return { sessions, endedBackground, claudeVersion: installed?.version ?? null };
}

// Marks background sessions that started before the installed Claude Code was: they still run
// the version they started with, until `claude respawn` restarts them. Only background ones:
// an interactive session is restarted by whoever runs it.
export function olderClaude(sessions, installed) {
  return sessions.map((session) => ({
    ...session,
    olderClaude: Boolean(installed) && session.kind === 'background' && Number.isFinite(session.startedAt) && session.startedAt < installed.installedAt,
  }));
}

// Whether an attach target names this session, by the rules `claude attach` uses.
function attachNames(target, session) {
  const wanted = target.toLowerCase();
  return (
    wanted === session.id.toLowerCase() ||
    wanted === session.sessionId.toLowerCase() ||
    (wanted.length >= 4 && session.sessionId.toLowerCase().startsWith(wanted)) ||
    String(session.name || '').toLowerCase().includes(wanted)
  );
}

// Invariant: a card may only point at a terminal that shows this very session: the tty of
// its own live pid, or, for a background session, the tty of a `claude attach` naming it
// and no other live session. (A background session's own tty belongs to Claude Code's
// background service and no window ever shows it.) Derived on every poll, never stored or
// sent by the page.
export function locate(sessions, ttys, panes, attaches = [], cmuxPanes = new Map()) {
  return sessions.map((session) => {
    let tty = session.pid ? ttys.get(session.pid) || null : null;
    if (session.kind === 'background') {
      const client = attaches.find(
        (item) => attachNames(item.target, session) && sessions.filter((other) => attachNames(item.target, other)).length === 1,
      );
      tty = client ? client.tty : null;
    }
    const pane = tty ? panes.get(tty) || null : null;
    // tmux runs inside a terminal, so a tmux pane is the more exact place; else a cmux pane.
    const cmux = tty && !pane ? cmuxPanes.get(tty) || null : null;
    return {
      ...session,
      tty,
      pane: pane ? pane.id : null,
      cmux: cmux ? { workspace: cmux.workspace, pane: cmux.pane, surface: cmux.surface } : null,
      location: pane ? `tmux ${pane.label}` : cmux ? `cmux ${cmux.label}` : tty ? tty.replace('/dev/', '') : null,
    };
  });
}

// Adds the optional card details. Each is null when it could not be read: a card must still
// render for a session with no git repository or no readable transcript.
// Memory (bytes) is keyed by pid, disk (bytes) by session id.
export function withDetails(sessions, branches, transcripts, statuses = new Map(), memory = new Map(), disks = new Map()) {
  return sessions.map((session) => {
    const transcript = transcripts.get(session.sessionId) || {};
    const status = statuses.get(session.sessionId) || {};
    return {
      ...session,
      branch: branches.get(session.cwd)?.branch || null,
      worktree: Boolean(branches.get(session.cwd)?.worktree),
      model: transcript.model || null,
      effort: transcript.effort || null,
      contextTokens: transcript.contextTokens ?? null,
      contextPercent: status.contextPercent ?? null,
      lastText: transcript.lastText ?? null,
      lastActiveAt: transcript.lastActiveAt ?? null,
      // Two significant figures: RSS moves by a few MB every poll, and an exact number would
      // make every snapshot new, so the server would push one to the page every few seconds.
      memoryBytes: session.pid && memory.has(session.pid) ? Number(memory.get(session.pid).toPrecision(2)) : null,
      diskBytes: disks.get(session.sessionId) ?? null,
    };
  });
}
