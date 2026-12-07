import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoSnapshot } from '../lib/demo.js';
import { hasGlyph, measure } from '../public/matrix.js';
import { allot, ago, boardOrder, bytes, caps, cardView, compact, countStates, fold, canOpen, notifyBody, onBoard, resultView, shortPath, stateOf, wrapText } from '../public/view.js';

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

test('fold keeps drawable characters and strips accents from the rest', () => {
  assert.equal(fold('Ünïcödé & <b>markup</b> "quotes"'), 'Unicode & <b>markup</b> "quotes"');
  assert.equal(fold('a\tb\nc'), 'a b c');
  assert.equal(fold('“smart” – dash'), '"smart" - dash');
  assert.equal(fold('emoji 😀 ¥'), 'emoji ? ?');
  assert.equal(fold(null), '');
});

test('fold counts what a reader sees as one character once', () => {
  assert.equal(fold('café'), 'cafe'); // decomposed accent, as macOS file names store it
  assert.equal(fold('Über'), 'Uber');
  assert.equal(fold('a 👨‍👩‍👧 b'), 'a ? b'); // one emoji built with zero-width joiners
  assert.equal(fold('ok ✔️ 🇳🇱'), 'ok ? ?'); // variation selector, flag pair
  assert.equal(fold('x‍y'), 'xy');
});

test('caps output only uses glyphs the small font has', () => {
  const text = caps('Ünïcödé {x} straße ¥ `tick` fable-5-2 · 51%');
  assert.equal(text, 'UNICODE ?X? STRASSE ? ?TICK? FABLE-5-2 · 51%');
  for (const char of text) assert.ok(hasGlyph(char, 'small'), char);
});

test('compact, ago and shortPath', () => {
  assert.deepEqual([640, 218_227, 999_499, 1_240_000].map(compact), ['640', '218K', '999K', '1.2M']);
  assert.equal(ago(null, NOW), '');
  assert.equal(ago(NOW - 20_000, NOW), 'just now');
  assert.equal(ago(NOW - 3 * MINUTE, NOW), '3m ago');
  assert.equal(ago(NOW - 5 * 60 * MINUTE, NOW), '5h ago');
  assert.equal(ago(NOW - 72 * 60 * MINUTE, NOW), '3d ago');
  assert.equal(shortPath('/Users/demo/Projects/x', '/Users/demo'), '~/Projects/x');
  assert.equal(shortPath('/Users/demo', '/Users/demo'), '~');
  assert.equal(shortPath('/Users/demolition/x', '/Users/demo'), '/Users/demolition/x');
  assert.equal(shortPath('/opt/x', ''), '/opt/x');
});

test('bytes uses binary K, M and G, never more than four characters', () => {
  const KIB = 1024;
  const MIB = 1024 * KIB;
  assert.deepEqual(
    [0, 1, 1536, 999 * KIB, 999.6 * KIB, 412 * MIB, 999.6 * MIB, 1.2 * 1024 * MIB, 13.9 * 1024 * MIB].map(bytes),
    ['0K', '1K', '2K', '999K', '1M', '412M', '1.0G', '1.2G', '13.9G'],
  );
});

test('wrapText fills lines greedily and cuts words that cannot fit', () => {
  assert.deepEqual(wrapText('the claude command was not found', 12), ['the claude', 'command was', 'not found']);
  assert.deepEqual(wrapText('abcdefghij kl', 4), ['abcd', 'efgh', 'ij', 'kl']);
  assert.deepEqual(wrapText('   ', 10), []);
  for (const line of wrapText(demoSnapshot('error').error, 19)) assert.ok(line.length <= 19, line);
});

test('allot keeps short pieces whole and cuts the long ones to a common width', () => {
  assert.deepEqual(allot(100, [30, 40]), [30, 40]);
  assert.deepEqual(allot(100, [20, 90, 70]), [20, 40, 40]);
  assert.deepEqual(allot(10, [50]), [10]);
  assert.deepEqual(allot(0, [5, 5]), [0, 0]);
});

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

test('states are counted, and an unknown one counts as idle', () => {
  assert.deepEqual(countStates(demoSnapshot('mixed', NOW).sessions), { needs_you: 3, running: 3, idle: 6 });
  assert.equal(stateOf({ attention: 'constructor' }), 'idle');
  assert.deepEqual(countStates([{ attention: 'something-new' }]), { needs_you: 0, running: 0, idle: 1 });
});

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

test('notification text: why it waits, then folder, branch and the id\'s first 7 characters', () => {
  const session = { sessionId: 'cccc3333-dddd-4eee', cwd: '/Users/demo/Projects/backend', branch: 'main', waitingFor: 'permission prompt' };
  assert.equal(notifyBody(session, { home: '/Users/demo', waiting: true }), 'permission prompt\n~/Projects/backend · ⎇ main · id cccc333');
  assert.equal(notifyBody({ ...session, branch: '' }, { home: '/Users/demo' }), '~/Projects/backend · id cccc333');
  assert.equal(notifyBody({ ...session, lastText: 'Drop it?' }, { home: '/Users/demo' }), 'Drop it?\n~/Projects/backend · ⎇ main · id cccc333');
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

test('card: a background session opens with attach and can be stopped', () => {
  const base = { sessionId: 's1', name: 'bg', cwd: '/w', attention: 'idle', kind: 'background' };
  const closed = cardView({ ...base, tty: null, location: null }, { home: '/', now: NOW });
  assert.equal(closed.canFocus, true);
  assert.equal(closed.stoppable, true);
  assert.equal(closed.where, 'OPENS IN TMUX · BACKGROUND');
  assert.match(closed.label, /new tmux window/);
  const open = cardView({ ...base, tty: '/dev/ttys002', location: 'tmux agents:0.0' }, { home: '/', now: NOW });
  assert.equal(open.where, 'TMUX AGENTS:0.0 · BACKGROUND');
  assert.match(open.label, /bring its terminal/);
  assert.equal(cardView({ ...base, kind: 'interactive', tty: '/dev/ttys001' }, { home: '/', now: NOW }).stoppable, false);
});
