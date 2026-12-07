import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readTranscriptTail, replyEnd } from '../../lib/transcripts.js';

const turn = (overrides = {}) =>
  JSON.stringify({
    type: 'assistant',
    isSidechain: false,
    effort: 'high',
    message: {
      model: 'claude-fable-5-2',
      usage: { input_tokens: 2, cache_read_input_tokens: 217658, cache_creation_input_tokens: 1493, output_tokens: 76 },
    },
    ...overrides,
  });

test('readTranscriptTail reads the latest main-conversation turn', () => {
  const older = turn({ message: { model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: 5 } } });
  const text = ['{"cut in half', older, turn(), '{"type":"user","message":{"content":"has \\"usage\\" and \\"assistant\\" in text"}}', ''].join('\n');
  assert.deepEqual(readTranscriptTail(text), { model: 'claude-fable-5-2', effort: 'high', contextTokens: 219229, lastText: null });
});

test('readTranscriptTail: lastText is the latest written reply, even before a tool-only turn', () => {
  const said = turn({ message: { model: 'm', usage: { input_tokens: 1 }, content: [{ type: 'text', text: 'Run the **migration** on staging?' }] } });
  const tool = turn({ message: { model: 'm', usage: { input_tokens: 2 }, content: [{ type: 'tool_use', name: 'Bash' }] } });
  const info = readTranscriptTail([said, tool].join('\n'));
  assert.equal(info.contextTokens, 2);
  assert.equal(info.lastText, 'Run the migration on staging?');
});

test('replyEnd keeps the last sentences of a long reply', () => {
  const long = `${'Lots of detail here. '.repeat(20)}So: should I drop the legacy column now?`;
  const end = replyEnd(long);
  assert.ok(end.startsWith('…') && end.endsWith('should I drop the legacy column now?') && end.length <= 222);
  assert.equal(replyEnd('Short.'), 'Short.');
});

test('readTranscriptTail skips subagent and placeholder turns', () => {
  const sidechain = turn({ isSidechain: true, message: { model: 'claude-haiku-5-5', usage: { input_tokens: 1 } } });
  const synthetic = turn({ message: { model: '<synthetic>', usage: { input_tokens: 0 } } });
  assert.equal(readTranscriptTail([turn(), sidechain, synthetic].join('\n')).model, 'claude-fable-5-2');
  assert.equal(readTranscriptTail([sidechain, synthetic].join('\n')), null);
  assert.equal(readTranscriptTail(''), null);
});
