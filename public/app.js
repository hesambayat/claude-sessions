// The billboard page: receives snapshots of sessions and keeps the dot display in step.
//
// Invariants:
// - Everything is placed in whole dots. ui/layout.js turns the window's width into a pitch
//   and dot counts; styles/ multiplies them out.
// - A card is built once per sessionId and then only patched (ui/cards.js), so an update
//   never restarts a marquee or animation, never takes focus, never scrolls.
// - Nothing ever covers a card or moves the layout to say something: full details, click
//   results and connection trouble all go to the readout line (ui/readout.js).
// - Session data is untrusted: it reaches the page through textContent and attributes only.

import './matrix/elements.js';
import { onBoard } from './view/states.js';
import { buildGrid, cards, renderCards } from './ui/cards.js';
import { setHidden } from './ui/dom.js';
import { fitHeader, renderClock, renderCounts, renderStatus } from './ui/header.js';
import { measureWindow } from './ui/layout.js';
import { connect } from './ui/live.js';
import { MASCOT_FRAME_MS, stepMascots } from './ui/mascots.js';
import { announce, initNotifyButton } from './ui/notifications.js';
import { initButtonHints, renderReadout, snapReadout } from './ui/readout.js';
import { initLogs } from './ui/logs.js';
import { initSearch, relayoutResults } from './ui/search.js';
import { initStart } from './ui/start.js';
import { initUpkeep, renderUpkeep } from './ui/upkeep.js';
import { initViews } from './ui/views.js';
import { page, reducedMotion, root, ui } from './ui/state.js';

function render() {
  const { latest } = page;
  if (latest) {
    // Counts and cards cover the same sessions: those that get a card (see onBoard).
    const shown = latest.sessions.filter(onBoard);
    renderCounts(shown);
    renderCards(shown, latest.home);
    setHidden(ui.empty, shown.length > 0 || Boolean(latest.error));
  }
  renderUpkeep();
  renderStatus();
}

function resize() {
  const { narrow, cardChanged } = measureWindow();
  fitHeader(narrow);
  // Whether a card's last line fits beside its buttons depends on the card's width.
  if (cardChanged && page.latest) render();
  // Snippet widths are shared out in dots, so a new board width lays the results out again.
  relayoutResults();
  renderStatus();
}

initViews();
initButtonHints();
initSearch();
initStart();
initLogs();
initUpkeep();
initNotifyButton();
ui.summary.addEventListener('dot-truncated', (event) => ui.summary.classList.toggle('cut', event.detail.truncated));
buildGrid();
resize();
new ResizeObserver(resize).observe(root);
window.addEventListener('scroll', snapReadout, { passive: true });
reducedMotion.addEventListener('change', () => (page.latest ? render() : renderReadout()));
renderClock();
setInterval(renderClock, 1000);
setInterval(() => stepMascots(cards), MASCOT_FRAME_MS);
setInterval(() => { if (page.latest) render(); }, 30000); // keeps "active 3m ago" current
connect({
  onSnapshot(snapshot) {
    page.latest = snapshot;
    page.lost = false;
    announce(snapshot.sessions);
    render();
  },
  onLost(lost) {
    page.lost = lost;
    renderStatus();
  },
});
