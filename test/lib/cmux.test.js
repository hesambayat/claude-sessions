import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCmuxTree } from '../../lib/cmux.js';

const tree = {
  windows: [
    {
      ref: 'window:1',
      workspaces: [
        {
          ref: 'workspace:1',
          title: 'claude-sessions',
          panes: [
            {
              ref: 'pane:1',
              surfaces: [
                { type: 'terminal', tty: 'ttys026', ref: 'surface:1' },
                { type: 'browser', tty: null, ref: 'surface:2' },
              ],
            },
          ],
        },
        { ref: 'workspace:2', title: '', panes: [{ ref: 'pane:2', surfaces: [{ type: 'terminal', tty: 'ttys027' }] }] },
      ],
    },
  ],
};

test('parseCmuxTree keys terminal surfaces by tty, with their workspace and pane', () => {
  const panes = parseCmuxTree(JSON.stringify(tree));
  assert.equal(panes.size, 2);
  assert.deepEqual(panes.get('/dev/ttys026'), { workspace: 'workspace:1', pane: 'pane:1', surface: 'surface:1', label: 'claude-sessions' });
  assert.equal(panes.get('/dev/ttys027').label, 'workspace:2', 'an untitled workspace goes by its ref');
});

test('parseCmuxTree yields nothing for output it cannot read', () => {
  assert.equal(parseCmuxTree('').size, 0);
  assert.equal(parseCmuxTree('{"windows": 3}').size, 0);
  assert.equal(parseCmuxTree(JSON.stringify({ windows: [{ workspaces: [{ panes: [{ surfaces: [{ type: 'terminal', tty: '../x' }] }] }] }] })).size, 0);
});
