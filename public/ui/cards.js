// The cards. A card is built once per sessionId and then only patched: text and attributes
// are written only when they differ, and a card is moved only when its place changed. So an
// update never restarts a marquee or animation, never takes focus, never scrolls.

import { measure } from '../matrix/font.js';
import { boardOrder } from '../view/states.js';
import { cardView } from '../view/card.js';
import { post } from './api.js';
import { copyWidth, idButton, stopWidth, twoPress } from './buttons.js';
import { dot, el, setAttribute, setClass, setHidden, setText } from './dom.js';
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
  const result = await post('/api/focus', session.sessionId);
  card.busy = false;
  if (result.ok) say(`Focused ${session.name}.`, { bad: false });
  else say(result.message || 'That did not work.');
}

async function stopSession(card) {
  if (card.busy) return;
  card.busy = true;
  const { session } = card;
  say(`Stopping ${session.name}...`, { bad: false, mark: '·' });
  const result = await post('/api/stop', session.sessionId);
  card.busy = false;
  say(result.message || (result.ok ? `Stopped ${session.name}.` : 'That did not work.'), { bad: !result.ok });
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
    stop: el('button', 'corner stop'),
    stopText: dot('', { font: 'small', inline: '' }, 'STOP'),
    id: idButton('card-id'),
  };
  parts.stop.type = 'button';
  parts.stop.append(parts.stopText);
  slot.append(node, parts.stop, parts.id.button);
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
  card.disarmStop = twoPress(parts.stop, parts.stopText, 'STOP', {
    ask: () => say(`Press STOP again to end ${card.session.name}. Its conversation is kept.`, { bad: false, mark: '!' }),
    act: () => stopSession(card),
  });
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
  setHidden(parts.stop, !view.stoppable);
  setAttribute(parts.stop, 'aria-label', `Stop ${session.name}. Press twice: the first press asks.`);
  parts.id.show(session.sessionId, view.shortId, session.name);
  // STOP sits in the corner, 3 dots in from the card's edge, as wide as SURE? so its second
  // word moves nothing; the id button sits 2 dots left of it, or in the corner without it.
  parts.stop.style.width = `calc(var(--u) * ${stopWidth()})`;
  parts.id.button.style.right = `calc(var(--u) * ${view.stoppable ? 3 + stopWidth() + 2 : 3})`;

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
  // The last line shares its row with the corner buttons (the id, and STOP on a background
  // session). Text never runs under them: a line that does not fit beside them is blanked,
  // its row kept so nothing above moves down into the buttons. With STOP the line is not
  // shown at all (styles/cards.css), so only the id needs room here.
  const buttons = 3 + copyWidth(view.shortId);
  const room = page.dots.card - CARD_PADDING - buttons - 3;
  setText(parts.seen, measure(view.seen, { font: 'small' }) <= room ? view.seen : '');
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
