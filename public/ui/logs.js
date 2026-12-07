// The logs view: a running background session's latest terminal output (`claude logs`), read
// again every few seconds while it is open. Opened by a press on its card. ATTACH opens the
// session in a terminal (its pane if one shows it already, else a new tmux window): the one
// way the board attaches to a background session, so it only happens when asked for.

import { measure } from '../matrix/font.js';
import { logView } from '../view/logs.js';
import { get, post } from './api.js';
import { dot, setText } from './dom.js';
import { say } from './readout.js';
import { page, ui } from './state.js';
import { defineView, showView } from './views.js';

const REFRESH_MS = 2000;
const logs = { session: null, timer: 0, sequence: 0, lines: [], returnTo: null, busy: false };

async function refresh() {
  const sequence = (logs.sequence += 1);
  const answer = await get('/api/logs', { sessionId: logs.session.sessionId });
  if (sequence !== logs.sequence || page.view !== 'logs') return;
  if (!answer || answer.failed) {
    // Gone since it was opened (stopped, or finished): the last output stays up.
    setText(ui.logsStatus, answer ? answer.message.toUpperCase() : 'COULD NOT READ IT: IS THE SERVER RUNNING?');
  } else {
    const lines = logView(answer.lines);
    setText(ui.logsStatus, `LATEST OUTPUT · ${answer.lines.length} LINE${answer.lines.length === 1 ? '' : 'S'}`);
    renderLines(lines);
  }
  logs.timer = setTimeout(refresh, REFRESH_MS);
}

// Lines are reused in place, so a refresh that adds one line rewrites only what moved.
function renderLines(lines) {
  const nodes = ui.logsLines.children;
  while (nodes.length > lines.length) nodes[nodes.length - 1].remove();
  lines.forEach((line, index) => {
    if (!nodes[index]) ui.logsLines.append(dot('line', { font: 'small', fit: 'clip' }));
    // A drawn line drops the spaces at its ends, so the indent is kept as padding instead.
    const indent = line.length - line.trimStart().length;
    nodes[index].style.paddingLeft = indent ? `calc(var(--u) * ${indent * measure(' ', { font: 'small' })})` : '';
    setText(nodes[index], line); // a blank line keeps its row: a dot line's height is its font's
  });
}

// Opens the session in a terminal. Once it has, the board is back; on a failure the log stays.
async function attach() {
  if (logs.busy) return;
  logs.busy = true;
  const { name, sessionId } = logs.session;
  say(`Attaching to ${name}...`, { bad: false, mark: '·' });
  const answer = await post('/api/focus', { sessionId });
  logs.busy = false;
  if (answer.ok && page.view === 'logs') showView(null);
  say(answer.message || (answer.ok ? `Attached to ${name}.` : 'That did not work.'), { bad: !answer.ok });
}

/** Shows a session's output in place of the board. `returnTo` gets the keyboard back after. */
export function showLogs(session, returnTo) {
  logs.session = session;
  logs.returnTo = returnTo;
  if (page.view === 'logs') {
    showView(null);
  }
  showView('logs');
}

export function initLogs() {
  defineView('logs', {
    section: ui.logs,
    returnTo: () => logs.returnTo,
    onOpen() {
      setText(ui.logsTitle, logs.session.name);
      setText(ui.logsStatus, 'READING...');
      ui.logsLines.replaceChildren();
      ui.logsClose.focus({ preventScroll: true });
      refresh();
    },
    onClose() {
      clearTimeout(logs.timer);
      logs.sequence += 1; // an answer still on its way is no longer wanted
    },
  });
  ui.logsClose.addEventListener('click', () => showView(null));
  ui.logsAttach.addEventListener('click', attach);
}
