// The status strip, the hero counts, the clock, and the panels that stand in for the board
// (the error panel and the empty state).

import { measure } from '../matrix/font.js';
import { countStates } from '../view/states.js';
import { setAttribute, setClass, setHidden, setLines, setText } from './dom.js';
import { renderReadout } from './readout.js';
import { page, ui } from './state.js';

const PANEL_PADDING = 6;
const HINT = 'Start claude in a terminal and it shows up here.';

// Every word a header button can show. Each button is as wide as its widest word, so a
// changing word (NEW and CLOSE, RESTART and SURE?) never moves the buttons beside it.
const CONTROL_WORDS = [
  ['startOpen', ['NEW', 'CLOSE']],
  ['searchOpen', ['SEARCH', 'CLOSE']],
  ['respawn', ['RESTART', 'SURE?']],
];
const CONTROL_PADDING = 6; // dots each side, as styles/header.css .control

function fixControlWidths() {
  for (const [name, words] of CONTROL_WORDS) {
    const text = Math.max(...words.map((word) => measure(word, { font: 'small' })));
    ui[name].style.width = `calc(var(--u) * ${text + CONTROL_PADDING * 2})`;
  }
}

/** Header words and sizes for the board's width. */
export function fitHeader(narrow) {
  fixControlWidths();
  setText(ui.title, narrow ? 'SESSIONS' : 'CLAUDE SESSIONS');
  setText(ui.notifyText, narrow ? 'NOTIFY' : 'NOTIFY ME');
  setText(ui.doctorText, narrow ? '!' : '! DOCTOR');
  setAttribute(ui.needsCount, 'scale', narrow ? '3' : '5');
  setAttribute(ui.needsLabel, 'scale', narrow ? '1' : '2');
  setAttribute(ui.runningCount, 'scale', narrow ? '2' : '3');
  setAttribute(ui.idleCount, 'scale', narrow ? '2' : '3');
}

// The board shows old data when the connection is lost or the server's last read failed.
const isStale = () => page.lost || Boolean(page.latest?.error);

export function renderStatus() {
  const error = page.latest?.error || '';
  const noData = Boolean(error) && page.latest.sessions.length === 0;
  const demo = new URLSearchParams(location.search).has('demo');
  const tone = page.lost || error ? 'bad' : page.latest ? 'live' : '';
  setClass(ui.led, `led ${tone}`);
  setClass(ui.link, `link ${tone}`);
  setText(ui.link, page.lost ? 'OFFLINE' : error ? 'ERROR' : !page.latest ? 'CONNECTING' : demo ? 'DEMO' : 'LIVE');
  ui.board.classList.toggle('stale', isStale());
  ui.summary.classList.toggle('off', noData || !page.latest);

  // An error with nothing else to show is the page's main content. With sessions on the
  // board it goes to the readout line instead, so the cards do not move.
  setHidden(ui.problem, !noData);
  if (noData) setLines(ui.problem, 'PROBLEM', error, page.dots.board - PANEL_PADDING * 2);
  // 8 dots of mark + 8 of gap + 8 of padding each side sit beside the hint.
  setLines(ui.emptyHint, '', HINT, page.dots.board - 40);

  const needs = page.latest ? countStates(page.latest.sessions).needs_you : 0;
  // A count from a lost connection is not a fact any more, so the tab does not claim it.
  document.title = page.lost ? 'Claude sessions (offline)' : needs ? `(${needs}) Claude sessions` : 'Claude sessions';
  renderReadout();
}

export function renderCounts(sessions) {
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

export function renderClock() {
  const now = new Date();
  setText(ui.clock, `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`);
}
