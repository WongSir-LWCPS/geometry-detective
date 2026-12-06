// 主畫面（投影）：故事場景佔滿畫面；題目、口頭提問及證據以大字顯示在畫面中間
// 教師控制台及「另開投影視窗」共用
(function () {
  'use strict';
  const GD = window.GD;
  const esc = GD.esc;
  const CLUE_IN_SCENE = ['record', 'mudprint', 'lab', 'caught']; // 這些場景本身已顯示證據

  const fmtTime = sec => `${Math.floor(sec / 60)}:${String(Math.max(0, sec % 60)).padStart(2, '0')}`;
  // 倒數計時：每0.25秒更新；時間到時觸發 gd-timer-end 事件（教師控制台會播放鐘聲）
  function tickTimers() {
    document.querySelectorAll('.timer[data-end]').forEach(t => {
      const left = Math.ceil((Number(t.dataset.end) - Date.now()) / 1000);
      if (left > 0) { t.textContent = fmtTime(left); t.classList.toggle('soon', left <= 10); }
      else if (!t.classList.contains('up')) {
        t.textContent = '時間到！'; t.classList.add('up'); t.classList.remove('soon');
        document.dispatchEvent(new CustomEvent('gd-timer-end'));
      }
    });
  }
  setInterval(tickTimers, 250);
  GD.tickTimers = tickTimers;
  GD.fmtTime = fmtTime;

  // 重温：嫌疑人特徵簿（答案由老師逐項顯示）
  const FIELDS = [
    ['baseCount', '底的數量', s => s.baseCount], ['baseShape', '底的形狀', s => s.baseShape],
    ['sideCount', '側面的數量', s => s.sideCount], ['sideShape', '側面的形狀', s => s.sideShape],
    ['totalFaces', '面的總數', s => s.totalFaces], ['hasCurvedSurface', '曲面', s => (s.hasCurvedSurface ? '有' : '沒有')],
  ];
  let endCache = {};
  let prevShown = null;
  function featureBookHTML(P, suspects) {
    const shown = new Set(P.featureRevealed || []);
    const before = prevShown || shown;
    prevShown = shown;
    return `<div class="fbook">${(suspects || []).map(s => {
      const all = FIELDS.every(([k]) => shown.has(`${s.id}:${k}`));
      return `<div class="fcard">
        <button type="button" class="fname" data-feat="${s.id}:*"><img src="${s.image}" alt=""><span class="fn"><span>${esc(s.name)}</span>${all ? '' : '<em class="fall">👁 顯示全部特徵</em>'}</span></button>
        <table>${FIELDS.map(([k, label, val]) => {
          const on = shown.has(`${s.id}:${k}`);
          const isNew = on && !before.has(`${s.id}:${k}`);
          return `<tr><td>${label}</td><td><button type="button" class="fval ${on ? 'on' : ''}${isNew ? ' new' : ''}" data-feat="${s.id}:${k}">${on ? esc(val(s)) : '？'}</button></td></tr>`;
        }).join('')}</table></div>`;
    }).join('')}</div>`;
  }

  GD.renderStage = function (root, P, suspects) {
    if (!root.dataset.ready) {
      root.innerHTML = `<div class="st-top"><span class="st-title"></span><span class="st-place"></span></div>
        <div class="st-main"><div class="st-story"></div><div class="st-focus"></div><div class="st-clue"></div></div>`;
      root.dataset.ready = '1';
    }
    root.querySelector('.st-title').textContent = P.stage.title;
    root.querySelector('.st-place').textContent = '📍 ' + P.stage.place;
    GD.renderStory(root.querySelector('.st-story'), P.story, { clue: P.stage.clue, culprit: P.culprit, scan: P.scan, suspects });

    // 中間：題目／口頭提問
    const q = P.question;
    let focus = '';
    if (P.featureBook) {
      focus += featureBookHTML(P, suspects);
    } else if (P.summary) {
      const m = P.summary;
      focus += `<div class="focus-card summary-card"><span class="tag oral">💡 總結</span><div class="sum-title">${esc(m.title)}</div><div class="sum-text">${esc(m.text)}</div>${m.steps ? `<ol class="sum-steps">${m.steps.map(t => `<li>${esc(t)}</li>`).join('')}</ol>` : ''}</div>`;
    } else if (P.discuss) {
      // 小組討論：倒數計時
      if (endCache.k !== P.discuss.startedAt) endCache = { k: P.discuss.startedAt, end: P.discuss.startedAt + P.discuss.seconds * 1000 + (Date.now() - P.serverNow) };
      const end = endCache.end;
      focus += `<div class="focus-card discuss-card"><span class="tag oral">🗣️ 小組討論</span>
        <div class="q-big">${esc(P.discuss.text)}</div>
        ${P.discuss.seconds ? `<div class="timer" data-end="${Math.round(end)}">${fmtTime(P.discuss.seconds)}</div>` : '<div class="discuss-note">請和組員討論，準備說出你們的想法。</div>'}</div>`;
    } else if (P.showShapes) {
      // 重温：8個立體圖形同時在投影及 iPad 顯示
      focus += `<div class="focus-card shapes-card"><div class="prompt-big">💬 ${esc(P.prompt || '各個立體圖形有甚麼特徵？')}</div>
        <div class="st-shapes">${(suspects || []).map(s => `<figure><img src="${s.image}" alt=""><figcaption>${esc(s.name)}</figcaption></figure>`).join('')}</div></div>`;
    } else if (q || P.prompt) {
      focus += '<div class="focus-card">';
      if (q) {
        const oral = q.type === 'oral';
        const tag = oral ? '<span class="tag oral">🗣️ 請口頭回答</span>'
          : q.status === 'ready' ? '<span class="tag wait">⏳ 請先看題目，等老師說「開始」</span>'
          : q.status === 'open' ? '<span class="tag ipad">📱 請在 iPad 作答 · 已提交 <span class="prog"></span> 組</span>'
          : '<span class="tag done">作答已結束</span>';
        focus += `${tag}<div class="q-no">${esc(q.label)}</div><div class="q-big">${esc(q.prompt)}</div>`;
        if (q.clue) focus += `<div class="q-clues">${q.clue.items.map(t => `<span>🔎 ${esc(t)}</span>`).join('')}</div>`;
        if (q.testimony) focus += `<div class="q-say">${q.options.map(o => `<figure><img src="${o.image}" alt=""><figcaption><b>${esc(o.text)}</b><q>${esc(o.say)}</q></figcaption></figure>`).join('')}</div>`;
        if (q.figure === 'mud') focus += '<div class="mud-rect" aria-label="長方形泥印"></div>';
        if (q.compare && !(q.revealed && q.ranking)) focus += `<div class="cmp-wrap">${GD.compareHTML(q.compare)}</div>`;
        if (!oral && q.options && (q.type === 'tf' || q.type === 'scan')) {
          focus += `<div class="q-opts">${q.options.map(o => `<span>${q.type === 'scan' ? esc(o.id) + '. ' : ''}${esc(o.text)}</span>`).join('')}</div>`;
        }
        if (q.revealed && q.correct) {
          const pics = (q.correct.choices || [q.correct.choice]).map(id => (q.options || []).find(o => o.id === id)).filter(o => o && o.image)
            .map(o => `<figure><img src="${o.image}" alt=""><figcaption>${esc(o.text)}</figcaption></figure>`).join('');
          focus += `<div class="q-answer"><b>📢 答案及解說</b>${pics ? `<div class="ans-pics">${pics}</div>` : ''}<div>${esc(q.correct.text)}</div></div>`;
          if (q.ranking) focus += `<div class="q-rank">🏆 最快破案：${q.ranking.length ? q.ranking.slice(0, 3).map((g, i) => `<span>${['🥇', '🥈', '🥉'][i]} ${esc(g)}</span>`).join('') : '沒有組別答對'}</div>`;
        }
        if (q.type === 'scan' && P.scan.length) focus += `<div class="q-scan">${P.scan.map(r => `<div>📡 ${esc(r.id)}. ${esc(r.text)} → <b>${esc(r.reply)}</b></div>`).join('')}</div>`;
      }
      if (P.prompt) focus += `<div class="prompt-big ${q ? 'sub' : ''}">💬 ${esc(P.prompt)}</div>`;
      if (P.compare && !q) focus += `<div class="cmp-wrap">${GD.compareHTML(P.compare)}</div>`;
      focus += '</div>';
    }
    if (P.projected) focus += `<div class="proj-ans"><b>🕵️ ${esc(P.projected.label)}：</b>${esc(P.projected.answer)}</div>`;
    // 只在內容真正改變時才重新繪畫（避免每組提交答案時畫面閃動）
    const fEl = root.querySelector('.st-focus');
    if (fEl.dataset.html !== focus) { fEl.innerHTML = focus; fEl.dataset.html = focus; }
    const prog = fEl.querySelector('.prog');
    if (prog) prog.textContent = `${P.progress.submitted} / ${P.progress.joined}`;
    root.classList.toggle('focused', !!(q || P.prompt || P.showShapes || P.featureBook || P.discuss || P.summary));
    root.classList.toggle('book-mode', !!P.featureBook);
    tickTimers();

    // 證據（場景本身未顯示時）
    const c = P.stage.clue;
    const sceneType = P.story.scenes[P.story.scene] && P.story.scenes[P.story.scene].type;
    let clue = '';
    if (c && !CLUE_IN_SCENE.includes(sceneType)) {
      clue = `<div class="clue-banner"><span>🔎 ${esc(c.title)}</span>${c.text ? esc(c.text) : ''}${c.items ? '<ul>' + c.items.map(i => `<li>${esc(i)}</li>`).join('') + '</ul>' : ''}</div>`;
    }
    const cEl = root.querySelector('.st-clue');
    if (cEl.dataset.html !== clue) { cEl.innerHTML = clue; cEl.dataset.html = clue; }
  };
})();
