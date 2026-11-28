/* Whiskerwise — app controller: screens, menu, game loop, saving, stats and settings. */
(function () {
  'use strict';

  const WW = window.WW;
  const { storage, audio, art, logic, generator, rng, Board, fitBoard } = WW;
  const { Game, MARK, CAT } = logic;

  const DIFF_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert' };
  const DAILY_BY_WEEKDAY = ['medium', 'easy', 'medium', 'medium', 'hard', 'hard', 'expert']; // Sun → Sat
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  const $ = (id) => document.getElementById(id);
  const qsa = (sel, el) => Array.from((el || document).querySelectorAll(sel));

  let settings = storage.getSettings();
  const state = {
    screen: 'menu',
    history: [],
    game: null,
    slot: null,         // 'classic' | 'daily'
    paused: false,
    hint: null,
    menuDiff: settings.difficulty,
    lastTick: performance.now(),
    lastSave: 0,
    paintNew: false,
    modal: null,
    returnToPause: false,
  };

  // =============================================================================
  // Utilities
  // =============================================================================

  function fmtTime(ms) {
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const mm = String(m).padStart(2, '0'), ss = String(sec).padStart(2, '0');
    return h ? h + ':' + mm + ':' + ss : mm + ':' + ss;
  }

  function haptic(pattern) {
    if (!settings.haptics || !navigator.vibrate) return;
    try { navigator.vibrate(pattern); } catch (e) { /* ignore */ }
  }

  let toastTimer = null;
  function toast(text, ms) {
    const el = $('toast');
    el.textContent = text;
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => { el.hidden = true; }, 300);
    }, ms || 2800);
  }

  function animLevel() {
    if (settings.animations === 'off') return 0;
    if (settings.animations === 'reduced') return 1;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return 1;
    return 2;
  }

  // =============================================================================
  // Settings & theme
  // =============================================================================

  function applySettings() {
    const html = document.documentElement;
    if (settings.theme === 'light' || settings.theme === 'dark') html.setAttribute('data-theme', settings.theme);
    else html.removeAttribute('data-theme');
    html.setAttribute('data-anim', settings.animations);
    audio.configure(settings);
    const dark = settings.theme === 'dark' || (settings.theme === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    qsa('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', dark ? '#1C1828' : '#FFF6EC'));
  }

  function updateSetting(patch) {
    settings = storage.setSettings(patch);
    applySettings();
    syncSettingsUI();
    if (state.game && (state.screen === 'game')) renderGame();
  }

  function syncSettingsUI() {
    qsa('[data-setting]').forEach((input) => { input.checked = !!settings[input.dataset.setting]; });
    qsa('[data-choice]').forEach((group) => {
      const key = group.dataset.choice;
      qsa('button', group).forEach((b) => b.setAttribute('aria-checked', String(b.dataset.value === settings[key])));
    });
    $('storage-note').textContent = storage.available()
      ? 'Progress, stats and settings are saved on this device only.'
      : 'Your browser is blocking storage, so progress won’t be kept after you close this page.';
  }

  // =============================================================================
  // Screens & dialogs
  // =============================================================================

  function show(name, opts) {
    opts = opts || {};
    if (opts.push && state.screen !== name) state.history.push(state.screen);
    if (state.screen === 'tutorial' && name !== 'tutorial') tutorial.stop();
    state.screen = name;
    qsa('.screen').forEach((s) => {
      const on = s.id === 'screen-' + name;
      s.classList.toggle('active', on);
      if (on) s.removeAttribute('inert'); else s.setAttribute('inert', '');
    });
    if (name === 'menu') { state.history = []; refreshMenu(); }
    if (name === 'stats') renderStats();
    if (name === 'settings') syncSettingsUI();
    if (name === 'game') { fitGameBoard(); renderGame(); }
    window.scrollTo(0, 0);
    const scr = $('screen-' + name);
    const focusTarget = scr.querySelector('[data-autofocus]') || scr.querySelector('h1, .logo');
    if (focusTarget && opts.focus !== false) {
      focusTarget.setAttribute('tabindex', '-1');
      focusTarget.focus({ preventScroll: true });
    }
  }

  function back() {
    const prev = state.history.pop() || 'menu';
    show(prev);
    if (prev === 'game' && state.returnToPause) {
      state.returnToPause = false;
      openPause();
    }
  }

  function openModal(id) {
    const m = $(id);
    state.modal = id;
    m._wantOpen = true;
    m.hidden = false;
    $('app').setAttribute('inert', '');
    requestAnimationFrame(() => { if (m._wantOpen) m.classList.add('open'); });
    const first = m.querySelector('.btn-primary') || m.querySelector('button');
    if (first) setTimeout(() => first.focus({ preventScroll: true }), 30);
  }

  function closeModal(id) {
    const m = $(id);
    m._wantOpen = false;
    if (m.hidden) return;
    m.classList.remove('open');
    if (state.modal === id) state.modal = null;
    $('app').removeAttribute('inert');
    setTimeout(() => { if (!m._wantOpen) m.hidden = true; }, 220);
  }

  function confirmDialog(title, text, yesLabel) {
    return new Promise((resolve) => {
      $('confirm-title').textContent = title;
      $('confirm-text').textContent = text;
      $('confirm-yes').textContent = yesLabel || 'OK';
      const prevModal = state.modal;
      const done = (val) => {
        $('confirm-yes').onclick = $('confirm-no').onclick = null;
        closeModal('modal-confirm');
        if (prevModal && prevModal !== 'modal-confirm') { state.modal = prevModal; $('app').setAttribute('inert', ''); }
        resolve(val);
      };
      $('confirm-yes').onclick = () => done(true);
      $('confirm-no').onclick = () => done(false);
      state.confirmCancel = () => done(false);
      openModal('modal-confirm');
    });
  }

  // The overlay only appears if generation takes more than a moment, so quick puzzles don't flash it.
  let loadingTimer = null, loadingWanted = false;
  function setLoading(on) {
    clearTimeout(loadingTimer);
    loadingWanted = on;
    const el = $('loading');
    if (on) {
      loadingTimer = setTimeout(() => {
        if (!loadingWanted) return;
        el.hidden = false;
        requestAnimationFrame(() => { if (loadingWanted) el.classList.add('open'); });
      }, 120);
    } else {
      el.classList.remove('open');
      loadingTimer = setTimeout(() => { if (!loadingWanted) el.hidden = true; }, 200);
    }
  }

  // =============================================================================
  // Puzzle generation (Web Worker when possible, main thread otherwise)
  // =============================================================================

  let worker = null, workerOk = typeof Worker !== 'undefined' && location.protocol !== 'file:';
  let reqId = 0;
  const pending = new Map();

  function getWorker() {
    if (!workerOk) return null;
    if (worker) return worker;
    try {
      worker = new Worker('js/generator-worker.js');
      worker.onmessage = (e) => {
        const p = pending.get(e.data.id);
        if (!p) return;
        pending.delete(e.data.id);
        clearTimeout(p.timer);
        if (e.data.error) p.reject(new Error(e.data.error)); else p.resolve(e.data.puzzle);
      };
      worker.onerror = (e) => {
        if (e && e.preventDefault) e.preventDefault();
        workerOk = false;
        try { worker.terminate(); } catch (err) { /* ignore */ }
        worker = null;
        for (const [id, p] of pending) { pending.delete(id); clearTimeout(p.timer); p.fallback(); }
      };
    } catch (e) {
      workerOk = false;
      worker = null;
    }
    return worker;
  }

  function generate(opts) {
    return new Promise((resolve, reject) => {
      const sync = () => setTimeout(() => {
        try {
          const p = generator.generatePuzzle(opts);
          const problem = generator.validatePuzzle(p);
          if (problem) throw new Error(problem);
          resolve(p);
        } catch (e) { reject(e); }
      }, 40);
      const w = getWorker();
      if (!w) return sync();
      const id = ++reqId;
      const entry = { resolve, reject, fallback: sync };
      entry.timer = setTimeout(() => { if (pending.has(id)) { pending.delete(id); sync(); } }, 10000);
      pending.set(id, entry);
      w.postMessage({ id, opts: Object.assign({}, opts, { avoid: opts.avoid ? Array.from(opts.avoid) : null }) });
    });
  }

  // =============================================================================
  // Starting games
  // =============================================================================

  function startGame(game, slot) {
    state.game = game;
    state.slot = slot;
    state.paused = false;
    state.hint = null;
    state.lastTick = performance.now();
    board.setGame(game);
    $('game-diff').textContent = DIFF_LABEL[game.puzzle.difficulty] + ' · ' + game.n + '×' + game.n + (game.meta.mode === 'daily' ? ' · Daily' : '');
    show('game');
    saveGame(true);
    if (!game.catCount() && !game.undoStack.length) setStatusInfo(null);
  }

  async function newGame(difficulty) {
    const saved = storage.getSave('classic');
    if (saved && !saved.won && saved.undo && saved.undo.length && !(state.game && state.slot === 'classic' && state.game.won)) {
      const ok = await confirmDialog('Start a new puzzle?', 'Your unfinished ' + DIFF_LABEL[saved.puzzle.difficulty] + ' puzzle will be replaced.', 'New puzzle');
      if (!ok) return;
    }
    setLoading(true);
    try {
      const avoid = new Set(storage.getRecentLayouts());
      const puzzle = await generate({ difficulty, seed: rng.randomSeed(), avoid });
      storage.addRecentLayout(puzzle.key);
      startGame(new Game(puzzle, { mode: 'classic' }), 'classic');
    } catch (e) {
      console.warn(e);
      toast('Hmm, that puzzle came out tangled. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  function continueGame() {
    const g = Game.fromJSON(storage.getSave('classic'));
    if (!g) { storage.clearSave('classic'); refreshMenu(); toast('That saved game couldn’t be loaded.'); return; }
    startGame(g, 'classic');
  }

  function dailyInfo() {
    const day = storage.todayKey();
    const stats = storage.getStats();
    return {
      day,
      date: new Date(),
      difficulty: DAILY_BY_WEEKDAY[new Date().getDay()],
      done: stats.daily.done[day] || null,
      streak: storage.currentStreak(stats),
    };
  }

  async function playDaily() {
    const info = dailyInfo();
    if (info.done) {
      toast('You solved today’s puzzle in ' + fmtTime(info.done.time) + '. A new one arrives at midnight!');
      return;
    }
    const save = storage.getSave('daily');
    if (save && save.meta && save.meta.daily === info.day && !save.won) {
      const g = Game.fromJSON(save);
      if (g) { startGame(g, 'daily'); return; }
    }
    setLoading(true);
    try {
      const puzzle = await generate({ difficulty: info.difficulty, seed: 'whiskerwise-daily-' + info.day });
      startGame(new Game(puzzle, { mode: 'daily', daily: info.day }), 'daily');
    } catch (e) {
      console.warn(e);
      toast('Today’s puzzle couldn’t be prepared. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  function saveGame(force) {
    const g = state.game;
    if (!g || !state.slot) return;
    const now = performance.now();
    if (!force && now - state.lastSave < 1000) return;
    state.lastSave = now;
    if (g.won) storage.clearSave(state.slot);
    else storage.setSave(state.slot, g.toJSON());
  }

  // =============================================================================
  // Game screen
  // =============================================================================

  const board = new Board($('board'), {
    onTap(i) { if (!canPlay()) return; const r = state.game.tap(i); audio.play(r.to === MARK ? 'mark' : 'clear'); afterMove(r); },
    onDoubleTap(i) { if (!canPlay()) return; afterMove(state.game.doubleTap(i)); },
    onToggleCat(i) { if (!canPlay()) return; const r = state.game.toggleCat(i); if (r.to !== CAT) audio.play('clear'); afterMove(r); },
    onClear(i) { if (!canPlay()) return; const r = state.game.clear(i); if (r.changed) audio.play('clear'); afterMove(r); },
    onPaint(i, to, first) {
      if (!canPlay()) return;
      if (first) state.paintNew = true;
      const r = state.game.paint(i, to, state.paintNew);
      if (r.changed) { state.paintNew = false; audio.play(to === MARK ? 'mark' : 'clear'); afterMove(r, true); }
    },
    onPaintEnd() { saveGame(true); },
    onHover() { renderBoardOnly(); },
    onSelect() { renderBoardOnly(); },
  });
  const fitGameBoard = fitBoard($('board-wrap'), $('board'));

  function canPlay() {
    return state.game && !state.game.won && !state.paused && state.screen === 'game';
  }

  function afterMove(res, quiet) {
    if (!res || !res.changed) { renderGame(); return; }
    state.hint = null;
    if (res.clash) {
      audio.play('conflict');
      haptic([30, 40, 30]);
      const m = $('game-mistakes');
      m.classList.remove('bump'); void m.offsetWidth; m.classList.add('bump');
    } else if (res.placed && res.placed.length) {
      audio.play('cat');
      haptic(12);
    } else if (!quiet) {
      haptic(5);
    }
    renderGame();
    saveGame(true);
    if (state.game.won) onWin();
  }

  function renderBoardOnly() {
    const g = state.game;
    if (!g) return;
    board.update({
      conflicts: g.conflicts(),
      blocked: settings.autoBlock ? g.blockedCells() : null,
      hint: state.hint,
      highlight: settings.highlight,
      won: g.won,
    });
  }

  let infoMsg = null;
  function setStatusInfo(text) { infoMsg = text; }

  function renderGame() {
    const g = state.game;
    if (!g) return;
    const conflicts = g.conflicts();
    board.update({
      conflicts,
      blocked: settings.autoBlock ? g.blockedCells() : null,
      hint: state.hint,
      highlight: settings.highlight,
      won: g.won,
    });

    const count = g.catCount();
    $('game-progress').innerHTML = '<b>' + count + '</b> / ' + g.n + ' cats';
    const paws = $('game-paws');
    if (paws.childElementCount !== g.n) {
      paws.innerHTML = '';
      for (let k = 0; k < g.n; k++) paws.insertAdjacentHTML('beforeend', '<svg class="paw"><use href="#i-paw"/></svg>');
    }
    qsa('.paw', paws).forEach((p, k) => p.classList.toggle('on', k < count));
    const mis = $('game-mistakes');
    mis.querySelector('span').textContent = g.mistakes;
    mis.setAttribute('aria-label', 'Mistakes: ' + g.mistakes);
    $('game-timer').textContent = fmtTime(g.elapsed);
    $('btn-undo').disabled = !g.undoStack.length || g.won;
    $('btn-redo').disabled = !g.redoStack.length || g.won;
    $('btn-hint').disabled = g.won;
    $('btn-restart').disabled = g.won;

    renderStatus($('game-status'), g, conflicts, state.hint, applyHint);
  }

  /** Shared by the game and the tutorial. */
  function renderStatus(el, g, conflicts, hint, onShowMe) {
    const text = el.querySelector('.status-text');
    const action = el.querySelector('.status-action');
    let kind = 'info', msg;
    action.hidden = true;
    if (hint) {
      kind = 'hint';
      msg = hint.text;
      action.hidden = !hint.action;
      action.textContent = hint.action && hint.action.type === 'cat' ? 'Place it' : hint.action && hint.action.type === 'mark' ? 'Mark them' : 'Clear it';
      action.onclick = onShowMe;
    } else if (conflicts.issues.length) {
      kind = 'bad';
      msg = conflicts.issues[0].text;
    } else if (g.won) {
      kind = 'win';
      msg = 'Purrfect! Every cat has its own cozy spot.';
    } else if (infoMsg) {
      msg = infoMsg;
    } else {
      const left = g.n - g.catCount();
      if (!g.catCount() && !g.undoStack.length) msg = 'Tap a cell to mark ✕ · double-tap to place a cat.';
      else msg = left === 1 ? 'Just 1 cat to go!' : left + ' cats to go.';
    }
    el.dataset.kind = kind;
    el.querySelector('use').setAttribute('href', kind === 'hint' ? '#i-hint' : kind === 'win' ? '#i-check' : '#i-info');
    if (text.textContent !== msg) text.textContent = msg;
  }

  function showHint() {
    const g = state.game;
    if (!canPlay()) return;
    if (state.hint) { applyHint(); return; }
    const h = g.hint();
    if (!h) return;
    g.hints++;
    state.hint = h;
    audio.play('hint');
    if (h.target && h.target[0] !== undefined) board.select(h.target[0]);
    renderGame();
    saveGame(true);
  }

  function applyHint() {
    const g = state.game;
    const h = state.hint;
    if (!h || !canPlay()) return;
    state.hint = null;
    const res = g.applyHint(h);
    if (res && res.changed) {
      if (res.placed && res.placed.length) audio.play('cat'); else audio.play(h.action.type === 'mark' ? 'mark' : 'clear');
      board.flash(h.target, 'glow');
    }
    renderGame();
    saveGame(true);
    if (g.won) onWin();
  }

  function undo() {
    if (!canPlay()) return;
    if (state.game.undo()) { state.hint = null; audio.play('undo'); renderGame(); saveGame(true); }
  }

  function redo() {
    if (!canPlay()) return;
    if (state.game.redo()) {
      state.hint = null; audio.play('undo'); renderGame(); saveGame(true);
      if (state.game.won) onWin();
    }
  }

  async function restart() {
    if (!state.game || state.game.won) return;
    const wasPaused = state.paused;
    state.paused = true;
    const ok = await confirmDialog('Restart this puzzle?', 'The board, timer and mistake counter will be cleared.', 'Restart');
    state.paused = wasPaused;
    if (!ok) return;
    closeModal('modal-pause');
    state.paused = false;
    const g = state.game;
    g.restart();
    g.elapsed = 0; g.mistakes = 0; g.hints = 0;
    state.hint = null;
    state.lastTick = performance.now();
    audio.play('clear');
    renderGame();
    saveGame(true);
  }

  // ---- pause ----

  function openPause() {
    if (!state.game || state.game.won || state.screen !== 'game') return;
    state.paused = true;
    $('screen-game').classList.add('is-paused');
    $('pause-sub').textContent = DIFF_LABEL[state.game.puzzle.difficulty] + ' · ' + fmtTime(state.game.elapsed) + ' · ' + state.game.catCount() + ' of ' + state.game.n + ' cats';
    saveGame(true);
    openModal('modal-pause');
  }

  function resume() {
    closeModal('modal-pause');
    state.paused = false;
    state.lastTick = performance.now();
    $('screen-game').classList.remove('is-paused');
  }

  // ---- victory ----

  function onWin() {
    const g = state.game;
    if (state.winShown === g) return;
    state.winShown = g;
    state.hint = null;
    renderGame();
    audio.play('win');
    haptic([20, 60, 20, 60, 40]);
    const result = storage.recordWin({
      difficulty: g.puzzle.difficulty, time: g.elapsed, mistakes: g.mistakes, hints: g.hints,
      daily: g.meta.mode === 'daily' ? g.meta.daily : null,
    });
    storage.clearSave(state.slot);
    const lvl = animLevel();
    if (lvl > 0) confetti(lvl === 2 ? 160 : 60);
    setTimeout(() => showVictory(g, result), lvl === 2 ? 1300 : 350);
  }

  function showVictory(g, result) {
    if (state.game !== g || state.screen !== 'game') return;
    $('win-time').textContent = fmtTime(g.elapsed);
    $('win-mistakes').textContent = g.mistakes;
    $('win-hints').textContent = g.hints;
    $('win-best').hidden = !result.newBest;
    const praise = g.mistakes === 0 && g.hints === 0 ? 'Flawless — not a single slip!' : g.mistakes === 0 ? 'No mistakes at all. Nicely done!' : 'Every cat found its cozy spot.';
    $('win-sub').textContent = praise;
    const d = result.stats.byDiff[g.puzzle.difficulty];
    if (g.meta.mode === 'daily') {
      $('win-title').textContent = 'Daily done!';
      $('win-note').textContent = 'Daily streak: ' + result.streak + (result.streak === 1 ? ' day' : ' days') + ' · come back tomorrow for a new one.';
      $('win-next').textContent = 'Play a ' + DIFF_LABEL[settings.difficulty] + ' puzzle';
    } else {
      $('win-title').textContent = 'Purrfect!';
      $('win-note').textContent = DIFF_LABEL[g.puzzle.difficulty] + ' · ' + g.n + '×' + g.n + ' · ' + d.wins + ' ' + DIFF_LABEL[g.puzzle.difficulty] + (d.wins === 1 ? ' puzzle' : ' puzzles') + ' solved';
      $('win-next').textContent = 'Next puzzle';
    }
    $('win-cat').innerHTML = art.mascot({ face: 'happy' });
    openModal('modal-victory');
  }

  // ---- confetti ----

  function confetti(count) {
    const canvas = $('confetti');
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = window.innerWidth, H = window.innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    canvas.style.display = 'block';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const colors = ['#FF8F7A', '#FFD25E', '#8FD3FF', '#9EE0B8', '#B79BFF', '#FF9FC2'];
    const parts = [];
    for (let k = 0; k < count; k++) {
      const fromLeft = k % 2 === 0;
      parts.push({
        x: fromLeft ? -10 : W + 10, y: H * (0.35 + Math.random() * 0.35),
        vx: (fromLeft ? 1 : -1) * (4 + Math.random() * 7), vy: -(7 + Math.random() * 9),
        w: 6 + Math.random() * 6, h: 9 + Math.random() * 8, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
        color: colors[k % colors.length], shape: Math.random() < 0.25 ? 'paw' : 'rect',
      });
    }
    const start = performance.now();
    function frame(now) {
      const t = now - start;
      ctx.clearRect(0, 0, W, H);
      for (const p of parts) {
        p.vy += 0.28; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.globalAlpha = Math.max(0, 1 - t / 3200);
        ctx.fillStyle = p.color;
        if (p.shape === 'paw') {
          ctx.beginPath(); ctx.ellipse(0, 3, 5, 4, 0, 0, Math.PI * 2); ctx.fill();
          for (const [cx, cy] of [[-5, -3], [-1.8, -6], [1.8, -6], [5, -3]]) { ctx.beginPath(); ctx.arc(cx, cy, 2, 0, Math.PI * 2); ctx.fill(); }
        } else {
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        }
        ctx.restore();
      }
      if (t < 3200) requestAnimationFrame(frame);
      else { ctx.clearRect(0, 0, W, H); canvas.style.display = 'none'; }
    }
    requestAnimationFrame(frame);
  }

  // =============================================================================
  // Timer loop
  // =============================================================================

  setInterval(() => {
    const now = performance.now();
    const dt = now - state.lastTick;
    state.lastTick = now;
    const g = state.game;
    if (!g || g.won || state.paused || state.screen !== 'game' || document.hidden || state.modal) return;
    const before = Math.floor(g.elapsed / 1000);
    g.elapsed += Math.min(dt, 1000);
    if (Math.floor(g.elapsed / 1000) !== before) $('game-timer').textContent = fmtTime(g.elapsed);
    if (now - state.lastSave > 5000) saveGame(true);
  }, 250);

  document.addEventListener('visibilitychange', () => {
    audio.setHidden(document.hidden);
    if (document.hidden) saveGame(true);
    state.lastTick = performance.now();
  });
  window.addEventListener('pagehide', () => saveGame(true));

  // =============================================================================
  // Menu
  // =============================================================================

  function refreshMenu() {
    settings = storage.getSettings();
    $('mascot').innerHTML = art.mascot({ face: 'happy' });

    // difficulty picker
    qsa('#diff-picker button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.diff === state.menuDiff)));
    $('play-label').textContent = 'New ' + DIFF_LABEL[state.menuDiff] + ' puzzle';

    // continue card
    const save = storage.getSave('classic');
    const cont = $('btn-continue');
    if (save && save.puzzle && !save.won) {
      const cats = (save.cells || []).filter((v) => v === CAT).length;
      $('continue-sub').textContent = DIFF_LABEL[save.puzzle.difficulty] + ' · ' + save.puzzle.n + '×' + save.puzzle.n + ' · ' + cats + ' of ' + save.puzzle.n + ' cats · ' + fmtTime(save.elapsed || 0);
      const thumb = $('continue-thumb');
      thumb.style.setProperty('--n', save.puzzle.n);
      thumb.innerHTML = save.puzzle.regions.map((g) => '<i style="background:var(--r' + save.puzzle.colors[g] + ')"></i>').join('');
      cont.hidden = false;
    } else {
      cont.hidden = true;
    }

    $('btn-learn').hidden = !!settings.tutorialSeen;

    // daily card
    const info = dailyInfo();
    $('daily-month').textContent = MONTHS[info.date.getMonth()];
    $('daily-day').textContent = info.date.getDate();
    const dsave = storage.getSave('daily');
    const streakTxt = info.streak ? ' · ' + info.streak + '-day streak' : '';
    const card = $('btn-daily');
    card.classList.toggle('done', !!info.done);
    if (info.done) {
      $('daily-sub').textContent = 'Solved in ' + fmtTime(info.done.time) + streakTxt;
      $('daily-cta').innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-check"/></svg>Done';
      card.setAttribute('aria-label', 'Daily puzzle: solved today in ' + fmtTime(info.done.time) + '. Next puzzle at midnight.');
    } else if (dsave && dsave.meta && dsave.meta.daily === info.day) {
      $('daily-sub').textContent = DIFF_LABEL[info.difficulty] + ' · in progress ' + fmtTime(dsave.elapsed || 0) + streakTxt;
      $('daily-cta').textContent = 'Resume';
      card.removeAttribute('aria-label');
    } else {
      $('daily-sub').textContent = DIFF_LABEL[info.difficulty] + (streakTxt || ' · start a streak!');
      $('daily-cta').textContent = 'Play';
      card.removeAttribute('aria-label');
    }
  }

  // =============================================================================
  // Stats
  // =============================================================================

  function renderStats() {
    const s = storage.getStats();
    const streak = storage.currentStreak(s);
    const avg = s.completed ? fmtTime(s.totalTime / s.completed) : '—';
    let rows = '';
    for (const d of storage.DIFFS) {
      const x = s.byDiff[d];
      rows += '<tr><td><span class="dot dot-' + d + '"></span>' + DIFF_LABEL[d] + '</td><td>' + x.wins + '</td><td>' +
        (x.best !== null ? fmtTime(x.best) : '—') + '</td><td>' + (x.wins ? fmtTime(x.totalTime / x.wins) : '—') + '</td></tr>';
    }
    // last 7 days of dailies
    const today = storage.todayKey();
    let week = '';
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    for (let k = 6; k >= 0; k--) {
      const key = storage.addDays(today, -k);
      const [y, m, dd] = key.split('-').map(Number);
      const dow = dayNames[new Date(y, m - 1, dd).getDay()];
      const done = !!s.daily.done[key];
      const cls = done ? 'done' : k === 0 ? 'today' : '';
      const label = dow + ' ' + dd + ': ' + (done ? 'solved' : k === 0 ? 'not solved yet' : 'not solved');
      week += '<div class="day ' + cls + '"><span class="day-box" role="img" aria-label="' + label + '"><svg class="icon"><use href="#i-paw"/></svg></span><small>' + dow + '</small></div>';
    }
    $('stats-body').innerHTML =
      '<div class="tiles">' +
      tile('t-peach', 'Solved', s.completed, s.completed === 1 ? 'puzzle in total' : 'puzzles in total') +
      tile('t-lav', 'Daily streak', streak, 'best ' + s.daily.best + (s.daily.best === 1 ? ' day' : ' days')) +
      tile('t-mint', 'Avg. time', avg, 'all difficulties') +
      tile('t-lemon', 'Mistakes', s.totalMistakes, s.totalHints + (s.totalHints === 1 ? ' hint used' : ' hints used')) +
      '</div>' +
      '<section class="panel"><h2>By difficulty</h2><div class="table-wrap"><table class="stats-table"><thead><tr><th>Level</th><th>Wins</th><th>Best</th><th>Average</th></tr></thead><tbody>' + rows + '</tbody></table></div></section>' +
      '<section class="panel"><h2>Daily puzzles this week</h2><div class="week">' + week + '</div></section>' +
      (s.completed ? '' : '<p class="fine center">Solve your first puzzle to start filling these in.</p>');
  }

  function tile(cls, label, value, sub) {
    return '<div class="tile ' + cls + '"><small>' + label + '</small><b>' + value + '</b><span>' + sub + '</span></div>';
  }

  // =============================================================================
  // Tutorial hookup
  // =============================================================================

  const tutorial = WW.createTutorial({
    audio,
    haptic,
    getSettings: () => settings,
    renderStatus,
    onExit(action) {
      settings = storage.setSettings({ tutorialSeen: true });
      if (action === 'play') newGame('easy');
      else back();
    },
  });

  function openTutorial() {
    if (state.screen === 'game') { state.returnToPause = !!state.paused; }
    show('tutorial', { push: true });
    tutorial.start();
  }

  // =============================================================================
  // Wiring
  // =============================================================================

  function wire() {
    // menu
    $('btn-play').addEventListener('click', () => newGame(state.menuDiff));
    $('btn-continue').addEventListener('click', continueGame);
    $('btn-daily').addEventListener('click', playDaily);
    $('btn-learn').addEventListener('click', openTutorial);
    $('mascot').addEventListener('click', () => {
      audio.play('cat');
      const m = $('mascot');
      m.classList.remove('boop'); void m.offsetWidth; m.classList.add('boop');
    });
    qsa('#diff-picker button').forEach((b) => b.addEventListener('click', () => {
      state.menuDiff = b.dataset.diff;
      settings = storage.setSettings({ difficulty: state.menuDiff });
      audio.play('click');
      refreshMenu();
    }));
    qsa('[data-go]').forEach((b) => b.addEventListener('click', () => {
      const to = b.dataset.go;
      if (to === 'tutorial') openTutorial(); else show(to, { push: true });
    }));
    qsa('[data-back]').forEach((b) => b.addEventListener('click', back));

    // game
    $('btn-pause').addEventListener('click', openPause);
    $('btn-undo').addEventListener('click', undo);
    $('btn-redo').addEventListener('click', redo);
    $('btn-hint').addEventListener('click', showHint);
    $('btn-restart').addEventListener('click', restart);
    $('board').addEventListener('mouseleave', () => renderBoardOnly());

    // pause dialog
    $('pause-resume').addEventListener('click', resume);
    $('pause-restart').addEventListener('click', restart);
    $('pause-menu').addEventListener('click', () => { closeModal('modal-pause'); saveGame(true); state.paused = false; $('screen-game').classList.remove('is-paused'); show('menu'); });
    $('pause-settings').addEventListener('click', () => { closeModal('modal-pause'); state.returnToPause = true; show('settings', { push: true }); });
    $('pause-help').addEventListener('click', () => { closeModal('modal-pause'); state.paused = true; openTutorial(); state.returnToPause = true; });

    // victory dialog
    $('win-next').addEventListener('click', () => {
      closeModal('modal-victory');
      const g = state.game;
      newGame(g && g.meta.mode === 'classic' ? g.puzzle.difficulty : settings.difficulty);
    });
    $('win-menu').addEventListener('click', () => { closeModal('modal-victory'); show('menu'); });

    // settings
    qsa('[data-setting]').forEach((input) => input.addEventListener('change', () => {
      updateSetting({ [input.dataset.setting]: input.checked });
      if (input.dataset.setting === 'sound' && input.checked) { audio.unlock(); audio.play('click'); }
      if (input.dataset.setting === 'music' && input.checked) audio.unlock();
      if (input.dataset.setting === 'haptics' && input.checked) haptic(15);
    }));
    qsa('[data-choice]').forEach((group) => qsa('button', group).forEach((b) => b.addEventListener('click', () => {
      updateSetting({ [group.dataset.choice]: b.dataset.value });
      if (group.dataset.choice === 'difficulty') state.menuDiff = b.dataset.value;
      audio.play('click');
    })));
    $('btn-reset-stats').addEventListener('click', async () => {
      const ok = await confirmDialog('Reset all statistics?', 'Wins, best times, mistakes and your daily streak will be erased. This can’t be undone.', 'Reset');
      if (ok) { storage.resetStats(); toast('Statistics reset.'); }
    });

    // dialogs: tap the backdrop or press Escape
    qsa('.modal').forEach((m) => m.addEventListener('click', (e) => {
      if (e.target !== m) return;
      if (m.id === 'modal-pause') resume();
      if (m.id === 'modal-confirm' && state.confirmCancel) state.confirmCancel();
    }));

    // keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (state.modal === 'modal-confirm' && state.confirmCancel) { state.confirmCancel(); return; }
        if (state.modal === 'modal-pause') { resume(); return; }
        if (state.modal) return;
        if (state.screen === 'game') { openPause(); return; }
        if (state.screen !== 'menu') { back(); return; }
      }
      if (state.screen !== 'game' || state.modal) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
      else if (!mod && k === 'h') { e.preventDefault(); showHint(); }
      else if (!mod && k === 'p') { e.preventDefault(); openPause(); }
      else if (!mod && k === 'u') { e.preventDefault(); undo(); }
      else if (!mod && k === 'r' && e.shiftKey) { e.preventDefault(); restart(); }
    });

    // audio needs a user gesture to start
    const unlock = () => audio.unlock();
    document.addEventListener('pointerdown', unlock, { passive: true });
    document.addEventListener('keydown', unlock);

    // generic button click sound
    document.addEventListener('click', (e) => {
      const b = e.target.closest('.btn, .nav-btn, .icon-btn, .card, .tool, .pill-btn, .text-btn');
      if (b && !b.disabled) audio.play('click');
    });

    if (window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const onChange = () => applySettings();
      if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
    }

    document.querySelectorAll('.legend-cat').forEach((el) => { el.innerHTML = art.catIcon(); });
    $('loading-cat').innerHTML = art.mascot({ face: 'open' });
    $('pause-cat').innerHTML = art.mascot({ face: 'sleep', fur: '#C9C1D6' });
  }

  window.addEventListener('error', (e) => {
    console.error(e.error || e.message);
  });

  // boot
  applySettings();
  wire();
  show('menu', { focus: false });
  // Midnight rollover for the daily card.
  setInterval(() => { if (state.screen === 'menu') refreshMenu(); }, 60000);

  WW.app = { state, show, newGame, playDaily, fmtTime };
})();
