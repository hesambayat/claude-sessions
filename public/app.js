// The billboard page: receives snapshots of sessions and keeps the dot display in step.
//
// Invariants:
// - Everything is placed in whole dots. This file turns the window's width into a pitch and
//   dot counts (--pitch, --left, --board, --card, --columns, --readout); board.css
//   multiplies them out.
// - A card is built once per sessionId and then only patched: text and attributes are
//   written only when they differ, and a card is moved only when its place changed. So an
//   update never restarts a marquee or animation, never takes focus, never scrolls.
// - Nothing ever covers a card or moves the layout to say something: full details, click
//   results and connection trouble all go to the readout line, whose room is reserved.
// - Session data is untrusted: it reaches the page through textContent and attributes only.

import { createAnnouncer } from './announce.js';
import { post } from './api.js';
import { charsIn, dot, el, setAttribute, setClass, setHidden, setLines, setText } from './dom.js';
import { measure } from './matrix.js';
import { allot, boardOrder, cardView, countStates, fold, notifyBody, onBoard, resultView, wrapText } from './view.js';

const GAP = 4; // dots between cards; board.css reads the same number as --gap
const CARD_MIN = 120; // dots: the narrowest card of a multi-column board (see test/view.test.js)
const CARD_MAX = 180;
const PANEL_PADDING = 6;
const CARD_PADDING = 4; // dots inside a card's frame, as board.css .card padding
const NARROW = 200; // boards with fewer dots than this get the compact hero
const TWO_LINES = 380; // and below this the readout line has two lines: one cannot hold name and folder
const LOST = 'Offline: no connection to the dashboard server. Start it with npm start.';
const HINT = 'Start claude in a terminal and it shows up here.';

const root = document.documentElement;
// ?compact: the small board in the Mac app's menu bar dropdown. Smaller dots, no hero, and
// cards cut to name, state and last activity (board.css .compact).
const compact = new URLSearchParams(location.search).has('compact');
root.classList.toggle('compact', compact);
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const $ = (id) => document.getElementById(id);
const ui = {
  board: $('board'), led: $('led'), title: $('title'), link: $('link'), summary: $('summary'), clock: $('clock'),
  notify: $('notify'), notifyText: $('notify-text'),
  hero: $('hero'), needsCount: $('needs-count'), needsLabel: $('needs-label'), needsNote: $('needs-note'),
  runningCount: $('running-count'), idleCount: $('idle-count'),
  problem: $('problem'), sessions: $('sessions'), empty: $('empty'), emptyHint: $('empty-hint'),
  readout: $('readout'), readoutCard: $('readout-card'), notice: $('notice'),
  searchOpen: $('search-open'), searchOpenText: $('search-open-text'), search: $('search'),
  searchInput: $('search-input'), searchText: $('search-text'), searchStatus: $('search-status'), results: $('results'),
};

const cards = new Map(); // sessionId -> { node, parts, session, view, busy }
const board = { node: null, grid: null }; // the one section and grid every card sits in
let latest = null; // the last valid snapshot
let lost = false;
let dots = { pitch: 3, board: 125, card: 120, narrow: true, lines: 2 };
let hovered = null; // the card under the pointer
let focused = null; // the card with the keyboard
let notice = null; // { text, bad }: the result of the last click, shown for a few seconds
let noticeTimer = null;

// ---- The grid: the window's width in whole dots -------------------------------------------

function measureWindow() {
  // Bigger dots on very wide screens, where the page is read from further away.
  const width = root.clientWidth;
  const pitch = compact ? 2 : width >= 3200 ? 5 : width >= 2000 ? 4 : 3;
  const total = Math.floor(width / pitch);
  const margin = total >= 300 ? 6 : 4;
  const inner = Math.max(24, total - margin * 2);
  const columns = Math.max(1, Math.floor((inner + GAP) / (CARD_MIN + GAP)));
  const card = Math.min(CARD_MAX, Math.floor((inner - GAP * (columns - 1)) / columns));
  const board = columns * card + GAP * (columns - 1);
  // Space the cards cannot use stays empty billboard, shared between both sides.
  const left = margin + Math.floor((inner - board) / 2);
  const narrow = board < NARROW;
  const pitchChanged = pitch !== dots.pitch;
  const lines = board < TWO_LINES ? 2 : 1;
  const cardChanged = card !== dots.card;
  dots = { pitch, board, card, narrow, lines };
  const values = {
    '--pitch': pitch, '--left': left, '--board': board, '--card': card, '--columns': columns, '--gap': GAP,
    // The readout line: a rule, then one line of 5x7 text (two on a narrow board).
    '--readout': lines === 2 ? 24 : 14,
    // Room for the widest values on each side, so every meter in a column has one length.
    '--ctx-tokens': Math.max(...['999K', '1.2M', '88.8M'].map((text) => measure(text, { font: 'small' }))),
    '--ctx-value': measure('▲100%', { font: 'small' }),
  };
  for (const [name, value] of Object.entries(values)) {
    if (root.style.getPropertyValue(name) !== String(value)) root.style.setProperty(name, String(value));
  }
  root.classList.toggle('narrow', narrow);
  // Not every browser repaints a canvas when only an inherited custom property changed.
  if (pitchChanged) for (const node of document.querySelectorAll('dot-text, dot-meter')) node.redraw?.();

  setText(ui.title, narrow ? 'SESSIONS' : 'CLAUDE SESSIONS');
  setText(ui.notifyText, narrow ? 'NOTIFY' : 'NOTIFY ME');
  setAttribute(ui.needsCount, 'scale', narrow ? '3' : '5');
  setAttribute(ui.needsLabel, 'scale', narrow ? '1' : '2');
  setAttribute(ui.runningCount, 'scale', narrow ? '2' : '3');
  setAttribute(ui.idleCount, 'scale', narrow ? '2' : '3');
  // Whether a card's last line fits beside its buttons depends on the card's width.
  if (cardChanged && latest) render();
  // Snippet widths are shared out in dots, so a new board width lays the results out again.
  if (search.open && search.data && search.data.board !== dots.board) renderResults();
  renderStatus();
}

// See board.css: keeps the fixed readout line on the page's grid at any scroll position.
function snapReadout() {
  const shift = parseFloat(root.style.getPropertyValue('--snap')) || 0;
  const top = ui.readout.getBoundingClientRect().top + shift + window.scrollY;
  const off = ((top % dots.pitch) + dots.pitch) % dots.pitch;
  if (off !== shift) root.style.setProperty('--snap', String(off));
}

// ---- Status: strip, error panel, readout line ---------------------------------------------

// The board shows old data when the connection is lost or the server's last read failed.
const isStale = () => lost || Boolean(latest?.error);


function renderStatus() {
  const error = latest?.error || '';
  const noData = Boolean(error) && latest.sessions.length === 0;
  const demo = new URLSearchParams(location.search).has('demo');
  const tone = lost || error ? 'bad' : latest ? 'live' : '';
  setClass(ui.led, `led ${tone}`);
  setClass(ui.link, `link ${tone}`);
  setText(ui.link, lost ? 'OFFLINE' : error ? 'ERROR' : !latest ? 'CONNECTING' : demo ? 'DEMO' : 'LIVE');
  ui.board.classList.toggle('stale', isStale());
  ui.summary.classList.toggle('off', noData || !latest);

  // An error with nothing else to show is the page's main content. With sessions on the
  // board it goes to the readout line instead, so the cards do not move.
  setHidden(ui.problem, !noData);
  if (noData) setLines(ui.problem, 'PROBLEM', error, dots.board - PANEL_PADDING * 2);
  // 8 dots of mark + 8 of gap + 8 of padding each side sit beside the hint.
  setLines(ui.emptyHint, '', HINT, dots.board - 40);

  const needs = latest ? countStates(latest.sessions).needs_you : 0;
  // A count from a lost connection is not a fact any more, so the tab does not claim it.
  document.title = lost ? 'Claude sessions (offline)' : needs ? `(${needs}) Claude sessions` : 'Claude sessions';
  renderReadout();
}

// What the readout line says, most urgent first: the result of a click, then the card under
// the pointer or keyboard, then standing trouble, then a quiet hint.
function readoutModel() {
  if (notice) return { message: `${notice.mark || (notice.bad ? '×' : '✓')} ${notice.text}`, tone: notice.bad ? 'bad' : 'good', live: true };
  const card = hovered || focused;
  if (card?.view && card.node.isConnected) return { card: card.view.full };
  if (lost) return { message: `× ${LOST}`, tone: 'bad', live: true };
  if (latest?.error && latest.sessions.length) return { message: `× ${latest.error}`, tone: 'bad', live: true };
  if (search.open) return { hint: 'PRESS A RESULT TO OPEN IT · ESC CLOSES SEARCH' };
  if (!latest || latest.sessions.length === 0) return {};
  const long = 'POINT AT A CARD OR FOCUS IT TO READ ITS FULL NAME, FOLDER AND BRANCH HERE';
  return { hint: measure(long, { font: 'small' }) <= dots.board ? long : 'FOCUS A CARD TO READ IT IN FULL' };
}

function renderReadout() {
  const model = readoutModel();
  const still = reducedMotion.matches;
  const width = dots.board;
  const key = JSON.stringify([model, width, dots.lines, still]);
  if (ui.readout.dataset.key !== key) {
    ui.readout.dataset.key = key;
    let cardRows = [];
    let noticeRows = [];

    if (model.message !== undefined) {
      const wrapped = wrapText(fold(model.message), charsIn(width));
      const room = dots.lines;
      // Fits the reserved lines: shown whole and still. Too long: it scrolls, or, when
      // motion is unwelcome, the line grows for as long as the message is up.
      const texts = wrapped.length <= room || still ? wrapped : [fold(model.message)];
      const attributes = texts.length === wrapped.length ? {} : { fit: 'marquee', active: '' };
      noticeRows = texts.map((text) => dot(`line ${model.tone}`, attributes, text));
    } else if (model.card) {
      // The name is never cut while there is room for it; folder and branch share the rest.
      const piece = (className, text, stillFit) => {
        const node = dot(className, { fit: still ? stillFit : 'marquee', active: '' }, text);
        return { node, wanted: measure(text) };
      };
      const name = piece('full-name', model.card.name, 'clip');
      const rest = [piece('', model.card.path, 'clip-start'), ...(model.card.branch ? [piece('', model.card.branch, 'clip')] : [])];
      const row = (pieces, room) => {
        const widths = allot(room - 8 * (pieces.length - 1), pieces.map((item) => item.wanted));
        const node = el('div', 'readout-row');
        pieces.forEach((item, index) => {
          item.node.style.width = `calc(var(--u) * ${widths[index]})`;
          node.append(item.node);
        });
        return node;
      };
      if (dots.lines === 2) cardRows = [row([name], width), row(rest, width)];
      else {
        // One row. The name takes what it needs first; only then is the remainder shared.
        const gaps = 8 * rest.length;
        const nameWidth = Math.min(name.wanted, width - gaps);
        const widths = [nameWidth, ...allot(width - gaps - nameWidth, rest.map((item) => item.wanted))];
        const node = el('div', 'readout-row');
        [name, ...rest].forEach((item, index) => {
          item.node.style.width = `calc(var(--u) * ${widths[index]})`;
          node.append(item.node);
        });
        cardRows = [node];
      }
    } else if (model.hint) {
      cardRows = [dot('line hint', { font: 'small' }, model.hint)];
    }
    ui.readoutCard.replaceChildren(...cardRows);
    ui.notice.replaceChildren(...noticeRows);
    setHidden(ui.readoutCard, noticeRows.length > 0);
    setHidden(ui.notice, noticeRows.length === 0);
  }
  snapReadout();
}

// `mark` replaces the leading × or ✓, for a line that is neither a failure nor a success.
function say(text, { bad = true, mark = '' } = {}) {
  notice = { text: String(text || ''), bad, mark };
  renderReadout();
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    notice = null;
    renderReadout();
  }, bad ? 7000 : 3000);
}

// ---- Cards ------------------------------------------------------------------------------

async function focusSession(card) {
  if (card.busy) return; // one request per card at a time, however fast the clicks come
  card.busy = true;
  const { session } = card;
  const result = await post('/api/focus', session.sessionId);
  card.busy = false;
  if (result.ok) say(`Focused ${session.name}.`, { bad: false });
  else say(result.message || 'That did not work.');
}

// A button that acts only on its second press: the first turns it into SURE? and says what
// will happen. The question lapses after CONFIRM_MS, or when focus leaves the button.
// Returns a function that takes the question back.
const CONFIRM_MS = 4000;

function twoPress(button, text, word, { ask, act }) {
  let armed = false;
  let timer = 0;
  const disarm = () => {
    clearTimeout(timer);
    armed = false;
    setText(text, word);
    button.classList.remove('armed');
  };
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    if (armed) {
      disarm();
      act();
      return;
    }
    armed = true;
    setText(text, 'SURE?');
    button.classList.add('armed');
    ask();
    clearTimeout(timer);
    timer = setTimeout(disarm, CONFIRM_MS);
  });
  button.addEventListener('blur', () => armed && disarm());
  return disarm;
}

// A session id button: shows the id's first block, copies the whole id on a press. Inside the
// Mac app the app copies it (WebKit there may refuse the page's clipboard); in a browser the page.
const COPIED_MS = 1500;

// The id's text width, wide enough for COPIED too; framed buttons add 3 dots each side.
function idTextWidth(shortId) {
  // One dot more than the text: a drawn line keeps a dot of space after its last letter.
  return Math.max(measure(shortId, { font: 'small' }), measure('COPIED', { font: 'small' })) + 1;
}

function copyWidth(shortId) {
  return idTextWidth(shortId) + 6;
}

const stopWidth = () => measure('SURE?', { font: 'small' }) + 6;

function idButton(className) {
  const button = el('button', `corner id ${className}`);
  button.type = 'button';
  const text = dot('', { font: 'small', inline: '' });
  button.append(text);
  let timer = 0;
  button.addEventListener('click', async (event) => {
    event.stopPropagation();
    const { sessionId } = button.dataset;
    try {
      if (window.sessionsApp) window.webkit.messageHandlers.sessionsApp.postMessage(`copy:${sessionId}`);
      else await navigator.clipboard.writeText(sessionId);
    } catch {
      say('Could not copy the session id.');
      return;
    }
    setText(text, 'COPIED');
    clearTimeout(timer);
    timer = setTimeout(() => setText(text, button.dataset.shortId), COPIED_MS);
    say(`Copied ${sessionId}.`, { bad: false, mark: '✓' });
  });
  return {
    button,
    show(sessionId, shortId, name) {
      if (button.dataset.sessionId !== sessionId) {
        button.dataset.sessionId = sessionId;
        button.dataset.shortId = shortId;
        setText(text, shortId);
      }
      setAttribute(button, 'aria-label', `Copy the session id of ${name}: ${sessionId}`);
      button.style.width = `calc(var(--u) * ${copyWidth(shortId)})`;
    },
  };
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
  const sync = () => {
    hovered = node.matches(':hover') ? card : hovered === card ? null : hovered;
    focused = document.activeElement === node ? card : focused === card ? null : focused;
    const active = hovered === card || focused === card;
    parts.name.toggleAttribute('active', active);
    parts.stateText.toggleAttribute('active', active);
    renderReadout();
  };
  for (const type of ['pointerenter', 'pointerleave', 'focus', 'blur']) node.addEventListener(type, sync);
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
  setText(parts.glyph, view.mascot[reducedMotion.matches ? 0 : mascotFrame]);
  setText(parts.stateText, view.stateText);
  line(parts.path, view.path);
  line(parts.branch, view.branch);
  line(parts.spec, view.spec);
  setText(parts.tokens, view.contextTokens);
  line(parts.percent, view.contextPercent);
  // Memory and disk, each coloured by how large it is (view.js sizeLevel), as in search.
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
  // The last line shares its row with the corner buttons (id, and STOP on a background
  // session, whose card leaves the line blank). Text never runs under them: a line that does not fit beside them is blanked,
  // its row kept so nothing above moves down into the buttons.
  // With STOP the line is not shown at all (board.css), so only the id needs room here.
  const buttons = 3 + copyWidth(view.shortId);
  const room = dots.card - CARD_PADDING - buttons - 3;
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
function buildGrid() {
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

function renderCards(sessions, home) {
  const now = Date.now();
  const wanted = new Set(sessions.map((session) => session.sessionId));
  for (const [sessionId, card] of cards) {
    if (wanted.has(sessionId)) continue;
    card.disarmStop();
    card.slot.remove();
    cards.delete(sessionId);
    if (hovered === card) hovered = null;
    if (focused === card) focused = null;
  }
  setHidden(board.node, sessions.length === 0);
  boardOrder(sessions).forEach((session, index) => {
    const card = cards.get(session.sessionId) || buildCard(session.sessionId);
    patchCard(card, session, cardView(session, { home, now }));
    const current = board.grid.children[index] || null;
    if (current !== card.slot) place(board.grid, card.slot, current);
  });
}

// ---- Mascots -------------------------------------------------------------------------------
// Every card's mascot steps between its two frames together, like a sign's animation.
// With reduced motion it holds still on the first.

const MASCOT_FRAME_MS = 700;
let mascotFrame = 0;

function stepMascots() {
  if (reducedMotion.matches || document.hidden) return;
  mascotFrame = 1 - mascotFrame;
  for (const card of cards.values()) if (card.view) setText(card.parts.glyph, card.view.mascot[mascotFrame]);
}

// ---- Hero and clock -----------------------------------------------------------------------

function renderCounts(sessions) {
  const counts = countStates(sessions);
  const needs = counts.needs_you;
  // No sessions: the empty state or the error panel says it. A row of zeros would add
  // nothing, and beside an error it would read as "all clear" when the counts are not known.
  setHidden(ui.hero, sessions.length === 0);
  setClass(ui.hero, `hero${needs ? '' : ' calm'}`);
  setText(ui.needsCount, String(needs));
  setText(ui.needsLabel, needs === 0 ? 'ALL CLEAR' : needs === 1 ? 'NEEDS YOU' : 'NEED YOU');
  const total = sessions.length;
  setText(ui.needsNote, needs === 0 ? 'NOTHING NEEDS YOU' : `OF ${total} SESSION${total === 1 ? '' : 'S'}`);
  setText(ui.runningCount, String(counts.running));
  setClass(ui.runningCount, `count${counts.running ? '' : ' zero'}`);
  setText(ui.idleCount, String(counts.idle));
  setClass(ui.idleCount, `count${counts.idle ? '' : ' zero'}`);
  setText(ui.summary, `${needs} ${needs === 1 ? 'NEEDS' : 'NEED'} YOU · ${counts.running} RUNNING · ${counts.idle} IDLE`);
}

function renderClock() {
  const now = new Date();
  setText(ui.clock, `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`);
}

function render() {
  if (latest) {
    // Counts and cards cover the same sessions: those that get a card (see onBoard).
    const shown = latest.sessions.filter(onBoard);
    renderCounts(shown);
    renderCards(shown, latest.home);
    setHidden(ui.empty, shown.length > 0 || Boolean(latest.error));
  }
  renderStatus();
}

// ---- Search -----------------------------------------------------------------------------
// Invariant: the page sends the server only the query text and, on a press, a session id.
// What to run, where, and whether a session is still alive is decided by the server.

const SEARCH_DELAY_MS = 150; // typing pause before a search goes out
const search = { open: false, sequence: 0, timer: 0, data: null, busy: false };

function searchUrl(query) {
  // The page's own ?demo=<scene> goes along, as with /events.
  const params = new URLSearchParams(location.search);
  params.set('q', query);
  return `/api/search?${params}`;
}

function setSearchOpen(open) {
  if (search.open === open) return;
  search.open = open;
  setHidden(ui.search, !open);
  ui.board.classList.toggle('searching', open);
  setAttribute(ui.searchOpen, 'aria-expanded', String(open));
  setText(ui.searchOpenText, open ? 'CLOSE' : 'SEARCH');
  hovered = null;
  focused = null;
  if (open) {
    ui.searchInput.focus();
    ui.searchInput.select();
    renderQuery();
    runSearch();
  } else {
    clearTimeout(search.timer);
    search.sequence += 1; // an answer still on its way is no longer wanted
    ui.searchOpen.focus();
  }
  renderReadout();
}

function renderQuery() {
  const query = ui.searchInput.value;
  const typing = document.activeElement === ui.searchInput;
  setText(ui.searchText, query ? fold(query) + (typing ? '_' : '') : typing ? '_' : 'TYPE TO SEARCH');
  ui.searchText.classList.toggle('placeholder', !query && !typing);
}

async function runSearch() {
  const sequence = (search.sequence += 1);
  const query = ui.searchInput.value;
  // Only a slow answer says it is busy, so fast typing does not make the line flicker.
  const slow = setTimeout(() => sequence === search.sequence && setText(ui.searchStatus, 'SEARCHING...'), 300);
  try {
    const response = await fetch(searchUrl(query));
    const data = await response.json();
    if (sequence !== search.sequence) return;
    if (!response.ok || !Array.isArray(data.results)) throw new Error(data.message || 'search failed');
    search.data = { ...data, query };
    renderResults();
  } catch {
    if (sequence === search.sequence) setText(ui.searchStatus, 'SEARCH FAILED: IS THE SERVER RUNNING?');
  } finally {
    clearTimeout(slow);
  }
}

function renderResults() {
  const { results, total, indexed, query, home } = search.data;
  search.data.board = dots.board;
  const shown = results.length < total ? ` · NEWEST ${results.length} SHOWN` : '';
  setText(
    ui.searchStatus,
    query.trim()
      ? `${total} OF ${indexed} SESSIONS MATCH${shown}`
      : `NEWEST ${results.length} OF ${indexed} SESSIONS · ENDED ONES OPEN IN A NEW TMUX WINDOW`,
  );
  const now = Date.now();
  ui.results.replaceChildren(
    ...results.map((result) => {
      const view = resultView(result, { home, now });
      const slot = el('div', 'result-slot');
      slot.setAttribute('role', 'listitem');
      const node = el('button', `result${view.live ? ` live ${view.state}` : ''}`);
      node.type = 'button';
      node.setAttribute('aria-label', view.label);
      const id = idButton('result-id');
      id.show(result.sessionId, view.shortId, result.title);
      // Two columns: name, snippet and folder on the left; on the right the sizes (colour
      // coded) and the time level with the name, and the id button level with the last line,
      // framed as on a card. The button sits over the room the column keeps for it (it is the
      // result's sibling: a button cannot hold a button).
      const side = el('span', 'side');
      const when = el('span', 'row when');
      // Its parts are drawn apart (a drawn line drops the spaces at its ends), 4 dots between.
      const parts = view.sizes.flatMap((size) => [[`size ${size.level}`, size.text], ['sep', '·']]);
      parts.push(['seen', view.seen]);
      for (const [className, text] of parts) when.append(dot(className, { font: 'small', inline: '' }, text));
      // The button stands 3 dots in from the result's edge, 1 dot past the column's: its room
      // is a dot narrower than it. The time line ends 2 dots in, where the id's text ends.
      const idWidth = copyWidth(view.shortId) - 1;
      const room = el('span', 'id-room');
      room.style.width = `calc(var(--u) * ${idWidth})`;
      side.append(when, room);
      const whenWidth = parts.reduce((sum, [, text]) => sum + measure(text, { font: 'small' }), 4 * (parts.length - 1)) + 2;
      const sideWidth = Math.max(whenWidth, idWidth);
      side.style.width = `calc(var(--u) * ${sideWidth})`;
      // A result's padding is 4 dots each side, and 4 dots part its columns.
      const inner = dots.board - 8 - sideWidth - 4;
      const main = el('span', 'main');
      main.append(dot('name', { fit: 'marquee' }, view.name));
      if (view.hit) {
        // The match keeps its full width (up to the whole line); the context either side
        // shares what is left, cut at its far end.
        const hitWidth = Math.min(inner, measure(view.hit, { font: 'small' }));
        const [beforeWidth, afterWidth] = allot(inner - hitWidth, [
          measure(view.before, { font: 'small' }),
          measure(view.after, { font: 'small' }),
        ]);
        const snippet = el('span', 'row snippet');
        for (const [className, text, width, fit] of [
          ['before', view.before, beforeWidth, 'clip-start'],
          ['hit', view.hit, hitWidth, 'clip'],
          ['after', view.after, afterWidth, 'clip'],
        ]) {
          const part = dot(className, { font: 'small', fit }, text);
          part.style.width = `calc(var(--u) * ${width})`;
          snippet.append(part);
        }
        main.append(snippet);
      }
      main.append(dot('meta', { font: 'small' }, view.meta));
      node.append(main, side);
      const entry = { node, view };
      const sync = () => {
        hovered = node.matches(':hover') ? entry : hovered === entry ? null : hovered;
        focused = document.activeElement === node ? entry : focused === entry ? null : focused;
        node.querySelector('.name').toggleAttribute('active', hovered === entry || focused === entry);
        renderReadout();
      };
      for (const type of ['pointerenter', 'pointerleave', 'focus', 'blur']) node.addEventListener(type, sync);
      node.addEventListener('click', () => resumeSession(result, view));
      slot.append(node, id.button);
      return slot;
    }),
  );
}

async function resumeSession(result, view) {
  if (search.busy) return; // one open at a time, however fast the clicks come
  search.busy = true;
  say(result.live ? `Focusing ${result.title}...` : `Opening ${result.title} in a new tmux window...`, { bad: false });
  const answer = await post('/api/resume', result.sessionId);
  search.busy = false;
  say(answer.message || (answer.ok ? `Opened ${view.full.name}.` : 'That did not work.'), { bad: !answer.ok });
}

ui.searchOpen.addEventListener('click', () => setSearchOpen(!search.open));
ui.searchInput.addEventListener('input', () => {
  renderQuery();
  clearTimeout(search.timer);
  search.timer = setTimeout(runSearch, SEARCH_DELAY_MS);
});
for (const type of ['focus', 'blur']) ui.searchInput.addEventListener(type, renderQuery);
document.addEventListener('keydown', (event) => {
  const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
  if (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
    event.preventDefault();
    if (search.open) ui.searchInput.focus();
    else setSearchOpen(true);
  } else if (event.key === 'Escape' && search.open) {
    event.preventDefault();
    setSearchOpen(false);
  } else if (event.key === 'ArrowDown' && event.target === ui.searchInput) {
    event.preventDefault();
    ui.results.querySelector('.result')?.focus();
  }
});

// ---- Notifications and the connection -----------------------------------------------------

// The page's own notifications (announce.js says when). In the Mac app the app sends them
// itself; and none while this page is in front: you are looking at it.
const announce = createAnnouncer((session, { title, waiting }) => {
  if (window.sessionsApp || !('Notification' in window) || Notification.permission !== 'granted') return;
  if (document.visibilityState === 'visible' && document.hasFocus()) return;
  const body = notifyBody(session, { home: latest?.home || '', waiting });
  new Notification(title, { body, tag: session.sessionId, requireInteraction: true });
});

// A snapshot the page can show, or null. Checked before anything is stored, so a bad
// payload is ignored and the last good board stays up.
function parseSnapshot(data) {
  try {
    const snapshot = JSON.parse(data);
    const valid =
      snapshot !== null &&
      typeof snapshot === 'object' &&
      Array.isArray(snapshot.sessions) &&
      snapshot.sessions.every((session) => session !== null && typeof session === 'object' && typeof session.sessionId === 'string');
    return valid ? snapshot : null;
  } catch {
    return null;
  }
}

function connect() {
  // The page's own ?demo=<scene> goes along, so the demo URL shows made-up sessions.
  const events = new EventSource(`/events${location.search}`);
  events.onopen = () => {
    lost = false;
    renderStatus();
  };
  events.onmessage = (event) => {
    const snapshot = parseSnapshot(event.data);
    if (!snapshot) return;
    latest = snapshot;
    lost = false;
    announce(latest.sessions);
    render();
  };
  events.onerror = () => {
    lost = true;
    renderStatus();
  };
}

if (window.sessionsApp) {
  // Inside the Mac app a page cannot keep notification permission: the app asks macOS once,
  // remembers the answer, and sends the notifications even with no window open.
  ui.notify.hidden = Boolean(window.sessionsApp.notifications);
  ui.notify.addEventListener('click', () => window.webkit.messageHandlers.sessionsApp.postMessage('notify'));
  window.sessionsAppNotified = (granted) => {
    ui.notify.hidden = granted;
    say(
      granted
        ? 'Notifications are on, even with this window closed.'
        : 'macOS blocked notifications for Sessions. Allow them in System Settings, Notifications.',
      { bad: !granted },
    );
  };
} else if ('Notification' in window && Notification.permission === 'default') {
  ui.notify.hidden = false;
  ui.notify.addEventListener('click', async () => {
    const permission = await Notification.requestPermission();
    ui.notify.hidden = true;
    say(
      permission === 'granted'
        ? 'Notifications are on while this page stays open.'
        : 'Notifications are blocked. Change it in the browser settings for this page.',
      { bad: permission !== 'granted' },
    );
  });
}

ui.summary.addEventListener('dot-truncated', (event) => ui.summary.classList.toggle('cut', event.detail.truncated));
buildGrid();
measureWindow();
new ResizeObserver(measureWindow).observe(root);
window.addEventListener('scroll', snapReadout, { passive: true });
reducedMotion.addEventListener('change', () => (latest ? render() : renderReadout()));
renderClock();
setInterval(renderClock, 1000);
setInterval(stepMascots, MASCOT_FRAME_MS);
setInterval(() => { if (latest) render(); }, 30000); // keeps "active 3m ago" current
connect();
