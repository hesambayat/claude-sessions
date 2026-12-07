// The cards. A card is built once per sessionId and then only patched: text and attributes
// are written only when they differ, and a card is moved only when its place changed. So an
// update never restarts a marquee or animation, never takes focus, never scrolls.

import { measure } from '../matrix/font.js';
import { boardOrder } from '../view/states.js';
import { cardView } from '../view/card.js';
import { post } from './api.js';
import { copyWidth, idButton, placeCorners, wordButton } from './buttons.js';
import { dot, el, setAttribute, setClass, setHidden, setText } from './dom.js';
import { showLogs } from './logs.js';
import { mascotFrame } from './mascots.js';
import { say, trackActive } from './readout.js';
import { page, reducedMotion, ui } from './state.js';

const CARD_PADDING = 4; // dots inside a card's frame, as styles/cards.css .card padding

export const cards = new Map(); // sessionId -> { node, parts, session, view, busy }
const board = { node: null, grid: null }; // the one section and grid every card sits in

async function focusSession(card) {
  if (card.busy) return; // one request per card at a time, however fast the clicks come
  card.busy = true;
  const { session } = card;
  const result = await post('/api/focus', { sessionId: session.sessionId });
  card.busy = false;
  if (result.ok) say(`Focused ${session.name}.`, { bad: false });
  else say(result.message || 'That did not work.');
}

async function stopSession(card) {
  if (card.busy) return;
  card.busy = true;
  const { session } = card;
  say(`Stopping ${session.name}...`, { bad: false, mark: '·' });
  const result = await post('/api/stop', { sessionId: session.sessionId });
  card.busy = false;
  say(result.message || (result.ok ? `Stopped ${session.name}.` : 'That did not work.'), { bad: !result.ok });
}

async function remoteControl(card) {
  if (card.busy) return;
  card.busy = true;
  const { session } = card;
  say(card.view.remoteOn ? `Opening ${session.name} at claude.ai/code...` : `Turning Remote Control on in ${session.name}...`, { bad: false, mark: '·' });
  const result = await post('/api/remote', { sessionId: session.sessionId });
  card.busy = false;
  say(result.message || (result.ok ? 'Done.' : 'That did not work.'), { bad: !result.ok });
}

function buildCard(sessionId) {
  // The slot holds the card and, beside it, controls that cannot sit inside a button.
  const slot = el('div', 'slot');
  const node = el('button', 'card');
  node.type = 'button';
  const parts = {
    name: dot('name', { fit: 'marquee' }),
    state: el('span', 'row state'),
    glyph: dot('mascot', { inline: '', font: 'mascot', 'aria-hidden': 'true' }),
    stateText: dot('state-text', { fit: 'marquee' }),
    path: dot('path', { font: 'small', fit: 'clip-start' }),
    branch: dot('branch', { font: 'small' }),
    spec: dot('spec', { font: 'small' }),
    ctx: el('span', 'row ctx'),
    tokens: dot('ctx-tokens', { font: 'small', inline: '' }),
    meter: el('dot-meter'),
    percent: dot('', { font: 'small', inline: '' }),
    usage: el('span', 'row usage'),
    where: dot('where', { font: 'small' }),
    seen: dot('seen', { font: 'small' }),
    id: idButton('card-id'),
  };
  // STOP (background sessions): an icon that turns into ? on the first press and ends the
  // session on the second.
  parts.stop = wordButton('■', 'stop', '', {
    icon: true,
    armed: '?',
    confirm: () => say(`Press the stop button again to end ${card.session.name}. Its conversation is kept.`, { bad: false, mark: '!' }),
    press: () => stopSession(card),
  });
  // LOG: a background session's latest output, in place of the board, without attaching (ui/logs.js).
  parts.log = wordButton('☰', 'log', '', { icon: true, press: () => showLogs(card.session, parts.log.button) });
  // REMOTE: turns Remote Control on in an interactive session in tmux or cmux, on the second press.
  parts.remote = wordButton('📡', 'remote', '', {
    icon: true,
    now: () => card.view.remoteOn, // on already: opens its page, nothing to confirm
    confirm: () =>
      say(`Press the Remote Control button again to type /remote-control into ${card.session.name}. Only while it is idle; a draft in its prompt would be sent with it.`, { bad: false, mark: '!' }),
    press: () => remoteControl(card),
  });
  slot.append(node, parts.id.button, parts.remote.button, parts.log.button, parts.stop.button);
  parts.meter.setAttribute('scale', '3');
  parts.meter.setAttribute('aria-hidden', 'true'); // the button's label already says the number
  const value = el('span', 'ctx-value');
  value.append(parts.percent);
  parts.state.append(parts.glyph, parts.stateText);
  parts.ctx.append(parts.tokens, parts.meter, value);
  node.append(parts.name, parts.state, parts.path, parts.branch, parts.spec, parts.ctx, parts.usage, el('span', 'spring'), parts.where, parts.seen);

  const card = { slot, node, parts, session: null, view: null, busy: false };
  // Name and reason scroll only while the card has the pointer or the keyboard; the readout
  // line shows the same card in full straight away.
  trackActive(node, card, (active) => {
    parts.name.toggleAttribute('active', active);
    parts.stateText.toggleAttribute('active', active);
  });
  node.addEventListener('click', () => {
    if (card.view.canFocus) focusSession(card);
    else say(`No terminal to open: ${card.session.name} has none.`);
  });
  card.disarmStop = parts.stop.disarm;
  cards.set(sessionId, card);
  return card;
}

function patchCard(card, session, view) {
  const { node, parts } = card;
  const stateChanged = card.view?.state !== view.state;
  card.session = session;
  card.view = view;
  setClass(node, `card ${view.state}`);
  setAttribute(node, 'aria-disabled', String(!view.canFocus));
  setAttribute(node, 'aria-label', view.label);
  setHidden(parts.stop.button, !view.stoppable);
  setHidden(parts.log.button, !view.hasLogs);
  setAttribute(parts.log.button, 'aria-label', `Show the latest output of ${session.name}, without attaching`);
  parts.log.button.dataset.hint = `Log: the latest output of ${session.name}, without attaching`;
  setAttribute(parts.stop.button, 'aria-label', `Stop ${session.name}. Press twice: the first press asks.`);
  parts.stop.button.dataset.hint = `Stop: ends ${session.name}, its conversation is kept · press twice`;
  setHidden(parts.remote.button, !view.remotable);
  parts.remote.button.classList.toggle('on', view.remoteOn);
  parts.remote.button.dataset.hint = view.remoteOn
    ? `Remote Control is on in ${session.name} · press to open it at claude.ai/code`
    : `Remote Control is off: types /remote-control into ${session.name} · press twice`;
  setAttribute(
    parts.remote.button,
    'aria-label',
    view.remoteOn
      ? `Remote Control is on in ${session.name}. Press to open it at claude.ai/code.`
      : `Turn Remote Control on in ${session.name}: types /remote-control into it, to follow it from claude.ai/code or the Claude app. Press twice: the first press asks.`,
  );
  parts.id.show(session.sessionId, view.shortId, session.name);
  // The stop icon sits in the corner, 3 dots in from the card's edge; the log and remote icons
  // and then the id button sit 2 dots apart left of it, or the id in the corner alone.
  const cornersWidth = placeCorners([
    ...(view.stoppable ? [parts.stop] : []),
    ...(view.hasLogs ? [parts.log] : []),
    ...(view.remotable ? [parts.remote] : []),
    { button: parts.id.button, width: copyWidth(view.shortId) },
  ]);

  const line = (part, text) => {
    setText(part, text);
    setHidden(part, !text);
  };
  line(parts.name, view.name);
  setText(parts.glyph, view.mascot[reducedMotion.matches ? 0 : mascotFrame()]);
  setText(parts.stateText, view.stateText);
  line(parts.path, view.path);
  line(parts.branch, view.branch);
  line(parts.spec, view.spec);
  setText(parts.tokens, view.contextTokens);
  line(parts.percent, view.contextPercent);
  // Memory and disk, each coloured by how large it is (view/sizes.js sizeLevel), as in search.
  // Drawn as parts (a drawn line drops the spaces at its ends), rebuilt only on a change.
  const usageKey = view.sizes.map((size) => `${size.level}:${size.text}`).join('|');
  if (parts.usage.dataset.key !== usageKey) {
    parts.usage.dataset.key = usageKey;
    parts.usage.replaceChildren(
      ...view.sizes.flatMap((size, index) => [
        ...(index ? [dot('sep', { font: 'small', inline: '' }, '·')] : []),
        dot(`size ${size.level}`, { font: 'small', inline: '' }, size.text),
      ]),
    );
  }
  setHidden(parts.usage, view.sizes.length === 0);
  line(parts.where, view.where);
  // The last line shares its row with the corner buttons (the id, and the icons and STOP).
  // Text never runs under them: a line that does not fit beside them gets shorter
  // ("ACTIVE 3M AGO", then "3M AGO", then "3M"; "JUST NOW" ends as "NOW"), and is blanked when
  // even that does not fit, its row kept so nothing above moves down into the buttons.
  const room = page.dots.card - CARD_PADDING - cornersWidth - 3;
  const bare = view.seen.replace(/^\S+ /, '');
  const seen = [view.seen, bare, bare.replace(/ AGO$|^JUST /, '')].find((text) => measure(text, { font: 'small' }) <= room) || '';
  setText(parts.seen, seen);
  setHidden(parts.seen, false);

  const metered = view.percent !== null;
  setHidden(parts.ctx, !view.contextTokens && !view.contextPercent);
  setClass(parts.ctx, `row ctx${metered ? ' metered' : ''}${view.hot ? ' hot' : ''}`);
  setHidden(parts.meter, !metered);
  // With a meter the token slot stays even when empty, so the meter starts where the others do.
  setHidden(parts.tokens, !metered && !view.contextTokens);
  if (metered) setAttribute(parts.meter, 'value', String(view.percent));
  // The meter's unlit colour comes from a custom property the state class sets; some
  // browsers do not repaint a canvas for that on their own.
  if (stateChanged) parts.meter.redraw?.();
}

// One grid for all cards: their colour says the state, their order says what comes first.
export function buildGrid() {
  const node = el('section', 'cards');
  node.setAttribute('aria-label', 'Sessions');
  const grid = el('div', 'grid');
  node.append(grid);
  node.hidden = true;
  ui.sessions.append(node);
  board.node = node;
  board.grid = grid;
}

// Puts a card at its place. Moving a node drops focus in browsers without moveBefore, so
// it is handed back; either way the page does not scroll.
function place(grid, node, before) {
  const focused = node.contains(document.activeElement) ? document.activeElement : null;
  if (node.isConnected && typeof grid.moveBefore === 'function') grid.moveBefore(node, before);
  else grid.insertBefore(node, before);
  if (focused && document.activeElement !== focused) focused.focus({ preventScroll: true });
}

export function renderCards(sessions, home) {
  const now = Date.now();
  const wanted = new Set(sessions.map((session) => session.sessionId));
  for (const [sessionId, card] of cards) {
    if (wanted.has(sessionId)) continue;
    card.disarmStop();
    card.parts.remote.disarm();
    card.slot.remove();
    cards.delete(sessionId);
    if (page.hovered === card) page.hovered = null;
    if (page.focused === card) page.focused = null;
  }
  setHidden(board.node, sessions.length === 0);
  boardOrder(sessions).forEach((session, index) => {
    const card = cards.get(session.sessionId) || buildCard(session.sessionId);
    patchCard(card, session, cardView(session, { home, now }));
    const current = board.grid.children[index] || null;
    if (current !== card.slot) place(board.grid, card.slot, current);
  });
}
