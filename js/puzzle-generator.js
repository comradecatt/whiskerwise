/* Whiskerwise — procedural puzzle generator.
 *
 * Pipeline for one candidate puzzle:
 *   1. Pick a hidden solution: one cat per row/column, no two cats touching.
 *   2. Grow irregular colored regions outward from each solution cat.
 *   3. Repair the layout until the solution is provably unique.
 *   4. Grade it with the human-style logical solver; keep it only if it matches the difficulty.
 *
 * Everything is driven by a seeded RNG, so the same seed always produces the same puzzle
 * (that is how the Daily Puzzle is identical for every player).
 */
(function (root) {
  'use strict';

  const rngLib = root.WW && root.WW.rng ? root.WW.rng : require('./rng.js');
  const solver = root.WW && root.WW.solver ? root.WW.solver : require('./solver.js');
  const L = solver.LEVEL;

  /**
   * Difficulty profiles.
   *  sizes      – board sizes to choose from
   *  shape      – region growth style: positive = compact blobs, negative = snaking tendrils
   *  skew       – how unevenly regions grow (0 = even sizes, higher = some regions sprawl)
   *  maxLevel   – hardest technique the logical solver may use
   *  accept     – predicate on the solver's rating
   */
  const PROFILES = {
    easy: {
      label: 'Easy', sizes: [5, 6, 6], shape: 1.6, skew: 0.3, maxLevel: L.BLOCKER,
      accept: (r, n) => r.score <= n * 4,
    },
    medium: {
      label: 'Medium', sizes: [7], shape: 0.6, skew: 0.8, maxLevel: L.PAIR,
      accept: (r) => r.openingSingles <= 1 && r.score >= 24 && r.score <= 50,
    },
    hard: {
      label: 'Hard', sizes: [8], shape: -0.2, skew: 1.2, maxLevel: L.SUBSET,
      accept: (r) => r.openingSingles <= 1 && (r.maxLevel >= L.PAIR ? r.score >= 36 : r.score >= 48),
    },
    expert: {
      label: 'Expert', sizes: [9], shape: -0.8, skew: 1.6, maxLevel: L.CONTRADICTION,
      accept: (r) => r.openingSingles <= 1 && r.maxLevel >= L.SUBSET && r.score >= 60,
      attempts: 1500,
    },
  };

  /** A random permutation where neighbouring rows' cats are at least two columns apart. */
  function generateSolution(n, rng) {
    const cols = new Array(n);
    const used = new Array(n).fill(false);
    function rec(r) {
      if (r === n) return true;
      const order = rng.shuffle([...Array(n).keys()]);
      for (const c of order) {
        if (used[c]) continue;
        if (r > 0 && Math.abs(cols[r - 1] - c) <= 1) continue;
        used[c] = true; cols[r] = c;
        if (rec(r + 1)) return true;
        used[c] = false;
      }
      return false;
    }
    return rec(0) ? cols : null;
  }

  function neighbours4(n, i) {
    const r = Math.floor(i / n), c = i % n, out = [];
    if (r > 0) out.push(i - n);
    if (r < n - 1) out.push(i + n);
    if (c > 0) out.push(i - 1);
    if (c < n - 1) out.push(i + 1);
    return out;
  }

  /** Grow n regions from the solution cells until the whole board is colored. */
  function growRegions(n, solution, rng, profile) {
    const N = n * n;
    const regions = new Int8Array(N).fill(-1);
    const size = new Array(n).fill(1);
    // Each region gets a growth appetite; skew makes some regions much hungrier than others.
    const appetite = [];
    for (let g = 0; g < n; g++) {
      regions[g * n + solution[g]] = g;
      appetite.push(Math.pow(0.15 + rng(), profile.skew));
    }
    let remaining = N - n;
    while (remaining > 0) {
      // Collect regions that can still grow.
      const growable = [];
      let total = 0;
      for (let g = 0; g < n; g++) {
        let hasFrontier = false;
        for (let i = 0; i < N && !hasFrontier; i++) {
          if (regions[i] !== g) continue;
          for (const j of neighbours4(n, i)) if (regions[j] === -1) { hasFrontier = true; break; }
        }
        if (hasFrontier) {
          // Larger regions slow down a little so layouts don't collapse into one giant blob.
          const w = appetite[g] / Math.sqrt(size[g]);
          growable.push([g, w]);
          total += w;
        }
      }
      let pickW = rng() * total, g = growable[0][0];
      for (const [gg, w] of growable) { pickW -= w; if (pickW <= 0) { g = gg; break; } }

      // Score the frontier cells of region g by shape preference.
      let best = -1, bestScore = -Infinity;
      for (let i = 0; i < N; i++) {
        if (regions[i] !== -1) continue;
        const nb = neighbours4(n, i);
        let touching = 0;
        for (const j of nb) if (regions[j] === g) touching++;
        if (!touching) continue;
        const score = profile.shape * touching + rng() * 1.5;
        if (score > bestScore) { bestScore = score; best = i; }
      }
      regions[best] = g;
      size[g]++;
      remaining--;
    }
    return regions;
  }

  function regionConnectedWithout(n, regions, g, removed) {
    const N = n * n;
    let start = -1, count = 0;
    for (let i = 0; i < N; i++) {
      if (regions[i] === g && i !== removed) { count++; if (start < 0) start = i; }
    }
    if (count === 0) return false;
    const seen = new Uint8Array(N);
    const stack = [start];
    seen[start] = 1;
    let reached = 1;
    while (stack.length) {
      const i = stack.pop();
      for (const j of neighbours4(n, i)) {
        if (!seen[j] && j !== removed && regions[j] === g) { seen[j] = 1; reached++; stack.push(j); }
      }
    }
    return reached === count;
  }

  /**
   * Reshape regions until `solution` is the only solution.
   * Each alternative solution is killed by moving one of its cells into a neighbouring region:
   * that region then holds two of the alternative's cats, while the true solution is untouched.
   */
  function makeUnique(n, regions, solution, rng, maxIters) {
    const isSeed = new Uint8Array(n * n);
    for (let r = 0; r < n; r++) isSeed[r * n + solution[r]] = 1;
    for (let iter = 0; iter < maxIters; iter++) {
      const sols = solver.findSolutions(n, regions, 2);
      const alt = sols.find((s) => s.some((c, r) => c !== solution[r]));
      if (!alt) return true;
      const cells = rng.shuffle(alt.map((c, r) => r * n + c).filter((i) => !isSeed[i]));
      let moved = false;
      for (const i of cells) {
        const from = regions[i];
        const targets = rng.shuffle(neighbours4(n, i).map((j) => regions[j]).filter((g) => g !== from));
        if (!targets.length || !regionConnectedWithout(n, regions, from, i)) continue;
        regions[i] = targets[0];
        moved = true;
        break;
      }
      if (!moved) return false;
    }
    return solver.findSolutions(n, regions, 2).length === 1;
  }

  /** Renumber regions in reading order of their first cell, so layouts compare and look tidy. */
  function canonicalize(n, regions, solution) {
    const map = new Map();
    const out = new Array(n * n);
    for (let i = 0; i < n * n; i++) {
      if (!map.has(regions[i])) map.set(regions[i], map.size);
      out[i] = map.get(regions[i]);
    }
    return { regions: out, solution: solution.slice() };
  }

  function layoutKey(n, regions) {
    return n + ':' + rngLib.hashString(regions.join('')).toString(36);
  }

  /**
   * Generate a puzzle.
   * @param {object} opts { difficulty: 'easy'|'medium'|'hard'|'expert', seed: number|string, avoid?: Set<string> }
   * @returns {{n, regions, solution, difficulty, seed, key, rating}}
   */
  function generatePuzzle(opts) {
    const difficulty = PROFILES[opts.difficulty] ? opts.difficulty : 'medium';
    const profile = PROFILES[difficulty];
    const seed = opts.seed !== undefined ? opts.seed : rngLib.randomSeed();
    const rng = rngLib.createRng(seed);
    const avoid = opts.avoid || null;
    const maxAttempts = opts.maxAttempts || profile.attempts || 600;
    let fallback = null, fallbackDist = Infinity;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const n = rng.pick(profile.sizes);
      const solution = generateSolution(n, rng);
      if (!solution) continue;
      const regions = growRegions(n, solution, rng, profile);
      if (!makeUnique(n, regions, solution, rng, n * 6)) continue;

      const canon = canonicalize(n, Array.from(regions), solution);
      const key = layoutKey(n, canon.regions);
      if (avoid && avoid.has(key)) continue;

      const ctx = solver.createContext(n, canon.regions);
      const rating = solver.rate(ctx, profile.maxLevel);
      if (!rating.solved) continue; // needs guessing beyond this difficulty's toolbox

      const puzzle = { n, regions: canon.regions, solution: canon.solution, difficulty, seed, key, rating, attempts: attempt + 1 };
      if (profile.accept(rating, n)) return puzzle;

      // Remember the closest logically-solvable puzzle in case the budget runs out.
      const dist = Math.abs(rating.score - targetScore(difficulty, n)) - rating.maxLevel * 10;
      if (dist < fallbackDist) { fallbackDist = dist; fallback = puzzle; }
    }
    if (fallback) return fallback;
    throw new Error('Could not generate a puzzle');
  }

  function targetScore(difficulty, n) {
    return { easy: n * 3, medium: 34, hard: 50, expert: 80 }[difficulty];
  }

  /** Full validation used before a puzzle is shown (and by the test script). */
  function validatePuzzle(p) {
    const { n, regions, solution } = p;
    if (!n || regions.length !== n * n || solution.length !== n) return 'bad shape';
    const seenCol = new Set(), seenReg = new Set();
    for (let r = 0; r < n; r++) {
      const c = solution[r];
      if (seenCol.has(c)) return 'column repeats';
      seenCol.add(c);
      const g = regions[r * n + c];
      if (seenReg.has(g)) return 'region repeats';
      seenReg.add(g);
      if (r > 0 && Math.abs(solution[r - 1] - c) <= 1) return 'cats touch';
    }
    if (seenReg.size !== n) return 'region count';
    for (let g = 0; g < n; g++) if (!regionConnectedWithout(n, regions, g, -1)) return 'region split';
    const sols = solver.findSolutions(n, regions, 2);
    if (sols.length !== 1) return 'not unique';
    if (sols[0].some((c, r) => c !== solution[r])) return 'solution mismatch';
    return null;
  }

  const api = { PROFILES, generatePuzzle, validatePuzzle, generateSolution, growRegions, makeUnique };
  root.WW = root.WW || {};
  root.WW.generator = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
