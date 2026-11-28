/* Whiskerwise — interactive tutorial on a small hand-picked 5×5 puzzle.
 * Each step either waits for "Next", or waits for the player to do something on the board. */
(function (root) {
  'use strict';

  const WW = root.WW;
  const { Game, MARK, CAT } = WW.logic;

  // A generated 5×5 puzzle (unique solution) chosen because its logic reads like a story:
  // region 0 fills column 1, which clears two cells and leaves region 4 with one spot.
  const PUZZLE = {
    n: 5,
    regions: [0, 1, 1, 1, 2, 0, 1, 1, 3, 2, 0, 3, 3, 3, 2, 4, 4, 2, 2, 2, 4, 2, 2, 2, 2],
    solution: [2, 0, 3, 1, 4],
    difficulty: 'easy',
    seed: 'tutorial',
    key: 'tutorial',
  };
  const COLUMN_REGION = [0, 5, 10];
  const MARK_TARGETS = [15, 20];
  const FIRST_CAT = 16;
  const LONE_REGION = [15, 16, 20];

  root.WW.createTutorial = function (deps) {
    const $ = (id) => document.getElementById(id);
    let game = null, step = 0, hint = null, advanceTimer = null, active = false;

    const name = (g) => game.regionName(g);

    const STEPS = [
      {
        title: 'Welcome to Whiskerwise!',
        text: () => 'Every cat needs its own cozy spot. Each row, each column and each colored region gets exactly one cat.',
        next: 'Show me how',
      },
      {
        title: 'Colors are regions',
        text: () => 'Look at the ' + name(0) + ' region: it runs straight down column 1. Its cat has to sit somewhere in column 1.',
        spotlight: COLUMN_REGION,
        next: 'Next',
      },
      {
        title: 'Tap to mark ✕',
        text: () => 'So no other cat can use column 1. Tap each glowing cell once to mark it ✕ — a note that says “no cat here”.',
        hint: { focus: COLUMN_REGION, target: MARK_TARGETS },
        allowed: MARK_TARGETS,
        done: () => MARK_TARGETS.every((i) => game.cells[i] === MARK),
      },
      {
        title: 'Double-tap for a cat',
        text: () => 'Now the ' + name(4) + ' region has only one open cell left. Double-tap it to place a cat!',
        hint: { focus: LONE_REGION, target: [FIRST_CAT] },
        allowed: [FIRST_CAT],
        done: () => game.cells[FIRST_CAT] === CAT,
      },
      {
        title: 'Cats need personal space',
        text: () => 'This cat claims its row, column and region. And cats can’t touch — not even diagonally. All the dotted cells are now off limits.',
        showBlocked: true,
        next: 'Next',
      },
      {
        title: 'Your turn!',
        text: () => 'Finish the puzzle. Tap a cat or ✕ to clear it, and use Hint if you get stuck.',
        free: true,
        done: () => game.won,
      },
      {
        title: 'You’re a natural!',
        text: () => 'One cat in every row, column and color, and no cats touching. You’re ready for real puzzles.',
        next: 'Play an Easy puzzle',
        final: true,
      },
    ];

    const board = new WW.Board($('tut-board'), {
      onTap(i) {
        if (!canPlay()) return;
        const r = game.tap(i);
        deps.audio.play(r.to === MARK ? 'mark' : 'clear');
        after(r);
      },
      onDoubleTap(i) {
        if (!canPlay()) return;
        if (step === 2) return; // marking step: a second tap just keeps the ✕
        after(game.doubleTap(i));
      },
      onToggleCat(i) {
        if (!canPlay() || step === 2) return;
        const r = game.toggleCat(i);
        if (r.to !== CAT) deps.audio.play('clear');
        after(r);
      },
      onClear(i) { if (!canPlay()) return; const r = game.clear(i); if (r.changed) deps.audio.play('clear'); after(r); },
      onPaint(i, to, first) {
        if (!canPlay()) return;
        if (first) this._new = true;
        const r = game.paint(i, to, this._new);
        if (r.changed) { this._new = false; deps.audio.play(to === MARK ? 'mark' : 'clear'); after(r); }
      },
      onHover() { render(); },
      onSelect() { render(); },
      onBlocked() {
        if (!STEPS[step].allowed) return;
        const bubble = $('tut-text').parentElement;
        bubble.classList.remove('nudge');
        void bubble.offsetWidth;
        bubble.classList.add('nudge');
      },
    });
    const fit = WW.fitBoard($('tut-board-wrap'), $('tut-board'));

    function canPlay() { return active && game && !game.won; }

    function after(res) {
      if (!res || !res.changed) { render(); return; }
      hint = null;
      if (res.clash) { deps.audio.play('conflict'); deps.haptic([30, 40, 30]); }
      else if (res.placed && res.placed.length) { deps.audio.play('cat'); deps.haptic(12); }
      render();
      const s = STEPS[step];
      if (s.done && s.done()) {
        clearTimeout(advanceTimer);
        if (game.won) deps.audio.play('win');
        advanceTimer = setTimeout(() => go(step + 1), game.won ? 900 : 550);
      }
    }

    function go(k) {
      step = Math.max(0, Math.min(STEPS.length - 1, k));
      const s = STEPS[step];
      hint = null;
      $('tut-title').textContent = s.title;
      $('tut-text').textContent = s.text();
      $('tut-dots').innerHTML = STEPS.map((_, j) => '<i class="' + (j < step ? 'past' : j === step ? 'now' : '') + '"></i>').join('');
      const nextBtn = $('tut-next');
      nextBtn.hidden = !s.next;
      nextBtn.textContent = s.next || '';
      $('tut-skip').textContent = s.final ? 'Done' : 'Skip';
      $('tut-tools').hidden = !s.free;
      $('tut-status').hidden = !s.free;
      board.locked = !(s.allowed || s.free);
      board.allowed = s.allowed ? new Set(s.allowed) : null;
      render();
    }

    function render() {
      if (!game) return;
      const s = STEPS[step];
      const conflicts = game.conflicts();
      board.update({
        conflicts,
        blocked: s.showBlocked ? game.blockedCells() : (s.free && deps.getSettings().autoBlock ? game.blockedCells() : null),
        hint: s.free ? hint : (s.hint || null),
        highlight: s.free && deps.getSettings().highlight,
        won: game.won,
        spotlight: s.spotlight ? new Set(s.spotlight) : null,
      });
      if (s.free) deps.renderStatus($('tut-status'), game, conflicts, hint, applyHint);
      $('tut-undo').disabled = !s.free || !game.undoStack.length || game.won;
      $('tut-hint').disabled = !s.free || game.won;
    }

    function showHint() {
      if (!canPlay() || !STEPS[step].free) return;
      if (hint) { applyHint(); return; }
      hint = game.hint();
      if (hint) deps.audio.play('hint');
      render();
    }

    function applyHint() {
      if (!hint) return;
      const h = hint;
      hint = null;
      after(game.applyHint(h) || { changed: false });
    }

    $('tut-next').addEventListener('click', () => {
      if (STEPS[step].final) { finish('play'); return; }
      go(step + 1);
    });
    $('tut-skip').addEventListener('click', () => finish('back'));
    $('tut-close').addEventListener('click', () => finish('back'));
    $('tut-hint').addEventListener('click', showHint);
    $('tut-undo').addEventListener('click', () => {
      if (!canPlay()) return;
      if (game.undo()) { hint = null; deps.audio.play('undo'); render(); }
    });

    function finish(action) {
      active = false;
      clearTimeout(advanceTimer);
      deps.onExit(action);
    }

    return {
      start() {
        active = true;
        game = new Game(Object.assign({}, PUZZLE), { mode: 'tutorial' });
        board.setGame(game);
        $('coach-cat').innerHTML = WW.art.mascot({ face: 'open', fur: '#C9C1D6' });
        go(0);
        requestAnimationFrame(fit);
      },
      stop() {
        active = false;
        clearTimeout(advanceTimer);
      },
    };
  };
})(window);
