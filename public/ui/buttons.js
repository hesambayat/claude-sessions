// The small framed buttons beside a card or a search result: the session id, which copies,
// and words or icons, some acting only on their second press.

import { measure } from '../matrix/font.js';
import { dot, el, setAttribute, setText } from './dom.js';
import { say } from './readout.js';

// A button that acts only on its second press: the first turns it into SURE? and says what
// will happen. The question lapses after CONFIRM_MS, or when focus leaves the button.
// Returns a function that takes the question back.
const CONFIRM_MS = 4000;

// `word` is the button's own word, or a function that gives it (for a word with a count).
// `armed` is what it shows between the presses: SURE?, or for an icon the icon itself (its
// colour says it is armed), so its width never changes.
// `now()`, when given and true at a press, acts at once without asking.
export function twoPress(button, text, word, { ask, act, armed: armedText = 'SURE?', now }) {
  let armed = false;
  let timer = 0;
  const disarm = () => {
    clearTimeout(timer);
    armed = false;
    setText(text, typeof word === 'function' ? word() : word);
    button.classList.remove('armed');
  };
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!armed && now?.()) {
      act();
      return;
    }
    if (armed) {
      disarm();
      act();
      return;
    }
    armed = true;
    setText(text, armedText);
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

export const stopWidth = () => wordWidth('SURE?');

/** A framed corner button's width for a word: the text and 3 dots each side. */
export function wordWidth(word) {
  return measure(word, { font: 'small' }) + 6;
}

/**
 * A small framed button with one word, for a card's or a search result's corner. `press()` runs
 * on a click; with `confirm`, only on a second click (see twoPress), and the first runs
 * `confirm()` to say what will happen. `armed` is what an icon shows between the presses
 * (the icon itself unless given). Returns { button, width, disarm }.
 */
export function wordButton(word, className, label, { press, confirm, icon = false, armed = word, now }) {
  const button = el('button', `corner word ${className}`);
  button.type = 'button';
  button.setAttribute('aria-label', label);
  const text = dot('', { font: 'small', inline: '' }, word);
  button.append(text);
  // An icon asks with its own mark, so it is as wide as the wider of the two; a word widens
  // to fit SURE?. Either way the second press finds it where the first left it.
  const width = !confirm ? wordWidth(word) : icon ? Math.max(wordWidth(word), wordWidth(armed)) : Math.max(wordWidth(word), stopWidth());
  button.style.width = `calc(var(--u) * ${width})`;
  let disarm = () => {};
  if (confirm) disarm = twoPress(button, text, word, { ask: confirm, act: press, now, ...(icon ? { armed } : {}) });
  else {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      press();
    });
  }
  return { button, width, disarm };
}

/**
 * Places corner buttons in a row along the bottom edge, the first at the right, 3 dots in from
 * the edge and 2 dots apart. Returns how many dots they take from the right edge.
 */
export function placeCorners(items) {
  let right = 3;
  for (const { button, width } of items) {
    button.style.right = `calc(var(--u) * ${right})`;
    right += width + 2;
  }
  return right - 2;
}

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
