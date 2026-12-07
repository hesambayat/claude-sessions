import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasInstantHook, POKE_COMMAND, withInstantHook } from '../../lib/hooks.js';

const theirs = { type: 'command', command: 'say done' };

test('withInstantHook on: adds our hook to Notification and Stop, keeps everything else', () => {
  const settings = { model: 'x', hooks: { Stop: [{ hooks: [theirs] }], PreToolUse: [{ matcher: 'Bash', hooks: [theirs] }] } };
  const next = withInstantHook(settings, true);
  assert.equal(hasInstantHook(next), true);
  assert.equal(next.model, 'x');
  assert.deepEqual(next.hooks.PreToolUse, settings.hooks.PreToolUse);
  assert.deepEqual(next.hooks.Stop[0], { hooks: [theirs] });
  assert.equal(next.hooks.Stop[1].hooks[0].command, POKE_COMMAND);
  assert.equal(hasInstantHook(settings), false, 'the input is not changed');
});

test('withInstantHook on twice adds it once', () => {
  const twice = withInstantHook(withInstantHook({}, true), true);
  assert.equal(twice.hooks.Notification.length, 1);
  assert.equal(twice.hooks.Stop.length, 1);
});

test('withInstantHook off: takes out only ours, and empty lists with it', () => {
  const on = withInstantHook({ hooks: { Stop: [{ hooks: [theirs] }] } }, true);
  // Ours also found when it shares a group with another hook, or its command was edited.
  on.hooks.Notification[0].hooks.push(theirs);
  on.hooks.Stop.push({ hooks: [{ type: 'command', command: 'curl http://127.0.0.1:4317/api/poke' }] });
  const off = withInstantHook(on, false);
  assert.deepEqual(off.hooks, { Notification: [{ hooks: [theirs] }], Stop: [{ hooks: [theirs] }] });
  assert.deepEqual(withInstantHook(withInstantHook({ a: 1 }, true), false), { a: 1 });
});
