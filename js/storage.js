/* Whiskerwise — persistence (localStorage only, no backend).
 * Every read/write is guarded: private browsing, full storage or blocked cookies
 * must never break the game, they just mean progress isn't kept. */
(function (root) {
  'use strict';

  const PREFIX = 'whiskerwise:v1:';
  const DIFFS = ['easy', 'medium', 'hard', 'expert'];

  let memory = {}; // fallback when localStorage is unavailable
  let available = false;
  try {
    const k = PREFIX + '__probe';
    root.localStorage.setItem(k, '1');
    root.localStorage.removeItem(k);
    available = true;
  } catch (e) {
    available = false;
  }

  function read(key, fallback) {
    try {
      const raw = available ? root.localStorage.getItem(PREFIX + key) : memory[key];
      if (raw === null || raw === undefined) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function write(key, value) {
    const raw = JSON.stringify(value);
    try {
      if (available) root.localStorage.setItem(PREFIX + key, raw);
      else memory[key] = raw;
      return true;
    } catch (e) {
      memory[key] = raw;
      return false;
    }
  }

  function remove(key) {
    try {
      if (available) root.localStorage.removeItem(PREFIX + key);
    } catch (e) { /* ignore */ }
    delete memory[key];
  }

  // ---- settings ---------------------------------------------------------------

  const DEFAULT_SETTINGS = {
    sound: true,
    music: false,
    haptics: true,
    theme: 'auto',          // auto | light | dark
    animations: 'full',     // full | reduced | off
    difficulty: 'medium',   // preferred difficulty for new games
    highlight: true,        // highlight row / column / region of the selected cell
    autoBlock: false,       // dot cells ruled out by placed cats
    tutorialSeen: false,
  };

  function getSettings() {
    const s = Object.assign({}, DEFAULT_SETTINGS, read('settings', {}));
    if (!DIFFS.includes(s.difficulty)) s.difficulty = 'medium';
    return s;
  }

  function setSettings(patch) {
    const s = Object.assign(getSettings(), patch);
    write('settings', s);
    return s;
  }

  // ---- statistics -------------------------------------------------------------

  function emptyStats() {
    const byDiff = {};
    for (const d of DIFFS) byDiff[d] = { wins: 0, totalTime: 0, best: null, mistakes: 0, hints: 0 };
    return { completed: 0, totalMistakes: 0, totalHints: 0, totalTime: 0, byDiff, daily: { streak: 0, best: 0, last: null, done: {} } };
  }

  function getStats() {
    const base = emptyStats();
    const s = read('stats', null);
    if (!s || typeof s !== 'object') return base;
    const out = Object.assign(base, s);
    out.byDiff = Object.assign(emptyStats().byDiff, s.byDiff || {});
    out.daily = Object.assign(emptyStats().daily, s.daily || {});
    return out;
  }

  /** Record a win. Returns { stats, newBest, streak } */
  function recordWin(result) {
    const s = getStats();
    const d = s.byDiff[result.difficulty] || (s.byDiff[result.difficulty] = { wins: 0, totalTime: 0, best: null, mistakes: 0, hints: 0 });
    const newBest = d.best === null || result.time < d.best;
    d.wins++;
    d.totalTime += result.time;
    d.mistakes += result.mistakes;
    d.hints += result.hints;
    if (newBest) d.best = result.time;
    s.completed++;
    s.totalMistakes += result.mistakes;
    s.totalHints += result.hints;
    s.totalTime += result.time;

    if (result.daily) {
      const day = result.daily;
      if (!s.daily.done[day]) {
        s.daily.done[day] = { time: result.time, mistakes: result.mistakes, difficulty: result.difficulty };
        if (s.daily.last === addDays(day, -1)) s.daily.streak++;
        else if (s.daily.last !== day) s.daily.streak = 1;
        s.daily.last = day;
        s.daily.best = Math.max(s.daily.best, s.daily.streak);
        // keep the record small: drop entries older than ~1 year
        const keys = Object.keys(s.daily.done).sort();
        while (keys.length > 370) delete s.daily.done[keys.shift()];
      }
    }
    write('stats', s);
    return { stats: s, newBest, streak: currentStreak(s) };
  }

  /** A streak only counts if the last daily was solved today or yesterday. */
  function currentStreak(stats) {
    stats = stats || getStats();
    const today = todayKey();
    if (stats.daily.last === today || stats.daily.last === addDays(today, -1)) return stats.daily.streak;
    return 0;
  }

  function resetStats() {
    write('stats', emptyStats());
  }

  // ---- saved games ------------------------------------------------------------

  function getSave(slot) { return read('save:' + slot, null); }
  function setSave(slot, data) { return write('save:' + slot, data); }
  function clearSave(slot) { remove('save:' + slot); }

  // ---- recently seen layouts (to avoid repeats) -------------------------------

  function getRecentLayouts() { return read('recent', []); }
  function addRecentLayout(key) {
    const list = getRecentLayouts().filter((k) => k !== key);
    list.push(key);
    while (list.length > 80) list.shift();
    write('recent', list);
  }

  // ---- dates ------------------------------------------------------------------

  function dateKey(d) {
    const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }
  function todayKey() { return dateKey(new Date()); }
  function addDays(key, delta) {
    const [y, m, d] = key.split('-').map(Number);
    const dt = new Date(y, m - 1, d + delta, 12);
    return dateKey(dt);
  }

  const api = {
    available: () => available, DIFFS,
    getSettings, setSettings,
    getStats, recordWin, resetStats, currentStreak,
    getSave, setSave, clearSave,
    getRecentLayouts, addRecentLayout,
    todayKey, addDays, dateKey,
  };
  root.WW = root.WW || {};
  root.WW.storage = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
