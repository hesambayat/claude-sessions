// What the page's modules share: the elements of index.html, the page's settings, and the
// state every part reads. Beside each field: the modules that write it.

const root = document.documentElement;
// ?compact: the small board in the Mac app's menu bar dropdown. Smaller dots, no hero, and
// cards cut to name, state and last activity (styles/modes.css).
const compact = new URLSearchParams(location.search).has('compact');
root.classList.toggle('compact', compact);
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
// The static demo (GitHub Pages, scripts/build-pages.mjs): no server; ui/static-demo.js answers.
const STATIC = root.hasAttribute('data-static');
// Made-up sessions: ?demo=<scene>, or the static demo.
const DEMO = STATIC || new URLSearchParams(location.search).has('demo');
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
  startOpen: $('start-open'), startOpenText: $('start-open-text'), start: $('start'),
  startInput: $('start-input'), startText: $('start-text'), startStatus: $('start-status'), folders: $('folders'),
  startBackground: $('start-background'), startWindow: $('start-window'), startRemote: $('start-remote'), startGo: $('start-go'),
  logs: $('logs'), logsTitle: $('logs-title'), logsClose: $('logs-close'), logsAttach: $('logs-attach'), logsStatus: $('logs-status'), logsLines: $('logs-lines'),
  respawn: $('respawn'), respawnText: $('respawn-text'), doctor: $('doctor'), doctorText: $('doctor-text'),
};

export { root, compact, reducedMotion, ui, STATIC, DEMO };

export const page = {
  latest: null, // the last valid snapshot (app.js)
  lost: false, // the connection is down (app.js)
  dots: { pitch: 3, board: 125, card: 120, narrow: true, lines: 2 }, // the grid in dots (layout.js)
  hovered: null, // the card or result under the pointer (readout.js trackActive; cleared by cards.js, search.js)
  focused: null, // the card or result with the keyboard (readout.js trackActive; cleared by cards.js, search.js)
  view: null, // the view shown in place of the board: search, logs or start (views.js)
};
