import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAnnouncer, LONG_RUN_MS, NEEDS_YOU_SETTLE_MS, notifyBody } from '../../public/view/notify.js';

test('notification text: why it waits, then folder, branch and the id\'s first 7 characters', () => {
  const session = { sessionId: 'cccc3333-dddd-4eee', cwd: '/Users/demo/Projects/backend', branch: 'main', waitingFor: 'permission prompt' };
  assert.equal(notifyBody(session, { home: '/Users/demo', waiting: true }), 'permission prompt\n~/Projects/backend · ⎇ main · id cccc333');
  assert.equal(notifyBody({ ...session, branch: '' }, { home: '/Users/demo' }), '~/Projects/backend · id cccc333');
  assert.equal(notifyBody({ ...session, lastText: 'Drop it?' }, { home: '/Users/demo' }), 'Drop it?\n~/Projects/backend · ⎇ main · id cccc333');
});

// A clock and timers the test moves by hand.
function harness() {
  let time = 0;
  const timers = new Map();
  let next = 1;
  const sent = [];
  const follow = createAnnouncer((session, { title }) => sent.push(title), {
    now: () => time,
    setTimer: (fn, ms) => (timers.set(next, { fn, at: time + ms }), next++),
    clearTimer: (id) => timers.delete(id),
  });
  const advance = (ms) => {
    time += ms;
    for (const [id, timer] of [...timers]) if (timer.at <= time) (timers.delete(id), timer.fn());
  };
  const show = (attention) => follow([{ sessionId: 's', name: 'api', attention }]);
  return { sent, advance, show };
}

test('nothing is sent for what was so when the page opened', () => {
  const { sent, advance, show } = harness();
  show('needs_you');
  advance(NEEDS_YOU_SETTLE_MS);
  show('idle');
  assert.deepEqual(sent, []);
});

test('needs you is sent only if it still needs you after the settle time', () => {
  const { sent, advance, show } = harness();
  show('running');
  show('needs_you');
  advance(1000);
  show('running');
  advance(NEEDS_YOU_SETTLE_MS);
  assert.deepEqual(sent, []);
  show('needs_you');
  advance(NEEDS_YOU_SETTLE_MS);
  assert.deepEqual(sent, ['api needs you']);
});

test('a long run is timed from idle, through a prompt answered in the middle', () => {
  const { sent, advance, show } = harness();
  show('idle');
  show('running');
  advance(LONG_RUN_MS - 1000);
  show('needs_you');
  show('running'); // answered at once: still the same run
  advance(2000);
  show('idle');
  assert.deepEqual(sent, ['api finished after 2m']);
});

test('a short run finishes quietly', () => {
  const { sent, advance, show } = harness();
  show('idle');
  show('running');
  advance(LONG_RUN_MS - 1);
  show('idle');
  assert.deepEqual(sent, []);
});
