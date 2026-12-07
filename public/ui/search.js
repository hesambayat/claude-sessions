// Search: replaces the board while open.
// Invariant: the page sends the server only the query text and, on a press, a session id.
// What to run, where, and whether a session is still alive is decided by the server.

import { measure } from '../matrix/font.js';
import { resultView } from '../view/result.js';
import { allot } from '../view/text.js';
import { get, post } from './api.js';
import { copyWidth, idButton, placeCorners, wordButton } from './buttons.js';
import { dot, el, setText } from './dom.js';
import { bindField } from './field.js';
import { showLogs } from './logs.js';
import { say, trackActive } from './readout.js';
import { page, ui } from './state.js';
import { defineView, showView, toggleView } from './views.js';

const SEARCH_DELAY_MS = 150; // typing pause before a search goes out
// Below this many dots for its text, a result keeps only its id button: the actions would
// leave too little room for the name and snippet.
const MIN_TEXT_FOR_ACTIONS = 140;
const search = { sequence: 0, timer: 0, data: null, busy: false };

let renderQuery = () => {};

async function runSearch() {
  const sequence = (search.sequence += 1);
  const query = ui.searchInput.value;
  // Only a slow answer says it is busy, so fast typing does not make the line flicker.
  const slow = setTimeout(() => sequence === search.sequence && setText(ui.searchStatus, 'SEARCHING...'), 300);
  try {
    // The page's own ?demo=<scene> goes along (api.js get), as with /events.
    const data = await get('/api/search', { q: query });
    if (sequence !== search.sequence) return;
    if (!data || data.failed || !Array.isArray(data.results)) throw new Error(data?.message || 'search failed');
    search.data = { ...data, query };
    renderResults();
  } catch {
    if (sequence === search.sequence) setText(ui.searchStatus, 'SEARCH FAILED: IS THE SERVER RUNNING?');
  } finally {
    clearTimeout(slow);
  }
}

// One search action at a time, however fast the clicks come. `path` is a server action;
// `doing` is said while it runs. Once it worked, search closes and the board is back (only
// the id button, which copies, leaves it open); on a failure it stays, with the reason.
async function act(path, result, doing) {
  if (search.busy) return;
  search.busy = true;
  say(doing, { bad: false, mark: '·' });
  const answer = await post(path, { sessionId: result.sessionId });
  search.busy = false;
  if (answer.ok && page.view === 'search') showView(null);
  say(answer.message || (answer.ok ? 'Done.' : 'That did not work.'), { bad: !answer.ok });
}

// The buttons for a result's actions (view/result.js resultActions), rightmost first.
function actionButtons(result, view) {
  const name = result.title || view.shortId;
  const make = {
    fork: () =>
      wordButton('FORK', 'fork', `Fork ${name}: continue it under a new id in a new tmux window. The original stays as it is.`, {
        press: () => act('/api/fork', result, `Forking ${name} into a new tmux window...`),
      }),
    log: () => {
      const item = wordButton('☰', 'log', `Show the latest output of ${name}, without attaching`, {
        icon: true,
        press: () => showLogs({ sessionId: result.sessionId, name }, item.button),
      });
      item.button.dataset.hint = `Log: the latest output of ${name}, without attaching`;
      return item;
    },
    clear: () =>
      wordButton('CLEAR', 'clear', `Clear ${name} from the background list. Press twice: the first press asks.`, {
        confirm: () => say(`Press CLEAR again to take ${name} off Claude Code's background list. Its conversation is kept.`, { bad: false, mark: '!' }),
        press: () => act('/api/remove', result, `Clearing ${name}...`),
      }),
  };
  return [...view.actions].reverse().map((action) => make[action]());
}

function renderResults() {
  const { results, total, indexed, query, home } = search.data;
  search.data.board = page.dots.board;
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
      // coded) and the time level with the name, and the corner buttons (the id, and left of
      // it the result's actions) level with the last line, framed as on a card. The buttons
      // sit over the room the column keeps for them (they are the result's siblings: a button
      // cannot hold a button).
      const side = el('span', 'side');
      const when = el('span', 'row when');
      // Its parts are drawn apart (a drawn line drops the spaces at its ends), 4 dots between.
      const parts = view.sizes.flatMap((size) => [[`size ${size.level}`, size.text], ['sep', '·']]);
      parts.push(['seen', view.seen]);
      for (const [className, text] of parts) when.append(dot(className, { font: 'small', inline: '' }, text));
      const whenWidth = parts.reduce((sum, [, text]) => sum + measure(text, { font: 'small' }), 4 * (parts.length - 1)) + 2;
      const idItem = { button: id.button, width: copyWidth(view.shortId) };
      const actions = actionButtons(result, view);
      // A result's padding is 4 dots each side, and 4 dots part its columns.
      const textRoom = (corners) => page.dots.board - 8 - Math.max(whenWidth, corners - 3 - 1) - 4;
      const withActions = placeCorners([idItem, ...actions]);
      const fits = textRoom(withActions) >= MIN_TEXT_FOR_ACTIONS;
      const corners = fits ? withActions : placeCorners([idItem]);
      // The buttons stand 3 dots in from the result's edge, 1 dot past the column's: their
      // room is a dot narrower than they are. The time line ends 2 dots in, where the id's
      // text ends.
      const roomWidth = corners - 3 - 1;
      const room = el('span', 'id-room');
      room.style.width = `calc(var(--u) * ${roomWidth})`;
      side.append(when, room);
      const sideWidth = Math.max(whenWidth, roomWidth);
      side.style.width = `calc(var(--u) * ${sideWidth})`;
      const inner = page.dots.board - 8 - sideWidth - 4;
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
      trackActive(node, entry, (active) => node.querySelector('.name').toggleAttribute('active', active));
      node.addEventListener('click', () => resumeSession(result));
      // Tab order: the result, then its buttons left to right.
      slot.append(node, ...(fits ? [...actions].reverse().map((item) => item.button) : []), id.button);
      return slot;
    }),
  );
}

/** Lays the results out again when the board's width changed. */
export function relayoutResults() {
  if (page.view === 'search' && search.data && search.data.board !== page.dots.board) renderResults();
}

// A press on a result: a live session's terminal comes to the front; an ended one opens again.
// Once it has, search closes and the board shows again; on a failure search stays open.
function resumeSession(result) {
  act('/api/resume', result, result.live ? `Focusing ${result.title}...` : `Opening ${result.title} in a new tmux window...`, {
    after: () => showView(null),
  });
}

/** Wires the search button and the field: / opens search, ↓ moves from the field to the results. */
export function initSearch() {
  renderQuery = bindField(ui.searchInput, ui.searchText, 'TYPE TO SEARCH');
  defineView('search', {
    section: ui.search,
    opener: ui.searchOpen,
    openerText: ui.searchOpenText,
    word: 'SEARCH',
    onOpen() {
      ui.searchInput.focus();
      ui.searchInput.select();
      renderQuery();
      runSearch();
    },
    onClose() {
      clearTimeout(search.timer);
      search.sequence += 1; // an answer still on its way is no longer wanted
    },
  });
  ui.searchOpen.addEventListener('click', () => toggleView('search'));
  ui.searchInput.addEventListener('input', () => {
    clearTimeout(search.timer);
    search.timer = setTimeout(runSearch, SEARCH_DELAY_MS);
  });
  document.addEventListener('keydown', (event) => {
    const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
    if (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      if (page.view === 'search') ui.searchInput.focus();
      else showView('search');
    } else if (event.key === 'ArrowDown' && event.target === ui.searchInput) {
      event.preventDefault();
      ui.results.querySelector('.result')?.focus();
    }
  });
}
