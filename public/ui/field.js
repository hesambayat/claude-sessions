// A text field drawn in dots: the real <input> covers it invisibly (styles/search.css .field),
// and what it holds is drawn beside a prompt mark, with an underscore while it has focus.

import { fold } from '../view/text.js';
import { setText } from './dom.js';

/** Keeps `text` (a <dot-text>) showing what `input` holds. Returns a function that redraws it. */
export function bindField(input, text, placeholder) {
  const render = () => {
    const query = input.value;
    const typing = document.activeElement === input;
    setText(text, query ? fold(query) + (typing ? '_' : '') : typing ? '_' : placeholder);
    text.classList.toggle('placeholder', !query && !typing);
  };
  for (const type of ['input', 'focus', 'blur']) input.addEventListener(type, render);
  render();
  return render;
}
