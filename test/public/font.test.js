import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FONTS, glyphRows, hasGlyph, layout, measure, meterCells } from '../../public/matrix/font.js';

const ASCII = Array.from({ length: 0x7e - 0x20 + 1 }, (_, index) => String.fromCharCode(0x20 + index));
const EXTRA_5X7 = [...'·…°●○◆▶▲▼←→↑↓✓×⎇█'];
const REQUIRED_SMALL = [
  ...'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  ...' .,:;-_/\\%#+=?!()[]<>\'"~@&*|·…●○→←▶✓×⎇◆▲▼°',
];
// Pairs a reader of the small font must never mix up.
const CONFUSABLE_SMALL = [
  'HM', 'HW', 'HK', 'HN', 'MN', 'MW', 'UV', 'VY', '0O', '0D', 'OD', 'OQ', '08', '0U', '56', '59',
  '68', '89', '38', '5S', '2Z', '8B', '1I', '1L', 'IL', '%X', 'KX', 'CG', 'EF', 'PR', 'UO',
  'BD', 'B3', '69', '7Z', 'GO', 'G6', 'Q0', 'RK', 'RB', 'AH', '4H', '○O', '○0', '→3', '←E', '|I', '!I',
];

// Lit dots as a set of "x,y" strings, so tests can ask about single dots.
const dotSet = (result) => {
  const dots = new Set();
  for (let index = 0; index < result.lit.length; index += 2) dots.add(`${result.lit[index]},${result.lit[index + 1]}`);
  return dots;
};

// Dots that differ between two glyphs laid over each other, left edges together.
// Infinity when the widths differ: a different width is itself a clear difference.
const differingDots = (a, b, font) => {
  const left = glyphRows(a, font).join('');
  const right = glyphRows(b, font).join('');
  if (left.length !== right.length) return Infinity;
  return [...left].filter((dot, index) => dot !== right[index]).length;
};

test('fonts declare their size and kind', () => {
  assert.deepEqual([FONTS['5x7'].w, FONTS['5x7'].h, FONTS['5x7'].proportional], [5, 7, false]);
  assert.deepEqual([FONTS.small.w, FONTS.small.h, FONTS.small.proportional], [5, 5, true]);
});

test('every glyph has exactly h rows, each as wide as the glyph', () => {
  for (const [name, font] of Object.entries(FONTS)) {
    for (const char of Object.keys(font.glyphs)) {
      const rows = glyphRows(char, name);
      const width = font.widths[char];
      assert.equal(rows.length, font.h, `${name} ${char}`);
      assert.ok(width >= 1 && width <= font.w, `${name} ${char}`);
      if (!font.proportional) assert.equal(width, font.w, `${name} ${char}`);
      for (const row of rows) assert.match(row, new RegExp(`^[#.]{${width}}$`), `${name} ${char}`);
    }
  }
});

test('proportional glyphs waste no column, so spacing between letters is even', () => {
  const { glyphs, widths } = FONTS.small;
  for (const char of Object.keys(glyphs)) {
    // Digits are padded to one width on purpose; blank and centred symbols are exempt too.
    if (/[\d ]/.test(char) || '…·.,:;-_+=*°\'"~▲▼'.includes(char)) continue;
    const used = glyphs[char].reduce((all, mask) => all | mask, 0);
    assert.ok(used & 1, `small ${char} has an empty right column`);
    assert.ok(used & (1 << (widths[char] - 1)), `small ${char} has an empty left column`);
  }
});

test('small font digits share one width', () => {
  for (const digit of '0123456789') assert.equal(FONTS.small.widths[digit], 4, digit);
  assert.equal(measure('41%', { font: 'small' }), measure('99%', { font: 'small' }));
});

test('small font gives wide letters the room they need', () => {
  const width = (char) => FONTS.small.widths[char];
  assert.deepEqual([width('M'), width('W'), width('N'), width(' ')], [5, 5, 4, 2]);
  for (const char of ".:!'|") assert.ok(width(char) <= 3, char);
});

test('5x7 covers printable ASCII and the extra symbols', () => {
  for (const char of [...ASCII, ...EXTRA_5X7]) assert.ok(hasGlyph(char, '5x7'), `missing ${char}`);
});

test('small covers digits, capitals and its punctuation and symbols', () => {
  for (const char of REQUIRED_SMALL) {
    assert.ok(hasGlyph(char, 'small'), `missing ${char}`);
  }
});

test('only the space glyph is blank, and no two glyphs of a font are identical', () => {
  for (const [name, font] of Object.entries(FONTS)) {
    const seen = new Map();
    for (const char of Object.keys(font.glyphs)) {
      const drawing = glyphRows(char, name).join(' ');
      if (char !== ' ') assert.ok(drawing.includes('#'), `${name} ${char} is blank`);
      assert.ok(!seen.has(drawing), `${name} ${char} looks exactly like ${seen.get(drawing)}`);
      seen.set(drawing, char);
    }
  }
});

test('small maps lowercase to the capital glyph', () => {
  for (const char of 'abcmwxyz') {
    assert.deepEqual(glyphRows(char, 'small'), glyphRows(char.toUpperCase(), 'small'));
  }
  assert.ok(hasGlyph('q', 'small'));
  assert.equal(measure('high', { font: 'small' }), measure('HIGH', { font: 'small' }));
});

test('5x7 lowercase letters are their own glyphs', () => {
  for (const char of 'abcdefghijklmnopqrstuvwxyz') {
    assert.notDeepEqual(glyphRows(char), glyphRows(char.toUpperCase()), char);
  }
});

test('a character without a glyph is a hollow box and never throws', () => {
  assert.deepEqual(glyphRows('é'), ['#####', '#...#', '#...#', '#...#', '#...#', '#...#', '#####']);
  assert.deepEqual(glyphRows('é', 'small'), ['#####', '#...#', '#.#.#', '#...#', '#####']);
  assert.equal(hasGlyph('é'), false);
  assert.equal(hasGlyph('{', 'small'), false);
  assert.equal(measure('é', { font: 'small' }), 5);
  // Outside the basic plane: one character, one box.
  assert.equal(measure('😀'), 5);
  assert.equal(layout('a😀b').cols, 17);
  // Names that exist on every object must not be mistaken for glyphs.
  assert.equal(hasGlyph('constructor'), false);
  assert.doesNotThrow(() => layout('\n\t\u0000'));
});

test('5x7 look-alike characters differ clearly', () => {
  const pairs = ['0O', '1l', '1I', 'lI', '5S', '8B', '2Z', '0D', '6G', '08', 'gq', 'g9', 'pP', 'OD', 'OQ'];
  for (const [a, b] of pairs) assert.ok(differingDots(a, b, '5x7') >= 3, `5x7 ${a} vs ${b}`);
  // The zero must be hollow, with no slash or dot inside: at hero sizes that reads as an 8.
  assert.deepEqual(glyphRows('0').slice(1, 6), Array(5).fill('#..#.'));
});

test('small font look-alikes differ in width or by at least three dots', () => {
  for (const [a, b] of CONFUSABLE_SMALL) {
    const dots = differingDots(a, b, 'small');
    assert.ok(dots >= 3, `small ${a} vs ${b}: same width and only ${dots} dots apart`);
  }
});

test('the small tofu looks like no glyph of its font', () => {
  const tofu = glyphRows('\u{1F600}', 'small').join(' ');
  for (const char of Object.keys(FONTS.small.glyphs)) {
    assert.notEqual(glyphRows(char, 'small').join(' '), tofu, char);
    assert.ok(differingDots(char, '\u{1F600}', 'small') >= 3, char);
  }
});

test('5x7 descenders keep a four-row bowl and lowercase shares one x-height', () => {
  // The bowl is closed by a row with at least four lit dots, four rows after it opens.
  const bowlRows = (char) => {
    const heavy = glyphRows(char).map((row, index) => (row.split('#').length - 1 >= 4 ? index : -1)).filter((row) => row >= 0);
    return heavy[1] - heavy[0] + 1;
  };
  for (const char of 'gpq') assert.equal(bowlRows(char), 4, char);
  // p and q top out on the x-height like a, e, s; only g rises one row above it.
  for (const char of 'aespqy') assert.deepEqual(glyphRows(char).slice(0, 2), ['.....', '.....'], char);
  assert.deepEqual(glyphRows('g').slice(0, 2), ['.....', '.####']);
  for (const char of 'gpqy') assert.notEqual(glyphRows(char)[6], '.....', `${char} reaches the bottom row`);
});

test('measure counts glyph columns with a gap between glyphs and none trailing', () => {
  assert.equal(measure(''), 0);
  assert.equal(measure('A'), 5);
  assert.equal(measure('AB'), 11);
  assert.equal(measure('ABC', { scale: 2 }), 34);
});

test('measure sums real glyph widths in the proportional font', () => {
  assert.equal(measure('', { font: 'small' }), 0);
  assert.equal(measure('A', { font: 'small' }), 3);
  assert.equal(measure('M', { font: 'small' }), 5);
  assert.equal(measure('AM', { font: 'small' }), 3 + 1 + 5);
  assert.equal(measure('I.', { font: 'small' }), 3 + 1 + 1);
  assert.equal(measure('3M AGO', { font: 'small' }), 4 + 1 + 5 + 1 + 2 + 1 + 3 + 1 + 4 + 1 + 4);
  assert.equal(measure('AM', { font: 'small', scale: 3 }), 27);
  // More text fits than in 5x7: that is the font's job.
  const label = 'ACTIVE 3M AGO';
  assert.ok(measure(label, { font: 'small' }) < measure(label) * 0.75);
});

test('layout of text that fits reports its own width', () => {
  const result = layout('Hi', { maxCols: 40 });
  assert.deepEqual(
    { cols: result.cols, rows: result.rows, text: result.text, truncated: result.truncated },
    { cols: 11, rows: 7, text: 'Hi', truncated: false },
  );
  assert.equal(layout('', { maxCols: 10 }).cols, 0);
  assert.equal(layout('', { maxCols: 10 }).lit.length, 0);
  assert.equal(layout('AB', { font: 'small' }).rows, 5);
  assert.equal(layout('AB', { maxCols: 11 }).truncated, false);
});

test('layout lights exactly the dots of the glyphs', () => {
  const dots = dotSet(layout('I.'));
  // "I": serifs on rows 0 and 6, stem in column 2.
  for (const dot of ['1,0', '2,0', '3,0', '2,3', '1,6', '3,6']) assert.ok(dots.has(dot), dot);
  assert.ok(!dots.has('0,0') && !dots.has('5,3'));
  // "." starts after 5 glyph columns and 1 gap column.
  for (const dot of ['7,5', '8,5', '7,6', '8,6']) assert.ok(dots.has(dot), dot);
  assert.equal(dots.size, 11 + 4);
  assert.equal(layout('I.').lit.length, dots.size * 2);
});

test('scale 2 turns every font pixel into a 2x2 block', () => {
  const single = layout('R!');
  const double = layout('R!', { scale: 2 });
  assert.equal(double.cols, single.cols * 2);
  assert.equal(double.rows, 14);
  const dots = dotSet(double);
  assert.equal(dots.size, dotSet(single).size * 4);
  for (let index = 0; index < single.lit.length; index += 2) {
    const [x, y] = [single.lit[index] * 2, single.lit[index + 1] * 2];
    for (const dot of [`${x},${y}`, `${x + 1},${y}`, `${x},${y + 1}`, `${x + 1},${y + 1}`]) assert.ok(dots.has(dot), dot);
  }
});

test('fit clip drops trailing characters and ends with an ellipsis', () => {
  const text = 'ABCDEFGH'; // 47 columns
  assert.equal(layout(text, { maxCols: 47 }).text, text);
  const cases = [
    [46, 'ABCDEF…', 41],
    [41, 'ABCDEF…', 41],
    [40, 'ABCDE…', 35],
    [12, 'A…', 11],
    [11, 'A…', 11],
    [10, '…', 5],
    [5, '…', 5],
    [4, '', 0],
    [0, '', 0],
    [-3, '', 0],
  ];
  for (const [maxCols, shown, cols] of cases) {
    const result = layout(text, { maxCols });
    assert.equal(result.text, shown, `maxCols ${maxCols}`);
    assert.equal(result.cols, cols, `maxCols ${maxCols}`);
    assert.equal(result.truncated, true);
    assert.ok(result.cols <= Math.max(0, maxCols));
    assert.equal(result.lit.length === 0, shown === '');
  }
});

test('fit clip-start drops leading characters and begins with an ellipsis', () => {
  const path = '~/Projects/web-console';
  assert.equal(layout(path, { maxCols: 47, fit: 'clip-start' }).text, '…console');
  assert.equal(layout(path, { maxCols: 11, fit: 'clip-start' }).text, '…e');
  assert.equal(layout(path, { maxCols: 9, fit: 'clip-start' }).text, '…');
  assert.equal(layout(path, { maxCols: 3, fit: 'clip-start' }).text, '');
  assert.equal(layout(path, { maxCols: 500, fit: 'clip-start' }).text, path);
  assert.equal(layout(path, { maxCols: 500, fit: 'clip-start' }).truncated, false);
});

test('fit none never truncates', () => {
  const result = layout('ABCDEFGH', { maxCols: 10, fit: 'none' });
  assert.deepEqual([result.text, result.cols, result.truncated], ['ABCDEFGH', 47, false]);
});

test('truncation respects font and scale and never cuts a glyph', () => {
  const scaled = layout('ABCDEFGH', { maxCols: 46, scale: 2 }); // room for 4 glyphs of 10 + gaps of 2
  assert.deepEqual([scaled.text, scaled.cols], ['ABC…', 46]);
  assert.equal(layout('ABCDEFGH', { maxCols: 45, scale: 2 }).text, 'AB…');
  assert.equal(layout('ABCDEFGH', { maxCols: 9, scale: 2 }).text, '');
  for (let maxCols = 0; maxCols < 60; maxCols += 1) {
    for (const fit of ['clip', 'clip-start']) {
      for (const scale of [1, 2]) {
        const result = layout('WORK:2.0 41% MM', { maxCols, fit, scale, font: 'small' });
        assert.ok(result.cols <= maxCols, `small ${fit} ${maxCols}`);
        assert.equal(result.cols, measure(result.text, { font: 'small', scale }));
      }
    }
  }
  for (let maxCols = 0; maxCols < 60; maxCols += 1) {
    for (const fit of ['clip', 'clip-start']) {
      const result = layout('feat/fix-12 [51%]', { maxCols, fit });
      assert.ok(result.cols <= maxCols, `${fit} ${maxCols}`);
      assert.equal(result.cols, measure(result.text));
      const widest = Math.max(-1, ...result.lit.filter((_, index) => index % 2 === 0));
      assert.ok(widest < Math.max(1, result.cols));
    }
  }
});

test('truncation in the proportional font keeps as many glyphs as really fit', () => {
  // T3 O4 K4 E3 N4 S3 with five gaps = 26; the ellipsis is 5 wide.
  assert.equal(measure('TOKENS', { font: 'small' }), 26);
  assert.equal(layout('TOKENS', { font: 'small', maxCols: 26 }).truncated, false);
  const cases = [
    [25, 'TOKE…', 23],
    [23, 'TOKE…', 23],
    [22, 'TOK…', 19],
    [18, 'TO…', 14],
    [9, 'T…', 9],
    [8, '…', 5],
    [5, '…', 5],
    [4, '', 0],
  ];
  for (const [maxCols, shown, cols] of cases) {
    const result = layout('TOKENS', { font: 'small', maxCols });
    assert.deepEqual([result.text, result.cols, result.truncated], [shown, cols, true], `maxCols ${maxCols}`);
  }
  // Narrow glyphs let more characters through than wide ones in the same space.
  assert.equal(layout('IIIIIIIIII', { font: 'small', maxCols: 20 }).text, 'III…');
  assert.equal(layout('..........', { font: 'small', maxCols: 15 }).text, '.....…');
  assert.equal(layout('MMMMMMMMMM', { font: 'small', maxCols: 20 }).text, 'MM…');
  assert.equal(layout('~/A/B/WORK', { font: 'small', maxCols: 26, fit: 'clip-start' }).text, '…WORK');
  // Lit dots of the second glyph start right after the first glyph's own width and one gap.
  const dots = dotSet(layout('.M', { font: 'small' }));
  assert.ok(dots.has('0,4') && dots.has('2,0') && dots.has('6,0') && !dots.has('1,0'));
});

test('a missing, empty or non-finite maxCols means no limit', () => {
  for (const maxCols of [null, undefined, '', NaN, Infinity, -Infinity, 'wide', {}]) {
    for (const fit of ['clip', 'clip-start']) {
      const result = layout('ABCDEFGH', { maxCols, fit });
      assert.deepEqual([result.text, result.cols, result.truncated], ['ABCDEFGH', 47, false], String(maxCols));
    }
  }
  assert.equal(layout('ABCDEFGH', { maxCols: '11' }).text, 'A…');
  assert.equal(layout('ABCDEFGH', { maxCols: 0 }).text, '');
});

test('bad options fall back instead of throwing', () => {
  assert.equal(layout('A', { font: 'nope' }).rows, 7);
  assert.equal(layout('A', { scale: 0 }).cols, 5);
  assert.equal(layout('A', { scale: 'x' }).cols, 5);
  assert.equal(layout('AB', { scale: 2.9 }).cols, 22);
  assert.equal(layout(null).cols, 0);
  assert.equal(layout(42).text, '42');
});

test('meterCells never shows empty or full unless it is', () => {
  assert.equal(meterCells(0, 10), 0);
  assert.equal(meterCells(-5, 10), 0);
  assert.equal(meterCells(100, 10), 10);
  assert.equal(meterCells(250, 10), 10);
  assert.equal(meterCells(0.2, 10), 1);
  assert.equal(meterCells(1, 10), 1);
  assert.equal(meterCells(50, 10), 5);
  assert.equal(meterCells(51, 20), 10);
  assert.equal(meterCells(99, 10), 9);
  assert.equal(meterCells(99.9, 10), 9);
  assert.equal(meterCells('37', 10), 4);
});

test('meterCells handles odd inputs', () => {
  for (const value of [NaN, Infinity, -Infinity, undefined, null, 'abc']) assert.equal(meterCells(value, 10), 0);
  assert.equal(meterCells(50, 0), 0);
  assert.equal(meterCells(50, -4), 0);
  assert.equal(meterCells(50, NaN), 0);
  assert.equal(meterCells(50, 1), 1);
  assert.equal(meterCells(100, 1), 1);
  assert.equal(meterCells(50, 2), 1);
  assert.equal(meterCells(50, 7.9), 4);
});
