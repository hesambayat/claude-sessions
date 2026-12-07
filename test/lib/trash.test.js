import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sessionFiles } from '../../lib/trash.js';

const A = 'aa9d7fc7-4621-4ac4-93dd-bf8227cf0fc3';
const B = 'aa9d7fc8-0000-4000-8000-000000000000';

test("sessionFiles finds a session's transcript and folder by id prefix, across projects", () => {
  const listings = [
    { dir: '/p/one', names: [`${A}.jsonl`, A, `${B}.jsonl`, 'memory', 'notes.jsonl'] },
    { dir: '/p/two', names: [`${A}.jsonl`] },
  ];
  assert.deepEqual(sessionFiles(listings, 'AA9D7FC7'), new Map([[A, [`/p/one/${A}.jsonl`, `/p/one/${A}`, `/p/two/${A}.jsonl`]]]));
  assert.equal(sessionFiles(listings, 'aa9d7fc').size, 2, 'a shorter prefix can match more than one');
  assert.equal(sessionFiles(listings, 'ffffffff').size, 0);
});
