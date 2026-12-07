// <dot-meter>: a bar of square cells, lit for a 0-100 value.

import { DotElement, PAINT, PLAN } from './dot-element.js';
import { fillRuns, GLOW_STRENGTH, prepareCanvas, readStyle } from './draw.js';
import { meterCells, scaleOf } from './font.js';

export class DotMeter extends DotElement {
  static observedAttributes = ['value', 'scale', 'cells'];

  connectedCallback() {
    if (!this.hasAttribute('role')) this.setAttribute('role', 'meter');
    this.setAttribute('aria-valuemin', '0');
    this.setAttribute('aria-valuemax', '100');
    super.connectedCallback();
  }

  #value() {
    const value = parseFloat(this.getAttribute('value'));
    return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
  }

  #fixedCells() {
    const cells = parseInt(this.getAttribute('cells'), 10);
    return Number.isFinite(cells) && cells >= 0 ? cells : null;
  }

  syncHostStyle() {
    this.setAttribute('aria-valuenow', String(Math.round(this.#value())));
    const scale = scaleOf(this.getAttribute('scale'));
    const cells = this.#fixedCells();
    // A fixed cell count gives the meter its own width; otherwise it fills its container.
    const width = cells === null ? '' : ` width: calc(var(--pitch, 3) * ${Math.max(0, cells * (scale + 1) - 1)}px);`;
    this.setHostStyle(`:host { height: calc(var(--pitch, 3) * ${scale}px);${width} }`);
  }

  [PLAN]() {
    const look = readStyle(this);
    const scale = scaleOf(this.getAttribute('scale'));
    const fixed = this.#fixedCells();
    const width = this.clientWidth;
    if (fixed === null && width === 0) return null;
    // A cell is `scale` dots square, and one blank dot column separates cells.
    const cells = fixed ?? Math.floor((Math.floor(width / look.pitch) + 1) / (scale + 1));
    const lit = meterCells(this.#value(), cells);
    const off = look.style.getPropertyValue('--meter-off').trim();
    const signature = [cells, lit, scale, off, look.pitch, look.color, look.radius, look.glow, look.ratio].join('\u0000');
    if (this.alreadyDrawn(signature)) return null;
    return { look, scale, cells, lit, off };
  }

  [PAINT]({ look, scale, cells, lit, off }) {
    const surface = prepareCanvas(this.canvas, Math.max(0, cells * (scale + 1) - 1), scale, look);
    const runsFor = (from, to) => {
      const runs = [];
      for (let cell = from; cell < to; cell += 1) {
        for (let row = 0; row < scale; row += 1) runs.push(cell * (scale + 1), row, scale);
      }
      return runs;
    };
    fillRuns(surface, runsFor(0, lit), look, look.color, 1, look.glow * GLOW_STRENGTH);
    // Unlit cells default to the lit colour at 18%, so a meter needs no second colour.
    fillRuns(surface, runsFor(lit, cells), look, off || look.color, off ? 1 : 0.18, 0);
  }
}
