// 主畫面（投影）：故事場景佔滿畫面；題目、口頭提問及證據以大字顯示在畫面中間
// 教師控制台及「另開投影視窗」共用
(function () {
  'use strict';
  const GD = window.GD;
  const esc = GD.esc;
  const CLUE_IN_SCENE = ['record', 'mudprint', 'lab']; // 這些場景本身已顯示證據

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
    if (P.showShapes) {
      // 重温：8個立體圖形同時在投影及 iPad 顯示
      focus += `<div class="focus-card shapes-card"><div class="prompt-big">💬 ${esc(P.prompt || '各個立體圖形有甚麼特徵？')}</div>
        <div class="st-shapes">${(suspects || []).map(s => `<figure><img src="${s.image}" alt=""><figcaption>${esc(s.name)}</figcaption></figure>`).join('')}</div></div>`;
    } else if (q || P.prompt) {
      focus += '<div class="focus-card">';
      if (q) {
        const oral = q.type === 'oral';
        const tag = oral ? '<span class="tag oral">🗣️ 請口頭回答</span>'
          : q.status === 'open' ? '<span class="tag ipad">📱 請在 iPad 作答 · 已提交 <span class="prog"></span> 組</span>'
          : '<span class="tag done">作答已結束</span>';
        focus += `${tag}<div class="q-no">題目${q.no}</div><div class="q-big">${esc(q.prompt)}</div>`;
        if (q.figure === 'mud') focus += '<div class="mud-rect" aria-label="長方形泥印"></div>';
        if (!oral && q.options && (q.type === 'tf' || q.type === 'scan')) {
          focus += `<div class="q-opts">${q.options.map(o => `<span>${q.type === 'scan' ? esc(o.id) + '. ' : ''}${esc(o.text)}</span>`).join('')}</div>`;
        }
        if (q.revealed && q.correct) focus += `<div class="q-answer">📢 ${esc(q.correct.text)}</div>`;
        if (q.type === 'scan' && P.scan.length) focus += `<div class="q-scan">${P.scan.map(r => `<div>📡 ${esc(r.id)}. ${esc(r.text)} → <b>${esc(r.reply)}</b></div>`).join('')}</div>`;
      }
      if (P.prompt) focus += `<div class="prompt-big ${q ? 'sub' : ''}">💬 ${esc(P.prompt)}</div>`;
      focus += '</div>';
    }
    if (P.projected) focus += `<div class="proj-ans"><b>🕵️ ${esc(P.projected.label)}：</b>${esc(P.projected.answer)}</div>`;
    // 只在內容真正改變時才重新繪畫（避免每組提交答案時畫面閃動）
    const fEl = root.querySelector('.st-focus');
    if (fEl.dataset.html !== focus) { fEl.innerHTML = focus; fEl.dataset.html = focus; }
    const prog = fEl.querySelector('.prog');
    if (prog) prog.textContent = `${P.progress.submitted} / ${P.progress.joined}`;
    root.classList.toggle('focused', !!(q || P.prompt || P.showShapes));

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
