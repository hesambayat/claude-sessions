// Everything one card shows, from one session.
// No DOM in view/: it runs in Node and is unit-tested there.
//
// Invariant: a fact that is not known produces an empty string (or null), never a
// placeholder. The page hides a row whose string is empty.

import { usageOf } from './sizes.js';
import { canOpen, stateOf, STATES } from './states.js';
import { ago, caps, compact, fold, shortId, shortPath } from './text.js';

// A context this full is about to be compacted: the card marks it.
const CONTEXT_HOT_PERCENT = 85;

// Everything one card shows. `name` and `stateText` are for the 5x7 font, the other lines
// for the small caps font. `full` is what the readout line shows: true case, never cut
// here. `label` is the card's whole content in plain words, for screen readers.
export function cardView(session, { home = '', now = Date.now() } = {}) {
  const state = stateOf(session);
  const { word, mascot, plain } = STATES[state];
  const canFocus = canOpen(session);
  // Background sessions run under Claude Code's background service: `claude stop` ends one.
  const stoppable = session.kind === 'background';
  const name = String(session.name || 'unnamed');
  const path = shortPath(session.cwd, home);
  const branch = session.branch ? String(session.branch) : '';
  // A linked worktree (`git worktree add`, or `claude --worktree`) says so beside its branch.
  const worktree = Boolean(branch && session.worktree);
  // A background session started before the installed Claude Code runs an older version.
  const older = Boolean(session.olderClaude);
  const waiting = session.waitingFor ? String(session.waitingFor) : '';
  const model = session.model ? String(session.model).replace(/^claude-/, '') : '';
  const effort = session.effort ? String(session.effort) : '';
  const percent = Number.isFinite(session.contextPercent)
    ? Math.round(Math.min(100, Math.max(0, session.contextPercent)))
    : null;
  const tokens = Number.isFinite(session.contextTokens) ? compact(session.contextTokens) : '';
  const { usage, usagePlain, sizes } = usageOf(session);
  const background = session.kind && session.kind !== 'interactive' ? String(session.kind) : '';
  const active = ago(session.lastActiveAt, now);
  const started = ago(session.startedAt, now);
  const seen = active ? `active ${active}` : started ? `started ${started}` : '';
  const hot = percent !== null && percent >= CONTEXT_HOT_PERCENT;

  // Tokens sit left of the meter and the percent right of it. Without a percent there is
  // no meter, so a bare count says what it counts.
  const contextTokens = percent !== null ? tokens : tokens && `${tokens} tokens`;
  const contextPercent = percent !== null ? `${hot ? '▲' : ''}${percent}%` : '';
  const contextPlain = [percent !== null && `${percent}%`, tokens && `${tokens} tokens`].filter(Boolean).join(', ');

  const sentence = (text) => (text ? `${text}.` : '');
  // State and reason come first: that is what someone tabbing through the cards needs.
  const label = [
    sentence(`${plain}${waiting ? `, ${waiting}` : ''}: ${name}`),
    sentence([path && `Folder ${path}`, branch && `branch ${branch}${worktree ? ', in a worktree' : ''}`].filter(Boolean).join(', ')),
    sentence([model && `Model ${model}`, effort && `effort ${effort}`].filter(Boolean).join(', ')),
    sentence(contextPlain && `Context ${contextPlain}${hot ? ', nearly full' : ''}`),
    sentence(usagePlain && usagePlain[0].toUpperCase() + usagePlain.slice(1)),
    sentence(
      [session.location ? `Runs in ${session.location}` : 'No terminal', background && `${background} session`, older && 'on an older Claude Code']
        .filter(Boolean)
        .join(', '),
    ),
    sentence(seen && seen[0].toUpperCase() + seen.slice(1)),
    // A background session's card shows its output: attaching is a step of its own, from there.
    stoppable
      ? 'Press to read its latest output; attach to it from there.'
      : !canFocus
        ? 'It cannot be opened.'
        : session.tty
          ? 'Press to bring its terminal to the front.'
          : 'Press to open it in a new tmux window.',
    stoppable && 'Its stop button ends it; the conversation is kept.',
    !background && session.remoteUrl && 'Remote Control is on.',
  ]
    .filter(Boolean)
    .join(' ');

  return {
    state,
    canFocus,
    stoppable,
    // Its latest output can be read (Claude Code's background service keeps it): a press on
    // the card shows it, and attaching is a button there, so a stray click attaches nothing.
    hasLogs: stoppable,
    // Remote Control: on (its claude.ai/code page can be opened), or able to be turned on from
    // here (an interactive session in a tmux pane).
    remoteOn: !background && Boolean(session.remoteUrl),
    remotable: !background && Boolean(session.pane || session.remoteUrl),
    older,
    name: fold(name),
    mascot,
    // The reason a session waits is the most useful thing on its card, so it takes the
    // state line; its colour and the flooded tile already say "needs you".
    stateText: waiting ? fold(waiting.toUpperCase()) : word,
    path: caps(path),
    branch: branch ? caps(`⎇ ${branch}${worktree ? ' · worktree' : ''}`) : '',
    spec: caps([model, effort].filter(Boolean).join(' · ')),
    percent,
    hot,
    contextTokens: caps(contextTokens),
    contextPercent: caps(contextPercent),
    usage,
    sizes,
    shortId: shortId(session.sessionId),
    where: caps(
      // Only a background session can be older, so "old claude" stands in for "background":
      // both would not fit the narrowest card.
      [
        stoppable ? (session.tty ? session.location || '' : '') : !canFocus ? '× no terminal' : session.tty ? session.location || '' : 'opens in tmux',
        older ? 'old claude' : background,
      ]
        .filter(Boolean)
        .join(' · '),
    ),
    seen: caps(seen),
    full: { name: fold(name), path: fold(path), branch: branch ? fold(`⎇ ${branch}`) : '' },
    label,
  };
}
