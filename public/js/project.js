// 投影模式：只顯示故事、已公布線索、題目、教師選擇展示的答案
(function () {
  'use strict';
  const { $, api, esc } = GD;
  const code = 'LESSON';
  let suspects = [];
  let lastSide = '';

  $('#fs').addEventListener('click', () => {
    const d = document.documentElement;
    if (!document.fullscreenElement && d.requestFullscreen) d.requestFullscreen();
    else if (document.exitFullscreen) document.exitFullscreen();
  });

  function render(P) {
    $('#title').textContent = P.stage.title;
    $('#place').textContent = '📍 ' + P.stage.place;
    GD.renderStory($('#story'), P.story, { clue: P.stage.clue, culprit: P.culprit, scan: P.scan, suspects });

    let side = '';
    const c = P.stage.clue;
    if (c) side += `<div class="pcard clue"><span class="lbl">🔎 ${esc(c.title)}</span>${c.text ? esc(c.text) : ''}${c.items ? '<ul>' + c.items.map(i => `<li>${esc(i)}</li>`).join('') + '</ul>' : ''}</div>`;
    if (P.prompt) side += `<div class="pcard prompt"><span class="lbl">💬 探長提問</span>${esc(P.prompt)}</div>`;
    const q = P.question;
    if (q) {
      const opts = q.options && q.type !== 'multi' && q.type !== 'report' ? `<div class="opts">${q.options.map(o => `<span>${q.type === 'scan' ? esc(o.id) + '. ' : ''}${esc(o.text)}</span>`).join('')}</div>` : '';
      const oral = q.type === 'oral';
      const lbl = oral ? '🗣️ 口頭回答' : q.status === 'open' ? '📱 iPad 作答中' : '作答已結束';
      side += `<div class="pcard q"><span class="lbl">❓ 題目${q.no} · ${lbl}</span><div class="qtext">${esc(q.prompt)}</div>${oral ? '' : opts}
        ${!oral && q.status !== 'idle' ? `<div class="progress">已提交：${P.progress.submitted} / ${P.progress.joined} 組</div>` : ''}</div>`;
      if (q.revealed && q.correct) {
        const names = q.correct.choices ? q.correct.choices.map(id => (q.options.find(o => o.id === id) || {}).text).join('、') + '<br>' : '';
        side += `<div class="pcard reveal"><span class="lbl">📢 參考答案</span>${names}${esc(q.correct.text)}</div>`;
      }
    }
    if (P.projected) side += `<div class="pcard ans"><span class="lbl">🕵️ ${esc(P.projected.label)}的答案</span><div class="big">${esc(P.projected.answer)}</div>${P.projected.reason ? `<div>原因：${esc(P.projected.reason)}</div>` : ''}</div>`;
    if (P.scan.length) side += `<div class="pcard scan"><span class="lbl">📡 掃描結果</span>${P.scan.map(r => `<div>${esc(r.id)}. ${esc(r.text)} → <b>${esc(r.reply)}</b></div>`).join('')}</div>`;

    if (side !== lastSide) { $('#side').innerHTML = side; lastSide = side; }
    $('#main').classList.toggle('with-side', !!side);
  }

  api('/api/suspects').then(r => {
    suspects = r.suspects;
    GD.connect(`/api/project/${encodeURIComponent(code)}/stream`, {
      onState: render,
      onStatus: s => GD.setConn($('#conn'), s),
      onAuthFail: () => location.replace('/teacher-login.html'),
      authCheck: () => api('/api/teacher/me'),
    });
  });
})();
