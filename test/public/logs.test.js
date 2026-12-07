import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasGlyph } from '../../public/matrix/font.js';
import { logView } from '../../public/view/logs.js';

test('logs: Claude Code marks become drawable ones, every character is in the small font', () => {
  const lines = logView(['⏺ Bash(npm test)', '  ⎿  ✗ failed', '', '✻ Thinking…']);
  assert.deepEqual(lines, ['● BASH(NPM TEST)', '     × FAILED', '', '* THINKING…']);
  for (const line of lines) for (const char of line) assert.ok(hasGlyph(char, 'small'), `no glyph for ${char}`);
});

test('logs: only the last lines are kept', () => {
  assert.deepEqual(logView(['a', 'b', 'c'], { max: 2 }), ['B', 'C']);
});
