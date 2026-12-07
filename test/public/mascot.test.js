import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { GLYPHS_MASCOT } from '../../public/matrix/mascot.js';

test('the menu bar mascot (mac Glyph.swift) is drawn like the cards\' mascot', () => {
  const swift = readFileSync(new URL('../../mac/Sources/SessionsBoard/Glyph.swift', import.meta.url), 'utf8');
  // Each Swift frame is one line of seven quoted rows.
  const frames = [...swift.matchAll(/^\s*\[("[#.]+"(?:, "[#.]+")*)\],?$/gm)].map((match) =>
    [...match[1].matchAll(/"([#.]+)"/g)].map((row) => row[1]).join(' '),
  );
  const order = ['', '', '', '', '', '']; // idle, running, needs you
  assert.deepEqual(frames, order.map((char) => GLYPHS_MASCOT[char]));
});
