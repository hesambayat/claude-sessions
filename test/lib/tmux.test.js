import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTmuxPanes, pickTmuxClient } from '../../lib/tmux.js';

test('parseTmuxPanes keys panes by tty', () => {
  const panes = parseTmuxPanes('%3\t/dev/ttys020\twork:1.0\n%4\t/dev/ttys021\twork:2.0\n');
  assert.deepEqual(panes.get('/dev/ttys020'), { id: '%3', label: 'work:1.0' });
  assert.equal(panes.size, 2);
  assert.equal(parseTmuxPanes('').size, 0);
});

test('pickTmuxClient returns the most recently active client', () => {
  assert.equal(pickTmuxClient('100\t/dev/ttys001\n300\t/dev/ttys002\n200\t/dev/ttys003\n'), '/dev/ttys002');
  assert.equal(pickTmuxClient(''), null);
});
