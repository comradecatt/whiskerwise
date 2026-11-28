# Whiskerwise

**A cozy logic puzzle about giving every cat its own spot.**

▶ **Play it:** https://comradecatt.github.io/whiskerwise/

Whiskerwise is a free, browser-based logic puzzle game. The board is a square grid split into
colorful, irregular regions, and your job is to seat the cats:

1. Exactly **one cat in every row**.
2. Exactly **one cat in every column**.
3. Exactly **one cat in every colored region**.
4. **Cats can't touch**: not side by side, and not even diagonally.

Every puzzle has exactly one solution, and you can always reach it by logic alone, with no guessing.

## Controls

| Action | Touch | Mouse | Keyboard |
| --- | --- | --- | --- |
| Mark a cell ✕ (a "no cat here" note) | Tap | Click | Space or X |
| Place a cat | Double-tap | Double-click or right-click | Enter or C |
| Clear a cat or ✕ | Tap it | Click it | Backspace |
| Mark lots of cells | Drag across them | Drag across them | |
| Move around | | | Arrow keys |
| Undo / redo | Buttons | Buttons | Ctrl+Z / Ctrl+Y |
| Hint / pause | Buttons | Buttons | H / P or Esc |

## Features

- **Procedurally generated puzzles** in four difficulties: Easy (5×5–6×6), Medium (7×7), Hard (8×8) and Expert (9×9).
- **Daily Puzzle**: the same puzzle for everyone each day. Solve it once per day to build a streak.
- **Clear rule feedback**: cats that break a rule look alarmed and shake, the broken row, column or region is
  striped, and a message says exactly which rule was broken. Each clash counts as a mistake.
- **Hints that explain themselves**: the hint system works out the next logical step from your board
  (for example, "every open cell of the Mint region lies in row 4…"), highlights it, and can apply it for you.
  It also spots wrong cats and misplaced ✕ marks.
- **Undo / redo**, **restart**, **pause**, a **timer**, a **mistake counter** and a **cats-placed** progress bar.
- **Interactive tutorial** that teaches the rules on a small puzzle.
- **Statistics**: puzzles solved, best and average times, wins by difficulty, mistakes, hints and daily streaks.
- **Settings**: sound effects, background music, vibration, light / dark / auto theme, animation level
  (lively, calm or off), default difficulty, row/column/region highlighting and an optional "show blocked cells" aid.
- **Autosave**: unfinished puzzles, settings and stats are kept in `localStorage`, with no account or server.
- **Works everywhere**: phones (portrait and landscape), tablets and desktops; touch, mouse and keyboard.
- **No dependencies**: plain HTML, CSS and JavaScript. Sounds and music are synthesized with the Web Audio API,
  and all artwork is inline SVG.

## How puzzles are generated

The generator (`js/puzzle-generator.js`) builds every puzzle in four steps:

1. **Pick a hidden solution**: a random arrangement with one cat per row and column where no two cats touch.
2. **Grow regions** outward from each solution cat. The difficulty sets the shape: compact blobs on Easy,
   long snaking regions of uneven size on Expert.
3. **Make the solution unique.** A fast bitmask search counts solutions. While a second solution exists, one of its
   cells is moved into a neighbouring region, which breaks that solution without touching the real one.
4. **Grade it like a human would.** A logical solver (`js/solver.js`) solves the puzzle step by step using named
   techniques: single open cell, region confined to a line, "blocker" cells, pairs and larger groups of regions
   sharing lines, and short what-if contradictions. A puzzle is kept only if it can be solved with the techniques
   allowed for its difficulty and its overall difficulty score is in range. Expert puzzles, for example, have no
   obvious starting moves and need advanced deductions.

Everything is seeded, so the Daily Puzzle is identical on every device. Recently played layouts are remembered so
they don't repeat. Generation runs in a Web Worker, so the interface stays smooth.

## Run it locally

No build step is needed. Either:

- open `index.html` directly in a browser, or
- serve the folder (recommended, so generation runs in a background worker):

  ```bash
  python3 -m http.server 8000
  # then visit http://localhost:8000
  ```

## Tests

```bash
node tests/generator.test.js
```

The tests generate 25 puzzles per difficulty and check that each one is valid and uniquely solvable, can be solved
from scratch by the hint system alone, comes out the same from the same seed, and has the right board size. They also
check the core gameplay rules: tap, double-tap, clear, undo/redo, conflicts, mistakes and save/load.

## Project structure

```
index.html                   markup for every screen and dialog, plus the icon sprite
css/style.css                design tokens, light/dark themes, layout, board and animations
js/rng.js                    seeded random numbers
js/solver.js                 uniqueness search + human-style logical solver (difficulty grading and hints)
js/puzzle-generator.js       procedural puzzle generator and validator
js/generator-worker.js       runs the generator off the main thread
js/game-logic.js             game state, rules, undo/redo, conflicts, hints, saving
js/board.js                  board rendering and touch / mouse / keyboard input
js/art.js                    cat artwork (inline SVG)
js/audio.js                  synthesized sound effects and music
js/storage.js                localStorage persistence: settings, stats, saves, daily streaks
js/tutorial.js               the interactive tutorial
js/app.js                    screens, menu, game loop, stats, settings, victory
assets/                      app icons
manifest.webmanifest         lets you add the game to a home screen
tests/generator.test.js      puzzle engine tests
.github/workflows/pages.yml  runs the tests and publishes to GitHub Pages
```

## Deployment

Every push to `main` runs the tests and publishes the site to the `gh-pages` branch, which GitHub Pages serves at
https://comradecatt.github.io/whiskerwise/.
