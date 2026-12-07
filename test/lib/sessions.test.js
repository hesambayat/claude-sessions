import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeAgent } from '../../lib/claude.js';
import { parseTmuxPanes } from '../../lib/tmux.js';
import { locate, olderClaude, withDetails } from '../../lib/sessions.js';

const agent = (overrides = {}) => ({
  pid: 100,
  cwd: '/work/app',
  kind: 'interactive',
  startedAt: 1000,
  sessionId: 'aaaaaaaa-0000-0000-0000-000000000000',
  name: 'app',
  status: 'idle',
  ...overrides,
});


test('locate ties a session to the pane that owns its pid tty, and to nothing else', () => {
  const sessions = [
    normalizeAgent(agent({ pid: 1, sessionId: 'in-tmux-0000' })),
    normalizeAgent(agent({ pid: 2, sessionId: 'in-terminal-0000' })),
    normalizeAgent(agent({ pid: 3, sessionId: 'no-terminal-0000' })),
  ];
  const ttys = new Map([
    [1, '/dev/ttys020'],
    [2, '/dev/ttys012'],
  ]);
  const panes = parseTmuxPanes('%3\t/dev/ttys020\twork:1.0\n%9\t/dev/ttys099\tother:1.0\n');
  const [inTmux, inTerminal, detached] = locate(sessions, ttys, panes);

  assert.equal(inTmux.pane, '%3');
  assert.equal(inTmux.location, 'tmux work:1.0');
  assert.equal(inTerminal.pane, null);
  assert.equal(inTerminal.location, 'ttys012');
  assert.equal(detached.tty, null);
  assert.equal(detached.location, null);
});


test('withDetails adds the context percent only for sessions that have one', () => {
  const sessions = [normalizeAgent(agent({ sessionId: 'a-0000' })), normalizeAgent(agent({ sessionId: 'b-0000' }))];
  const [a, b] = withDetails(sessions, new Map(), new Map(), new Map([['a-0000', { contextPercent: 0 }]]));
  assert.equal(a.contextPercent, 0);
  assert.equal(b.contextPercent, null);
});

test('withDetails adds what is known and leaves the rest null', () => {
  const sessions = [
    normalizeAgent(agent({ sessionId: 'known-0000', cwd: '/work/app' })),
    normalizeAgent(agent({ sessionId: 'unknown-0000', cwd: '/tmp/scratch' })),
  ];
  const branches = new Map([['/work/app', { branch: 'staging', worktree: true }]]);
  const transcripts = new Map([
    ['known-0000', { model: 'claude-fable-5-2', effort: 'high', contextTokens: 0, lastActiveAt: 5 }],
  ]);
  const disks = new Map([['known-0000', 4096]]);
  const [known, unknown] = withDetails(sessions, branches, transcripts, new Map(), new Map(), disks);
  assert.equal(known.branch, 'staging');
  assert.equal(known.worktree, true);
  assert.equal(unknown.worktree, false);
  assert.equal(known.diskBytes, 4096);
  assert.equal(unknown.diskBytes, null);
  assert.equal(known.model, 'claude-fable-5-2');
  assert.equal(known.contextTokens, 0);
  assert.equal(known.lastActiveAt, 5);
  assert.deepEqual(
    [unknown.branch, unknown.model, unknown.effort, unknown.contextTokens, unknown.lastActiveAt],
    [null, null, null, null, null],
  );
});

test('withDetails takes memory by pid, and none for a session without one', () => {
  const sessions = [normalizeAgent(agent({ pid: 100 })), normalizeAgent(agent({ pid: 200 })), normalizeAgent(agent({ pid: null }))];
  const [a, b, c] = withDetails(sessions, new Map(), new Map(), new Map(), new Map([[100, 0], [200, 5]]));
  assert.deepEqual([a.memoryBytes, b.memoryBytes, c.memoryBytes], [0, 5, null]);
});

test('withDetails rounds memory to two figures, so small RSS changes do not make a new snapshot', () => {
  const [session] = withDetails([{ sessionId: 's', pid: 7, cwd: '/w' }], new Map(), new Map(), new Map(), new Map([[7, 588_906_496]]));
  assert.equal(session.memoryBytes, 590_000_000);
  const [steady] = withDetails([{ sessionId: 's', pid: 7, cwd: '/w' }], new Map(), new Map(), new Map(), new Map([[7, 592_000_000]]));
  assert.equal(steady.memoryBytes, session.memoryBytes);
});

test('locate: a background session is where `claude attach` shows it, never the service tty', () => {
  const bg = (overrides) => ({ ...normalizeAgent(agent({ kind: 'background', status: 'busy', ...overrides })) });
  const sessions = [
    bg({ pid: 1, id: 'bbbb2222', sessionId: 'bbbb2222-0000', name: 'claude-sessions' }),
    bg({ pid: 2, id: '11112222', sessionId: '11112222-0000', name: 'claude-sessions-two' }),
    bg({ pid: 3, id: '33334444', sessionId: '33334444-0000', name: 'report' }),
  ];
  const ttys = new Map([[1, '/dev/ttys005'], [2, '/dev/ttys006'], [3, '/dev/ttys007']]);
  const panes = parseTmuxPanes('%1\t/dev/ttys002\tagents:0.0\n');
  const attaches = [
    { tty: '/dev/ttys002', target: 'bbbb2222' },
    { tty: '/dev/ttys008', target: 'claude-sessions' }, // names two sessions: points at neither
  ];
  const [first, second, third] = locate(sessions, ttys, panes, attaches);
  assert.deepEqual([first.tty, first.pane, first.location], ['/dev/ttys002', '%1', 'tmux agents:0.0']);
  assert.deepEqual([second.tty, second.location], [null, null]);
  assert.deepEqual([third.tty, third.location], [null, null]);
  // An interactive session keeps its own tty.
  const [own] = locate([normalizeAgent(agent({ pid: 1 }))], ttys, panes, attaches);
  assert.equal(own.tty, '/dev/ttys005');
});

test('olderClaude marks background sessions started before the installed Claude Code', () => {
  const installed = { installedAt: 2000, version: '2.1.337' };
  const [before, after, interactive, unknown] = olderClaude(
    [
      { kind: 'background', startedAt: 1000 },
      { kind: 'background', startedAt: 3000 },
      { kind: 'interactive', startedAt: 1000 },
      { kind: 'background', startedAt: null },
    ],
    installed,
  );
  assert.deepEqual([before.olderClaude, after.olderClaude, interactive.olderClaude, unknown.olderClaude], [true, false, false, false]);
  assert.equal(olderClaude([{ kind: 'background', startedAt: 1 }], null)[0].olderClaude, false);
});

test('locate: a session in a cmux pane says so, and tmux wins when both know the tty', () => {
  const sessions = [normalizeAgent(agent({ pid: 7, sessionId: 'in-cmux-00000' })), normalizeAgent(agent({ pid: 8, sessionId: 'in-both-00000' }))];
  const ttys = new Map([[7, '/dev/ttys026'], [8, '/dev/ttys030']]);
  const tmux = parseTmuxPanes('%9\t/dev/ttys030\twork:1.0\n');
  const cmux = new Map([
    ['/dev/ttys026', { workspace: 'workspace:1', pane: 'pane:1', surface: 'surface:1', label: 'claude-sessions' }],
    ['/dev/ttys030', { workspace: 'workspace:2', pane: 'pane:2', label: 'other' }],
  ]);
  const [inCmux, inBoth] = locate(sessions, ttys, tmux, [], cmux);
  assert.equal(inCmux.location, 'cmux claude-sessions');
  assert.deepEqual(inCmux.cmux, { workspace: 'workspace:1', pane: 'pane:1', surface: 'surface:1' });
  assert.equal(inBoth.location, 'tmux work:1.0');
  assert.equal(inBoth.cmux, null);
});
