// Dot-matrix text engine: bitmap fonts, a pure layout step, and two custom elements
// (<dot-text>, <dot-meter>) that draw lit dots on a canvas.
//
// Invariant: every dot the page shows sits on one shared grid. An element's box starts on a
// multiple of the pitch (the page guarantees that), so dot (col, row) is always centred at
// ((col + 0.5) * pitch, (row + 0.5) * pitch) from the element's own top-left corner, and
// every size set here is a whole multiple of the pitch.
//
// The top half is pure and runs in Node (it is unit-tested there); everything that touches
// the DOM lives in defineElements(), which only runs in a browser.

import { GLYPHS_5X7, GLYPHS_MASCOT, GLYPHS_SMALL, TOFU_5X7, TOFU_SMALL } from './fonts.js';

const ELLIPSIS = '…';

// Rows are stored as bitmasks, leftmost dot in the highest bit: compact, and walking the
// lit dots is a couple of shifts instead of string reads.
function toMasks(rows) {
  return rows.map((row) => parseInt(row.replaceAll('#', '1').replaceAll('.', '0'), 2));
}

// `w` is the cell width of a fixed-width font, or null for a proportional one, where every
// glyph is as wide as it was drawn. Malformed drawings throw at load: a font that is wrong
// should fail the tests, not render subtly shifted text.
function compileFont({ w, h, drawings, capsOnly, tofu }) {
  const proportional = w === null;
  const glyphs = Object.create(null); // no prototype: "constructor" must not look like a glyph
  const widths = Object.create(null);
  for (const [char, drawing] of Object.entries(drawings)) {
    const rows = drawing.split(' ');
    const width = rows[0].length;
    const wellFormed =
      rows.length === h &&
      (proportional || width === w) &&
      rows.every((row) => row.length === width && /^[#.]+$/.test(row));
    if (!wellFormed) throw new Error(`glyph ${JSON.stringify(char)} is malformed`);
    glyphs[char] = toMasks(rows);
    widths[char] = width;
  }
  const tofuRows = tofu.split(' ');
  return {
    w: proportional ? Math.max(...Object.values(widths)) : w, // widest glyph
    h,
    glyphs,
    widths,
    proportional,
    capsOnly,
    tofu: { masks: toMasks(tofuRows), width: tofuRows[0].length },
  };
}

const SMALL = compileFont({ w: null, h: 5, drawings: GLYPHS_SMALL, capsOnly: true, tofu: TOFU_SMALL });

// Each font: { w, h, glyphs, widths, proportional, capsOnly, tofu }.
// glyphs[char] is one bitmask per row, where bit (widths[char] - 1) is the leftmost dot.
// `w` is the cell width of a fixed font and the widest glyph of a proportional one.
export const FONTS = {
  '5x7': compileFont({ w: 5, h: 7, drawings: GLYPHS_5X7, capsOnly: false, tofu: TOFU_5X7 }),
  small: SMALL,
  mascot: compileFont({ w: null, h: 7, drawings: GLYPHS_MASCOT, capsOnly: false, tofu: TOFU_5X7 }),
};

// An unknown font name falls back to the default rather than throwing: a typo in an
// attribute should cost a wrong-looking label, not a blank page.
function fontOf(name) {
  return Object.hasOwn(FONTS, name) ? FONTS[name] : FONTS['5x7'];
}

function scaleOf(value) {
  const scale = Math.floor(Number(value));
  return Number.isFinite(scale) && scale >= 1 ? scale : 1;
}

// The glyph table key for a character (after caps mapping), or null when there is none.
function keyOf(face, char) {
  if (face.glyphs[char]) return char;
  const upper = face.capsOnly ? char.toUpperCase() : char;
  return face.glyphs[upper] ? upper : null;
}

// What to draw for a character: { masks, width }. Never fails; unknown characters get the tofu.
function cellOf(face, char) {
  const key = keyOf(face, char);
  return key === null ? face.tofu : { masks: face.glyphs[key], width: face.widths[key] };
}

// Text is handled per code point, so a character outside the basic plane is one tofu, not two.
function cellsOf(face, text) {
  return Array.from(String(text ?? ''), (char) => cellOf(face, char));
}

// Width in font pixels of a row of glyphs: one blank column between glyphs, none trailing.
function spanOf(cells) {
  return cells.reduce((sum, cell) => sum + cell.width + 1, -1) + (cells.length === 0 ? 1 : 0);
}

// Whether the font has a real glyph for the character (after caps mapping), not the tofu.
export function hasGlyph(char, font = '5x7') {
  return keyOf(fontOf(font), String(char)) !== null;
}

// The glyph as `h` strings, "#" lit and "." unlit. Each string is as wide as the glyph:
// always `w` in a fixed-width font, the glyph's own width in a proportional one.
export function glyphRows(char, font = '5x7') {
  const { masks, width } = cellOf(fontOf(font), String(char));
  return masks.map((mask) => mask.toString(2).padStart(width, '0').replaceAll('1', '#').replaceAll('0', '.'));
}

// Number of dot columns the text occupies.
export function measure(text, { font = '5x7', scale = 1 } = {}) {
  return spanOf(cellsOf(fontOf(font), text)) * scaleOf(scale);
}

// Lays text out on the dot grid.
// Returns { cols, rows, lit, text, truncated } where `lit` is a plain array of numbers holding
// x,y pairs in dot units ([x0, y0, x1, y1, ...], origin top-left), `text` is the string
// actually shown, and `truncated` says whether any of the input was dropped.
// `maxCols` that is missing, null, empty or not a finite number means "no limit".
export function layout(text, { font = '5x7', scale = 1, maxCols = Infinity, fit = 'clip' } = {}) {
  const face = fontOf(font);
  const size = scaleOf(scale);
  const given = maxCols === null || maxCols === '' ? NaN : Number(maxCols);
  const limit = Number.isFinite(given) ? given : Infinity;
  let chars = Array.from(String(text ?? ''));
  let truncated = false;

  if (fit !== 'none' && measure(text, { font, scale }) > limit) {
    truncated = true;
    // Keep as many whole glyphs as fit beside the ellipsis, from the end that matters.
    // Never a partial glyph: half a letter reads as a different letter on a dot grid.
    const budget = Math.floor(limit / size); // font pixels available
    const fromEnd = fit === 'clip-start';
    let used = cellOf(face, ELLIPSIS).width;
    let keep = 0;
    while (keep < chars.length) {
      const next = cellOf(face, chars[fromEnd ? chars.length - 1 - keep : keep]).width + 1;
      if (used + next > budget) break;
      used += next;
      keep += 1;
    }
    if (keep > 0) chars = fromEnd ? [ELLIPSIS, ...chars.slice(-keep)] : [...chars.slice(0, keep), ELLIPSIS];
    else chars = used <= budget ? [ELLIPSIS] : [];
  }

  const lit = [];
  let left = 0; // in font pixels
  for (const char of chars) {
    const { masks, width } = cellOf(face, char);
    for (let row = 0; row < face.h; row += 1) {
      for (let col = 0; col < width; col += 1) {
        if (!(masks[row] & (1 << (width - 1 - col)))) continue;
        for (let dy = 0; dy < size; dy += 1) {
          for (let dx = 0; dx < size; dx += 1) lit.push((left + col) * size + dx, row * size + dy);
        }
      }
    }
    left += width + 1;
  }

  return { cols: Math.max(0, left - 1) * size, rows: face.h * size, lit, text: chars.join(''), truncated };
}

// Lit cells of a meter for a 0-100 value. Only a true zero shows empty and only a true 100
// shows full; anything between is held off both ends so the bar never claims either.
// (With a single cell there is no in-between, so a partial value lights it.)
export function meterCells(value, cells) {
  const count = Math.max(0, Math.floor(Number(cells)) || 0);
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0 || count === 0) return 0;
  if (amount >= 100) return count;
  return Math.max(1, Math.min(count - 1, Math.round((amount / 100) * count)));
}

// ---------------------------------------------------------------------------------------
// Browser only below.

function defineElements() {
  const PLAN = Symbol('plan');
  const PAINT = Symbol('paint');
  const MARQUEE_DOTS_PER_SECOND = 20;
  // Browsers refuse or silently blank canvases beyond a size limit; stay well inside it.
  const MAX_CANVAS_PIXELS = 16384;
  const TAU = Math.PI * 2;

  const live = new Set(); // connected elements, for page-wide events
  const dirty = new Set(); // elements waiting for the next frame
  let frame = 0;

  function schedule(element) {
    dirty.add(element);
    if (!frame) frame = requestAnimationFrame(flush);
  }

  // One frame for the whole page, in two passes: every element reads its styles and size
  // first, then every element writes. Interleaving the two would force the browser to redo
  // layout once per element, which is what makes 150 small canvases slow.
  function flush(now) {
    frame = 0;
    const batch = [...dirty].filter((element) => element.isConnected);
    dirty.clear();
    const plans = batch.map((element) => element[PLAN](now));
    batch.forEach((element, index) => {
      if (plans[index]) element[PAINT](plans[index]);
    });
  }

  function redrawAll() {
    for (const element of live) element.redraw();
  }

  // One observer for every element: cheaper than one each, and its callbacks arrive batched.
  const resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) entry.target.redraw();
  });

  // Watching the size in DEVICE pixels means a change of devicePixelRatio alone (browser
  // zoom, window moved to another display) also calls back, per element, with no window
  // event involved. Safari has no such box and throws, so it gets the plain observation
  // and relies on the media query below.
  function observeSize(element) {
    try {
      resizeObserver.observe(element, { box: 'device-pixel-content-box' });
    } catch {
      resizeObserver.observe(element);
    }
  }

  // Second line of defence for the same change: a media query pinned to the current ratio
  // stops matching the moment the ratio changes; it is then re-armed for the new one.
  function watchPixelRatio() {
    const query = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    query.addEventListener(
      'change',
      () => {
        redrawAll();
        watchPixelRatio();
      },
      { once: true },
    );
  }
  watchPixelRatio();
  window.addEventListener('resize', redrawAll);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  reducedMotion.addEventListener('change', redrawAll);
  // A marquee stops ticking while the page is hidden; this starts it again on return.
  document.addEventListener('visibilitychange', redrawAll);

  // CSS inputs whose changes are watched through transition events (see DotElement).
  const WATCHED = ['color', '--pitch', '--dot-fill', '--dot-glow', '--meter-off'];

  function numberFrom(style, property, fallback) {
    const value = parseFloat(style.getPropertyValue(property));
    return Number.isFinite(value) ? value : fallback;
  }

  // The values a draw needs from CSS, read on every draw that something asked for (never
  // remembered across requests: the page restyles by toggling classes and properties).
  function readStyle(element) {
    const style = getComputedStyle(element);
    const pitch = Math.max(1, Math.round(numberFrom(style, '--pitch', 3)));
    return {
      style,
      pitch,
      color: style.color,
      radius: (pitch * Math.min(1, Math.max(0.05, numberFrom(style, '--dot-fill', 0.72)))) / 2,
      glow: Math.min(1, Math.max(0, numberFrom(style, '--dot-glow', 0.35))),
      ratio: window.devicePixelRatio || 1,
    };
  }

  // Sizes the canvas to cols x rows dots and clears it. Returns the context, left in device
  // pixels, with the size of one grid cell in device pixels. The backing store is a whole
  // number of device pixels; at a fractional pixel ratio the cell size absorbs the rounding.
  function prepareCanvas(canvas, cols, rows, look) {
    const cell = look.pitch * look.ratio;
    const most = Math.floor(MAX_CANVAS_PIXELS / cell);
    const shownCols = Math.min(cols, most);
    const shownRows = Math.min(rows, most);
    const pixelWidth = Math.round(shownCols * cell);
    const pixelHeight = Math.round(shownRows * cell);
    canvas.style.width = `${shownCols * look.pitch}px`;
    canvas.style.height = `${shownRows * look.pitch}px`;
    const context = canvas.getContext('2d');
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth; // also clears
      canvas.height = pixelHeight;
    } else {
      context.clearRect(0, 0, pixelWidth, pixelHeight);
    }
    return {
      context,
      cols: shownCols,
      rows: shownRows,
      cellWidth: shownCols ? pixelWidth / shownCols : cell,
      cellHeight: shownRows ? pixelHeight / shownRows : cell,
    };
  }

  // Turns dots (x,y pairs) into horizontal runs (x, y, length triples). Text is mostly
  // strokes, so runs are far fewer than dots, and a run is one rectangle to the canvas.
  function runsOf(dots, cols, rows) {
    const grid = new Uint8Array(cols * rows);
    for (let index = 0; index < dots.length; index += 2) {
      if (dots[index] < cols && dots[index + 1] < rows) grid[dots[index + 1] * cols + dots[index]] = 1;
    }
    const runs = [];
    for (let row = 0; row < rows; row += 1) {
      let start = -1;
      for (let col = 0; col <= cols; col += 1) {
        const on = col < cols && grid[row * cols + col] === 1;
        if (on && start < 0) start = col;
        if (!on && start >= 0) {
          runs.push(start, row, col - start);
          start = -1;
        }
      }
    }
    return runs;
  }

  // One grid cell holding one dot, drawn once per look and then repeated as a fill pattern.
  // `tint` is the bloom: the dot's own cell washed faintly in its colour, so neighbouring
  // lit dots melt together a little while unlit cells stay untouched.
  const tiles = new Map();
  function tileFor(cell, radius, color, alpha, tint) {
    const key = [cell, radius, color, alpha, tint].join('\u0000');
    let tile = tiles.get(key);
    if (!tile) {
      if (tiles.size >= 64) tiles.clear(); // looks are few; this only bounds a page that animates colour
      tile = document.createElement('canvas');
      tile.width = cell;
      tile.height = cell;
      const context = tile.getContext('2d');
      context.fillStyle = color;
      context.globalAlpha = alpha * tint;
      context.fillRect(0, 0, cell, cell);
      context.globalAlpha = alpha;
      context.beginPath();
      context.arc(cell / 2, cell / 2, radius, 0, TAU);
      context.fill();
      tiles.set(key, tile);
    }
    return tile;
  }

  // Draws runs of dots in one colour. Every draw is one path and one fill, never a fill per
  // dot: that is what keeps thousands of dots cheap.
  function fillRuns(surface, runs, look, color, alpha, tint) {
    if (runs.length === 0) return;
    const { context, cellWidth, cellHeight } = surface;
    const radius = look.radius * look.ratio;

    // Fast path, taken whenever a cell is a whole number of device pixels (any pitch at a
    // pixel ratio of 1, 2 or 3): the dot is a repeating pattern and each run is a rectangle
    // cut out of it. About seven times faster than tracing each circle.
    if (Number.isInteger(cellWidth) && cellWidth === cellHeight) {
      context.fillStyle = context.createPattern(tileFor(cellWidth, radius, color, alpha, tint), 'repeat');
      context.beginPath();
      for (let index = 0; index < runs.length; index += 3) {
        context.rect(runs[index] * cellWidth, runs[index + 1] * cellWidth, runs[index + 2] * cellWidth, cellWidth);
      }
      context.fill();
      return;
    }

    // Fractional pixel ratio (browser zoom, some Windows displays): a pattern would drift
    // off the grid, so trace the circles. Slower, but dots stay round and evenly spaced.
    context.fillStyle = color;
    if (tint > 0) {
      context.globalAlpha = alpha * tint;
      context.beginPath();
      for (let index = 0; index < runs.length; index += 3) {
        // Snapped to device pixels so washes of adjacent rows meet without a seam.
        const left = Math.round(runs[index] * cellWidth);
        const top = Math.round(runs[index + 1] * cellHeight);
        const right = Math.round((runs[index] + runs[index + 2]) * cellWidth);
        const bottom = Math.round((runs[index + 1] + 1) * cellHeight);
        context.rect(left, top, right - left, bottom - top);
      }
      context.fill();
    }
    context.globalAlpha = alpha;
    context.beginPath();
    for (let index = 0; index < runs.length; index += 3) {
      const y = (runs[index + 1] + 0.5) * cellHeight;
      for (let step = 0; step < runs[index + 2]; step += 1) {
        const x = (runs[index] + step + 0.5) * cellWidth;
        context.moveTo(x + radius, y);
        context.arc(x, y, radius, 0, TAU);
      }
    }
    context.fill();
    context.globalAlpha = 1;
  }

  // How strongly --dot-glow (0-1) washes a lit dot's cell.
  const GLOW_STRENGTH = 0.5;

  class DotElement extends HTMLElement {
    #hostStyle = document.createElement('style');
    #drawn = null;
    #stale = true;
    canvas = document.createElement('canvas');

    constructor() {
      super();
      this.canvas.setAttribute('aria-hidden', 'true');
      const shared = document.createElement('style');
      // The canvas is taken out of flow so its last width can never hold the element open
      // while the container shrinks (the element would then never learn it should shrink).
      // The 1ms transition exists only for its events: they are the one signal a browser
      // gives when a computed value changes, e.g. a class toggled on an ancestor. Colour
      // works everywhere; the custom properties need transition-behavior (2024 browsers),
      // which is why it is a separate declaration that older ones can drop on its own.
      shared.textContent = `
        :host { display: block; position: relative;
          transition: color 1ms step-start;
          transition-property: ${WATCHED.join(', ')};
          transition-behavior: allow-discrete; }
        canvas { display: block; position: absolute; top: 0; left: 0; }
        .text { position: absolute; width: 1px; height: 1px; overflow: hidden;
          clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; }
      `;
      this.attachShadow({ mode: 'open' }).append(shared, this.#hostStyle, this.canvas);
      this.addEventListener('transitionrun', this.#onTransition);
      this.addEventListener('transitionend', this.#onTransition);
    }

    connectedCallback() {
      live.add(this);
      observeSize(this);
      this.syncHostStyle();
      this.redraw();
    }

    disconnectedCallback() {
      live.delete(this);
      dirty.delete(this);
      resizeObserver.unobserve(this);
    }

    attributeChangedCallback() {
      this.syncHostStyle();
      this.redraw();
    }

    // Asks for a draw on the next frame, re-reading text, size and CSS. Safe to call often:
    // calls are coalesced, and a draw that would look the same as the last one is skipped.
    // The page needs this only where a browser lacks transition-behavior and a custom
    // property (--pitch, --dot-fill, --dot-glow, --meter-off) changed.
    redraw() {
      this.#stale = true;
      if (this.isConnected) schedule(this);
    }

    // True once after each redraw() request: tells a plan its remembered inputs are out of date.
    takeStale() {
      const stale = this.#stale;
      this.#stale = false;
      return stale;
    }

    // Both ends of the transition are heard: a discrete value has not flipped yet when the
    // transition starts, and has when it ends.
    #onTransition = (event) => {
      if (event.target === this && WATCHED.includes(event.propertyName)) this.redraw();
    };

    // The element's own size comes from CSS, not from a draw, so the page's layout is
    // right before the first frame and never jumps afterwards.
    setHostStyle(css) {
      if (this.#hostStyle.textContent !== css) this.#hostStyle.textContent = css;
    }

    // True when this exact picture is already on the canvas.
    alreadyDrawn(signature) {
      if (this.#drawn === signature) return true;
      this.#drawn = signature;
      return false;
    }
  }

  class DotText extends DotElement {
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

  class DotMeter extends DotElement {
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

  customElements.define('dot-text', DotText);
  customElements.define('dot-meter', DotMeter);
}

if (typeof window !== 'undefined' && typeof customElements !== 'undefined' && !customElements.get('dot-text')) {
  defineElements();
}
