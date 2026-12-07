import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { shellLine } from '../../lib/run.js';

test('shellLine: a shell reads every argument back exactly, and runs none of it', () => {
  const args = ["it's", '$(echo no)', '`echo no`', '"q"', ';&|<>', 'a b', '', '-- -x', 'line\nbreak'];
  const line = shellLine(['printf', '%s\\0', ...args]);
  assert.deepEqual(execFileSync('/bin/sh', ['-c', line], { encoding: 'utf8' }).split('\0').slice(0, -1), args);
});
