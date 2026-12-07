import assert from 'node:assert/strict';
import { test } from 'node:test';
import { screenLines } from '../../lib/screen.js';

test('screenLines: plain lines stay lines, colours change nothing', () => {
  assert.deepEqual(screenLines('one\r\n\x1b[31mtwo\x1b[0m\n'), ['one', 'two']);
});

test('screenLines: cursor moves write where the cursor is, as a terminal shows it', () => {
  // Home, down 2, column 5: "x" lands on the third line, after 4 spaces.
  assert.deepEqual(screenLines('\x1b[H\r\x1b[2B\x1b[5Gx'), ['', '', '    x']);
  // A spinner redrawn in place keeps only its last frame.
  assert.deepEqual(screenLines('\x1b[2;1H✳ Working\x1b[2;1H✶\x1b[2;1H✻'), ['', '✻ Working']);
  // Right 3, then back 1.
  assert.deepEqual(screenLines('ab\x1b[3Cc\x1b[1Dd'), ['ab   d']);
});

test('screenLines: erasing a line or the screen drops what it held', () => {
  assert.deepEqual(screenLines('old text\r\x1b[Knew'), ['new']);
  assert.deepEqual(screenLines('gone\n\x1b[2Jfresh'), ['', 'fresh']);
  assert.deepEqual(screenLines('keep\nlong line\x1b[2;5H\x1b[0J'), ['keep', 'long']);
});

test('screenLines: titles and other escapes are not text', () => {
  assert.deepEqual(screenLines('\x1b]0;title\x07\x1b[?25lshown\x1b(B'), ['shown']);
});
