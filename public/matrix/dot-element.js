// What <dot-text> and <dot-meter> share: one frame scheduler for the whole page, size and
// style watching, and the base element. Browser only.

export const PLAN = Symbol('plan');
export const PAINT = Symbol('paint');

const live = new Set(); // connected elements, for page-wide events
const dirty = new Set(); // elements waiting for the next frame
let frame = 0;

export function schedule(element) {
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

export const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
reducedMotion.addEventListener('change', redrawAll);
// A marquee stops ticking while the page is hidden; this starts it again on return.
document.addEventListener('visibilitychange', redrawAll);

// CSS inputs whose changes are watched through transition events (see DotElement).
const WATCHED = ['color', '--pitch', '--dot-fill', '--dot-glow', '--meter-off'];

export class DotElement extends HTMLElement {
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
