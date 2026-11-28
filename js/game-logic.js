/* Whiskerwise — gameplay rules and state (no DOM code here).
 *
 * Cell values: EMPTY, MARK (the player's ✕ note) and CAT.
 * Every change goes through `act()`, which records an undoable history entry.
 */
(function (root) {
  'use strict';

  const solver = root.WW && root.WW.solver ? root.WW.solver : require('./solver.js');
  const rngLib = root.WW && root.WW.rng ? root.WW.rng : require('./rng.js');

  const EMPTY = 0, MARK = 1, CAT = 2;

  // Region palette: names are used in hints, `hue` drives colour separation between neighbours.
  const PALETTE = [
    { name: 'Rose', hue: 345 }, { name: 'Peach', hue: 22 }, { name: 'Lemon', hue: 50 },
    { name: 'Lime', hue: 85 }, { name: 'Mint', hue: 145 }, { name: 'Aqua', hue: 178 },
    { name: 'Sky', hue: 205 }, { name: 'Periwinkle', hue: 232 }, { name: 'Lavender', hue: 265 },
    { name: 'Orchid', hue: 300 },
  ];

  function hueDist(a, b) {
    const d = Math.abs(a - b) % 360;
    return Math.min(d, 360 - d);
  }

  /** Give each region a palette colour so that touching regions look as different as possible. */
  function assignColors(n, regions, seed) {
    const rng = rngLib.createRng('colors:' + seed);
    const adj = Array.from({ length: n }, () => new Set());
    for (let i = 0; i < n * n; i++) {
      const r = Math.floor(i / n), c = i % n;
      if (c < n - 1 && regions[i] !== regions[i + 1]) { adj[regions[i]].add(regions[i + 1]); adj[regions[i + 1]].add(regions[i]); }
      if (r < n - 1 && regions[i] !== regions[i + n]) { adj[regions[i]].add(regions[i + n]); adj[regions[i + n]].add(regions[i]); }
    }
    let best = null, bestScore = -1;
    for (let attempt = 0; attempt < 40; attempt++) {
      const free = rng.shuffle([...Array(PALETTE.length).keys()]);
      const colors = new Array(n).fill(-1);
      const order = rng.shuffle([...Array(n).keys()]).sort((a, b) => adj[b].size - adj[a].size);
      for (const g of order) {
        let pick = -1, pickScore = -1;
        for (const p of free) {
          let worst = 180;
          for (const h of adj[g]) if (colors[h] >= 0) worst = Math.min(worst, hueDist(PALETTE[p].hue, PALETTE[colors[h]].hue));
          if (worst > pickScore) { pickScore = worst; pick = p; }
        }
        colors[g] = pick;
        free.splice(free.indexOf(pick), 1);
      }
      let score = 180;
      for (let g = 0; g < n; g++) for (const h of adj[g]) score = Math.min(score, hueDist(PALETTE[colors[g]].hue, PALETTE[colors[h]].hue));
      if (score > bestScore) { bestScore = score; best = colors; }
      if (score >= 55) break;
    }
    return best;
  }

  class Game {
    /**
     * @param puzzle {n, regions, solution, difficulty, seed, key, colors?}
     * @param meta   {mode: 'classic'|'daily'|'tutorial', daily?: 'YYYY-MM-DD'}
     */
    constructor(puzzle, meta) {
      this.puzzle = puzzle;
      this.n = puzzle.n;
      this.N = puzzle.n * puzzle.n;
      if (!puzzle.colors) puzzle.colors = assignColors(puzzle.n, puzzle.regions, puzzle.seed);
      this.meta = Object.assign({ mode: 'classic' }, meta || {});
      this.cells = new Array(this.N).fill(EMPTY);
      this.undoStack = [];
      this.redoStack = [];
      this.mistakes = 0;
      this.hints = 0;
      this.elapsed = 0;
      this.won = false;
      this.ctx = solver.createContext(this.n, puzzle.regions);
      this.solutionSet = new Set(puzzle.solution.map((c, r) => r * this.n + c));
    }

    // ---- serialisation --------------------------------------------------------

    toJSON() {
      const p = this.puzzle;
      return {
        v: 1,
        puzzle: { n: p.n, regions: p.regions, solution: p.solution, difficulty: p.difficulty, seed: p.seed, key: p.key, colors: p.colors },
        meta: this.meta,
        cells: this.cells,
        undo: this.undoStack.slice(-200),
        redo: this.redoStack.slice(-200),
        mistakes: this.mistakes,
        hints: this.hints,
        elapsed: Math.round(this.elapsed),
        won: this.won,
      };
    }

    static fromJSON(data) {
      if (!data || data.v !== 1 || !data.puzzle) return null;
      const g = new Game(data.puzzle, data.meta);
      if (!Array.isArray(data.cells) || data.cells.length !== g.N) return null;
      g.cells = data.cells.map((v) => (v === CAT || v === MARK ? v : EMPTY));
      g.undoStack = Array.isArray(data.undo) ? data.undo : [];
      g.redoStack = Array.isArray(data.redo) ? data.redo : [];
      g.mistakes = data.mistakes | 0;
      g.hints = data.hints | 0;
      g.elapsed = +data.elapsed || 0;
      g.won = !!data.won;
      return g;
    }

    // ---- helpers --------------------------------------------------------------

    rc(i) { return [Math.floor(i / this.n), i % this.n]; }
    region(i) { return this.puzzle.regions[i]; }
    regionName(g) { return PALETTE[this.puzzle.colors[g]].name; }
    catCells() { const out = []; for (let i = 0; i < this.N; i++) if (this.cells[i] === CAT) out.push(i); return out; }
    catCount() { let k = 0; for (let i = 0; i < this.N; i++) if (this.cells[i] === CAT) k++; return k; }

    touches(i, j) {
      const [r1, c1] = this.rc(i), [r2, c2] = this.rc(j);
      return Math.abs(r1 - r2) <= 1 && Math.abs(c1 - c2) <= 1;
    }

    /** Would a cat on i clash with a cat on j? */
    clashes(i, j) {
      return i !== j && this.ctx.attackSet[i * this.N + j] === 1;
    }

    // ---- actions --------------------------------------------------------------

    /**
     * Apply a list of {i, to} changes as one undoable step.
     * opts.merge: fold into the previous history entry (used by double-tap).
     * Returns { placed: [cells that became cats], clash: boolean }.
     */
    act(changes, opts) {
      opts = opts || {};
      const diff = [];
      const placed = [];
      let clash = false;
      for (const ch of changes) {
        const from = this.cells[ch.i];
        if (from === ch.to) continue;
        if (ch.to === CAT) {
          const cats = this.catCells();
          if (cats.some((j) => this.clashes(ch.i, j))) clash = true;
          placed.push(ch.i);
        }
        this.cells[ch.i] = ch.to;
        diff.push({ i: ch.i, from, to: ch.to });
      }
      if (!diff.length) return { placed, clash, changed: false };
      if (opts.merge && this.undoStack.length) {
        const last = this.undoStack[this.undoStack.length - 1];
        for (const d of diff) {
          const prev = last.find((x) => x.i === d.i);
          if (prev) prev.to = d.to; else last.push(d);
        }
        // drop no-op entries (e.g. X then cleared)
        const cleaned = last.filter((x) => x.from !== x.to);
        if (cleaned.length) this.undoStack[this.undoStack.length - 1] = cleaned; else this.undoStack.pop();
      } else {
        this.undoStack.push(diff);
      }
      this.redoStack = [];
      if (clash && !opts.noMistake) this.mistakes++;
      this.won = this.isSolved();
      return { placed, clash, changed: true };
    }

    /** Single tap: empty → ✕, ✕ → empty, cat → empty. */
    tap(i) {
      const v = this.cells[i];
      const to = v === EMPTY ? MARK : EMPTY;
      const res = this.act([{ i, to }]);
      return Object.assign(res, { from: v, to });
    }

    /** Second tap of a double-tap: the cell becomes a cat, merged with the first tap's history entry. */
    doubleTap(i) {
      // If the first tap had just cleared a cat, the double-tap simply puts it back: not a new mistake.
      const last = this.undoStack[this.undoStack.length - 1];
      const restoring = !!(last && last.some((d) => d.i === i && d.from === CAT));
      return Object.assign(this.act([{ i, to: CAT }], { merge: true, noMistake: restoring }), { to: CAT });
    }

    /** Drag painting: set one cell to ✕ or empty (cats are never painted over). */
    paint(i, to, first) {
      const v = this.cells[i];
      if (v === CAT || v === to) return { changed: false, placed: [], clash: false };
      return this.act([{ i, to }], { merge: !first });
    }

    /** Clear a single cell. */
    clear(i) {
      return this.act([{ i, to: EMPTY }]);
    }

    /** Keyboard / direct placement: toggles a cat. */
    toggleCat(i) {
      const to = this.cells[i] === CAT ? EMPTY : CAT;
      return Object.assign(this.act([{ i, to }]), { to });
    }

    /** Mark several cells (drag-marking) as one step. Only empty cells change. */
    markMany(cells, merge) {
      const changes = cells.filter((i) => this.cells[i] === EMPTY).map((i) => ({ i, to: MARK }));
      return this.act(changes, { merge });
    }

    undo() {
      const step = this.undoStack.pop();
      if (!step) return null;
      for (const d of step) this.cells[d.i] = d.from;
      this.redoStack.push(step);
      this.won = this.isSolved();
      return step;
    }

    redo() {
      const step = this.redoStack.pop();
      if (!step) return null;
      for (const d of step) this.cells[d.i] = d.to;
      this.undoStack.push(step);
      this.won = this.isSolved();
      return step;
    }

    restart() {
      this.cells = new Array(this.N).fill(EMPTY);
      this.undoStack = [];
      this.redoStack = [];
      this.won = false;
    }

    // ---- rules ----------------------------------------------------------------

    /**
     * Find every rule violation among the placed cats.
     * Returns { cats: Set<cell>, cells: Set<cell> (unit cells to tint), issues: [{type, text, cells}] }
     */
    conflicts() {
      const n = this.n;
      const cats = this.catCells();
      const bad = new Set(), tint = new Set(), issues = [];
      const groups = [
        { type: 'row', key: (i) => Math.floor(i / n), label: (k) => 'Row ' + (k + 1) + ' has two cats — each row gets exactly one.' },
        { type: 'col', key: (i) => i % n, label: (k) => 'Column ' + (k + 1) + ' has two cats — each column gets exactly one.' },
        { type: 'region', key: (i) => this.region(i), label: (k) => 'The ' + this.regionName(k) + ' region has two cats — only one per color.' },
      ];
      for (const g of groups) {
        const by = new Map();
        for (const i of cats) {
          const k = g.key(i);
          if (!by.has(k)) by.set(k, []);
          by.get(k).push(i);
        }
        for (const [k, list] of by) {
          if (list.length < 2) continue;
          list.forEach((i) => bad.add(i));
          for (let i = 0; i < this.N; i++) if (g.key(i) === k) tint.add(i);
          issues.push({ type: g.type, text: g.label(k), cells: list });
        }
      }
      for (let a = 0; a < cats.length; a++) {
        for (let b = a + 1; b < cats.length; b++) {
          if (this.touches(cats[a], cats[b])) {
            bad.add(cats[a]); bad.add(cats[b]);
            issues.push({ type: 'touch', text: 'Cats can’t touch — not even diagonally!', cells: [cats[a], cats[b]] });
          }
        }
      }
      // Touching is the most surprising rule, so surface it first.
      issues.sort((x, y) => (x.type === 'touch' ? -1 : 0) - (y.type === 'touch' ? -1 : 0));
      return { cats: bad, cells: tint, issues };
    }

    /** Cells a placed cat rules out (for the optional "auto-mark blocked cells" dots). */
    blockedCells() {
      const out = new Set();
      for (const i of this.catCells()) for (const j of this.ctx.attack[i]) if (this.cells[j] !== CAT) out.add(j);
      return out;
    }

    isSolved() {
      const cats = this.catCells();
      if (cats.length !== this.n) return false;
      for (let a = 0; a < cats.length; a++) for (let b = a + 1; b < cats.length; b++) if (this.clashes(cats[a], cats[b])) return false;
      return true;
    }

    // ---- hints ----------------------------------------------------------------

    unitName(u, capital) {
      const n = this.n;
      let s;
      if (u < n) s = 'row ' + (u + 1);
      else if (u < 2 * n) s = 'column ' + (u - n + 1);
      else s = 'the ' + this.regionName(u - 2 * n) + ' region';
      return capital ? s.charAt(0).toUpperCase() + s.slice(1) : s;
    }

    unitListName(units) {
      const n = this.n;
      const type = units[0] < n ? 0 : units[0] < 2 * n ? 1 : 2;
      if (type === 2) {
        const names = units.map((u) => this.regionName(u - 2 * n));
        return 'the ' + joinWords(names) + ' regions';
      }
      const nums = units.map((u) => (u % n) + 1);
      return (type === 0 ? 'rows ' : 'columns ') + joinWords(nums.map(String));
    }

    /**
     * Work out the most helpful next hint for the current board.
     * Returns { text, focus: cells to softly highlight, target: cells to pulse, action } or null when solved.
     */
    hint() {
      if (this.won) return null;
      const { issues } = this.conflicts();
      if (issues.length) {
        const wrong = issues[0].cells.filter((i) => !this.solutionSet.has(i));
        const target = wrong.length ? [wrong[wrong.length - 1]] : issues[0].cells;
        return {
          kind: 'conflict', text: 'First, fix the clash: ' + issues[0].text + ' This highlighted cat should go.',
          focus: issues[0].cells, target, action: { type: 'clear', cells: target },
        };
      }
      const wrongCat = this.catCells().find((i) => !this.solutionSet.has(i));
      if (wrongCat !== undefined) {
        return {
          kind: 'wrong-cat', text: 'This cat can’t stay where it is — it doesn’t fit the only solution. Tap it to clear it.',
          focus: [wrongCat], target: [wrongCat], action: { type: 'clear', cells: [wrongCat] },
        };
      }
      for (let i = 0; i < this.N; i++) {
        if (this.cells[i] === MARK && this.solutionSet.has(i)) {
          return {
            kind: 'wrong-mark', text: 'This ✕ is covering a spot where a cat belongs. Tap it to clear it.',
            focus: [i], target: [i], action: { type: 'clear', cells: [i] },
          };
        }
      }

      // Rebuild the logical position from the player's (correct) cats and marks.
      const st = solver.createState(this.ctx);
      for (let i = 0; i < this.N; i++) if (this.cells[i] === MARK) st.cand[i] = 0;
      for (const i of this.catCells()) solver.placeCat(this.ctx, st, i);
      const step = solver.findStep(this.ctx, st);
      if (!step || step.kind === 'dead') {
        const next = [...this.solutionSet].find((i) => this.cells[i] !== CAT);
        return { kind: 'reveal', text: 'Try a cat here.', focus: [next], target: [next], action: { type: 'cat', cell: next } };
      }
      return this.describeStep(step);
    }

    describeStep(step) {
      const n = this.n;
      const ruled = ' (cells not already ruled out by a cat or ✕)';
      switch (step.kind) {
        case 'single': {
          const what = step.unit >= 2 * n ? this.unitName(step.unit, true) + ' has' : this.unitName(step.unit, true) + ' has';
          return {
            kind: step.kind, focus: step.focus, target: [step.place], action: { type: 'cat', cell: step.place },
            text: what + ' only one open spot left' + ruled + '. Its cat must go there — double-tap it!',
          };
        }
        case 'region-in-line':
          return {
            kind: step.kind, focus: step.focus, target: step.elim, action: { type: 'mark', cells: step.elim },
            text: 'Every open cell of ' + this.unitName(step.unit) + ' lies in ' + this.unitName(step.line) + ', so that ' +
              (step.line < n ? 'row' : 'column') + '’s cat belongs to it. The other cells in ' + this.unitName(step.line) + ' can be marked ✕.',
          };
        case 'line-in-region':
          return {
            kind: step.kind, focus: step.focus, target: step.elim, action: { type: 'mark', cells: step.elim },
            text: 'All open cells in ' + this.unitName(step.unit) + ' belong to ' + this.unitName(step.region) + ', so its cat is ' +
              (step.unit < n ? 'that row' : 'that column') + '’s cat. The rest of ' + this.unitName(step.region) + ' can be marked ✕.',
          };
        case 'blocker':
          return {
            kind: step.kind, focus: step.focus, target: step.elim, action: { type: 'mark', cells: step.elim },
            text: 'A cat in the glowing cell would block every open cell of ' + this.unitName(step.unit) +
              ' (same row, column or region, or touching). So it can be marked ✕.',
          };
        case 'subset':
          return {
            kind: step.kind, focus: step.focus, target: step.elim, action: { type: 'mark', cells: step.elim },
            text: 'The open cells of ' + this.unitListName(step.units) + ' fit inside ' + this.unitListName(step.lines) + '. ' +
              'Those ' + step.k + ' cats use them all up, so the other glowing cells can be marked ✕.',
          };
        case 'contradiction':
          return {
            kind: step.kind, focus: step.focus, target: step.elim, action: { type: 'mark', cells: step.elim },
            text: 'Imagine a cat in the glowing cell: a few forced moves later ' + this.unitName(step.unit) +
              ' would have no room left. So it can be marked ✕.',
          };
        default:
          return null;
      }
    }

    /** Carry out a hint's suggested action. */
    applyHint(h) {
      if (!h || !h.action) return null;
      const a = h.action;
      if (a.type === 'cat') return this.act([{ i: a.cell, to: CAT }], { noMistake: true });
      if (a.type === 'mark') return this.act(a.cells.map((i) => ({ i, to: MARK })));
      if (a.type === 'clear') return this.act(a.cells.map((i) => ({ i, to: EMPTY })));
      return null;
    }
  }

  function joinWords(list) {
    if (list.length <= 1) return list.join('');
    return list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
  }

  const api = { Game, EMPTY, MARK, CAT, PALETTE, assignColors };
  root.WW = root.WW || {};
  root.WW.logic = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
