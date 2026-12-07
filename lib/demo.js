// Made-up sessions for designing and testing the page: every state, long and short names,
// missing details. Served only when the page asks with ?demo=<name>; never mixed with real ones.

// Every made-up session id starts with this. Its first block is seven zeros, so a card's id
// button reads 0000000, and no real session (a random UUID) is ever taken for a demo one.
const DEMO_PREFIX = '0000000-demo-';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MB = 1024 * 1024;

function session(index, fields) {
  return {
    sessionId: `${DEMO_PREFIX}${String(index).padStart(2, '0')}`,
    kind: 'interactive',
    pid: 40000 + index,
    status: 'idle',
    state: null,
    waitingFor: null,
    attention: 'idle',
    tty: `/dev/ttys0${String(10 + index)}`,
    pane: null,
    location: `ttys0${10 + index}`,
    branch: null,
    model: null,
    effort: null,
    contextTokens: null,
    contextPercent: null,
    memoryBytes: null,
    diskBytes: null,
    ...fields,
  };
}

function mixed(now) {
  const needs = { status: 'waiting', attention: 'needs_you' };
  const running = { status: 'busy', state: 'working', attention: 'running' };
  return [
    session(1, { ...needs, name: 'checkout-api', cwd: '/Users/demo/Projects/backend', branch: 'fix/TK-412-refund-rounding', worktree: true, waitingFor: 'permission prompt', model: 'claude-opus-5-5', effort: 'high', contextTokens: 412_300, contextPercent: 41, startedAt: now - 3 * HOUR, lastActiveAt: now - 2 * MINUTE, pane: '%4', location: 'tmux work:2.0', memoryBytes: 612 * MB, diskBytes: 38 * MB }),
    session(2, { ...needs, name: 'reports ui polish and empty states', cwd: '/Users/demo/Projects/web-console', branch: 'feat/reports/empty-states', waitingFor: 'input needed', model: 'claude-fable-5-2', effort: 'medium', contextTokens: 188_000, contextPercent: 94, startedAt: now - 2 * DAY, lastActiveAt: now - 14 * MINUTE, memoryBytes: 1_310 * MB, diskBytes: 214 * MB }),
    session(3, { ...needs, name: 'deploy', cwd: '/Users/demo/Projects/infra', branch: 'main', waitingFor: 'sandbox request', model: 'claude-sonnet-5-5', effort: 'low', contextTokens: 9_400, contextPercent: 5, startedAt: now - 20 * MINUTE, lastActiveAt: now - 30_000, pane: '%7', location: 'tmux ops:1.1', memoryBytes: 296 * MB, diskBytes: 900_000 }),
    session(4, { ...running, name: 'review-be', cwd: '/Users/demo/Projects/backend', branch: 'dev', model: 'claude-opus-5-5', effort: 'medium', contextTokens: 87_875, contextPercent: 9, startedAt: now - 12 * DAY, lastActiveAt: now - 5_000, memoryBytes: 488 * MB, diskBytes: 12 * MB }),
    session(5, { ...running, name: 'parallel readonly subagents demo', kind: 'background', olderClaude: true, cwd: '/Users/demo/Projects/web-console', branch: 'staging', model: 'claude-fable-5-2', effort: 'xhigh', contextTokens: 202_220, contextPercent: 51, startedAt: now - 2 * HOUR, lastActiveAt: now - 1_000, memoryBytes: 2_450 * MB, diskBytes: 96 * MB }),
    session(6, { ...running, name: 'relay-0b', remoteUrl: 'https://claude.ai/code/session_0demo', cwd: '/Users/demo/Projects/relay/packages/server/src/realtime', branch: '3f9c2ab', model: 'claude-haiku-5-5', effort: 'low', contextTokens: 640, contextPercent: 0, startedAt: now - 9 * DAY, lastActiveAt: now - 40_000, pane: '%2', location: 'tmux work:1.0', memoryBytes: 231 * MB, diskBytes: 140_000 }),
    session(7, { name: 'web-console-55', cwd: '/Users/demo/Projects/web-console', branch: 'staging', model: 'claude-fable-5-2', effort: 'medium', contextTokens: 126_190, contextPercent: 32, startedAt: now - 2 * HOUR, lastActiveAt: now - 53 * MINUTE, memoryBytes: 402 * MB, diskBytes: 27 * MB }),
    session(8, { name: 'backend-60', cwd: '/Users/demo/Projects/backend', branch: 'dev', model: 'claude-opus-5-5', effort: 'medium', contextTokens: 257_292, contextPercent: 100, startedAt: now - 46 * HOUR, lastActiveAt: now - 11 * MINUTE, memoryBytes: 744 * MB, diskBytes: 1_180 * MB }),
    session(9, { name: 'yo', cwd: '/Users/demo/Projects', startedAt: now - 13 * MINUTE, lastActiveAt: now - 12 * MINUTE, pane: '%9', location: 'tmux agents:0.1', memoryBytes: 188 * MB }),
    session(10, { name: 'pricing-rules', cwd: '/Users/demo/Projects/backend', branch: 'dev', model: 'claude-opus-5-5', effort: 'medium', contextTokens: 79_514, startedAt: now - 34 * DAY, lastActiveAt: now - 6 * DAY, diskBytes: 19 * MB }),
    session(11, { name: 'nightly-report', kind: 'background', olderClaude: true, tty: null, location: null, cwd: '/Users/demo/Projects/reports', branch: 'main', model: 'claude-sonnet-5-5', effort: 'medium', contextTokens: 31_000, contextPercent: 16, startedAt: now - 5 * HOUR, lastActiveAt: now - 4 * HOUR }),
    session(12, { name: 'Ünïcödé & <b>markup</b> "quotes"', cwd: '/Users/demo/Projects/a-very-long-folder-name-that-keeps-going/and-going/until-it-cannot-fit', branch: 'refactor/a-branch-name-that-is-far-too-long-to-show-in-full', model: 'claude-fable-5-2', effort: 'max', contextTokens: 1_240_000, contextPercent: 67, startedAt: now - 27 * DAY, lastActiveAt: now - 3 * HOUR, memoryBytes: 13_900 * MB, diskBytes: 999 * MB }),
  ];
}

const SCENES = {
  // The default: every state at once.
  mixed,
  // Nothing needs attention: the calm, common case.
  calm: (now) => mixed(now).filter((item) => item.attention !== 'needs_you'),
  one: (now) => mixed(now).slice(6, 7),
  empty: () => [],
  // Enough cards to need scrolling.
  many: (now) =>
    [0, 1, 2].flatMap((round) =>
      mixed(now).map((item, index) => ({
        ...item,
        sessionId: `${DEMO_PREFIX}${round}-${index}`,
        name: round ? `${item.name} ${round + 1}` : item.name,
      })),
    ),
};

export function isDemoSessionId(sessionId) {
  return typeof sessionId === 'string' && sessionId.startsWith(DEMO_PREFIX);
}

// Returns a snapshot in the same shape the real poll produces. An unknown scene gives "mixed".
export function demoSnapshot(scene, now = Date.now()) {
  if (scene === 'error') {
    return {
      sessions: [],
      error: 'The claude command was not found. Start this app from a shell where `claude` works.',
      home: '/Users/demo',
      polledAt: now,
      claudeVersion: null,
      health: { concerns: [] },
    };
  }
  // hasOwn: the scene name comes from the URL, and "constructor" must not find Object's own.
  const build = Object.hasOwn(SCENES, scene) ? SCENES[scene] : SCENES.mixed;
  return {
    sessions: build(now),
    error: null,
    home: '/Users/demo',
    polledAt: now,
    claudeVersion: '2.1.337',
    health: { concerns: scene === 'calm' ? [] : ['Last update attempt: failed (install_failed)'] },
  };
}

// The ended sessions of demoPast that ran in the background, so search offers to clear them.
export const DEMO_FINISHED_BACKGROUND = new Set([`${DEMO_PREFIX}past-1`]);

// Made-up terminal output for a demo background session's logs.
export function demoLogs(sessionId) {
  const name = mixed(Date.now()).find((item) => item.sessionId === sessionId)?.name || 'session';
  return [
    `> ${name}`,
    '',
    '⏺ Reading the failing tests first.',
    '  ⎿  Read src/refunds.test.ts (212 lines)',
    '⏺ Bash(npm test -- refunds)',
    '  ⎿  ✗ rounds half-up on partial refunds',
    '     Expected 10.05, received 10.04',
    '⏺ The refund total is rounded twice. Moving the rounding to the end.',
    '  ⎿  Updated src/refunds.ts with 3 additions and 5 removals',
    '⏺ Bash(npm test -- refunds)',
    '  ⎿  ✓ 14 passed',
    '',
    '✻ Thinking…',
  ];
}

// Made-up transcripts for search: the demo sessions plus some that have ended.
export function demoPast(now = Date.now()) {
  const live = mixed(now).map((item) => ({
    sessionId: item.sessionId,
    title: item.name,
    cwd: item.cwd,
    branch: item.branch || '',
    startedAt: item.startedAt,
    lastAt: item.lastActiveAt,
    text: `Working on ${item.name} in ${item.cwd}. Run the tests, then fix what fails.`,
  }));
  const ended = [
    ['refund rounding spike', '/Users/demo/Projects/backend', 'spike/rounding', 3 * DAY, 'Compare banker\'s rounding with half-up for refunds. The tests in refunds.test.ts show the drift.'],
    ['tmux layout notes', '/Users/demo/Projects/dotfiles', 'main', 9 * DAY, 'Split the window into three panes and keep the dashboard in the right one.'],
    ['migrate status line', '/Users/demo/Projects/infra', '', 21 * DAY, 'The status line script writes a JSON file per session with the context percent.'],
  ].map(([title, cwd, branch, age, text], index) => ({
    sessionId: `${DEMO_PREFIX}past-${index + 1}`,
    diskBytes: [2_400_000, 310_000, 17_000_000][index],
    title,
    cwd,
    branch,
    startedAt: now - age - HOUR,
    lastAt: now - age,
    text,
  }));
  return [...live, ...ended];
}
