import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  locate,
  normalizeAgent,
  parseAgents,
  parseAttachClients,
  parseEndedBackground,
  parsePsTree,
  parsePsTtys,
  parseTmuxPanes,
  pickTmuxClient,
  readStatusFile,
  readTranscript,
  readTranscriptTail,
  replyEnd,
  foldCase,
  searchTranscripts,
  transcriptReader,
  treeMemory,
  withDetails,
} from '../lib/sessions.js';

const agent = (overrides = {}) => ({
  pid: 100,
  cwd: '/work/app',
  kind: 'interactive',
  startedAt: 1000,
  sessionId: 'aaaaaaaa-0000-0000-0000-000000000000',
  name: 'app',
  status: 'idle',
  ...overrides,
});

test('normalizeAgent maps status to attention', () => {
  assert.equal(normalizeAgent(agent()).attention, 'idle');
  assert.equal(normalizeAgent(agent({ status: 'busy' })).attention, 'running');
  assert.equal(normalizeAgent(agent({ status: 'waiting' })).attention, 'needs_you');
  assert.equal(normalizeAgent(agent({ status: 'busy', state: 'blocked' })).attention, 'needs_you');
  const waiting = normalizeAgent(agent({ status: 'busy', waitingFor: 'permission prompt' }));
  assert.equal(waiting.attention, 'needs_you');
  assert.equal(waiting.waitingFor, 'permission prompt');
});

test('normalizeAgent tolerates missing and unexpected fields', () => {
  assert.equal(normalizeAgent(null), null);
  assert.equal(normalizeAgent({ pid: 1 }), null);
  const bare = normalizeAgent({ sessionId: 'bbbbbbbb-1111' });
  assert.equal(bare.name, 'bbbbbbbb');
  assert.equal(bare.pid, null);
  assert.equal(bare.attention, 'idle');
});

test('parseAgents rejects a non-list and drops unusable entries', () => {
  assert.throws(() => parseAgents('{"error":"x"}'));
  assert.equal(parseAgents(JSON.stringify([agent(), { nope: true }])).length, 1);
});

test('parseAgents leaves out sessions that have ended', () => {
  // As `claude agents --all` reports a finished background session: no pid, no status.
  const ended = { sessionId: 'bbbbbbbb-0000', cwd: '/w', kind: 'background', startedAt: 1, name: 'old', state: 'done' };
  const doneWithPid = agent({ sessionId: 'cccccccc-0000', state: 'done' });
  const running = agent({ status: 'busy', state: 'working', kind: 'background' });
  const ids = parseAgents(JSON.stringify([ended, doneWithPid, running])).map((item) => item.sessionId);
  assert.deepEqual(ids, [running.sessionId]);
});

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

test('locate ties a session to the pane that owns its pid tty, and to nothing else', () => {
  const sessions = [
    normalizeAgent(agent({ pid: 1, sessionId: 'in-tmux-0000' })),
    normalizeAgent(agent({ pid: 2, sessionId: 'in-terminal-0000' })),
    normalizeAgent(agent({ pid: 3, sessionId: 'no-terminal-0000' })),
  ];
  const ttys = new Map([
    [1, '/dev/ttys020'],
    [2, '/dev/ttys012'],
  ]);
  const panes = parseTmuxPanes('%3\t/dev/ttys020\twork:1.0\n%9\t/dev/ttys099\tother:1.0\n');
  const [inTmux, inTerminal, detached] = locate(sessions, ttys, panes);

  assert.equal(inTmux.pane, '%3');
  assert.equal(inTmux.location, 'tmux work:1.0');
  assert.equal(inTerminal.pane, null);
  assert.equal(inTerminal.location, 'ttys012');
  assert.equal(detached.tty, null);
  assert.equal(detached.location, null);
});

const turn = (overrides = {}) =>
  JSON.stringify({
    type: 'assistant',
    isSidechain: false,
    effort: 'high',
    message: {
      model: 'claude-fable-5-2',
      usage: { input_tokens: 2, cache_read_input_tokens: 217658, cache_creation_input_tokens: 1493, output_tokens: 76 },
    },
    ...overrides,
  });

test('readTranscriptTail reads the latest main-conversation turn', () => {
  const older = turn({ message: { model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: 5 } } });
  const text = ['{"cut in half', older, turn(), '{"type":"user","message":{"content":"has \\"usage\\" and \\"assistant\\" in text"}}', ''].join('\n');
  assert.deepEqual(readTranscriptTail(text), { model: 'claude-fable-5-2', effort: 'high', contextTokens: 219229, lastText: null });
});

test('readTranscriptTail: lastText is the latest written reply, even before a tool-only turn', () => {
  const said = turn({ message: { model: 'm', usage: { input_tokens: 1 }, content: [{ type: 'text', text: 'Run the **migration** on staging?' }] } });
  const tool = turn({ message: { model: 'm', usage: { input_tokens: 2 }, content: [{ type: 'tool_use', name: 'Bash' }] } });
  const info = readTranscriptTail([said, tool].join('\n'));
  assert.equal(info.contextTokens, 2);
  assert.equal(info.lastText, 'Run the migration on staging?');
});

test('replyEnd keeps the last sentences of a long reply', () => {
  const long = `${'Lots of detail here. '.repeat(20)}So: should I drop the legacy column now?`;
  const end = replyEnd(long);
  assert.ok(end.startsWith('…') && end.endsWith('should I drop the legacy column now?') && end.length <= 222);
  assert.equal(replyEnd('Short.'), 'Short.');
});

test('readTranscriptTail skips subagent and placeholder turns', () => {
  const sidechain = turn({ isSidechain: true, message: { model: 'claude-haiku-5-5', usage: { input_tokens: 1 } } });
  const synthetic = turn({ message: { model: '<synthetic>', usage: { input_tokens: 0 } } });
  assert.equal(readTranscriptTail([turn(), sidechain, synthetic].join('\n')).model, 'claude-fable-5-2');
  assert.equal(readTranscriptTail([sidechain, synthetic].join('\n')), null);
  assert.equal(readTranscriptTail(''), null);
});

test('readStatusFile reads the context percent and rejects anything unusable', () => {
  assert.deepEqual(readStatusFile('{"context_window":{"used_percentage":17.4}}'), { contextPercent: 17 });
  assert.deepEqual(readStatusFile('{"context_window":{"used_percentage":140}}'), { contextPercent: 100 });
  assert.equal(readStatusFile('{"context_window":{"used_percentage":null}}'), null);
  assert.equal(readStatusFile('{"model":"x"}'), null);
  assert.equal(readStatusFile('{"context_win'), null);
});

test('withDetails adds the context percent only for sessions that have one', () => {
  const sessions = [normalizeAgent(agent({ sessionId: 'a-0000' })), normalizeAgent(agent({ sessionId: 'b-0000' }))];
  const [a, b] = withDetails(sessions, new Map(), new Map(), new Map([['a-0000', { contextPercent: 0 }]]));
  assert.equal(a.contextPercent, 0);
  assert.equal(b.contextPercent, null);
});

test('withDetails adds what is known and leaves the rest null', () => {
  const sessions = [
    normalizeAgent(agent({ sessionId: 'known-0000', cwd: '/work/app' })),
    normalizeAgent(agent({ sessionId: 'unknown-0000', cwd: '/tmp/scratch' })),
  ];
  const branches = new Map([['/work/app', 'staging']]);
  const transcripts = new Map([
    ['known-0000', { model: 'claude-fable-5-2', effort: 'high', contextTokens: 0, lastActiveAt: 5 }],
  ]);
  const disks = new Map([['known-0000', 4096]]);
  const [known, unknown] = withDetails(sessions, branches, transcripts, new Map(), new Map(), disks);
  assert.equal(known.branch, 'staging');
  assert.equal(known.diskBytes, 4096);
  assert.equal(unknown.diskBytes, null);
  assert.equal(known.model, 'claude-fable-5-2');
  assert.equal(known.contextTokens, 0);
  assert.equal(known.lastActiveAt, 5);
  assert.deepEqual(
    [unknown.branch, unknown.model, unknown.effort, unknown.contextTokens, unknown.lastActiveAt],
    [null, null, null, null, null],
  );
});

test('withDetails takes memory by pid, and none for a session without one', () => {
  const sessions = [normalizeAgent(agent({ pid: 100 })), normalizeAgent(agent({ pid: 200 })), normalizeAgent(agent({ pid: null }))];
  const [a, b, c] = withDetails(sessions, new Map(), new Map(), new Map(), new Map([[100, 0], [200, 5]]));
  assert.deepEqual([a.memoryBytes, b.memoryBytes, c.memoryBytes], [0, 5, null]);
});

test('search keeps match positions with characters whose lower case is longer', () => {
  const entries = [{ sessionId: 's', title: 'İstanbul', cwd: '/w', branch: '', lastAt: 1, text: 'İİİİİİİİİİ hello world target here' }];
  const [result] = searchTranscripts(entries, 'TARGET').results;
  assert.equal(result.snippet.match, 'target');
  assert.equal(foldCase('İa'), 'İa');
  assert.equal(foldCase('İ AB'), 'İ ab'); // the rest of the text is still folded
  assert.equal(searchTranscripts([{ ...entries[0], text: 'İİİ hello WORLD' }], 'world').total, 1);
  assert.equal(foldCase('ÄB'), 'äb');
});

test('readTranscript keeps the conversation words and a title, and nothing else', () => {
  const line = (entry) => JSON.stringify(entry);
  const text = [
    line({ type: 'user', cwd: '/w/app', gitBranch: 'dev', timestamp: '2026-11-01T10:00:00Z', message: { content: 'Fix the refund rounding <system-reminder>secret context</system-reminder>' } }),
    line({ type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'hidden' }, { type: 'text', text: 'Rounding fixed.' }, { type: 'tool_use', name: 'Bash' }] } }),
    line({ type: 'user', message: { content: [{ type: 'tool_result', content: 'tool output' }] } }),
    line({ type: 'user', isMeta: true, message: { content: 'injected' } }),
    line({ type: 'assistant', isSidechain: true, message: { content: [{ type: 'text', text: 'subagent words' }] } }),
    line({ type: 'user', message: { content: '<task-notification><summary>Build done</summary></task-notification>' } }),
    line({ type: 'ai-title', aiTitle: 'Refund rounding' }),
    '{"type":"user", cut in half',
  ].join('\n');
  const entry = readTranscript(text);
  assert.equal(entry.title, 'Refund rounding');
  assert.deepEqual([entry.cwd, entry.branch, entry.startedAt], ['/w/app', 'dev', Date.parse('2026-11-01T10:00:00Z')]);
  assert.equal(entry.text, 'Fix the refund rounding\n\nRounding fixed.\n\nBuild done');
  assert.equal(readTranscript(line({ type: 'custom-title', customTitle: 'x' })), null);
  // A name you gave wins over the generated one; without either, the first prompt.
  assert.equal(readTranscript(`${text}\n${line({ type: 'custom-title', customTitle: 'Mine' })}`).title, 'Mine');
  assert.equal(readTranscript(text.split('\n').slice(0, 2).join('\n')).title, 'Fix the refund rounding');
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

test('withDetails rounds memory to two figures, so small RSS changes do not make a new snapshot', () => {
  const [session] = withDetails([{ sessionId: 's', pid: 7, cwd: '/w' }], new Map(), new Map(), new Map(), new Map([[7, 588_906_496]]));
  assert.equal(session.memoryBytes, 590_000_000);
  const [steady] = withDetails([{ sessionId: 's', pid: 7, cwd: '/w' }], new Map(), new Map(), new Map(), new Map([[7, 592_000_000]]));
  assert.equal(steady.memoryBytes, session.memoryBytes);
});

test('parseEndedBackground lists finished background sessions by their short id', () => {
  const list = [
    { id: 'aaaa1111', sessionId: 'aaaa1111-0000', kind: 'background', state: 'done', name: 'archive' },
    { id: 'bbbb2222', sessionId: 'bbbb2222-0000', kind: 'background', pid: 5, status: 'busy', name: 'live' },
    { id: 'aaaa1111', sessionId: 'aaaa1111-0000', kind: 'interactive', state: 'done', name: 'not background' },
  ];
  assert.deepEqual([...parseEndedBackground(JSON.stringify(list))], [['aaaa1111-0000', 'aaaa1111']]);
  assert.equal(parseEndedBackground('{}').size, 0);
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

test('locate: a background session is where `claude attach` shows it, never the service tty', () => {
  const bg = (overrides) => ({ ...normalizeAgent(agent({ kind: 'background', status: 'busy', ...overrides })) });
  const sessions = [
    bg({ pid: 1, id: 'bbbb2222', sessionId: 'bbbb2222-0000', name: 'claude-sessions' }),
    bg({ pid: 2, id: '11112222', sessionId: '11112222-0000', name: 'claude-sessions-two' }),
    bg({ pid: 3, id: '33334444', sessionId: '33334444-0000', name: 'report' }),
  ];
  const ttys = new Map([[1, '/dev/ttys005'], [2, '/dev/ttys006'], [3, '/dev/ttys007']]);
  const panes = parseTmuxPanes('%1\t/dev/ttys002\tagents:0.0\n');
  const attaches = [
    { tty: '/dev/ttys002', target: 'bbbb2222' },
    { tty: '/dev/ttys008', target: 'claude-sessions' }, // names two sessions: points at neither
  ];
  const [first, second, third] = locate(sessions, ttys, panes, attaches);
  assert.deepEqual([first.tty, first.pane, first.location], ['/dev/ttys002', '%1', 'tmux agents:0.0']);
  assert.deepEqual([second.tty, second.location], [null, null]);
  assert.deepEqual([third.tty, third.location], [null, null]);
  // An interactive session keeps its own tty.
  const [own] = locate([normalizeAgent(agent({ pid: 1 }))], ttys, panes, attaches);
  assert.equal(own.tty, '/dev/ttys005');
});

test('transcriptReader fed in pieces gives what readTranscript gives for the whole', () => {
  const lines = [
    JSON.stringify({ type: 'user', cwd: '/w', gitBranch: 'main', timestamp: '2026-01-01T00:00:00Z', message: { content: 'first ask' } }),
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'an answer' }] } }),
    JSON.stringify({ type: 'custom-title', customTitle: 'named later' }),
  ];
  const reader = transcriptReader();
  assert.equal(reader.result(), null);
  reader.add(`${lines[0]}\n`);
  assert.equal(reader.result().title, 'first ask');
  reader.add(`${lines[1]}\n${lines[2]}\n`);
  assert.deepEqual(reader.result(), readTranscript(lines.join('\n')));
  assert.equal(reader.result().title, 'named later');
});
