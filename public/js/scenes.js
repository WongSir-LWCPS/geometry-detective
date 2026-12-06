// 故事場景：素材包背景圖 + HTML 文字疊加 + 輕量 CSS 動畫（可暫停、重播）
// 場景內容由伺服器提供；未公布的線索不會出現在 ctx 內。
(function () {
  'use strict';
  const GD = window.GD;
  const esc = GD.esc;
  const IMG = n => `/assets/scenes/${n}.webp`;
  const BG = {
    museum: IMG('01_museum_exterior'), jewel: IMG('02_missing_jewel'), security: IMG('03_security_room'),
    imprint: IMG('04_quadrilateral_imprint'), scanner: IMG('05_scanner'), recovered: IMG('06_jewel_recovered'),
  };

  const ribbon = (text, delay = 0.2, cls = '') => `<div class="ov-ribbon appear ${cls}" style="animation-delay:${delay}s">${esc(text)}</div>`;
  const evidence = (label, text, delay = 0.5) => `<div class="ov-evidence slide-up" style="animation-delay:${delay}s"><span>${esc(label)}</span>${esc(text)}</div>`;

  const detectiveSVG = '<img class="ov-detective appear" style="animation-delay:.3s" src="/assets/detective.svg" alt="探長">';

  // 每個場景：背景、鏡頭動作、疊加內容
  const SCENES = {
    planet: () => ({ bg: BG.museum, motion: 'm-zoomin', ov: ribbon('立體圖形星球博物館') }),
    museum: () => ({ bg: BG.museum, motion: 'm-zoomin-strong', ov: `<div class="ov-glow" style="left:50%;top:52%"></div>` }),
    blackout: () => ({ bg: BG.museum, motion: 'm-still', ov: `<div class="ov-dark"></div><div class="ov-big appear" style="animation-delay:1.4s">⚡ 停電！</div>` }),
    gemGone: () => ({ bg: BG.jewel, motion: 'm-zoomin', ov: `<div class="ov-alarm"></div>${ribbon('智慧寶石不見了！', 1.2, 'red')}` }),
    suspects: ctx => ({
      bg: BG.jewel, motion: 'm-still', dim: true,
      ov: `${ribbon('當晚進入博物館的8位居民', .1)}<div class="ov-lineup">${(ctx.suspects || []).map((s, i) => `<figure class="appear" style="animation-delay:${(.4 + i * .3).toFixed(1)}s"><img src="${s.image}" alt=""><figcaption>${esc(s.name)}</figcaption></figure>`).join('')}</div>
        <div class="ov-badge appear" style="animation-delay:3.2s">📹 閉路電視 ✕</div>`,
    }),
    detective: () => ({ bg: BG.museum, motion: 'm-still', dim: true, ov: `${detectiveSVG}<div class="ov-bubble appear" style="animation-delay:.9s">數學偵探們，<br>請協助調查！</div>` }),
    meeting: () => ({ bg: BG.scanner, motion: 'm-zoomin', ov: ribbon('偵探會議：計劃調查') }),
    security: () => ({ bg: BG.security, motion: 'm-pan', ov: '' }),
    record: ctx => ({
      bg: BG.security, motion: 'm-still', dim: true,
      ov: `<div class="ov-screen appear"><div class="t">保安紀錄 #0423</div>${ctx.clue ? `<div class="c slide-up" style="animation-delay:.6s">${esc(ctx.clue.text)}</div>` : '<div class="w blink">＊＊＊ 等待探長公布 ＊＊＊</div>'}</div>
        ${ctx.clue ? evidence('證據一', '沒有曲面', 1.2) : ''}`,
    }),
    backdoor: ctx => ({ bg: BG.imprint, motion: 'm-zoomin', hide: !ctx.clue, ov: ctx.clue ? '' : '<div class="ov-big q appear" style="animation-delay:.8s">？</div>' }),
    mudprint: ctx => ({
      bg: BG.imprint, motion: 'm-zoomin-strong', hide: !ctx.clue,
      ov: ctx.clue ? evidence('證據二', '有一個四邊形的面', .6) : '<div class="ov-big q appear">？</div>',
    }),
    lab: ctx => ({
      bg: BG.scanner, motion: 'm-zoomin', dim: !!ctx.clue,
      ov: ctx.clue ? evidence('證據三', '共有5個面', .8) : '<div class="ov-tag blink">掃描器資料修復中…</div>',
    }),
    scanner: ctx => {
      const sus = ctx.suspects || [];
      const a = sus.find(s => s.id === 1), b = sus.find(s => s.id === 6);
      const scan = (ctx.scan || []).slice(-3);
      return {
        bg: BG.scanner, motion: 'm-still', dim: true,
        ov: `${ribbon('掃描器只能再查詢 1 項資料！', .1)}<div class="ov-vs">${a ? `<figure class="appear" style="animation-delay:.4s"><img src="${a.image}" alt=""><figcaption>${esc(a.name)}</figcaption></figure>` : ''}<b class="appear" style="animation-delay:.8s">VS</b>${b ? `<figure class="appear" style="animation-delay:.6s"><img src="${b.image}" alt=""><figcaption>${esc(b.name)}</figcaption></figure>` : ''}</div>
          ${scan.length ? `<div class="ov-scan">${scan.map(r => `<div class="slide-up">📡 ${esc(r.id)}. ${esc(r.text)} → <b>${esc(r.reply)}</b></div>`).join('')}</div>` : ''}`,
      };
    },
    report: () => ({ bg: BG.security, motion: 'm-still', dim: true, ov: `${detectiveSVG}<div class="ov-file appear" style="animation-delay:.6s">📋 結案報告</div>` }),
    solved: ctx => ({
      bg: BG.recovered, motion: 'm-zoomout',
      ov: `${ribbon('成功破案！', .2, 'green')}${ctx.culprit ? `<figure class="ov-culprit appear" style="animation-delay:.8s"><img src="${ctx.culprit.image}" alt=""><figcaption>小偷：${esc(ctx.culprit.name)}</figcaption></figure>` : ''}`,
    }),
    interrogate: ctx => {
      const sus = (ctx.suspects || []).filter(s => [1, 2, 3, 6].includes(s.id));
      return {
        bg: BG.security, motion: 'm-still', dim: true,
        ov: `${ribbon('審問嫌疑人：誰在說謊？', .1)}<div class="ov-lineup four">${sus.map((s, i) => `<figure class="appear" style="animation-delay:${(.5 + i * .4).toFixed(1)}s"><img src="${s.image}" alt=""><figcaption>${esc(s.name)}</figcaption></figure>`).join('')}</div>
          <div class="ov-badge appear" style="animation-delay:2.4s">🎙️ 有人說謊！</div>`,
      };
    },
    accomplice: () => ({ bg: BG.museum, motion: 'm-zoomin', ov: `<div class="ov-alarm"></div>${ribbon('🚨 還有共犯！', 1, 'red')}<div class="ov-big q appear" style="animation-delay:2.2s">？</div>` }),
    accomplice2: () => ({ bg: BG.museum, motion: 'm-pan', dim: true, ov: `${ribbon('目擊證人：保安員', .2)}<div class="ov-bubble appear" style="animation-delay:1s">「它只有1個底！」</div>` }),
    accomplice3: () => ({ bg: BG.security, motion: 'm-zoomin', dim: true, ov: '<div class="ov-tag blink">📡 大門感應器紀錄讀取中…</div>' }),
    caught: ctx => {
      const a = (ctx.suspects || []).find(s => s.id === 7);
      return {
        bg: BG.recovered, motion: 'm-zoomout',
        ov: `${ribbon('成功捉拿共犯！', .2, 'green')}${a ? `<figure class="ov-culprit appear" style="animation-delay:.8s"><img src="${a.image}" alt=""><figcaption>共犯：${esc(a.name)}</figcaption></figure>` : ''}`,
      };
    },
    challenge: () => ({ bg: BG.museum, motion: 'm-still', dim: true, ov: `<div class="ov-star float">⭐<span>離堂挑戰</span></div>` }),
  };

  GD.sceneHTML = function (scene, ctx = {}, playing = false) {
    if (!scene) return '<div class="scene"></div>';
    const c = (SCENES[scene.type] || SCENES.planet)(ctx);
    const lines = scene.lines.map((t, i) => `<p style="animation-delay:${(.3 + i * 1.6).toFixed(1)}s">${esc(t)}</p>`).join('');
    return `<div class="scene${playing ? '' : ' paused'}" data-type="${esc(scene.type)}">
      <img class="scene-bg ${c.motion}${c.hide ? ' hide-clue' : ''}${c.dim ? ' dim' : ''}" src="${c.bg}" alt="" draggable="false">
      <div class="scene-ov">${c.ov}</div>
      <div class="narration">${lines}</div><span class="paused-tag">⏸ 已暫停</span></div>`;
  };

  // 更新場景：token 改變時重新播放；只改播放狀態時保留動畫進度
  GD.renderStory = function (el, story, ctx) {
    const scene = story.scenes[story.scene];
    const key = [story.token, story.scene, scene && scene.type, JSON.stringify(ctx.clue || null), (ctx.scan || []).length, !!ctx.culprit].join('|');
    if (el.dataset.key !== key) {
      el.dataset.key = key;
      el.innerHTML = GD.sceneHTML(scene, ctx, story.playing);
    } else {
      const sc = el.querySelector('.scene');
      if (sc) sc.classList.toggle('paused', !story.playing);
    }
  };
})();
