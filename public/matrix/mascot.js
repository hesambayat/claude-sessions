// Glyph data for the mascot font, in the same form as glyphs.js.

// The mascot that leads each card's state line: a small block creature with two eyes, four
// legs and stubby arms. Two frames per state, shown in turn (public/view/states.js STATES):
// - idle: asleep, crouched with its eyes shut, a z drifting up;
// - running: at work, arms bobbing and legs stepping;
// - needs you: waving one arm.
// Each frame is a private-use character, so the mascot is drawn like any other text.
export const GLYPHS_MASCOT = {
  // idle
  '\uE000': '............ .........### .#######..#. .#..#..#.### .#######.... #########... .#.#.#.#....',
  '\uE001': '.........### ..........#. .#######.### .#..#..#.... .#######.... #########... .#.#.#.#....',
  // running
  '\uE010': '.#######..#. .#.###.#.### .#.###.#..#. #########... .#######.... .#.#.#.#.... .#...#......',
  '\uE011': '.#######.#.# .#.###.#..#. .#.###.#.#.# .#######.... #########... .#.#.#.#.... ...#...#....',
  // needs you
  '\uE020': '.#######.. .#.###.#.# .#.###.##. ########.. .#######.. .#.#.#.#.. .#.#.#.#..',
  '\uE021': '.#######.. .#.###.#.. .#.###.#.. ########## .#######.. .#.#.#.#.. .#.#.#.#..',
};
