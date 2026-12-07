import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoSnapshot } from '../../lib/demo.js';
import { hasGlyph, measure } from '../../public/matrix/font.js';
import { fold } from '../../public/view/text.js';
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


test('a full session produces every line', () => {
  const card = view();
  assert.equal(card.state, 'needs_you');
  assert.deepEqual(card.mascot, ['\uE020', '\uE021']);
  assert.equal(card.stateText, 'PERMISSION PROMPT');
  assert.equal(card.path, '~/PROJECTS/BACKEND');
  assert.equal(card.branch, '⎇ FIX/TK-412');
  assert.equal(card.spec, 'OPUS-5-5 · HIGH');
  assert.deepEqual([card.contextTokens, card.contextPercent], ['412K', '41%']);
  assert.equal(card.usage, '▦ 412M · 🖴 38M');
  assert.match(card.label, /Memory 412MB, disk 38MB\./);
  assert.equal(card.percent, 41);
  assert.equal(card.hot, false);
  assert.equal(card.where, 'TMUX WORK:2.0');
  assert.equal(card.seen, 'ACTIVE 2M AGO');
  assert.equal(card.canFocus, true);
  assert.deepEqual(card.full, { name: 'checkout-api', path: '~/Projects/backend', branch: '⎇ fix/TK-412' });
  assert.match(card.label, /^Needs you, permission prompt: checkout-api\. Folder ~\/Projects\/backend, branch fix\/TK-412\./);
  assert.match(card.label, /Press to bring its terminal to the front\.$/);
});

test('the state line falls back to the state word when no reason is known', () => {
  assert.equal(view({ waitingFor: null }).stateText, 'NEEDS YOU');
  assert.equal(view({ attention: 'running', waitingFor: null }).stateText, 'RUNNING');
  assert.equal(view({ attention: 'idle', waitingFor: null }).stateText, 'IDLE');
  assert.match(view({ waitingFor: null }).label, /^Needs you: checkout-api\./);
});

test('missing facts are left out, never shown as placeholders', () => {
  const card = view({
    attention: 'idle', waitingFor: null, branch: null, model: null, effort: null,
    contextTokens: null, contextPercent: null, lastActiveAt: null, memoryBytes: null, diskBytes: null,
  });
  assert.deepEqual(
    [card.branch, card.spec, card.contextTokens, card.contextPercent, card.usage, card.full.branch],
    ['', '', '', '', '', ''],
  );
  assert.doesNotMatch(card.label, /memory|disk/i);
  assert.equal(card.percent, null);
  assert.equal(card.seen, 'STARTED 3H AGO');
  assert.doesNotMatch(card.label, /null|undefined|NaN/);
});

test('context: percent, tokens, both, rounding and the hot mark', () => {
  const sides = (card) => [card.contextTokens, card.contextPercent];
  assert.deepEqual(sides(view({ contextPercent: null })), ['412K TOKENS', '']);
  assert.equal(view({ contextPercent: null }).percent, null);
  assert.deepEqual(sides(view({ contextTokens: null })), ['', '41%']);
  assert.deepEqual(sides(view({ contextPercent: 0, contextTokens: 640 })), ['640', '0%']);
  assert.deepEqual(sides(view({ contextPercent: 41.3333 })), ['412K', '41%']);
  assert.match(view({ contextPercent: 41.3333 }).label, /Context 41%, 412K tokens\./);
  assert.equal(view({ contextPercent: 84 }).hot, false);
  assert.equal(view({ contextPercent: 85 }).hot, true);
  assert.deepEqual(sides(view({ contextPercent: 94 })), ['412K', '▲94%']);
  assert.equal(view({ contextPercent: 140 }).percent, 100);
});

test('memory and disk: either one alone, and zero is a value', () => {
  assert.equal(view({ diskBytes: null }).usage, '▦ 412M');
  assert.match(view({ diskBytes: null }).label, /Memory 412MB\./);
  assert.equal(view({ memoryBytes: null }).usage, '🖴 38M');
  assert.match(view({ memoryBytes: null }).label, /Disk 38MB\./);
  assert.equal(view({ memoryBytes: 0, diskBytes: 0 }).usage, '▦ 0K · 🖴 0K');
});

test('a session without a terminal says so and cannot be focused', () => {
  const card = view({ tty: null, location: null, kind: 'interactive' });
  assert.equal(card.canFocus, false);
  assert.equal(card.where, '× NO TERMINAL');
  assert.match(card.label, /No terminal\..*It cannot be opened\.$/);
});

test('names are data: markup survives as text and accents fold', () => {
  const session = demoSnapshot('mixed', NOW).sessions.at(-1);
  const card = cardView(session, { home: '/Users/demo', now: NOW });
  assert.equal(card.name, 'Unicode & <b>markup</b> "quotes"');
  assert.match(card.label, /^Idle: Ünïcödé & <b>markup<\/b> "quotes"\./);
  assert.deepEqual([card.contextTokens, card.contextPercent], ['1.2M', '67%']);
});

test('every demo session yields drawable text', () => {
  for (const session of demoSnapshot('many', NOW).sessions) {
    const card = cardView(session, { home: '/Users/demo', now: NOW });
    for (const char of card.mascot.join('')) assert.ok(hasGlyph(char, 'mascot'), char);
    for (const char of card.name + card.stateText + Object.values(card.full).join('')) {
      assert.ok(hasGlyph(char, '5x7'), char);
    }
    for (const char of card.path + card.branch + card.spec + card.contextTokens + card.contextPercent + card.usage + card.where + card.seen) {
      assert.ok(hasGlyph(char, 'small'), char);
    }
  }
});

// The narrowest card of a multi-column board is 120 dots, 4 of padding each side. Lines that
// are short by nature must fit it whole; only names, paths and branches may be cut.

test('short lines fit the narrowest card', () => {
  const inner = 120 - 8;
  for (const session of demoSnapshot('mixed', NOW).sessions) {
    const card = cardView(session, { home: '/Users/demo', now: NOW });
    const small = (text) => measure(text, { font: 'small' });
    // The state line scrolls (marquee) when the reason beside the mascot is longer than the
    // card; the reason alone must still fit.
    assert.ok(measure(card.stateText) <= inner, card.stateText);
    assert.ok(small(card.spec) <= inner, card.spec);
    assert.ok(small(card.usage) <= inner, card.usage);
    assert.ok(small(card.where) <= inner, card.where);
    assert.ok(small(card.seen) <= inner, card.seen);
    assert.ok(small('88.8M') + 3 + 30 + 3 + small('▲100%') <= inner, 'context row leaves room for a meter');
  }
  assert.ok(measure('~/PROJECTS/WEB-CONSOLE', { font: 'small' }) <= inner);
  // The widest memory and disk line the formatter can make.
  const widest = view({ memoryBytes: 999.4 * 1024 ** 3, diskBytes: 999.4 * 1024 ** 3 }).usage;
  assert.equal(widest, '▦ 999.4G · 🖴 999.4G');
  assert.ok(measure(widest, { font: 'small' }) <= inner, widest);
});

test('card: a background session opens with attach and can be stopped', () => {
  const base = { sessionId: 's1', name: 'bg', cwd: '/w', attention: 'idle', kind: 'background' };
  const closed = cardView({ ...base, tty: null, location: null }, { home: '/', now: NOW });
  assert.equal(closed.canFocus, true);
  assert.equal(closed.stoppable, true);
  // A press shows its output: attaching is a step of its own (ATTACH, in the log view).
  assert.equal(closed.where, 'BACKGROUND');
  assert.match(closed.label, /read its latest output; attach to it from there/);
  const open = cardView({ ...base, tty: '/dev/ttys002', location: 'tmux agents:0.0' }, { home: '/', now: NOW });
  assert.equal(open.where, 'TMUX AGENTS:0.0 · BACKGROUND');
  assert.match(open.label, /read its latest output/);
  assert.equal(cardView({ ...base, kind: 'interactive', tty: '/dev/ttys001' }, { home: '/', now: NOW }).stoppable, false);
});

test('card: a worktree says so beside its branch, and an older Claude Code beside where it runs', () => {
  const card = view({ kind: 'background', worktree: true, olderClaude: true });
  assert.equal(card.branch, 'v FIX/TK-412 · WORKTREE'.replace('v', card.branch[0]));
  assert.match(card.where, /· OLD CLAUDE$/);
  assert.equal(card.hasLogs, true);
  assert.match(card.label, /in a worktree/);
  assert.match(card.label, /older Claude Code/);
  assert.equal(view().hasLogs, false);
  assert.equal(card.remotable, false);
  assert.equal(view({ pane: '%3' }).remotable, true);
  assert.equal(view().remotable, false);
  assert.equal(view({ remoteUrl: 'https://claude.ai/code/session_1' }).remoteOn, true);
  assert.equal(view({ remoteUrl: 'https://claude.ai/code/session_1' }).remotable, true);
});
