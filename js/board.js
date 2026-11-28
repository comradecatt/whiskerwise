/* Whiskerwise — the board: rendering plus mouse / touch / keyboard input.
 *
 * Controls
 *   tap / click          empty → ✕, ✕ → empty, cat → empty
 *   double-tap / -click  place a cat
 *   drag across cells    paint ✕ marks (or erase them if you start on a ✕)
 *   right-click          place / remove a cat
 *   keyboard             arrows move, Space or X marks, Enter or C toggles a cat, Backspace clears
 */
(function (root) {
  'use strict';

  const { EMPTY, MARK, CAT, PALETTE } = root.WW.logic;
  const art = root.WW.art;
  const DOUBLE_TAP_MS = 350;

  class Board {
    constructor(el, handlers) {
      this.el = el;
      this.h = handlers;
      this.game = null;
      this.cellEls = [];
      this.rendered = [];
      this.selected = 0;
      this.hover = -1;
      this.lastTap = null;
      this.down = null;
      this.locked = false;
      this.allowed = null; // optional Set of cells that accept input (tutorial)
      this.bind();
    }

    setGame(game) {
      this.game = game;
      const n = game.n, N = game.N, regions = game.puzzle.regions;
      this.el.innerHTML = '';
      this.el.style.setProperty('--n', n);
      this.el.setAttribute('role', 'grid');
      this.el.setAttribute('aria-label', n + ' by ' + n + ' puzzle board');
      this.cellEls = [];
      this.rendered = new Array(N).fill(null);
      this.selected = -1; // nothing highlighted until the player touches the board
      this.hover = -1;
      this.lastTap = null;
      let row = null;
      for (let i = 0; i < N; i++) {
        const r = Math.floor(i / n), c = i % n, g = regions[i];
        if (c === 0) {
          row = document.createElement('div');
          row.className = 'board-row';
          row.setAttribute('role', 'row');
          this.el.appendChild(row);
        }
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cell';
        b.dataset.i = i;
        b.setAttribute('role', 'gridcell');
        b.tabIndex = i === 0 ? 0 : -1;
        b.style.setProperty('--rc', 'var(--r' + game.puzzle.colors[g] + ')');
        // Thick borders only between different regions; the board frame draws the outside.
        if (r > 0 && regions[i - n] !== g) b.classList.add('et');
        if (r < n - 1 && regions[i + n] !== g) b.classList.add('eb');
        if (c > 0 && regions[i - 1] !== g) b.classList.add('el');
        if (c < n - 1 && regions[i + 1] !== g) b.classList.add('er');
        if (r === 0 && c === 0) b.classList.add('corner-tl');
        if (r === 0 && c === n - 1) b.classList.add('corner-tr');
        if (r === n - 1 && c === 0) b.classList.add('corner-bl');
        if (r === n - 1 && c === n - 1) b.classList.add('corner-br');
        const inner = document.createElement('span');
        inner.className = 'cell-inner';
        b.appendChild(inner);
        row.appendChild(b);
        this.cellEls.push(b);
      }
    }

    /**
     * view: { conflicts, blocked:Set|null, hint:{focus,target}|null, highlight:bool, won:bool, spotlight:Set|null }
     */
    update(view) {
      const game = this.game;
      if (!game) return;
      const n = game.n;
      const focusCell = this.hover >= 0 ? this.hover : this.selected;
      const fr = Math.floor(focusCell / n), fc = focusCell % n, fg = game.puzzle.regions[focusCell];
      const hl = !!(view.highlight && focusCell >= 0 && !view.won);
      const hintFocus = view.hint ? new Set(view.hint.focus || []) : null;
      const hintTarget = view.hint ? new Set(view.hint.target || []) : null;
      const conflictCats = view.conflicts ? view.conflicts.cats : new Set();
      const badCells = view.conflicts ? view.conflicts.cells : new Set();
      let catOrder = 0;

      for (let i = 0; i < game.N; i++) {
        const el = this.cellEls[i];
        const v = game.cells[i];
        const r = Math.floor(i / n), c = i % n, g = game.puzzle.regions[i];
        const face = v !== CAT ? '' : view.won ? 'joy' : conflictCats.has(i) ? 'alarm' : 'calm';
        const key = v + ':' + face;
        if (this.rendered[i] !== key) {
          const prev = this.rendered[i];
          const inner = el.firstChild;
          if (v === CAT) {
            inner.innerHTML = art.catFace(face, art.FURS[g % art.FURS.length]);
            if (!prev || prev.charAt(0) !== String(CAT)) this.pulse(el, 'pop');
            if (face === 'alarm') this.pulse(el, 'shake');
          } else if (v === MARK) {
            inner.innerHTML = '<svg class="mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18"/></svg>';
            if (prev !== null) this.pulse(el, 'pop-mark');
          } else {
            inner.innerHTML = '';
          }
          this.rendered[i] = key;
          const what = v === CAT ? (face === 'alarm' ? 'cat, breaking a rule' : 'cat') : v === MARK ? 'marked ✕' : 'empty';
          el.setAttribute('aria-label', 'Row ' + (r + 1) + ', column ' + (c + 1) + ', ' + PALETTE[game.puzzle.colors[g]].name + ', ' + what);
        }
        if (v === CAT && view.won) el.style.setProperty('--d', (catOrder++ * 0.09).toFixed(2) + 's');
        const cl = el.classList;
        cl.toggle('is-cat', v === CAT);
        cl.toggle('is-mark', v === MARK);
        cl.toggle('is-conflict', conflictCats.has(i));
        cl.toggle('bad-unit', badCells.has(i));
        cl.toggle('hl-line', hl && (r === fr || c === fc));
        cl.toggle('hl-region', hl && g === fg);
        cl.toggle('is-sel', !!(i === this.selected && this.showSelection));
        cl.toggle('is-blocked', !!view.blocked && v === EMPTY && view.blocked.has(i));
        cl.toggle('hint-focus', !!hintFocus && hintFocus.has(i) && !(hintTarget && hintTarget.has(i)));
        cl.toggle('hint-target', !!hintTarget && hintTarget.has(i));
        cl.toggle('spot', !!view.spotlight && view.spotlight.has(i));
        cl.toggle('dim', !!view.spotlight && !view.spotlight.has(i));
      }
      this.el.classList.toggle('won', !!view.won);
    }

    pulse(el, cls) {
      el.classList.remove(cls);
      void el.offsetWidth; // restart the animation
      el.classList.add(cls);
      clearTimeout(el['_t' + cls]);
      el['_t' + cls] = setTimeout(() => el.classList.remove(cls), 700);
    }

    flash(cells, cls) {
      for (const i of cells) if (this.cellEls[i]) this.pulse(this.cellEls[i], cls);
    }

    select(i, focus) {
      if (i < 0 || i >= this.cellEls.length) return;
      const prev = this.selected >= 0 ? this.selected : 0;
      if (this.cellEls[prev]) this.cellEls[prev].tabIndex = -1;
      this.selected = i;
      this.cellEls[i].tabIndex = 0;
      if (focus) this.cellEls[i].focus({ preventScroll: true });
    }

    canUse(i) {
      return !this.locked && (!this.allowed || this.allowed.has(i));
    }

    // ---- input ----------------------------------------------------------------

    cellAt(x, y) {
      const t = document.elementFromPoint(x, y);
      const cell = t && t.closest ? t.closest('.cell') : null;
      return cell && this.el.contains(cell) ? +cell.dataset.i : -1;
    }

    bind() {
      const el = this.el;

      el.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        const cell = e.target.closest('.cell');
        if (!cell || this.locked) return;
        const i = +cell.dataset.i;
        this.down = { i, id: e.pointerId, dragging: false, paint: null, visited: new Set([i]) };
        this.showSelection = e.pointerType !== 'touch' ? false : this.showSelection;
        try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      });

      el.addEventListener('pointermove', (e) => {
        const i = this.cellAt(e.clientX, e.clientY);
        if (!this.down) {
          if (e.pointerType === 'mouse' && i !== this.hover) {
            this.hover = i;
            this.h.onHover && this.h.onHover(i);
          }
          return;
        }
        if (e.pointerId !== this.down.id || i < 0 || this.down.visited.has(i)) return;
        const d = this.down;
        if (!d.dragging) {
          // A drag starts once the pointer enters a second cell.
          const startVal = this.game.cells[d.i];
          if (startVal === CAT || !this.canUse(d.i)) { d.visited.add(i); return; }
          d.dragging = true;
          d.paint = startVal === MARK ? EMPTY : MARK;
          this.lastTap = null;
          this.h.onPaint(d.i, d.paint, true);
        }
        d.visited.add(i);
        if (this.canUse(i)) this.h.onPaint(i, d.paint, false);
      });

      const end = (e) => {
        const d = this.down;
        if (!d || e.pointerId !== d.id) return;
        this.down = null;
        try { el.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        if (e.type === 'pointercancel' || d.dragging) {
          if (d.dragging) this.h.onPaintEnd && this.h.onPaintEnd();
          return;
        }
        const i = this.cellAt(e.clientX, e.clientY);
        if (i !== d.i) return;
        this.handleTap(i);
      };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);

      el.addEventListener('pointerleave', (e) => {
        if (e.pointerType === 'mouse' && this.hover !== -1 && !this.down) {
          this.hover = -1;
          this.h.onHover && this.h.onHover(-1);
        }
      });

      // Right-click toggles a cat directly (a desktop shortcut).
      el.addEventListener('contextmenu', (e) => {
        const cell = e.target.closest('.cell');
        if (!cell) return;
        e.preventDefault();
        const i = +cell.dataset.i;
        if (!this.canUse(i)) return;
        this.lastTap = null;
        this.select(i);
        this.h.onToggleCat(i);
      });

      // Keyboard play.
      el.addEventListener('keydown', (e) => {
        if (!this.game) return;
        const n = this.game.n;
        let i = this.selected < 0 ? 0 : this.selected;
        const r = Math.floor(i / n), c = i % n;
        let handled = true;
        switch (e.key) {
          case 'ArrowUp': i = ((r + n - 1) % n) * n + c; break;
          case 'ArrowDown': i = ((r + 1) % n) * n + c; break;
          case 'ArrowLeft': i = r * n + ((c + n - 1) % n); break;
          case 'ArrowRight': i = r * n + ((c + 1) % n); break;
          case ' ': case 'x': case 'X':
            if (this.canUse(i)) this.h.onTap(i);
            break;
          case 'Enter': case 'c': case 'C':
            if (this.canUse(i)) this.h.onToggleCat(i);
            break;
          case 'Backspace': case 'Delete':
            if (this.canUse(i)) this.h.onClear(i);
            break;
          default: handled = false;
        }
        if (handled) {
          e.preventDefault();
          e.stopPropagation();
          this.showSelection = true;
          if (i !== this.selected) {
            this.select(i, true);
            this.h.onSelect && this.h.onSelect(i);
          }
        }
      });

      el.addEventListener('focusin', (e) => {
        const cell = e.target.closest('.cell');
        if (cell && +cell.dataset.i !== this.selected) this.select(+cell.dataset.i);
      });
    }

    handleTap(i) {
      if (!this.canUse(i)) {
        this.h.onBlocked && this.h.onBlocked(i);
        return;
      }
      const now = performance.now();
      const lt = this.lastTap;
      this.select(i);
      if (lt && lt.i === i && now - lt.t < DOUBLE_TAP_MS) {
        this.lastTap = null;
        this.h.onDoubleTap(i);
      } else {
        this.lastTap = { i, t: now };
        this.h.onTap(i);
      }
    }
  }

  /** Keep a board square and as large as its container allows. */
  function fitBoard(wrap, board) {
    const apply = () => {
      const rect = wrap.getBoundingClientRect();
      const size = Math.max(120, Math.floor(Math.min(rect.width, rect.height)));
      board.style.width = size + 'px';
      board.style.height = size + 'px';
    };
    if (root.ResizeObserver) new ResizeObserver(apply).observe(wrap);
    root.addEventListener('resize', apply);
    apply();
    return apply;
  }

  root.WW.Board = Board;
  root.WW.fitBoard = fitBoard;
})(window);
