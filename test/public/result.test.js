import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardView } from '../../public/view/card.js';
import { resultView } from '../../public/view/result.js';

const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const base = {
  sessionId: 's1',
  name: 'checkout-api',
  cwd: '/Users/demo/Projects/backend',
  kind: 'interactive',
  attention: 'needs_you',
  waitingFor: 'permission prompt',
  tty: '/dev/ttys012',
  location: 'tmux work:2.0',
  branch: 'fix/TK-412',
  model: 'claude-opus-5-5',
  effort: 'high',
  contextTokens: 412_300,
  contextPercent: 41,
  memoryBytes: 412 * 1024 * 1024,
  diskBytes: 38 * 1024 * 1024,
  startedAt: NOW - 180 * MINUTE,
  lastActiveAt: NOW - 2 * MINUTE,
};
const view = (fields = {}) => cardView({ ...base, ...fields }, { home: '/Users/demo', now: NOW });


test('search result: snippet in three parts, meta line, and what a press does', () => {
  const result = {
    sessionId: 'abc12345-0000', title: 'refund spike', cwd: '/Users/demo/Projects/backend', branch: 'dev',
    lastAt: NOW - 3 * 3_600_000, matches: 2, live: false,
    snippet: { before: '…use banker’s ', match: 'Rounding', after: ' for refunds' },
  };
  const row = resultView(result, { home: '/Users/demo', now: NOW });
  assert.deepEqual([row.before, row.hit, row.after], ["…USE BANKER'S ", 'ROUNDING ', 'FOR REFUNDS']);
  assert.equal(row.meta, '~/PROJECTS/BACKEND · ⎇ DEV · 2 MATCHES');
  assert.equal(row.seen, '3H AGO');
  assert.equal(row.usage, '');
  assert.equal(row.shortId, 'ABC1234');
  const sized = resultView({ ...result, memoryBytes: 412 * 2 ** 20, diskBytes: 38 * 2 ** 20 }, { now: NOW });
  assert.equal(sized.usage, '▦ 412M · 🖴 38M');
  assert.deepEqual(sized.sizes, [{ text: '▦ 412M', level: 'low' }, { text: '🖴 38M', level: 'low' }]);
  const big = resultView({ ...result, memoryBytes: 2 * 2 ** 30, diskBytes: 120 * 2 ** 20 }, { now: NOW });
  assert.deepEqual(big.sizes.map((size) => size.level), ['high', 'mid']);
  assert.match(sized.label, /Memory 412MB, disk 38MB\./);
  assert.match(row.label, /new tmux window/);
  const live = resultView({ ...result, live: true, attention: 'running', matches: 1, title: '', snippet: null }, { home: '/Users/demo', now: NOW });
  assert.equal(live.name, 'abc12345');
  assert.equal(live.state, 'running');
  assert.equal(live.meta, '~/PROJECTS/BACKEND · ⎇ DEV · RUNNING');
  const waiting = resultView({ ...result, live: true, attention: 'needs_you' }, { home: '/Users/demo', now: NOW });
  assert.match(waiting.meta, / · NEEDS YOU$/);
  assert.match(waiting.label, /^[^.]*\. Needs you: press/);
  assert.equal(resultView(result, { now: NOW }).state, null);
  assert.equal(live.hit, '');
  assert.match(live.label, /bring its terminal/);
});

test('search result actions: fork always; clear for finished background ones, log for running ones', () => {
  const ended = { sessionId: 'e1', title: 'old work', live: false };
  assert.deepEqual(resultView(ended).actions, ['fork']);
  assert.deepEqual(resultView({ ...ended, live: true, attention: 'running' }).actions, ['fork']);
  assert.deepEqual(resultView({ ...ended, finishedBackground: true }).actions, ['clear', 'fork']);
  const running = resultView({ ...ended, live: true, attention: 'running', background: true });
  assert.deepEqual(running.actions, ['log', 'fork']);
  assert.match(running.label, /bring its terminal/);
});
