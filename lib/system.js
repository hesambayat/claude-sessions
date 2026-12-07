// Everything that starts another program lives here. Arguments are always passed as an
// array (never through a shell), and nothing here takes input from the web page.

import { execFile } from 'node:child_process';
import { lstat, open, readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import {
  parseAgents,
  parseAttachClients,
  parseEndedBackground,
  parsePsTree,
  parsePsTtys,
  parseTmuxPanes,
  pickTmuxClient,
  readStatusFile,
  readTranscriptTail,
  SESSION_ID,
  transcriptReader,
  treeMemory,
} from './sessions.js';

const CLAUDE_BIN = process.env.CS_CLAUDE_BIN || 'claude';
const TMUX_BIN = process.env.CS_TMUX_BIN || 'tmux';

/** A command's error as one short line for the page: its stderr, else its message. */
export function errorText(error, max = 300) {
  return String(error.stderr || error.message).trim().slice(0, max);
}

function run(file, args, timeout = 5000) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        // Both kept: some commands print good rows and still exit non-zero (ps with a gone pid).
        error.stdout = stdout;
        error.stderr = stderr;
        reject(error);
      } else {
        resolve(stdout);
      }
    });
  });
}

// Live sessions, and the background sessions that have finished (sessionId -> short id).
export async function listAgents() {
  const output = await run(CLAUDE_BIN, ['agents', '--json', '--all'], 15000);
  return { agents: parseAgents(output), endedBackground: parseEndedBackground(output) };
}

// Everything a poll needs from the process table, from one `ps` call, so the cost does not
// grow with the number of sessions:
// - ttys: pid -> its terminal;
// - attaches: terminals running `claude attach <target>`;
// - memory: resident memory of each of `pids`' process tree, in bytes.
// If ps fails, none of it is known.
export async function processTable(pids) {
  const output = await run('ps', ['-A', '-o', 'pid=,ppid=,rss=,tty=,command=']).catch(() => '');
  const rows = output
    .split('\n')
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/))
    .filter(Boolean);
  // Each parser reads the columns it was written for.
  const columns = (pick) => rows.map(pick).join('\n');
  return {
    ttys: parsePsTtys(columns((row) => `${row[1]} ${row[4]}`)),
    attaches: parseAttachClients(columns((row) => `${row[4]} ${row[5]}`)),
    memory: treeMemory(parsePsTree(columns((row) => `${row[1]} ${row[2]} ${row[3]}`)), pids),
  };
}

// No tmux server running is the normal case for someone not using tmux: report no panes.
export async function tmuxPanes() {
  const format = '#{pane_id}\t#{pane_tty}\t#{session_name}:#{window_index}.#{pane_index}';
  const output = await run(TMUX_BIN, ['list-panes', '-a', '-F', format]).catch(() => '');
  return parseTmuxPanes(output);
}

async function tmuxClientTty() {
  const output = await run(TMUX_BIN, ['list-clients', '-F', '#{client_activity}\t#{client_tty}']).catch(
    () => '',
  );
  return pickTmuxClient(output);
}

// The git HEAD file that governs a folder: `.git/HEAD` in it or the nearest folder above, or,
// in a worktree or submodule, the HEAD of the git dir its `.git` file names.
async function gitHeadFile(cwd) {
  for (let folder = cwd; ; folder = dirname(folder)) {
    const dotGit = join(folder, '.git');
    const info = await stat(dotGit).catch(() => null);
    if (info?.isDirectory()) return join(dotGit, 'HEAD');
    if (info?.isFile()) {
      const pointer = (await readFile(dotGit, 'utf8')).match(/^gitdir:\s*(.+)$/m);
      return pointer ? join(resolve(folder, pointer[1].trim()), 'HEAD') : null;
    }
    if (dirname(folder) === folder) return null;
  }
}

// Current branch of each distinct folder; a short commit id when HEAD is detached. Read from
// the HEAD file instead of starting git once or twice per folder on every poll. A folder
// that is not in a git repository is simply absent from the result.
export async function gitBranches(cwds) {
  const branches = new Map();
  await Promise.all(
    [...new Set(cwds)].filter(Boolean).map(async (cwd) => {
      try {
        const head = (await readFile(await gitHeadFile(cwd), 'utf8')).trim();
        const branch = head.match(/^ref:\s*refs\/heads\/(.+)$/)?.[1] ?? (/^[0-9a-f]{40,}$/.test(head) ? head.slice(0, 7) : '');
        if (branch) branches.set(cwd, branch);
      } catch {
        // Not a repository, or unreadable: no branch.
      }
    }),
  );
  return branches;
}

const PROJECTS_DIR = process.env.CS_PROJECTS_DIR || join(homedir(), '.claude', 'projects');
const TAIL_BYTES = 512 * 1024;
const transcriptPaths = new Map(); // sessionId -> file path, once found
const transcriptCache = new Map(); // sessionId -> { stamp, info }

async function findTranscript(sessionId) {
  if (transcriptPaths.has(sessionId)) return transcriptPaths.get(sessionId);
  // The id is used in a file name, so accept only the shape Claude Code produces.
  if (!SESSION_ID.test(sessionId)) return null;
  const projects = await readdir(PROJECTS_DIR).catch(() => []);
  for (const project of projects) {
    const candidate = join(PROJECTS_DIR, project, `${sessionId}.jsonl`);
    if (await stat(candidate).then((s) => s.isFile(), () => false)) {
      transcriptPaths.set(sessionId, candidate);
      return candidate;
    }
  }
  return null; // not cached: a brand-new session writes its transcript a moment later
}

async function readTail(path, size) {
  const length = Math.min(size, TAIL_BYTES);
  const file = await open(path, 'r');
  try {
    const { buffer } = await file.read(Buffer.alloc(length), 0, length, size - length);
    return buffer.toString('utf8');
  } finally {
    await file.close();
  }
}

// Model, effort, context size and last activity per session, read from the end of each
// transcript. A file is only re-read when its size or modification time changed.
export async function transcriptDetails(sessionIds) {
  const details = new Map();
  await Promise.all(
    sessionIds.map(async (sessionId) => {
      try {
        const path = await findTranscript(sessionId);
        if (!path) return;
        const { size, mtimeMs } = await stat(path);
        const stamp = `${size}:${mtimeMs}`;
        let cached = transcriptCache.get(sessionId);
        if (!cached || cached.stamp !== stamp) {
          // A tail with no model turn in it (one very large tool result) keeps the last known values.
          const info = readTranscriptTail(await readTail(path, size)) || cached?.info || null;
          cached = { stamp, info };
          transcriptCache.set(sessionId, cached);
        }
        details.set(sessionId, { ...cached.info, lastActiveAt: Math.round(mtimeMs) });
      } catch {
        // Unreadable transcript: the card shows without these details.
      }
    }),
  );
  // Only live sessions are kept. A path found for search (ended sessions) is found again when
  // asked for, so neither map grows for as long as the server runs.
  for (const map of [transcriptCache, transcriptPaths]) {
    for (const sessionId of map.keys()) if (!sessionIds.includes(sessionId)) map.delete(sessionId);
  }
  return details;
}

// ---- Disk use -----------------------------------------------------------------------------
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

// ---- Past sessions ------------------------------------------------------------------------

// transcript path -> { size, mtimeMs, offset, reader, entry }. A transcript only grows, so a
// changed one is read on from `offset` (the end of its last whole line); one that shrank or
// was replaced is read again from the start.
const pastIndex = new Map();
let indexing = null;

async function readFrom(path, offset) {
  const handle = await open(path, 'r');
  try {
    const { size } = await handle.stat();
    const buffer = Buffer.alloc(Math.max(0, size - offset));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

async function refreshPastIndex() {
  const seen = new Set();
  const projects = await readdir(PROJECTS_DIR).catch(() => []);
  for (const project of projects) {
    const names = await readdir(join(PROJECTS_DIR, project)).catch(() => []);
    for (const name of names) {
      // Top-level transcripts only: subagents keep theirs in a folder of the session's own.
      if (!SESSION_ID.test(name.slice(0, -'.jsonl'.length)) || !name.endsWith('.jsonl')) continue;
      const path = join(PROJECTS_DIR, project, name);
      seen.add(path);
      try {
        const { size, mtimeMs } = await stat(path);
        let item = pastIndex.get(path);
        if (item?.size === size && item.mtimeMs === mtimeMs) continue;
        if (!item || size < item.offset) item = { offset: 0, reader: transcriptReader() };
        const added = await readFrom(path, item.offset);
        // Only whole lines: a line being written now is read next time, complete.
        const end = added.lastIndexOf(10) + 1;
        item.reader.add(added.subarray(0, end).toString('utf8'));
        item.offset += end;
        const parsed = item.reader.result();
        item.entry = parsed && { ...parsed, sessionId: name.slice(0, -'.jsonl'.length), lastAt: Math.round(mtimeMs), path };
        Object.assign(item, { size, mtimeMs });
        pastIndex.set(path, item);
      } catch {
        // Unreadable or deleted meanwhile: left out of this search.
      }
    }
  }
  for (const path of pastIndex.keys()) if (!seen.has(path)) pastIndex.delete(path);
}

// Every session that left a transcript, ended or not, with the words of its conversation.
// Only what was added to a file since the last call is read. Claude Code deletes
// transcripts after cleanupPeriodDays (30 by default), so older sessions are gone.
export async function pastSessions() {
  indexing ??= refreshPastIndex().finally(() => {
    indexing = null;
  });
  await indexing;
  return [...pastIndex.values()].map((item) => item.entry).filter(Boolean);
}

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

const FOCUS_TERMINAL_TAB = `
on run argv
  set targetTty to item 1 of argv
  tell application "Terminal"
    repeat with w in windows
      repeat with t in tabs of w
        if (tty of t) is targetTty then
          if miniaturized of w then set miniaturized of w to false
          set selected tab of w to t
          set index of w to 1
          activate
          return "focused"
        end if
      end repeat
    end repeat
  end tell
  return "notfound"
end run`;

// Brings forward the Terminal.app tab that owns a tty. Terminal.app is only addressed when it
// is already running, so this never launches it.
async function terminalTab(tty) {
  if (!/^\/dev\/tty[\w.]+$/.test(tty)) return 'notfound';
  const running = await run('pgrep', ['-x', 'Terminal']).catch(() => '');
  if (!running.trim()) return 'notfound';
  return (await run('osascript', ['-e', FOCUS_TERMINAL_TAB, tty], 10000)).trim();
}

// Runs `claude <args>` in a new tmux window in `cwd`, in the tmux session of the most
// recently used client, then brings that window to the front the way a card's terminal is.
async function openInTmux(cwd, args) {
  const folder = await stat(cwd || '.').then((s) => s.isDirectory() && Boolean(cwd), () => false);
  if (!folder) return { ok: false, message: `Its folder is gone: ${cwd || 'not recorded'}.` };
  const clientTty = await tmuxClientTty();
  if (!clientTty) {
    return { ok: false, message: 'This opens a tmux window, and no terminal is attached to tmux. Run: tmux attach' };
  }
  const tmuxSession = (await run(TMUX_BIN, ['display-message', '-p', '-c', clientTty, '#{session_name}'])).trim();
  // Given as separate arguments, the command runs directly, never through a shell. PATH is
  // this server's, where `claude` is known to work.
  const pane = (
    await run(TMUX_BIN, [
      'new-window', '-P', '-F', '#{pane_id}', '-t', `${tmuxSession}:`, '-c', cwd,
      '-e', `PATH=${process.env.PATH || ''}`, '--', CLAUDE_BIN, ...args,
    ])
  ).trim();
  // started: the window exists now, whether or not it could be raised.
  const shown = await focusSession({ tty: clientTty, pane, location: `tmux ${tmuxSession} (new window)` }).catch(
    (error) => ({ ok: false, message: `Opened in tmux ${tmuxSession}, but could not switch to it: ${errorText(error)}` }),
  );
  return { ...shown, started: true };
}

// Opens an ended session again with `claude --resume <id>`. The caller must have checked that
// no live process holds the session: two processes on one session would both write to it.
export async function resumeSession(entry) {
  if (!SESSION_ID.test(entry.sessionId)) return { ok: false, message: 'Not a session id.' };
  return openInTmux(entry.cwd, ['--resume', entry.sessionId]);
}

// Shows a background session in a new tmux window with `claude attach <id>`. Attaching only
// connects a view to the process Claude Code's background service runs (and starts that again
// for a finished one), so it never makes a second process for a live session.
export async function attachSession({ id, cwd }) {
  if (!SESSION_ID.test(String(id))) return { ok: false, message: 'Not a session id.' };
  return openInTmux(cwd || homedir(), ['attach', id]);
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

// Brings the session's own terminal to the front. Never starts a second Claude process.
export async function focusSession(session) {
  if (!session.tty) {
    return { ok: false, message: 'This session has no terminal to bring forward.' };
  }

  let windowTty = session.tty;
  if (session.pane) {
    const clientTty = await tmuxClientTty();
    if (!clientTty) {
      return { ok: false, message: 'The session is in tmux, but no terminal is attached to tmux. Run: tmux attach' };
    }
    // A pane id as the target switches session, window and pane in one step. The pane can
    // have closed since the poll that found it.
    try {
      await run(TMUX_BIN, ['switch-client', '-c', clientTty, '-t', session.pane]);
    } catch {
      return { ok: false, message: `Its tmux pane is gone: ${session.location}.` };
    }
    windowTty = clientTty;
  }

  let result;
  try {
    result = await terminalTab(windowTty);
  } catch (error) {
    const denied = /-1743|not authori[sz]ed/i.test(errorText(error));
    return {
      ok: false,
      message: denied
        ? 'macOS blocked control of Terminal. Allow it under System Settings, Privacy & Security, Automation.'
        : `Could not reach Terminal: ${errorText(error)}`,
    };
  }
  if (result === 'focused') return { ok: true, message: `Focused ${session.location}.` };
  return {
    ok: Boolean(session.pane),
    message: session.pane
      ? `Switched tmux to ${session.location}. The window was not raised: only Terminal.app can be raised.`
      : `No Terminal.app tab owns ${session.location}. Only Terminal.app and tmux sessions can be focused.`,
  };
}
