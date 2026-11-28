/* Whiskerwise — sound effects and background music, synthesised with the Web Audio API
 * (no audio files to download). The context is created lazily on the first user gesture,
 * as browsers require. */
(function (root) {
  'use strict';

  let ctx = null, master = null, sfxBus = null, musicBus = null;
  let soundOn = true, musicOn = false;
  let musicTimer = null, nextNoteTime = 0, step = 0;

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    }
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
      sfxBus = ctx.createGain(); sfxBus.gain.value = 0.55; sfxBus.connect(master);
      musicBus = ctx.createGain(); musicBus.gain.value = 0.0; musicBus.connect(master);
    } catch (e) {
      ctx = null;
    }
    return ctx;
  }

  function tone(opts) {
    if (!ensure()) return;
    const t = ctx.currentTime + (opts.delay || 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = opts.type || 'sine';
    osc.frequency.setValueAtTime(opts.from, t);
    if (opts.to) osc.frequency.exponentialRampToValueAtTime(opts.to, t + opts.dur);
    const peak = opts.gain || 0.3;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + (opts.attack || 0.008));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur);
    let node = osc;
    if (opts.filter) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = opts.filter;
      osc.connect(f); node = f;
    }
    node.connect(gain);
    gain.connect(opts.bus || sfxBus);
    osc.start(t);
    osc.stop(t + opts.dur + 0.05);
  }

  const SFX = {
    // soft "mrrp": a quick rising chirp with a little second syllable
    cat() {
      tone({ from: 420, to: 760, dur: 0.12, type: 'triangle', gain: 0.32 });
      tone({ from: 700, to: 880, dur: 0.09, type: 'sine', gain: 0.18, delay: 0.09 });
    },
    mark() { tone({ from: 1100, to: 900, dur: 0.05, type: 'sine', gain: 0.12 }); },
    clear() { tone({ from: 620, to: 360, dur: 0.08, type: 'sine', gain: 0.16 }); },
    conflict() {
      tone({ from: 260, to: 200, dur: 0.16, type: 'square', gain: 0.07, filter: 900 });
      tone({ from: 220, to: 160, dur: 0.2, type: 'square', gain: 0.07, filter: 900, delay: 0.13 });
    },
    hint() {
      tone({ from: 880, dur: 0.18, type: 'sine', gain: 0.16 });
      tone({ from: 1318, dur: 0.28, type: 'sine', gain: 0.13, delay: 0.1 });
    },
    undo() { tone({ from: 520, to: 420, dur: 0.06, type: 'triangle', gain: 0.14 }); },
    click() { tone({ from: 480, to: 560, dur: 0.05, type: 'triangle', gain: 0.12 }); },
    win() {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((f, k) => tone({ from: f, dur: 0.35, type: 'triangle', gain: 0.22, delay: k * 0.09 }));
      tone({ from: 1567.98, dur: 0.6, type: 'sine', gain: 0.12, delay: 0.5 });
      tone({ from: 2093, dur: 0.5, type: 'sine', gain: 0.08, delay: 0.62 });
    },
  };

  function play(name) {
    if (!soundOn || !SFX[name]) return;
    try { SFX[name](); } catch (e) { /* audio is optional */ }
  }

  // ---- background music: a gentle, generative music-box loop ------------------

  const BPM = 76;
  const SCALE = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25]; // C major pentatonic, two octaves
  const CHORDS = [[130.81, 196.0], [110.0, 164.81], [87.31, 130.81], [98.0, 146.83]]; // C, Am, F, G roots + fifths
  let melodyIdx = 4;

  function scheduleMusic() {
    const spb = 60 / BPM / 2; // eighth notes
    while (nextNoteTime < ctx.currentTime + 0.25) {
      const bar = Math.floor(step / 8) % CHORDS.length;
      if (step % 8 === 0) {
        for (const f of CHORDS[bar]) {
          tone({ from: f, dur: spb * 7.5, type: 'sine', gain: 0.07, attack: 0.08, bus: musicBus, delay: nextNoteTime - ctx.currentTime });
        }
      }
      // play a note on most beats, wandering by small steps through the scale
      if (step % 2 === 0 || Math.random() < 0.35) {
        melodyIdx = Math.max(0, Math.min(SCALE.length - 1, melodyIdx + [-2, -1, -1, 0, 1, 1, 2][Math.floor(Math.random() * 7)]));
        tone({ from: SCALE[melodyIdx], dur: spb * 2.2, type: 'triangle', gain: 0.07, bus: musicBus, delay: nextNoteTime - ctx.currentTime });
      }
      nextNoteTime += spb;
      step++;
    }
  }

  function startMusic() {
    if (!ensure() || musicTimer) return;
    nextNoteTime = ctx.currentTime + 0.1;
    musicBus.gain.cancelScheduledValues(ctx.currentTime);
    musicBus.gain.setValueAtTime(musicBus.gain.value, ctx.currentTime);
    musicBus.gain.linearRampToValueAtTime(0.5, ctx.currentTime + 1.5);
    musicTimer = setInterval(scheduleMusic, 100);
    scheduleMusic();
  }

  function stopMusic() {
    if (!ctx || !musicTimer) return;
    clearInterval(musicTimer);
    musicTimer = null;
    musicBus.gain.cancelScheduledValues(ctx.currentTime);
    musicBus.gain.setValueAtTime(musicBus.gain.value, ctx.currentTime);
    musicBus.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.4);
  }

  function configure(settings) {
    soundOn = !!settings.sound;
    const wantMusic = !!settings.music;
    if (wantMusic !== musicOn) {
      musicOn = wantMusic;
      if (musicOn && ctx) startMusic();
      if (!musicOn) stopMusic();
    }
  }

  /** Call from any user gesture: unlocks audio and starts music if it's enabled. */
  function unlock() {
    if (!soundOn && !musicOn) return;
    ensure();
    if (musicOn) startMusic();
  }

  /** Pause music while the tab is hidden. */
  function setHidden(hidden) {
    if (!ctx) return;
    if (hidden) ctx.suspend().catch(() => {});
    else ctx.resume().catch(() => {});
  }

  const api = { play, configure, unlock, setHidden };
  root.WW = root.WW || {};
  root.WW.audio = api;
})(typeof window !== 'undefined' ? window : globalThis);
