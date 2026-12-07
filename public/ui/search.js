// Search: replaces the board while open.
// Invariant: the page sends the server only the query text and, on a press, a session id.
// What to run, where, and whether a session is still alive is decided by the server.

import { measure } from '../matrix/font.js';
import { resultView } from '../view/result.js';
import { allot, fold } from '../view/text.js';
import { post } from './api.js';
import { copyWidth, idButton } from './buttons.js';
import { dot, el, setAttribute, setHidden, setText } from './dom.js';
import { renderReadout, say, trackActive } from './readout.js';
import { page, ui } from './state.js';

const SEARCH_DELAY_MS = 150; // typing pause before a search goes out
const search = { sequence: 0, timer: 0, data: null, busy: false };

function searchUrl(query) {
  // The page's own ?demo=<scene> goes along, as with /events.
  const params = new URLSearchParams(location.search);
  params.set('q', query);
  return `/api/search?${params}`;
}

function setSearchOpen(open) {
  if (page.searchOpen === open) return;
  page.searchOpen = open;
  setHidden(ui.search, !open);
  ui.board.classList.toggle('searching', open);
  setAttribute(ui.searchOpen, 'aria-expanded', String(open));
  setText(ui.searchOpenText, open ? 'CLOSE' : 'SEARCH');
  page.hovered = null;
  page.focused = null;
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
      node.addEventListener('click', () => resumeSession(result, view));
      slot.append(node, id.button);
      return slot;
    }),
  );
}

/** Lays the results out again when the board's width changed. */
export function relayoutResults() {
  if (page.searchOpen && search.data && search.data.board !== page.dots.board) renderResults();
}

async function resumeSession(result, view) {
  if (search.busy) return; // one open at a time, however fast the clicks come
  search.busy = true;
  say(result.live ? `Focusing ${result.title}...` : `Opening ${result.title} in a new tmux window...`, { bad: false });
  const answer = await post('/api/resume', result.sessionId);
  search.busy = false;
  say(answer.message || (answer.ok ? `Opened ${view.full.name}.` : 'That did not work.'), { bad: !answer.ok });
}

/** Wires the search button, the field and the keys: / opens, Esc closes, ↓ enters the results. */
export function initSearch() {
  ui.searchOpen.addEventListener('click', () => setSearchOpen(!page.searchOpen));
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
      if (page.searchOpen) ui.searchInput.focus();
      else setSearchOpen(true);
    } else if (event.key === 'Escape' && page.searchOpen) {
      event.preventDefault();
      setSearchOpen(false);
    } else if (event.key === 'ArrowDown' && event.target === ui.searchInput) {
      event.preventDefault();
      ui.results.querySelector('.result')?.focus();
    }
  });
}
