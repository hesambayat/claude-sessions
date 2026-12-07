import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoSnapshot } from '../../lib/demo.js';
import { hasGlyph } from '../../public/matrix/font.js';
import { ago, allot, bytes, caps, compact, fold, shortPath, wrapText } from '../../public/view/text.js';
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
