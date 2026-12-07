import assert from 'node:assert/strict';
import { test } from 'node:test';
import { foldCase, searchTranscripts } from '../../lib/search.js';

test('search keeps match positions with characters whose lower case is longer', () => {
  const entries = [{ sessionId: 's', title: 'İstanbul', cwd: '/w', branch: '', lastAt: 1, text: 'İİİİİİİİİİ hello world target here' }];
  const [result] = searchTranscripts(entries, 'TARGET').results;
  assert.equal(result.snippet.match, 'target');
  assert.equal(foldCase('İa'), 'İa');
  assert.equal(foldCase('İ AB'), 'İ ab'); // the rest of the text is still folded
  assert.equal(searchTranscripts([{ ...entries[0], text: 'İİİ hello WORLD' }], 'world').total, 1);
  assert.equal(foldCase('ÄB'), 'äb');
});

test('searchTranscripts: any case, newest first, latest match as snippet, empty lists all', () => {
  const entries = [
    { sessionId: 'old', title: 'a', cwd: '/w/a', branch: '', lastAt: 1, text: 'Refund once' },
    { sessionId: 'new', title: 'b', cwd: '/w/b', branch: 'refund-fix', lastAt: 2, text: 'first REFUND then\nrefund again at the end' },
    { sessionId: 'none', title: 'c', cwd: '/w/c', branch: '', lastAt: 3, text: 'nothing here' },
  ];
  const { total, results } = searchTranscripts(entries, '  Refund ');
  assert.equal(total, 2);
  assert.deepEqual(results.map((result) => [result.sessionId, result.matches]), [['new', 3], ['old', 1]]);
  assert.deepEqual(results[0].snippet, { before: 'first REFUND then ', match: 'refund', after: ' again at the end' });
  assert.equal(searchTranscripts(entries, '').results.map((result) => result.sessionId).join(), 'none,new,old');
  // Only the branch matches: found, but with no snippet to show.
  const branchOnly = searchTranscripts(entries, 'refund-fix').results;
  assert.deepEqual(branchOnly.map((result) => [result.sessionId, result.snippet]), [['new', null]]);
  assert.equal(searchTranscripts(entries, '', { limit: 1 }).total, 3);
});

test('searchTranscripts: title and session id rank above the rest, then newest first', () => {
  const entries = [
    { sessionId: '1111-aaaa', title: 'deploy notes', cwd: '/w', branch: '', lastAt: 1, text: 'x' },
    { sessionId: '2222-bbbb', title: 'other', cwd: '/w', branch: '', lastAt: 3, text: 'we talked about deploy' },
    { sessionId: '3333-deploy', title: 'third', cwd: '/w', branch: '', lastAt: 2, text: 'y' },
  ];
  assert.deepEqual(searchTranscripts(entries, 'deploy').results.map((result) => result.sessionId), ['3333-deploy', '1111-aaaa', '2222-bbbb']);
  // A session id alone finds its session.
  assert.deepEqual(searchTranscripts(entries, '2222-B').results.map((result) => [result.sessionId, result.snippet]), [['2222-bbbb', null]]);
});
