// <dot-text>: a line of text in dots, clipped, cut with an ellipsis, or scrolled as a marquee.

import { DotElement, PAINT, PLAN, reducedMotion, schedule } from './dot-element.js';
import { fillRuns, GLOW_STRENGTH, prepareCanvas, readStyle, runsOf } from './draw.js';
import { fontOf, layout, scaleOf } from './font.js';

const MARQUEE_DOTS_PER_SECOND = 20;

export class DotText extends DotElement {
  static observedAttributes = ['font', 'scale', 'fit', 'align', 'inline', 'active'];

  truncated = false;
  #marqueeStart = null;
  #state = null;
  #textObserver = new MutationObserver(() => this.redraw());

  constructor() {
    super();
    // The real text stays in the page, hidden by clipping rather than display:none, so
    // screen readers, find-in-page and copy all still see it.
    const wrapper = document.createElement('span');
    wrapper.className = 'text';
    wrapper.append(document.createElement('slot'));
    this.shadowRoot.append(wrapper);
  }

  connectedCallback() {
    super.connectedCallback();
    this.#textObserver.observe(this, { childList: true, characterData: true, subtree: true });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.#textObserver.disconnect();
    this.#marqueeStart = null;
    this.#state = null;
  }

  syncHostStyle() {
    const rows = fontOf(this.getAttribute('font')).h * scaleOf(this.getAttribute('scale'));
    this.setHostStyle(
      `:host { height: calc(var(--pitch, 3) * ${rows}px); }` +
        ':host([inline]) { display: inline-block; vertical-align: top; }' +
        // In flow here, so the canvas itself gives the element its width.
        ':host([inline]) canvas { position: static; }',
    );
  }

  // Everything a draw depends on except the marquee position: styles, size, text, layout.
  // Worked out once per redraw() request and remembered, so a scrolling marquee costs one
  // subtraction per frame rather than a style read and two layouts.
  #measure() {
    const look = readStyle(this);
    const inline = this.hasAttribute('inline');
    const width = this.clientWidth;
    // Hidden or not laid out yet: keep the last state rather than reporting a truncation
    // that is not real. The resize observer calls back once there is a width.
    if (!inline && width === 0) return null;

    // Markup indentation and line breaks are not content; collapse them as HTML would.
    const text = this.textContent.replace(/\s+/g, ' ').trim();
    const font = this.getAttribute('font') || '5x7';
    const scale = scaleOf(this.getAttribute('scale'));
    const fit = this.getAttribute('fit') || 'clip';
    const maxCols = inline ? Infinity : Math.floor(width / look.pitch);
    const options = { font, scale, maxCols, fit: inline ? 'none' : fit === 'marquee' ? 'clip' : fit };
    const clipped = layout(text, options);
    const truncated = clipped.truncated;

    // Invariant: the text moves only while it is cut off AND the page marks it active.
    const scrolls = fit === 'marquee' && truncated && this.hasAttribute('active') && !reducedMotion.matches;
    const shown = scrolls ? layout(text, { ...options, fit: 'none' }) : clipped;

    if (truncated !== this.truncated) {
      this.truncated = truncated;
      this.dispatchEvent(new CustomEvent('dot-truncated', { bubbles: true, composed: true, detail: { truncated } }));
    }

    const align = this.getAttribute('align');
    const spare = scrolls || inline ? 0 : Math.max(0, maxCols - shown.cols);
    const indent = align === 'end' ? spare : align === 'center' ? Math.floor(spare / 2) : 0;
    const cols = scrolls ? maxCols : shown.cols;
    const key = [
      shown.text, font, scale, cols, indent, scrolls,
      look.pitch, look.color, look.radius, look.glow, look.ratio,
    ].join('\u0000');
    // `period` is the length of one marquee loop in dots, 0 when the text stands still.
    return { look, shown, cols, indent, key, period: scrolls ? shown.cols + 8 * scale : 0 };
  }

  [PLAN](now) {
    if (this.takeStale() || !this.#state) this.#state = this.#measure();
    const state = this.#state;
    if (!state) return null;

    let offset = 0;
    if (state.period > 0 && !document.hidden) {
      this.#marqueeStart ??= now;
      const steps = Math.floor(((now - this.#marqueeStart) * MARQUEE_DOTS_PER_SECOND) / 1000);
      offset = steps % state.period;
      schedule(this); // keep ticking; frames where the offset has not moved skip the paint
    } else {
      this.#marqueeStart = null; // a later run starts from the beginning of the text
    }

    if (this.alreadyDrawn(`${state.key}\u0000${offset}`)) return null;
    return { ...state, offset };
  }

  [PAINT]({ look, shown, cols, indent, period, offset }) {
    // The canvas covers only the lit text and is moved into place for alignment.
    this.canvas.style.left = `${indent * look.pitch}px`;
    const surface = prepareCanvas(this.canvas, cols, shown.rows, look);
    let dots = shown.lit;
    if (period > 0) {
      // Shifted left by the offset; what leaves on the left comes back one period later.
      dots = [];
      for (let index = 0; index < shown.lit.length; index += 2) {
        let x = shown.lit[index] - offset;
        if (x < 0) x += period;
        if (x < cols) dots.push(x, shown.lit[index + 1]);
      }
    }
    fillRuns(surface, runsOf(dots, surface.cols, surface.rows), look, look.color, 1, look.glow * GLOW_STRENGTH);
  }
}
