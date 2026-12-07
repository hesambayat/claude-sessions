import assert from 'node:assert/strict';
import { test } from 'node:test';
import { latestFolders } from '../../server/folders.js';

test('folders: each once, at its latest use, most recent first', () => {
  const uses = [
    { cwd: '/a', at: 1 },
    { cwd: '/b', at: 5 },
    { cwd: '/a', at: 9 },
    { cwd: '', at: 99 },
  ];
  assert.deepEqual(latestFolders(uses), [['/a', 9], ['/b', 5]]);
});
