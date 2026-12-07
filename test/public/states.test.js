import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoSnapshot } from '../../lib/demo.js';
import { boardOrder, canOpen, countStates, onBoard, stateOf } from '../../public/view/states.js';
import { cardView } from '../../public/view/card.js';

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


test('states are counted, and an unknown one counts as idle', () => {
  assert.deepEqual(countStates(demoSnapshot('mixed', NOW).sessions), { needs_you: 3, running: 3, idle: 6 });
  assert.equal(stateOf({ attention: 'constructor' }), 'idle');
  assert.deepEqual(countStates([{ attention: 'something-new' }]), { needs_you: 0, running: 0, idle: 1 });
});

test('board order: state first, then the most recently active', () => {
  const at = (sessionId, attention, lastActiveAt) => ({ sessionId, attention, lastActiveAt, pane: '%1' });
  const order = boardOrder([at('a', 'idle', 9), at('b', 'running', 1), at('c', 'needs_you', 2), at('d', 'running', 5), at('e', 'idle', 10)]);
  assert.deepEqual(order.map((session) => session.sessionId), ['c', 'd', 'b', 'e', 'a']);
});

test('board: idle sessions show only when they can be opened', () => {
  assert.equal(onBoard({ attention: 'idle', tty: '/dev/ttys001' }), true);
  assert.equal(onBoard({ attention: 'idle', tty: null }), false);
  assert.equal(onBoard({ attention: 'running', tty: null }), true);
  assert.equal(onBoard({ attention: 'needs_you', tty: null }), true);
  assert.equal(onBoard({ attention: 'bogus', tty: null }), false); // unknown counts as idle
  // A background session always opens: in the terminal attached to it, or a new tmux window.
  assert.equal(onBoard({ attention: 'idle', kind: 'background', tty: null, pane: null }), true);
  assert.equal(canOpen({ kind: 'background', tty: '/dev/ttys002', pane: '%3' }), true);
  assert.equal(canOpen({ kind: 'interactive', tty: '/dev/ttys005', pane: null }), true);
});
