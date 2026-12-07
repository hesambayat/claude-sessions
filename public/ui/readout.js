// The readout line at the bottom: the full details of the card under the pointer or the
// keyboard, the result of a click, and standing trouble. Its room is reserved, so nothing
// ever covers a card or moves the layout to say something.

import { measure } from '../matrix/font.js';
import { allot, fold, wrapText } from '../view/text.js';
import { charsIn, dot, el, setHidden } from './dom.js';
import { page, reducedMotion, root, ui } from './state.js';

const LOST = 'Offline: no connection to the dashboard server. Start it with npm start.';

let notice = null; // { text, bad }: the result of the last click, shown for a few seconds
let noticeTimer = null;

// See styles/readout.css: keeps the fixed readout line on the page's grid at any scroll position.
export function snapReadout() {
  const shift = parseFloat(root.style.getPropertyValue('--snap')) || 0;
  const top = ui.readout.getBoundingClientRect().top + shift + window.scrollY;
  const off = ((top % page.dots.pitch) + page.dots.pitch) % page.dots.pitch;
  if (off !== shift) root.style.setProperty('--snap', String(off));
}

// What the readout line says, most urgent first: the result of a click, then the card under
// the pointer or keyboard, then standing trouble, then a quiet hint.
function readoutModel() {
  if (notice) return { message: `${notice.mark || (notice.bad ? '×' : '✓')} ${notice.text}`, tone: notice.bad ? 'bad' : 'good', live: true };
  const card = page.hovered || page.focused;
  if (card?.view && card.node.isConnected) return { card: card.view.full };
  if (page.lost) return { message: `× ${LOST}`, tone: 'bad', live: true };
  if (page.latest?.error && page.latest.sessions.length) return { message: `× ${page.latest.error}`, tone: 'bad', live: true };
  if (page.searchOpen) return { hint: 'PRESS A RESULT TO OPEN IT · ESC CLOSES SEARCH' };
  if (!page.latest || page.latest.sessions.length === 0) return {};
  const long = 'POINT AT A CARD OR FOCUS IT TO READ ITS FULL NAME, FOLDER AND BRANCH HERE';
  return { hint: measure(long, { font: 'small' }) <= page.dots.board ? long : 'FOCUS A CARD TO READ IT IN FULL' };
}

export function renderReadout() {
  const model = readoutModel();
  const still = reducedMotion.matches;
  const width = page.dots.board;
  const key = JSON.stringify([model, width, page.dots.lines, still]);
  if (ui.readout.dataset.key !== key) {
    ui.readout.dataset.key = key;
    let cardRows = [];
    let noticeRows = [];

    if (model.message !== undefined) {
      const wrapped = wrapText(fold(model.message), charsIn(width));
      const room = page.dots.lines;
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
      if (page.dots.lines === 2) cardRows = [row([name], width), row(rest, width)];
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
export function say(text, { bad = true, mark = '' } = {}) {
  notice = { text: String(text || ''), bad, mark };
  renderReadout();
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    notice = null;
    renderReadout();
  }, bad ? 7000 : 3000);
}

// An item (a card or a search result) shows in full here while it has the pointer or the
// keyboard; `apply(active)` lets it start or stop its own marquees.
export function trackActive(node, item, apply) {
  const sync = () => {
    page.hovered = node.matches(':hover') ? item : page.hovered === item ? null : page.hovered;
    page.focused = document.activeElement === node ? item : page.focused === item ? null : page.focused;
    apply(page.hovered === item || page.focused === item);
    renderReadout();
  };
  for (const type of ['pointerenter', 'pointerleave', 'focus', 'blur']) node.addEventListener(type, sync);
}
