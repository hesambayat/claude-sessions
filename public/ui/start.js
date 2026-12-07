// The new-session view: a first message (optional), a folder a session has run in, and how it
// runs: in the background (`claude --bg`), or in a new window (cmux, else tmux, else Terminal.app),
// which Remote Control needs.
// The server accepts only a folder it already knows (server/folders.js).

import { measure } from '../matrix/font.js';
import { ago, caps, fold, shortPath } from '../view/text.js';
import { get, post } from './api.js';
import { dot, el, setAttribute, setText } from './dom.js';
import { bindField } from './field.js';
import { say } from './readout.js';
import { page, ui } from './state.js';
import { defineView, showView, toggleView } from './views.js';

const start = { folders: [], home: '', cwd: '', window: false, remote: false, busy: false };
let renderPrompt = () => {};

// What the status line says will happen, so the choice is never a guess.
function renderChoice() {
  const inWindow = start.window || start.remote;
  setAttribute(ui.startBackground, 'aria-pressed', String(!inWindow));
  setAttribute(ui.startWindow, 'aria-pressed', String(inWindow));
  setAttribute(ui.startRemote, 'aria-pressed', String(start.remote));
  // Remote Control is for interactive sessions: with it on, background is not a choice.
  ui.startBackground.toggleAttribute('disabled', start.remote);
  const where = inWindow ? 'IN A NEW WINDOW' : 'IN THE BACKGROUND';
  const folder = start.cwd ? shortPath(start.cwd, start.home) : 'NO FOLDER';
  setText(
    ui.startStatus,
    caps(`starts in ${folder} · ${where}${start.remote ? ' · with remote control' : ''}`),
  );
  for (const node of ui.folders.children) {
    const chosen = node.dataset.cwd === start.cwd;
    setAttribute(node, 'aria-checked', String(chosen));
    node.tabIndex = chosen ? 0 : -1; // one stop for the group; arrows move within it
  }
}

function renderFolders() {
  const now = Date.now();
  ui.folders.replaceChildren(
    ...start.folders.map(({ cwd, lastAt }) => {
      const node = el('button', 'folder');
      node.type = 'button';
      node.setAttribute('role', 'radio');
      node.dataset.cwd = cwd;
      const path = shortPath(cwd, start.home);
      const when = caps(ago(lastAt, now));
      node.setAttribute('aria-label', `${path}, last used ${ago(lastAt, now) || 'a while ago'}`);
      const name = dot('path', { fit: 'clip-start' }, fold(path));
      const time = dot('when', { font: 'small', inline: '' }, when);
      time.style.width = `calc(var(--u) * ${measure(when, { font: 'small' })})`;
      node.append(name, time);
      node.addEventListener('click', () => {
        start.cwd = cwd;
        renderChoice();
      });
      return node;
    }),
  );
  renderChoice();
}

async function loadFolders() {
  setText(ui.startStatus, 'READING FOLDERS...');
  const answer = await get('/api/folders');
  if (page.view !== 'start') return;
  if (!answer || answer.failed) {
    setText(ui.startStatus, 'COULD NOT READ THE FOLDERS: IS THE SERVER RUNNING?');
    return;
  }
  start.folders = answer.folders;
  start.home = answer.home || '';
  if (!start.folders.some((folder) => folder.cwd === start.cwd)) start.cwd = start.folders[0]?.cwd || '';
  renderFolders();
}

async function go() {
  if (start.busy) return;
  if (!start.cwd) {
    say('Pick a folder first.');
    return;
  }
  start.busy = true;
  const inWindow = start.window || start.remote;
  say(inWindow ? 'Starting it in a new window...' : 'Starting it in the background...', { bad: false, mark: '·' });
  const answer = await post('/api/start', {
    cwd: start.cwd,
    prompt: ui.startInput.value,
    where: inWindow ? 'window' : 'background',
    remote: start.remote,
  });
  start.busy = false;
  if (answer.ok) {
    ui.startInput.value = '';
    renderPrompt();
    showView(null);
  }
  say(answer.message || (answer.ok ? 'Started.' : 'That did not work.'), { bad: !answer.ok });
}

/** Wires the NEW button, the field, the choices and the folder list. N opens it. */
export function initStart() {
  renderPrompt = bindField(ui.startInput, ui.startText, 'FIRST MESSAGE (OPTIONAL)');
  defineView('start', {
    section: ui.start,
    opener: ui.startOpen,
    openerText: ui.startOpenText,
    word: 'NEW',
    onOpen() {
      ui.startInput.focus();
      renderPrompt();
      loadFolders();
    },
  });
  ui.startOpen.addEventListener('click', () => toggleView('start'));
  ui.startBackground.addEventListener('click', () => {
    start.window = false;
    renderChoice();
  });
  ui.startWindow.addEventListener('click', () => {
    start.window = true;
    renderChoice();
  });
  ui.startRemote.addEventListener('click', () => {
    start.remote = !start.remote;
    renderChoice();
  });
  ui.startGo.addEventListener('click', go);
  ui.startInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      go();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      ui.folders.querySelector('[aria-checked="true"]')?.focus();
    }
  });
  // Arrow keys move the choice within the folder list, as in any radio group.
  ui.folders.addEventListener('keydown', (event) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = start.folders.findIndex((folder) => folder.cwd === start.cwd);
    const next = start.folders[Math.min(start.folders.length - 1, Math.max(0, index + step))];
    if (!next) return;
    start.cwd = next.cwd;
    renderChoice();
    ui.folders.querySelector(`[aria-checked="true"]`)?.focus();
  });
  document.addEventListener('keydown', (event) => {
    const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
    if (event.key === 'n' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey && page.view !== 'start') {
      event.preventDefault();
      showView('start');
    }
  });
}
