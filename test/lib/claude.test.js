import assert from 'node:assert/strict';
import { test } from 'node:test';
import { doctorConcerns, logLines, normalizeAgent, parseAgents, parseEndedBackground, plainText } from '../../lib/claude.js';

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


test('normalizeAgent maps status to attention', () => {
  assert.equal(normalizeAgent(agent()).attention, 'idle');
  assert.equal(normalizeAgent(agent({ status: 'busy' })).attention, 'running');
  assert.equal(normalizeAgent(agent({ status: 'waiting' })).attention, 'needs_you');
  assert.equal(normalizeAgent(agent({ status: 'busy', state: 'blocked' })).attention, 'needs_you');
  const waiting = normalizeAgent(agent({ status: 'busy', waitingFor: 'permission prompt' }));
  assert.equal(waiting.attention, 'needs_you');
  assert.equal(waiting.waitingFor, 'permission prompt');
});

test('normalizeAgent tolerates missing and unexpected fields', () => {
  assert.equal(normalizeAgent(null), null);
  assert.equal(normalizeAgent({ pid: 1 }), null);
  const bare = normalizeAgent({ sessionId: 'bbbbbbbb-1111' });
  assert.equal(bare.name, 'bbbbbbbb');
  assert.equal(bare.pid, null);
  assert.equal(bare.attention, 'idle');
});

test('parseAgents rejects a non-list and drops unusable entries', () => {
  assert.throws(() => parseAgents('{"error":"x"}'));
  assert.equal(parseAgents(JSON.stringify([agent(), { nope: true }])).length, 1);
});

test('parseAgents leaves out sessions that have ended', () => {
  // As `claude agents --all` reports a finished background session: no pid, no status.
  const ended = { sessionId: 'bbbbbbbb-0000', cwd: '/w', kind: 'background', startedAt: 1, name: 'old', state: 'done' };
  const doneWithPid = agent({ sessionId: 'cccccccc-0000', state: 'done' });
  const running = agent({ status: 'busy', state: 'working', kind: 'background' });
  const ids = parseAgents(JSON.stringify([ended, doneWithPid, running])).map((item) => item.sessionId);
  assert.deepEqual(ids, [running.sessionId]);
});

test('parseEndedBackground lists finished background sessions by their short id', () => {
  const list = [
    { id: 'aaaa1111', sessionId: 'aaaa1111-0000', kind: 'background', state: 'done', name: 'archive' },
    { id: 'bbbb2222', sessionId: 'bbbb2222-0000', kind: 'background', pid: 5, status: 'busy', name: 'live' },
    { id: 'aaaa1111', sessionId: 'aaaa1111-0000', kind: 'interactive', state: 'done', name: 'not background' },
  ];
  assert.deepEqual([...parseEndedBackground(JSON.stringify(list))], [['aaaa1111-0000', 'aaaa1111']]);
  assert.equal(parseEndedBackground('{}').size, 0);
});

test('plainText drops escape sequences and keeps the last state of a redrawn line', () => {
  assert.equal(plainText('\x1b[1;31mred\x1b[0m \x1b]0;title\x07done'), 'red done');
  assert.equal(plainText('load 10%\rload 100%\nnext'), 'load 100%\nnext');
});

test('logLines keeps the last lines, without trailing blanks or control characters', () => {
  assert.deepEqual(logLines('one\n\x07two\n\n\n'), ['one', 'two']);
  const many = Array.from({ length: 300 }, (_, index) => `line ${index}`).join('\n');
  const lines = logLines(many);
  assert.equal(lines.length, 200);
  assert.equal(lines.at(-1), 'line 299');
});

test('doctorConcerns: nothing when doctor finds no issues, else the failing lines', () => {
  const report = [
    'Claude Code doctor',
    'Running: native (2.1.337)',
    'Last update attempt: failed (install_failed) — 2026-12-07',
    'Managed settings (remote): not fetched — requires an Enterprise or Team subscription',
    '- API (api.anthropic.com): answered HTTP 200 in 129 ms',
    'No installation issues found.',
  ].join('\n');
  // A past failed update in a report that finds no issues is history, not a concern.
  assert.deepEqual(doctorConcerns(report), []);
  assert.deepEqual(doctorConcerns(report.replace('No installation issues found.', 'Found 1 issue')), ['Last update attempt: failed (install_failed) — 2026-12-07']);
  assert.deepEqual(doctorConcerns('No installation issues found.'), []);
  assert.deepEqual(doctorConcerns('- Warning: ripgrep is missing'), ['Warning: ripgrep is missing']);
});
