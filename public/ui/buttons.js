// The small framed buttons beside a card or a search result: the session id, which copies,
// and STOP, which acts on its second press.

import { measure } from '../matrix/font.js';
import { dot, el, setAttribute, setText } from './dom.js';
import { say } from './readout.js';

// A button that acts only on its second press: the first turns it into SURE? and says what
// will happen. The question lapses after CONFIRM_MS, or when focus leaves the button.
// Returns a function that takes the question back.
const CONFIRM_MS = 4000;

export function twoPress(button, text, word, { ask, act }) {
  let armed = false;
  let timer = 0;
  const disarm = () => {
    clearTimeout(timer);
    armed = false;
    setText(text, word);
    button.classList.remove('armed');
  };
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    if (armed) {
      disarm();
      act();
      return;
    }
    armed = true;
    setText(text, 'SURE?');
    button.classList.add('armed');
    ask();
    clearTimeout(timer);
    timer = setTimeout(disarm, CONFIRM_MS);
  });
  button.addEventListener('blur', () => armed && disarm());
  return disarm;
}

// A session id button: shows the id's first block, copies the whole id on a press. Inside the
// Mac app the app copies it (WebKit there may refuse the page's clipboard); in a browser the page.
const COPIED_MS = 1500;

// The id's text width, wide enough for COPIED too; framed buttons add 3 dots each side.
function idTextWidth(shortId) {
  // One dot more than the text: a drawn line keeps a dot of space after its last letter.
  return Math.max(measure(shortId, { font: 'small' }), measure('COPIED', { font: 'small' })) + 1;
}

export function copyWidth(shortId) {
  return idTextWidth(shortId) + 6;
}

export const stopWidth = () => measure('SURE?', { font: 'small' }) + 6;

export function idButton(className) {
  const button = el('button', `corner id ${className}`);
  button.type = 'button';
  const text = dot('', { font: 'small', inline: '' });
  button.append(text);
  let timer = 0;
  button.addEventListener('click', async (event) => {
    event.stopPropagation();
    const { sessionId } = button.dataset;
    try {
      if (window.sessionsApp) window.webkit.messageHandlers.sessionsApp.postMessage(`copy:${sessionId}`);
      else await navigator.clipboard.writeText(sessionId);
    } catch {
      say('Could not copy the session id.');
      return;
    }
    setText(text, 'COPIED');
    clearTimeout(timer);
    timer = setTimeout(() => setText(text, button.dataset.shortId), COPIED_MS);
    say(`Copied ${sessionId}.`, { bad: false, mark: '✓' });
  });
  return {
    button,
    show(sessionId, shortId, name) {
      if (button.dataset.sessionId !== sessionId) {
        button.dataset.sessionId = sessionId;
        button.dataset.shortId = shortId;
        setText(text, shortId);
      }
      setAttribute(button, 'aria-label', `Copy the session id of ${name}: ${sessionId}`);
      button.style.width = `calc(var(--u) * ${copyWidth(shortId)})`;
    },
  };
}
