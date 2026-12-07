#!/usr/bin/env node
// claude-sessions: search every past Claude Code session from any terminal, and open one here.
//
//   claude-sessions [query]          a picker: type to search, enter opens, ^f forks
//   claude-sessions --list [query]   the matches as plain rows: id, when, title, folder
//   claude-sessions rm <id>...       moves sessions' transcripts to the Trash (lib/trash.js)
//
// Invariant: a session with a live process is never started a second time. Whether it runs is
// read again at the moment it is opened (not when the picker started): a live one is brought
// to the front where it runs (a background one with no terminal is attached here); only one
// with no process is resumed here. A fork is a new session, so it is safe either way.
// Needs no server: it reads the same files the board does (lib/past.js, lib/sessions.js).

import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { listRow, pickerLines } from '../cli/view.js';
import { CLAUDE_BIN } from '../lib/claude.js';
import { pastSessions } from '../lib/past.js';
import { errorText } from '../lib/run.js';
import { searchTranscripts } from '../lib/search.js';
import { readSessions } from '../lib/sessions.js';
import { trashSession } from '../lib/trash.js';
import { focusSession } from '../lib/windows.js';

const HOME = homedir();
const out = process.stdout;
const args = process.argv.slice(2);

const HELP = `Search every past Claude Code session, and open one here.

Usage:
  claude-sessions [query]          pick from the matches (newest first)
  claude-sessions --list [query]   print the matches: id, when, title, folder (tab-separated)
  claude-sessions rm <id>...       move sessions to the Trash (their transcripts; Finder's
                                   Put Back restores them). An id can be its first 8
                                   characters. A running session is never moved.
  claude-sessions --help           this help

In the picker:
  type          search titles, ids, folders, branches and the conversations
  up/down       move (also ^P/^N)
  enter         open: a running session comes to the front where it runs;
                an ended one resumes here, in its folder (claude --resume)
  ^F            fork: continue it here under a new id (claude --resume --fork-session)
  ^U            clear the query
  esc, ^C       quit

Claude Code deletes transcripts after cleanupPeriodDays (30 by default), so older
sessions are not found.
`;

if (args[0] === '--help' || args[0] === '-h' || args[0] === 'help') {
  out.write(HELP);
  process.exit(0);
}
if (args[0] === 'rm') {
  const ids = args.slice(1);
  if (!ids.length) {
    process.stderr.write('Usage: claude-sessions rm <id>...\n');
    process.exit(2);
  }
  // Which sessions run is read once, before any is moved; without a reading, none is.
  const reading = await readSessions().catch(() => null);
  if (!reading) {
    process.stderr.write('Cannot tell which sessions are running, so none was moved.\n');
    process.exit(1);
  }
  const live = new Set(reading.sessions.map((session) => session.sessionId));
  let failed = false;
  for (const id of ids) {
    const result = await trashSession(id, (sessionId) => live.has(sessionId));
    (result.ok ? out : process.stderr).write(`${result.message}\n`);
    failed ||= !result.ok;
  }
  process.exit(failed ? 1 : 0);
}

// A flag it does not know is a mistake, not a query to search for.
if (args[0]?.startsWith('-') && args[0] !== '--list') {
  process.stderr.write(`claude-sessions: unknown option ${args[0]}\n\n${HELP}`);
  process.exit(2);
}

const listing = args[0] === '--list';
const initialQuery = (listing ? args.slice(1) : args).join(' ');

if (listing || !process.stdin.isTTY || !out.isTTY) {
  const { results } = searchTranscripts(await pastSessions(), initialQuery);
  const now = Date.now();
  for (const result of results) out.write(`${listRow(result, { home: HOME, now })}\n`);
  process.exit(results.length ? 0 : 1);
}

// --- the picker ---

const picker = { query: initialQuery, selected: 0, entries: [], found: { total: 0, results: [] }, live: new Map(), message: '', busy: false };

const screen = {
  enter: () => out.write('\x1b[?1049h\x1b[?25l'),
  leave: () => out.write('\x1b[?25h\x1b[?1049l'),
  draw(lines) {
    out.write(`\x1b[H\x1b[2J${lines.join('\r\n')}`);
  },
};

function render() {
  screen.draw(
    pickerLines({
      ...picker.found,
      query: picker.query,
      indexed: picker.entries.length,
      selected: picker.selected,
      live: picker.live,
      width: out.columns || 80,
      height: out.rows || 24,
      home: HOME,
      now: Date.now(),
      message: picker.message,
    }),
  );
}

function search() {
  picker.found = searchTranscripts(picker.entries, picker.query, { limit: 200 });
  picker.selected = Math.min(picker.selected, Math.max(0, picker.found.results.length - 1));
}

// What runs now (lib/sessions.js readSessions); null when it could not be read.
const liveSessions = () => readSessions().catch(() => null);

function markLive(reading) {
  picker.live = new Map((reading?.sessions ?? []).map((session) => [session.sessionId, session.attention || 'running']));
}

// Leaves the picker; `message` is said on the terminal's own screen, after it.
function quit(code = 0, message = '') {
  process.stdin.setRawMode(false);
  screen.leave();
  if (message) out.write(`${message}\n`);
  process.exit(code);
}

// Runs `claude <args>` in this terminal, in `cwd`, and ends with its exit code. The picker
// leaves the screen first; ^C then belongs to claude, not to this process.
async function runHere(cwd, claudeArgs) {
  const folder = await stat(cwd || '').then((s) => s.isDirectory(), () => false);
  if (!folder) return say(`Its folder is gone: ${cwd || 'not recorded'}.`);
  process.stdin.removeAllListeners('data');
  process.stdin.setRawMode(false);
  process.stdin.pause();
  screen.leave();
  process.on('SIGINT', () => {});
  const child = spawn(CLAUDE_BIN, claudeArgs, { cwd, stdio: 'inherit' });
  child.on('error', (error) => {
    out.write(`Could not start claude: ${errorText(error)}\n`);
    process.exit(1);
  });
  child.on('exit', (code) => process.exit(code ?? 0));
}

function say(message) {
  picker.message = message;
  render();
}

// Opens the selected session (see the invariant at the top).
async function open({ fork = false } = {}) {
  const result = picker.found.results[picker.selected];
  if (!result || picker.busy) return;
  picker.busy = true;
  say(fork ? 'Forking…' : 'Opening…');
  const reading = await liveSessions();
  picker.busy = false;
  if (!reading) return say('Cannot tell whether it is running, so it was not opened.');
  markLive(reading);
  if (fork) return runHere(result.cwd, ['--resume', result.sessionId, '--fork-session']);
  const session = reading.sessions.find((item) => item.sessionId === result.sessionId);
  if (session) {
    // A background session no terminal shows: attach to it here.
    if (session.kind === 'background' && !session.tty) return runHere(session.cwd || HOME, ['attach', session.id]);
    const shown = await focusSession(session).catch((error) => ({ ok: false, message: errorText(error) }));
    if (shown.ok) quit(0, shown.message);
    return say(`It is running: ${shown.message}`);
  }
  // A finished background session reopens with attach, as its stop message says.
  const backgroundId = reading.endedBackground?.get?.(result.sessionId);
  if (backgroundId) return runHere(result.cwd || HOME, ['attach', backgroundId]);
  return runHere(result.cwd, ['--resume', result.sessionId]);
}

// Keys: one chunk can hold several (a paste), or one escape sequence.
function onKeys(chunk) {
  const keys = String(chunk);
  if (keys === '\x1b' || keys === '\x03') return quit(0); // esc, ^C
  if (keys === '\x1b[A' || keys === '\x10') return move(-1); // up, ^P
  if (keys === '\x1b[B' || keys === '\x0e') return move(1); // down, ^N
  if (keys === '\r') return open();
  if (keys === '\x06') return open({ fork: true }); // ^F
  if (keys.startsWith('\x1b')) return; // other escape sequences: not ours
  let changed = false;
  for (const key of keys) {
    if (key === '\x7f' || key === '\b') picker.query = Array.from(picker.query).slice(0, -1).join('');
    else if (key === '\x15') picker.query = ''; // ^U
    else if (key >= ' ') picker.query += key;
    else continue;
    changed = true;
  }
  if (!changed) return;
  picker.selected = 0;
  picker.message = '';
  search();
  render();
}

function move(step) {
  const count = picker.found.results.length;
  if (!count) return;
  picker.selected = (picker.selected + step + count) % count;
  picker.message = '';
  render();
}

screen.enter();
process.stdin.setRawMode(true);
process.stdin.resume();
process.on('exit', () => out.write('\x1b[?25h'));
say('Reading your sessions…');
const [entries, reading] = await Promise.all([pastSessions(), liveSessions()]);
picker.entries = entries;
markLive(reading);
picker.message = '';
search();
render();
process.stdin.on('data', onKeys);
out.on('resize', render);
