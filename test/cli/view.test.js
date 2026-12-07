import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstShown, fit, listRow, pickerLines } from '../../cli/view.js';

const plain = (text) => text.replace(/\x1b\[[0-9;]*m/g, '');
const now = Date.UTC(2026, 11, 7, 12);
const result = (n, extra = {}) => ({
  sessionId: `${n}0000000-0000-4000-8000-000000000000`,
  title: `session ${n}`,
  cwd: '/Users/me/Projects/app',
  branch: 'main',
  lastAt: now - n * 3600_000,
  snippet: null,
  ...extra,
});

test('fit cuts to a width with an ellipsis and drops control characters', () => {
  assert.equal(fit('hello', 10), 'hello');
  assert.equal(fit('hello world', 6), 'hello…');
  assert.equal(fit('a\x1b[2Jb', 10), 'a [2Jb');
  assert.equal(fit('x', 0), '');
});

test('firstShown scrolls a page at a time', () => {
  assert.equal(firstShown(0, 12), 0);
  assert.equal(firstShown(4, 12), 0); // 5 results fit in 12 rows
  assert.equal(firstShown(5, 12), 5);
});

test('pickerLines: query, help, then two lines a result, none wider than the terminal', () => {
  const results = [result(1, { snippet: { before: 'we fixed the ', match: 'refund', after: ' rounding bug' } }), result(2)];
  const lines = pickerLines({
    query: 'refund', results, total: 2, indexed: 9, selected: 1,
    live: new Map([[results[0].sessionId, 'idle']]), width: 60, height: 20, home: '/Users/me', now, message: '',
  }).map(plain);
  assert.equal(lines.length, 6);
  assert.match(lines[0], /^› refund/);
  assert.match(lines[1], /^2 of 9 match/);
  assert.match(lines[2], /^ {2}session 1 .*● idle · 1h ago$/);
  assert.match(lines[3], /~\/Projects\/app · main.*refund rounding/);
  assert.match(lines[4], /^▸ session 2/);
  for (const line of lines) assert.ok(Array.from(line).length <= 60, line);
});

test('pickerLines says when nothing matches, and listRow is tab-separated', () => {
  const lines = pickerLines({ query: 'zzz', results: [], total: 0, indexed: 3, selected: 0, live: new Map(), width: 40, height: 10, home: '', now, message: '' }).map(plain);
  assert.equal(lines.at(-1), '  No session matches.');
  assert.equal(listRow(result(1), { home: '/Users/me', now }), `${result(1).sessionId}\t1h ago\tsession 1\t~/Projects/app`);
});
