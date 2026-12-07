import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readRemoteUrl } from '../../lib/remote.js';

test('remote: the claude.ai/code address while Remote Control is on, null otherwise', () => {
  assert.equal(readRemoteUrl('{"pid":1,"bridgeSessionId":"session_0155Pz96"}'), 'https://claude.ai/code/session_0155Pz96');
  assert.equal(readRemoteUrl('{"pid":1}'), null);
  assert.equal(readRemoteUrl('{"bridgeSessionId":"session_x/../../evil"}'), null);
  assert.equal(readRemoteUrl('{"bridgeSessionId":'), null);
});
