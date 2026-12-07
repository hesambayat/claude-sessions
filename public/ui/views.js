// The board, or one view in its place: search, a session's output (logs), or a new session.
// One view at a time; Esc goes back to the board. The header button that opened a view reads
// CLOSE while it is open.

import { setAttribute, setHidden, setText } from './dom.js';
import { renderReadout } from './readout.js';
import { page, ui } from './state.js';

const views = new Map(); // name -> { section, opener, openerText, word, onOpen, onClose }

/** Registers a view. `opener` (a header control) and its word are optional. */
export function defineView(name, spec) {
  views.set(name, spec);
}

/** Shows a view in place of the board, or the board again with null. */
export function showView(name) {
  if (page.view === name) return;
  const before = page.view && views.get(page.view);
  const next = name && views.get(name);
  if (before) {
    setHidden(before.section, true);
    if (before.opener) {
      setAttribute(before.opener, 'aria-expanded', 'false');
      delete before.opener.dataset.hint;
      setText(before.openerText, before.word);
    }
    before.onClose?.();
  }
  page.view = name || null;
  page.hovered = null;
  page.focused = null;
  ui.board.classList.toggle('away', Boolean(next));
  if (next) {
    setHidden(next.section, false);
    if (next.opener) {
      setAttribute(next.opener, 'aria-expanded', 'true');
      next.opener.dataset.hint = 'Close it and go back to the board (Esc)';
      setText(next.openerText, 'CLOSE');
    }
    next.onOpen?.();
  } else {
    // Back to the board: the keyboard goes back to what opened the view.
    (before?.opener || before?.returnTo?.())?.focus?.({ preventScroll: true });
  }
  renderReadout();
}

/** Esc goes back to the board from any view. */
export function initViews() {
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && page.view) {
      event.preventDefault();
      showView(null);
    }
  });
}

/** Opens a view, or closes it when it is the one open. */
export function toggleView(name) {
  showView(page.view === name ? null : name);
}
