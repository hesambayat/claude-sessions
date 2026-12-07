// Drawing dots on a canvas: reading the look from CSS, sizing the canvas to whole dots, and
// filling runs of dots fast. Browser only.

// Browsers refuse or silently blank canvases beyond a size limit; stay well inside it.
const MAX_CANVAS_PIXELS = 16384;
const TAU = Math.PI * 2;

function numberFrom(style, property, fallback) {
  const value = parseFloat(style.getPropertyValue(property));
  return Number.isFinite(value) ? value : fallback;
}

// The values a draw needs from CSS, read on every draw that something asked for (never
// remembered across requests: the page restyles by toggling classes and properties).
export function readStyle(element) {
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
export function prepareCanvas(canvas, cols, rows, look) {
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
export function runsOf(dots, cols, rows) {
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
export function fillRuns(surface, runs, look, color, alpha, tint) {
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
export const GLOW_STRENGTH = 0.5;
