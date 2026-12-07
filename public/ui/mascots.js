// Every card's mascot steps between its two frames together, like a sign's animation.
// With reduced motion it holds still on the first.

import { setText } from './dom.js';
import { reducedMotion } from './state.js';

export const MASCOT_FRAME_MS = 700;
let frame = 0;

/** The frame every mascot shows now: 0 or 1. */
export function mascotFrame() {
  return frame;
}

/** Steps every card's mascot to its other frame. */
export function stepMascots(cards) {
  if (reducedMotion.matches || document.hidden) return;
  frame = 1 - frame;
  for (const card of cards.values()) if (card.view) setText(card.parts.glyph, card.view.mascot[frame]);
}
