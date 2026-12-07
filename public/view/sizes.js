// Memory and disk, as a card and a search result show them.

import { bytes, caps } from './text.js';

// Memory and disk as a card or a search result shows them, drawn and in words. ▦ and 🖴 are
// drawn as a chip and a drive (matrix/glyphs.js); the words are for the label.
export function usageOf(session) {
  const memory = Number.isFinite(session.memoryBytes) ? bytes(session.memoryBytes) : '';
  const disk = Number.isFinite(session.diskBytes) ? bytes(session.diskBytes) : '';
  return {
    usage: caps([memory && `▦ ${memory}`, disk && `🖴 ${disk}`].filter(Boolean).join(' · ')),
    usagePlain: [memory && `memory ${memory}B`, disk && `disk ${disk}B`].filter(Boolean).join(', '),
    sizes: [
      memory && { text: caps(`▦ ${memory}`), level: sizeLevel(session.memoryBytes, MEMORY_LEVELS) },
      disk && { text: caps(`🖴 ${disk}`), level: sizeLevel(session.diskBytes, DISK_LEVELS) },
    ].filter(Boolean),
  };
}

// Where a size turns from low to mid and from mid to high: memory of a running process, and a
// session's files on disk. Colour coded on a search result.
const MEMORY_LEVELS = [512 * 2 ** 20, 1.5 * 2 ** 30];
const DISK_LEVELS = [50 * 2 ** 20, 500 * 2 ** 20];

export function sizeLevel(value, [mid, high]) {
  return value >= high ? 'high' : value >= mid ? 'mid' : 'low';
}
