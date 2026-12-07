import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAttachClients, parsePsTree, parsePsTtys, treeMemory } from '../../lib/processes.js';

test('parsePsTtys reads ps output and skips processes without a terminal', () => {
  const ttys = parsePsTtys(' 4540 ttys012\n10297 ttys017\n  222 ??\n');
  assert.equal(ttys.get(4540), '/dev/ttys012');
  assert.equal(ttys.get(10297), '/dev/ttys017');
  assert.equal(ttys.has(222), false);
});

test('parsePsTree reads pid, parent and resident memory, in bytes', () => {
  const processes = parsePsTree('    0     0      0\n  100     1 400000\n  101   100   2048\nbad line\n\n');
  assert.deepEqual(processes.get(100), { ppid: 1, rss: 400000 * 1024 });
  assert.deepEqual(processes.get(101), { ppid: 100, rss: 2048 * 1024 });
  assert.equal(processes.size, 3);
});

test('treeMemory sums each pid with all its descendants, and leaves out unknown pids', () => {
  const processes = parsePsTree(
    ['0 0 0', '1 0 10', '100 1 400', '101 100 20', '102 101 5', '200 1 300', '201 200 7'].join('\n'),
  );
  const totals = treeMemory(processes, [100, 200, 101, 999]);
  assert.equal(totals.get(100), (400 + 20 + 5) * 1024);
  assert.equal(totals.get(200), (300 + 7) * 1024);
  assert.equal(totals.get(101), (20 + 5) * 1024);
  assert.equal(totals.has(999), false);
  // pid 0 is its own parent: the walk must still end.
  assert.equal(treeMemory(processes, [0]).get(0), (10 + 400 + 20 + 5 + 300 + 7) * 1024);
});

test('parseAttachClients finds `claude attach` terminals and nothing else', () => {
  const output = [
    'ttys002  /Users/demo/.local/bin/claude attach bbbb2222',
    '??       /Users/demo/.local/bin/claude attach aaaa1111',
    'ttys009  claude attach my long name',
    'ttys004  vim claude attach.md',
    'ttys005  /bin/zsh -c echo claude attach x',
  ].join('\n');
  assert.deepEqual(parseAttachClients(output), [
    { tty: '/dev/ttys002', target: 'bbbb2222' },
    { tty: '/dev/ttys009', target: 'my long name' },
  ]);
});
