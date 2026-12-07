import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readTranscript, transcriptReader } from '../../lib/past.js';

test('readTranscript keeps the conversation words and a title, and nothing else', () => {
  const line = (entry) => JSON.stringify(entry);
  const text = [
    line({ type: 'user', cwd: '/w/app', gitBranch: 'dev', timestamp: '2026-11-01T10:00:00Z', message: { content: 'Fix the refund rounding <system-reminder>secret context</system-reminder>' } }),
    line({ type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'hidden' }, { type: 'text', text: 'Rounding fixed.' }, { type: 'tool_use', name: 'Bash' }] } }),
    line({ type: 'user', message: { content: [{ type: 'tool_result', content: 'tool output' }] } }),
    line({ type: 'user', isMeta: true, message: { content: 'injected' } }),
    line({ type: 'assistant', isSidechain: true, message: { content: [{ type: 'text', text: 'subagent words' }] } }),
    line({ type: 'user', message: { content: '<task-notification><summary>Build done</summary></task-notification>' } }),
    line({ type: 'ai-title', aiTitle: 'Refund rounding' }),
    '{"type":"user", cut in half',
  ].join('\n');
  const entry = readTranscript(text);
  assert.equal(entry.title, 'Refund rounding');
  assert.deepEqual([entry.cwd, entry.branch, entry.startedAt], ['/w/app', 'dev', Date.parse('2026-11-01T10:00:00Z')]);
  assert.equal(entry.text, 'Fix the refund rounding\n\nRounding fixed.\n\nBuild done');
  assert.equal(readTranscript(line({ type: 'custom-title', customTitle: 'x' })), null);
  // A name you gave wins over the generated one; without either, the first prompt.
  assert.equal(readTranscript(`${text}\n${line({ type: 'custom-title', customTitle: 'Mine' })}`).title, 'Mine');
  assert.equal(readTranscript(text.split('\n').slice(0, 2).join('\n')).title, 'Fix the refund rounding');
});

test('transcriptReader fed in pieces gives what readTranscript gives for the whole', () => {
  const lines = [
    JSON.stringify({ type: 'user', cwd: '/w', gitBranch: 'main', timestamp: '2026-01-01T00:00:00Z', message: { content: 'first ask' } }),
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'an answer' }] } }),
    JSON.stringify({ type: 'custom-title', customTitle: 'named later' }),
  ];
  const reader = transcriptReader();
  assert.equal(reader.result(), null);
  reader.add(`${lines[0]}\n`);
  assert.equal(reader.result().title, 'first ask');
  reader.add(`${lines[1]}\n${lines[2]}\n`);
  assert.deepEqual(reader.result(), readTranscript(lines.join('\n')));
  assert.equal(reader.result().title, 'named later');
});
