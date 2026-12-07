import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readStatusFile } from '../../lib/statusline.js';

test('readStatusFile reads the context percent and rejects anything unusable', () => {
  assert.deepEqual(readStatusFile('{"context_window":{"used_percentage":17.4}}'), { contextPercent: 17 });
  assert.deepEqual(readStatusFile('{"context_window":{"used_percentage":140}}'), { contextPercent: 100 });
  assert.equal(readStatusFile('{"context_window":{"used_percentage":null}}'), null);
  assert.equal(readStatusFile('{"model":"x"}'), null);
  assert.equal(readStatusFile('{"context_win'), null);
});
