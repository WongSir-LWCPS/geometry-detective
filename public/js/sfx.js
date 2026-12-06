// 音效：以 Web Audio 即時合成（不需要下載音效檔），只在教師控制台播放
(function () {
  'use strict';
  const GD = window.GD;
  const KEY = 'gd_sfx_on';
  let ctx = null, master = null;

  function ac() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.9; // 課室投影喇叭：音量較大
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  // 瀏覽器要求先有一次點擊才可發聲
  ['pointerdown', 'keydown'].forEach(ev => window.addEventListener(ev, () => ac(), { once: false, passive: true }));

  function tone(freq, start, dur, { type = 'sine', vol = 0.4, to = null, attack = 0.01 } = {}) {
    const c = ac(); if (!c) return;
    const t0 = c.currentTime + start;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  function noise(start, dur, vol = 0.2) {
    const c = ac(); if (!c) return;
    const t0 = c.currentTime + start;
    const buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.setValueAtTime(800, t0); f.frequency.exponentialRampToValueAtTime(3000, t0 + dur);
    g.gain.value = vol;
    src.buffer = buf; src.connect(f); f.connect(g); g.connect(master);
    src.start(t0);
  }

  const SOUNDS = {
    whoosh() { noise(0, 0.5, 0.35); },
    // 魔法閃光（星球、博物館、挑戰）
    sparkle() { [1319, 1568, 1760, 2093, 2637].forEach((f, i) => tone(f, i * 0.07, 0.5, { vol: 0.22 })); },
    // 懸疑（嫌疑人出場、結案報告）
    suspense() { [0, 0.45, 0.9].forEach((t, i) => tone(110 - i * 8, t, 0.4, { type: 'triangle', vol: 0.5, to: 60 })); tone(233, 1.2, 1.2, { type: 'sawtooth', vol: 0.08 }); },
    // 電腦提示聲（保安室、研究室）
    computer() { [880, 1320, 990, 1480, 1175].forEach((f, i) => tone(f, i * 0.11, 0.09, { type: 'square', vol: 0.12 })); },
    // 腳步聲（後門）
    footsteps() { [0, 0.35, 0.7, 1.05].forEach(t => { tone(90, t, 0.12, { type: 'triangle', vol: 0.5, to: 50 }); noise(t, 0.08, 0.15); }); },
    chime() { tone(784, 0, 0.6, { vol: 0.4 }); tone(1175, 0.12, 0.7, { vol: 0.32 }); },
    discover() { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.5, { type: 'triangle', vol: 0.4 })); },
    answer() { tone(659, 0, 0.3, { type: 'triangle', vol: 0.45 }); tone(988, 0.15, 0.6, { type: 'triangle', vol: 0.45 }); },
    powerDown() { tone(440, 0, 1.2, { type: 'sawtooth', vol: 0.25, to: 55 }); noise(0.9, 0.3, 0.2); },
    alarm() { for (let i = 0; i < 3; i++) { tone(880, i * 0.5, 0.25, { type: 'square', vol: 0.2 }); tone(660, i * 0.5 + 0.25, 0.25, { type: 'square', vol: 0.2 }); } },
    scan() { tone(300, 0, 0.8, { type: 'sine', vol: 0.35, to: 1200 }); tone(1200, 0.8, 0.2, { vol: 0.3 }); },
    fanfare() { [[523, 0], [659, 0.15], [784, 0.3], [1047, 0.45]].forEach(([f, t]) => tone(f, t, t === 0.45 ? 1 : 0.22, { type: 'triangle', vol: 0.45 })); tone(784, 0.45, 1, { type: 'triangle', vol: 0.3 }); },
    pop() { tone(600, 0, 0.14, { vol: 0.4, to: 900 }); },
    tick() { tone(1500, 0, 0.06, { type: 'square', vol: 0.1 }); },
    bell() { [0, 0.6].forEach(t => { tone(880, t, 1.2, { vol: 0.45 }); tone(1320, t, 1, { vol: 0.2 }); }); },
  };

  GD.sfx = {
    get on() { try { return localStorage.getItem(KEY) !== '0'; } catch (_) { return true; } },
    set on(v) { try { localStorage.setItem(KEY, v ? '1' : '0'); } catch (_) {} },
    play(name) { if (!this.on || !SOUNDS[name]) return; try { SOUNDS[name](); } catch (_) {} if (window.__sfxLog) window.__sfxLog.push(name); },
  };
})();
