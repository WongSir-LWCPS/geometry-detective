(function () {
  'use strict';
  const { $, $$, api, esc } = GD;
  $$('.logo-slot').forEach(e => (e.innerHTML = GD.logoSVG));
  $$('.logout').forEach(b => b.addEventListener('click', logout));
  async function logout() { await api('/api/teacher/logout', { method: 'POST' }).catch(() => {}); location.replace('/teacher-login.html'); }

  const code = 'LESSON'; // 只有一節固定課堂
  const fmt = ms => ms ? new Date(ms).toLocaleTimeString('zh-HK', { hour12: false }) : '';

  // ================= 控制台 =================
  $('#dashView').classList.remove('hidden');
  let L = null; // 課堂定義（含答案）
  let T = null; // 最新狀態
  let viewQ = null;
  let viewQManual = false;

  const act = async (type, extra = {}) => {
    try { await api(`/api/teacher/session/${code}/action`, { method: 'POST', body: { type, ...extra } }); }
    catch (err) { if (err.status === 401) return location.replace('/teacher-login.html'); GD.toast(err.message, true); }
  };

  $('#csv').href = `/api/teacher/session/${code}/export.csv`;
  $('#openProj').addEventListener('click', () => window.open('/project', 'gd_projector'));
  $$('.story-ctrls [data-act]').forEach(b => b.addEventListener('click', () => act(b.dataset.act)));

  $('#stagebar').addEventListener('click', e => {
    const b = e.target.closest('button[data-stage]');
    if (b && b.dataset.stage !== T.stage) act('setStage', { stage: b.dataset.stage });
  });

  $('#viewQ').addEventListener('change', e => { viewQ = e.target.value; viewQManual = true; renderAnswers(); });

  // 事件委派
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    const qid = b.dataset.q;
    switch (a) {
      case 'open': act('openQuestion', { qid }); viewQ = qid; viewQManual = false; break;
      case 'close': act('closeQuestion', { qid }); break;
      case 'show': act('showQuestion', { qid }); break;
      case 'hideQ': act('hideQuestion'); break;
      case 'reveal':
        if (await GD.confirm('公布答案？', '學生版面及投影畫面會顯示這題的參考答案，作答亦會關閉。', '公布答案', false)) act('revealAnswer', { qid });
        break;
      case 'unreveal': act('hideAnswer', { qid }); break;
      case 'view': viewQ = qid; viewQManual = true; renderAnswers(); break;
      case 'project': act('project', { group: b.dataset.g, qid, anonymous: b.dataset.anon === '1' }); break;
      case 'unproject': act('clearProject'); break;
      case 'clue': act('releaseClue'); break;
      case 'unclue': act('hideClue'); break;
      case 'prompt': act('setPrompt', { text: b.dataset.text }); break;
      case 'unprompt': act('setPrompt', { text: '' }); break;
      case 'scan': act('revealScan', { option: b.dataset.o }); break;
      case 'unscan': act('hideScan', { option: b.dataset.o }); break;
      case 'culprit':
        if (await GD.confirm('公布小偷身份？', '學生及投影畫面會顯示小偷是誰，並播放「破案」一幕。', '公布', false)) act('revealCulprit');
        break;
      case 'unculprit': act('hideCulprit'); break;
      case 'scene': act('gotoScene', { scene: b.dataset.i }); break;
      case 'group': showGroup(Number(b.dataset.g)); break;
    }
  });

  // ---------- 課堂管理 ----------
  $('#manage').addEventListener('click', () => {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `<div class="modal" style="max-width:560px"><h3>⚙ 課堂管理</h3>
      <div class="manage-list">
        <a class="btn" href="/api/teacher/session/${code}/export.csv">⬇ 匯出學生答案 CSV</a>
        <button class="btn btn-red" data-m="resetEliminations" type="button">🔄 重設所有小組的嫌疑人卡</button>
        <button class="btn btn-red" data-m="resetQuestions" type="button">🔄 重設題目及所有答案</button>
        <button class="btn btn-red" data-m="resetAll" type="button">🔄 重設整節課（回到情境引入）</button>
        <button class="btn btn-red" data-m="delete" type="button">🗑 清除所有學生資料（課堂完結後）</button>
        <button class="btn btn-ghost" data-m="logout" type="button">登出</button>
      </div><div class="actions"><button class="btn btn-ghost" data-m="close" type="button">關閉</button></div></div>`;
    document.body.appendChild(back);
    back.addEventListener('click', async e => {
      if (e.target === back) return back.remove();
      const m = e.target.getAttribute('data-m');
      if (!m) return;
      const texts = {
        resetEliminations: ['重設所有嫌疑人卡？', '所有小組的8張資料卡會回到「有嫌疑」狀態。'],
        resetQuestions: ['重設題目及答案？', '所有小組已提交的答案會被刪除（建議先匯出CSV），題目會回到未開放狀態。'],
        resetAll: ['重設整節課？', '階段、故事、線索、題目、答案及嫌疑人卡全部重設。學生不需要重新加入。'],
        delete: ['清除所有學生資料？', '所有答案及嫌疑人卡狀態會永久刪除，各組需要重新選擇組別。建議先匯出CSV。'],
      };
      if (m === 'close') return back.remove();
      if (m === 'logout') return logout();
      const [t, d] = texts[m];
      back.remove();
      if (!(await GD.confirm(t, d, '確定'))) return;
      if (m === 'delete') { await api('/api/teacher/session/' + code, { method: 'DELETE' }); GD.toast('已清除所有學生資料'); return; }
      await act(m);
      GD.toast('已完成');
    });
  });

  // ---------- 繪畫 ----------
  function render() {
    const s = T.session;
    $('#clsLine').textContent = `${s.className}班 · ${s.groupCount}組`;
    const joined = T.groups.filter(g => g.joined).length, online = T.groups.filter(g => g.online).length;
    $('#joinedPill').textContent = `已加入 ${joined}/${s.groupCount} 組 · 在線 ${online}`;
    document.title = `${s.className}班 · 教師控制台`;

    // 階段
    $('#stagebar').innerHTML = L.stages.map((st, i) => `<button type="button" data-stage="${st.id}" ${st.id === T.stage ? 'aria-current="step"' : ''}>${i + 1}. ${esc(st.label)}<small>${st.minutes}分鐘</small></button>`).join('');
    const st = L.stages.find(x => x.id === T.stage);

    // 故事預覽（與投影畫面相同）
    const P = T.projector;
    GD.renderStory($('#storyPreview'), P.story, { clue: P.stage.clue, culprit: P.culprit, scan: P.scan, suspects: L.suspects });
    $('#sceneNo').textContent = `第${T.story.scene + 1}/${T.story.scenes.length}幕 · ${T.story.playing ? '播放中' : '已暫停'}`;
    let dots = $('#storyPreview').nextElementSibling;
    if (!dots.classList.contains('scene-dots')) { dots = document.createElement('div'); dots.className = 'scene-dots'; $('#storyPreview').after(dots); }
    dots.innerHTML = T.story.scenes.map((_, i) => `<button type="button" data-a="scene" data-i="${i}" class="${i === T.story.scene ? 'on' : ''}" aria-label="第${i + 1}幕">${i + 1}</button>`).join('');

    // 線索
    const released = !!T.released[T.stage];
    $('#cluePanel').innerHTML = st.clue ? `<h2>🔎 線索 ${released ? '<span class="pill pill-teal">已公布</span>' : '<span class="pill pill-gray">未公布（學生看不到）</span>'}</h2>
      <div class="clue-preview">${esc(st.clue.title)}：${st.clue.text ? esc(st.clue.text) : ''}${st.clue.items ? '<ul>' + st.clue.items.map(i => `<li>${esc(i)}</li>`).join('') + '</ul>' : ''}</div>
      <div class="row-btns">${released ? '<button class="btn btn-sm btn-ghost" data-a="unclue" type="button">收回線索</button>' : '<button class="btn btn-gold" data-a="clue" type="button">📢 公布線索</button>'}</div>
      <p class="muted small" style="margin-bottom:0">學生任務：${esc(st.task)}</p>`
      : `<h2>🔎 線索</h2><p class="muted" style="margin:0">此階段沒有新線索。學生任務：${esc(st.task)}</p>`;

    // 特別控制：最後調查 / 結案報告
    let sp = '';
    if (T.stage === 'final') {
      const counts = {};
      T.groups.forEach(g => { const a = g.answers.q6; if (a) counts[a.answer.choice] = (counts[a.answer.choice] || 0) + 1; });
      sp = `<h2>📡 掃描器結果</h2><p class="muted small">各組選擇的問題（題目6）。公布後學生及投影畫面會看到掃描結果。</p>` + L.scanOptions.map(o => {
        const on = T.scanRevealed.includes(o.id);
        return `<div class="scan-row"><div><b>${o.id}. ${esc(o.text)}</b> → ${esc(o.reply)}<br><small class="${o.distinguishes ? 'yes' : 'no'}">${o.distinguishes ? '✓ 能分辨' : '✗ 不能分辨'}</small> · <small>${counts[o.id] || 0} 組選擇</small></div>
          ${on ? `<button class="btn btn-sm btn-ghost" data-a="unscan" data-o="${o.id}" type="button">收回</button>` : `<button class="btn btn-sm btn-teal" data-a="scan" data-o="${o.id}" type="button">公布結果</button>`}</div>`;
      }).join('');
    } else if (T.stage === 'report') {
      sp = `<h2>🏁 破案</h2>${T.culpritRevealed ? '<p>已公布小偷身份。</p><button class="btn btn-sm btn-ghost" data-a="unculprit" type="button">收回</button>' : '<p class="muted">學生提交結案報告後才公布。</p><button class="btn btn-gold btn-lg" data-a="culprit" type="button">🎉 公布小偷身份</button>'}`;
    }
    $('#special').innerHTML = sp;

    // 討論問題
    $('#promptPanel').innerHTML = `<h2>💬 討論問題（投影）</h2>` + st.prompts.map(p => `<div class="prompt-row ${T.prompt === p ? 'on' : ''}"><span>${esc(p)}</span>${T.prompt === p ? '<button class="btn btn-sm btn-ghost" data-a="unprompt" type="button">停止投影</button>' : `<button class="btn btn-sm btn-purple" data-a="prompt" data-text="${esc(p)}" type="button">📽 投影</button>`}</div>`).join('');

    // 題目
    const here = st.questionIds;
    const ordered = L.questions.slice().sort((a, b) => (here.includes(b.id) - here.includes(a.id)) || a.no - b.no);
    $('#qList').innerHTML = ordered.map(q => {
      const qs = T.questions[q.id];
      const n = T.groups.filter(g => g.answers[q.id]).length;
      const pill = qs.status === 'open' ? '<span class="pill pill-teal">● 作答中</span>' : qs.status === 'closed' ? '<span class="pill pill-red">已關閉</span>' : '<span class="pill pill-gray">未開放</span>';
      const isActive = T.activeQ === q.id;
      let btns = '';
      if (qs.status === 'open') btns += `<button class="btn btn-sm btn-red" data-a="close" data-q="${q.id}" type="button">⏹ 關閉作答</button>`;
      else btns += `<button class="btn btn-sm btn-teal" data-a="open" data-q="${q.id}" type="button">${qs.status === 'closed' ? '↺ 重新開放' : '▶ 開放作答'}</button>`;
      btns += qs.revealed ? `<button class="btn btn-sm btn-ghost" data-a="unreveal" data-q="${q.id}" type="button">收回答案</button>` : `<button class="btn btn-sm btn-gold" data-a="reveal" data-q="${q.id}" type="button">📢 公布答案</button>`;
      btns += isActive ? `<button class="btn btn-sm btn-ghost" data-a="hideQ" type="button">隱藏題目</button>` : `<button class="btn btn-sm btn-ghost" data-a="show" data-q="${q.id}" type="button">只顯示</button>`;
      btns += `<button class="btn btn-sm" data-a="view" data-q="${q.id}" type="button">查看答案 (${n})</button>`;
      return `<div class="q-row ${isActive ? 'active' : ''} ${here.includes(q.id) ? 'here' : ''}"><div class="qt">題目${q.no}：${esc(q.prompt)}<br><small>${typeLabel(q.type)} · ${n}/${T.session.groupCount} 組已提交 ${qs.revealed ? '· 已公布答案' : ''}</small></div><div>${pill}</div><div class="row-btns">${btns}</div></div>`;
    }).join('');

    // 答案
    if (!viewQManual || !viewQ) viewQ = T.activeQ || here[0] || viewQ || 'q1';
    renderAnswers();

    // 小組狀態
    $('#groupStatus').innerHTML = T.groups.map(g => `<button class="g-row" data-a="group" data-g="${g.group}" type="button">
      <span class="gname"><i class="online-dot ${g.online ? 'on' : ''}"></i>第${g.group}組</span>
      <span class="left">剩下${g.remaining}位</span>
      <span class="mini">${L.suspects.map((s, i) => `<img src="${s.image}" alt="${esc(s.name)}${g.elims[i] ? '（已排除）' : ''}" class="${g.elims[i] ? 'out' : ''}">`).join('')}</span></button>`).join('');

    // 教學提示
    $('#notes').innerHTML = `<h2>🧑‍🏫 教學提示（只有教師看到）</h2><p style="margin:0">${esc(st.teacherNotes)}</p>`;

    // 已開啟的小組詳細視窗
    const open = $('#groupModal');
    if (open) fillGroup(open, Number(open.dataset.g));
  }

  function typeLabel(t) { return { text: '簡短文字', multi: '多選題＋原因', tf: '是非題＋原因', scan: '選擇調查問題＋原因', report: '結案報告' }[t] || t; }

  function renderAnswers() {
    const q = L.questions.find(x => x.id === viewQ);
    $('#viewQ').innerHTML = L.questions.map(x => `<option value="${x.id}" ${x.id === viewQ ? 'selected' : ''}>題目${x.no}：${esc(x.prompt.slice(0, 18))}${x.prompt.length > 18 ? '…' : ''}</option>`).join('');
    if (!q) return;
    // 統計
    const tally = {};
    const opt = id => ((q.options || []).find(o => o.id === id) || {}).text || id;
    T.groups.forEach(g => {
      const a = g.answers[q.id];
      if (!a) return;
      (a.answer.choices || (a.answer.choice ? [a.answer.choice] : [])).forEach(c => (tally[c] = (tally[c] || 0) + 1));
    });
    const tallyHTML = Object.keys(tally).length ? `<div class="tally">${(q.options || []).filter(o => tally[o.id]).map(o => `<span>${esc(q.type === 'scan' ? o.id : o.text)}：<b>${tally[o.id]}</b></span>`).join('')}</div>` : '';
    const ref = `<div class="ref"><b>參考答案：</b>${q.answer.choices ? esc(q.answer.choices.map(opt).join('、')) + '。' : ''}${esc(q.answer.text)}</div>`;
    const rows = T.groups.map(g => {
      const a = g.answers[q.id];
      const proj = T.projected && T.projected.qid === q.id && String(T.projected.group) === String(g.group);
      return `<tr class="${proj ? 'projected' : ''}"><td><i class="online-dot ${g.online ? 'on' : ''}"></i>第${g.group}組</td>
        <td>${a ? `<div class="ans">${esc(a.display)}</div>${a.reason ? `<div class="why">原因：${esc(a.reason)}</div>` : ''}` : '<span class="muted">未提交</span>'}</td>
        <td class="time">${a ? fmt(a.updatedAt) + (a.edits ? `<br>修改${a.edits}次` : '') : ''}</td>
        <td>${a ? (proj ? '<button class="btn btn-sm btn-ghost" data-a="unproject" type="button">停止投影</button>' : `<div class="row-btns"><button class="btn btn-sm btn-purple" data-a="project" data-g="${g.group}" data-q="${q.id}" data-anon="0" type="button">📽 投影</button><button class="btn btn-sm" data-a="project" data-g="${g.group}" data-q="${q.id}" data-anon="1" type="button" title="投影時隱藏小組名稱">匿名投影</button></div>`) : ''}</td></tr>`;
    }).join('');
    const n = T.groups.filter(g => g.answers[q.id]).length;
    $('#answers').innerHTML = `<p style="margin:0 0 8px"><b>${n}/${T.groups.length}</b> 組已提交 · 未提交：${T.groups.filter(g => !g.answers[q.id]).map(g => g.group).join('、') || '—'}</p>${ref}${tallyHTML}
      <table class="ans-table"><thead><tr><th>小組</th><th>答案</th><th>時間</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  function showGroup(g) {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.id = 'groupModal';
    back.dataset.g = g;
    document.body.appendChild(back);
    back.addEventListener('click', e => { if (e.target === back || e.target.closest('[data-close]')) back.remove(); });
    fillGroup(back, g);
  }
  function fillGroup(back, g) {
    const grp = T.groups.find(x => x.group === g);
    if (!grp) return back.remove();
    back.innerHTML = `<div class="modal"><h3>第${g}組 · 仍有嫌疑：${grp.remaining} / 8 <span class="pill pill-gray">只供查看</span></h3>
      <div class="legend-bar" style="margin-bottom:10px"><span><i class="sw base"></i>藍綠色＝底</span><span><i class="sw side"></i>金黃色＝平面側面</span><span><i class="sw curve"></i>紫色＝曲面</span><span><i class="sw dash"></i>虛線＝看不見的邊</span></div>
      <div class="suspect-grid">${L.suspects.map((s, i) => GD.cardHTML(s, grp.elims[i], { button: false })).join('')}</div>
      <div class="actions"><button class="btn" data-close type="button">關閉</button></div></div>`;
  }

  // ---------- 連線 ----------
  api('/api/teacher/lesson').then(lesson => {
    L = lesson;
    GD.connect(`/api/teacher/session/${code}/stream`, {
      onState: s => { T = s; render(); },
      onStatus: s => GD.setConn($('#conn'), s),
      onAuthFail: () => location.replace('/teacher-login.html'),
      authCheck: () => api(`/api/teacher/session/${code}/state`),
    });
  }).catch(err => { if (err.status === 401) location.replace('/teacher-login.html'); else GD.toast(err.message, true); });
})();
