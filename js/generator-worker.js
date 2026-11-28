/* Whiskerwise — runs the puzzle generator off the main thread so the UI stays smooth. */
/* global importScripts */
importScripts('rng.js', 'solver.js', 'puzzle-generator.js');

self.onmessage = function (e) {
  const { id, opts } = e.data;
  try {
    if (opts.avoid) opts.avoid = new Set(opts.avoid);
    const puzzle = self.WW.generator.generatePuzzle(opts);
    const problem = self.WW.generator.validatePuzzle(puzzle);
    if (problem) throw new Error('Generated puzzle failed validation: ' + problem);
    self.postMessage({ id, puzzle });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};
