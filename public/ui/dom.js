// Small DOM helpers for the page. Text always goes in through textContent: session data is
// untrusted and never reaches innerHTML.

import { fold, wrapText } from '../view/text.js';

export function el(tag, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

export function dot(className, attributes = {}, text = '') {
  const node = el('dot-text', className);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.textContent = text;
  return node;
}

// Write only on change, so an unchanged update costs nothing and restarts nothing.
export function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}
export function setAttribute(node, name, value) {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
}
export function setHidden(node, hidden) {
  if (node.hidden !== hidden) node.hidden = hidden;
}
export function setClass(node, className) {
  if (node.className !== className) node.className = className;
}

/** How many 5x7 characters fit in a box that many dots wide. */
export const charsIn = (boxDots) => Math.max(4, Math.floor((boxDots + 1) / 6));

/** A message as wrapped lines of 5x7 text, rebuilt only when the message or the width changes. */
export function setLines(container, head, message, boxDots) {
  const key = `${charsIn(boxDots)}\u0000${head}\u0000${message}`;
  if (container.dataset.key === key) return;
  container.dataset.key = key;
  const lines = wrapText(fold(message), charsIn(boxDots)).map((line) => dot('', {}, line));
  container.replaceChildren(...(head ? [dot('head', { font: 'small' }, head)] : []), ...lines);
}
