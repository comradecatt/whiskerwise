/* Whiskerwise — puzzle engine tests (run with: node tests/generator.test.js)
 *
 * Checks, for every difficulty:
 *  - every generated puzzle passes full validation (one cat per row/column/region,
 *    no touching cats, connected regions, exactly one solution)
 *  - every puzzle can be solved by the hint system alone, starting from an empty board
 *  - the same seed always gives the same puzzle (daily puzzles depend on this)
 *  - board sizes match the difficulty
 */
'use strict';

const path = require('path');
const js = (f) => require(path.join(__dirname, '..', 'js', f));
const gen = js('puzzle-generator.js');
const { Game } = js('game-logic.js');

const PER_DIFFICULTY = +(process.env.COUNT || 25);
const SIZES = { easy: [5, 6], medium: [7], hard: [8], expert: [9] };
let failures = 0;

function fail(msg) {
  failures++;
  console.error('  ✗ ' + msg);
}

for (const difficulty of Object.keys(SIZES)) {
  const t0 = Date.now();
  const levels = {};
  for (let k = 0; k < PER_DIFFICULTY; k++) {
    const seed = 'test-' + difficulty + '-' + k;
    const p = gen.generatePuzzle({ difficulty, seed });
    const problem = gen.validatePuzzle(p);
    if (problem) fail(difficulty + ' ' + seed + ': ' + problem);
    if (!SIZES[difficulty].includes(p.n)) fail(difficulty + ' ' + seed + ': unexpected size ' + p.n);
    levels[p.rating.maxLevel] = (levels[p.rating.maxLevel] || 0) + 1;

    const again = gen.generatePuzzle({ difficulty, seed });
    if (again.key !== p.key) fail(difficulty + ' ' + seed + ': not deterministic');

    const g = new Game(p, { mode: 'classic' });
    let steps = 0;
    while (!g.won && steps < 400) {
      const h = g.hint();
      if (!h || !h.text) { fail(difficulty + ' ' + seed + ': hint system got stuck'); break; }
      g.applyHint(h);
      steps++;
    }
    if (!g.won) fail(difficulty + ' ' + seed + ': not solved by hints');
    if (g.mistakes !== 0) fail(difficulty + ' ' + seed + ': hints caused mistakes');
  }
  console.log('✓ ' + difficulty.padEnd(7) + PER_DIFFICULTY + ' puzzles valid, unique and hint-solvable in ' +
    (Date.now() - t0) + ' ms · hardest technique needed: ' + JSON.stringify(levels));
}

// Gameplay rules
{
  const p = gen.generatePuzzle({ difficulty: 'easy', seed: 'rules' });
  const g = new Game(p);
  const a = p.solution[0]; // row 0's solution column
  g.tap(a);
  if (g.cells[a] !== 1) fail('single tap should mark ✕');
  g.doubleTap(a);
  if (g.cells[a] !== 2) fail('double tap should place a cat');
  g.undo();
  if (g.cells[a] !== 0) fail('undo after a double tap should restore the empty cell');
  g.redo();
  g.tap(a);
  if (g.cells[a] !== 0) fail('tapping a cat should clear it');
  g.toggleCat(a);
  const neighbour = a + 1 < p.n ? a + 1 : a - 1;
  const res = g.toggleCat(neighbour);
  if (!res.clash || g.mistakes !== 1) fail('touching cats should count a mistake');
  if (!g.conflicts().issues.some((x) => x.type === 'touch')) fail('touching cats should be reported');
  const restored = Game.fromJSON(JSON.parse(JSON.stringify(g.toJSON())));
  if (!restored || restored.cells.join() !== g.cells.join() || restored.mistakes !== 1) fail('save / load round trip');
  console.log('✓ rules   tap, double-tap, clear, undo/redo, conflicts, mistakes and saving behave correctly');
}

if (failures) {
  console.error('\n' + failures + ' failure(s)');
  process.exit(1);
}
console.log('\nAll tests passed.');
