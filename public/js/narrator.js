// 廣東話旁白：使用電腦內置的文字轉語音（Web Speech API，語言 zh-HK）
// 只在教師控制台（接駁投影機及喇叭的電腦）播放
(function () {
  'use strict';
  const GD = window.GD;
  const synth = window.speechSynthesis;
  const KEY = 'gd_tts_on';
  let voice = null;

  function pickVoice() {
    if (!synth) return null;
    const vs = synth.getVoices();
    const yue = vs.filter(v => /^(zh[-_]HK|yue)/i.test(v.lang) || /粵|廣東|Cantonese|Sinji/i.test(v.name));
    // 優先使用電腦內置（不用上網）的粵語語音
    voice = yue.find(v => v.localService) || yue[0] || null;
    return voice;
  }
  if (synth) { pickVoice(); synth.addEventListener && synth.addEventListener('voiceschanged', pickVoice); }

  // 令讀音更自然：例如「2C班」讀成「2C 班」
  const tidy = t => String(t).replace(/(\d)([A-Za-z])/g, '$1 $2').replace(/[「」]/g, '').replace(/……/g, '，');

  GD.narrator = {
    supported: !!synth,
    get on() { try { return localStorage.getItem(KEY) !== '0'; } catch (_) { return true; } },
    set on(v) { try { localStorage.setItem(KEY, v ? '1' : '0'); } catch (_) {} if (!v) this.stop(); },
    hasCantonese() { return !!(voice || pickVoice()); },
    stop() { if (synth) synth.cancel(); },
    pause() { if (synth && synth.speaking) synth.pause(); },
    resume() { if (synth && synth.paused) synth.resume(); },
    // 依次讀出多句
    say(lines) {
      if (!synth || !this.on) return;
      synth.cancel();
      const v = voice || pickVoice();
      lines.filter(Boolean).forEach(line => {
        const u = new SpeechSynthesisUtterance(tidy(line));
        u.lang = 'zh-HK';
        if (v) u.voice = v;
        u.rate = 0.9; // 較慢，適合小二學生
        u.pitch = 1;
        synth.speak(u);
      });
    },
  };
})();
