// The grid: the window's width turned into a pitch and whole-dot counts (--pitch, --left,
// --board, --card, --columns, --readout). styles/ multiplies them out.

import { measure } from '../matrix/font.js';
import { compact, page, root } from './state.js';

const GAP = 4; // dots between cards; styles/cards.css reads the same number as --gap
const CARD_MIN = 120; // dots: the narrowest card of a multi-column board (see test/public/card.test.js)
const CARD_MAX = 180;
const NARROW = 200; // boards with fewer dots than this get the compact hero
const TWO_LINES = 380; // and below this the readout line has two lines: one cannot hold name and folder

/** Measures the window and sets the grid's custom properties. Says what changed. */
export function measureWindow() {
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
  const pitchChanged = pitch !== page.dots.pitch;
  const lines = board < TWO_LINES ? 2 : 1;
  const cardChanged = card !== page.dots.card;
  page.dots = { pitch, board, card, narrow, lines };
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

  return { narrow, cardChanged };
}
