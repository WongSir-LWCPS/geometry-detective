(function () {
  'use strict';
  const { $, $$, api, esc } = GD;

  let me;
  try { me = JSON.parse(localStorage.getItem('gd_student') || 'null'); } catch (_) { me = null; }
  if (!me || !me.token) { location.replace('/'); return; }

  const H = { 'X-Group-Token': me.token };
  const PKEY = 'gd_pending_' + me.token.slice(-10);
  let suspects = [];
  let state = null;
  let pending = loadJSON(PKEY, {}); // 網絡中斷時未送出的排除操作 {id: bool}
  let mainKey = '';
  let draft = null, draftQ = null;
  let flash = null;
  let wasOnline = false;
  let knownCount = 0;
  let seenQ = null; // 學生最後看過的題目（用於「有新題目」提示）

  function loadJSON(k, d) { try { return JSON.parse(localStorage.getItem(k) || 'null') || d; } catch (_) { return d; } }
  function saveJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }

  $('#groupBox').textContent = me.label || me.group;

  $('#leave').addEventListener('click', async () => {
    if (await GD.confirm('更換組別？', '你們小組的資料不會被刪除。', '更換組別')) {
      localStorage.removeItem('gd_student');
      location.replace('/?new=1');
    }
  });

  // ---------- 切換版面：任務 ↔ 特徵簿 ----------
  function showBook(on) {
    $('#taskView').classList.toggle('hidden', on);
    $('#bookView').classList.toggle('hidden', !on);
    window.scrollTo(0, 0);
    if (!on && state) { seenQ = qSig(); updateNewQ(); }
  }
  $('#openBook').addEventListener('click', () => showBook(true));
  $('#closeBook').addEventListener('click', () => showBook(false));
  $('#newQ').addEventListener('click', () => showBook(false));
  const qSig = () => (state && state.question && state.question.status === 'open' ? state.question.id : null);
  function updateNewQ() {
    const sig = qSig();
    $('#newQ').classList.toggle('hidden', !sig || sig === seenQ);
  }

  // ---------- 嫌疑人特徵簿 ----------
  function elims() {
    const base = (state && state.elims) || suspects.map(() => false);
    return suspects.map((s, i) => (s.id in pending ? pending[s.id] : base[i]));
  }
  // 追捕共犯：小偷（三角柱）已落網，不再是嫌疑人
  const caughtId = () => (state && state.case2 && state.culprit ? state.culprit.id : null);
  function renderBook() {
    const el = elims();
    const caught = caughtId();
    const grid = $('#grid');
    if (!grid.children.length) {
      grid.innerHTML = suspects.map((s, i) => GD.cardHTML(s, el[i])).join('');
    } else {
      suspects.forEach((s, i) => {
        const c = grid.querySelector(`.card[data-id="${s.id}"]`);
        const out = el[i];
        const isCaught = s.id === caught;
        if (c.classList.contains('caught') !== isCaught) {
          c.classList.toggle('caught', isCaught);
          c.disabled = isCaught;
          c.querySelector('.badge').textContent = isCaught ? '已落網' : (out ? '沒有嫌疑' : '仍有嫌疑');
          if (isCaught) c.setAttribute('aria-label', `${s.name}：小偷，已落網`);
        }
        if (isCaught) return;
        if (c.classList.contains('out') !== out) {
          c.classList.toggle('out', out);
          c.setAttribute('aria-pressed', String(out));
          c.querySelector('.badge').textContent = out ? '沒有嫌疑' : '仍有嫌疑';
          c.setAttribute('aria-label', `${s.name}：${out ? '沒有嫌疑，再按一次恢復' : '仍有嫌疑，按一下標示沒有嫌疑'}`);
        }
      });
    }
    const pool = suspects.filter(s => s.id !== caught);
    const txt = `仍有嫌疑：${pool.filter(s => !el[suspects.indexOf(s)]).length} / ${pool.length}`;
    $('#count').textContent = txt;
    $('#bookCount').textContent = state && !state.bookOpen ? '完成重温後開放' : txt;
  }
  $('#grid').addEventListener('click', e => {
    const c = e.target.closest('.card');
    if (!c || c.classList.contains('caught')) return;
    const id = Number(c.dataset.id);
    if (state && (state.autoOut || []).includes(id)) return GD.toast('探長已公布：這位沒有嫌疑');
    const idx = suspects.findIndex(s => s.id === id);
    pending[id] = !elims()[idx];
    saveJSON(PKEY, pending);
    renderBook();
    flushPending();
  });
  let flushing = false;
  async function flushPending() {
    if (flushing) return;
    flushing = true;
    try {
      for (const [id, val] of Object.entries(pending)) {
        try {
          await api('/api/student/eliminate', { method: 'POST', headers: H, body: { suspectId: Number(id), eliminated: val } });
          if (pending[id] === val) { delete pending[id]; saveJSON(PKEY, pending); }
        } catch (err) {
          if (err.status === 401) return kicked();
          break; // 網絡問題：稍後再試
        }
      }
    } finally {
      flushing = false;
      if (Object.keys(pending).length) setTimeout(flushPending, 3000);
    }
  }

  // ---------- 已知線索 ----------
  function renderKnown() {
    const list = state.clues || [];
    $('#known').innerHTML = list.length
      ? list.map((c, i) => `<li class="${i >= knownCount ? 'new' : ''}">${esc(c)}</li>`).join('')
      : '<li class="none">暫時未有線索</li>';
    knownCount = list.length;
  }

  // ---------- 主要區域 ----------
  const draftKey = qid => `gd_draft_${me.group}_${qid}`;
  const emptyDraft = () => ({ choice: null, choices: [] });
  const fromAnswer = a => ({ choice: a.answer.choice || null, choices: a.answer.choices || [] });
  function sameAsSubmitted(q, d, a) {
    if (!a) return false;
    const x = fromAnswer(a);
    return x.choice === d.choice && JSON.stringify(x.choices.slice().sort()) === JSON.stringify(d.choices.slice().sort());
  }
  const cleanTitle = t => t.replace(/^[^一-鿿]+/, '');

  function renderHeader() {
    const st = state.stage;
    $('#stageTitle').textContent = '🔍 ' + (st.id === 'intro' ? '神秘寶石失竊案' : cleanTitle(st.title));
  }

  function renderMain(force) {
    const q = state.question;
    const key = q ? ['q', q.id, q.status, q.revealed, state.myAnswer ? state.myAnswer.updatedAt : 0, state.scan.length, !!state.culprit, !!state.case2].join('|')
      : ['s', state.stage.id, JSON.stringify(state.stage.clue), state.stage.task, state.scan.length, !!state.culprit, !!state.case2, state.showShapes, state.featureBook, state.discuss && state.discuss.startedAt, state.summary && state.summary.title].join('|');
    if (!force && key === mainKey) return;
    mainKey = key;
    const box = $('#main');
    if (q) return renderQuestion(box, q);
    draftQ = null;
    if (state.showShapes) return renderShapes(box);
    if (state.featureBook) return renderShapes(box, '一起完成嫌疑人特徵簿', '👀 請看大螢幕，回答探長的提問。完成後，探長會開放你們的「嫌疑人特徵簿」。');
    if (state.discuss) return renderDiscuss(box);
    if (state.summary) {
      const m = state.summary;
      box.innerHTML = `<div class="summary-s"><span class="tag-talk">💡 總結</span><h2 class="q-title">${esc(m.title)}</h2><p class="sum-text">${esc(m.text)}</p>${m.steps ? `<ol class="sum-steps">${m.steps.map(t => `<li>${esc(t)}</li>`).join('')}</ol>` : ''}</div>`;
      return;
    }
    renderStage(box);
  }

  function extras() {
    let h = '';
    if (state.scan.length) h += `<div class="scan-list"><div>📡 掃描結果</div>${state.scan.map(r => `<div>${esc(r.id)}. ${esc(r.text)} → <b>${esc(r.reply)}</b></div>`).join('')}</div>`;
    if (state.culprit && !state.case2) h += `<div class="culprit-banner">🎉 真相大白！小偷就是 ${esc(state.culprit.name)}！</div>`;
    return h;
  }

  // 重温：8個立體圖形（只有圖形及名稱，特徵由學生口頭說出）
  function renderShapes(box, title, note) {
    box.innerHTML = `<h2 class="shapes-title">${esc(title || state.prompt || '各個立體圖形有甚麼特徵？')}</h2>
      <div class="shapes-grid">${suspects.map(s => `<figure><img src="${s.image}" alt=""><figcaption>${esc(s.name)}</figcaption></figure>`).join('')}</div>
      <p class="shapes-note">${esc(note || '🗣️ 請和組員討論，準備說出它們的特徵。')}</p>`;
  }

  // 小組討論（與大螢幕同步倒數）
  let discussTimer = null;
  function renderDiscuss(box) {
    const d = state.discuss;
    const end = d.startedAt + d.seconds * 1000 + (Date.now() - state.serverNow);
    box.innerHTML = `<div class="discuss"><span class="tag-talk">🗣️ 小組討論</span><h2 class="q-title">${esc(d.text)}</h2>${d.seconds ? '<div class="d-timer" id="dTimer"></div>' : ''}<p class="shapes-note">請和組員討論，準備說出你們的想法。</p></div>`;
    clearInterval(discussTimer);
    if (!d.seconds) return;
    const tick = () => {
      const el = $('#dTimer');
      if (!el) return clearInterval(discussTimer);
      const left = Math.ceil((end - Date.now()) / 1000);
      el.textContent = left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '時間到！';
      el.classList.toggle('up', left <= 0);
    };
    tick();
    discussTimer = setInterval(tick, 500);
  }

  function renderStage(box) {
    const st = state.stage;
    let h = `<div class="stage-name">📍 ${esc(st.place)}</div>`;
    if (st.clue) {
      h += `<div class="evidence-card"><div class="lbl">🔎 ${esc(st.clue.title)}</div>${st.clue.text ? `<div class="txt">${esc(st.clue.text)}</div>` : ''}${st.clue.items ? '<ul>' + st.clue.items.map(i => `<li>${esc(i)}</li>`).join('') + '</ul>' : ''}</div>`;
    } else if (st.hasClue) {
      h += '<p class="waiting-big">🕵️ 探長正在搜集證據，請留意大螢幕……</p>';
    } else {
      h += `<p class="waiting-big">${esc(cleanTitle(st.title))}<br><small>請留意大螢幕的故事。</small></p>`;
    }
    if (st.task) h += `<div class="task-line">任務：${esc(st.task)}</div>`;
    h += extras();
    h += '<p class="wait-q">⏳ 請等待探長開放題目</p>';
    box.innerHTML = h;
  }

  function renderQuestion(box, q) {
    const a = state.myAnswer;
    let h = '';
    if (q.type === 'oral') {
      h += `<div class="q-status"><span class="pill" style="background:#e9ddff;color:#3b1d94">🗣️ 口頭回答</span></div><h2 class="q-title">${esc(q.prompt)}</h2>`;
      if (q.figure === 'mud') h += '<div class="q-figure"><div class="mud" role="img" aria-label="四邊形泥印"></div></div>';
      h += '<p class="oral-hint">請和組員討論，準備舉手說出你的答案和原因。</p>';
      if (q.revealed && q.correct) h += `<div class="reveal"><b>📢 探長公布：</b><br>${esc(q.correct.text)}</div>`;
      box.innerHTML = h + extras();
      return;
    }
    if (draftQ !== q.id) {
      draftQ = q.id;
      draft = loadJSON(draftKey(q.id), null) || (a ? fromAnswer(a) : emptyDraft());
    }
    const d = draft;
    const open = q.status === 'open';
    const imgOf = id => { const o = (q.options || []).find(x => x.id === id); return o && o.image ? `<img src="${o.image}" alt="">` : ''; };
    const ch = (attr, id, on, text, cls = '') => { const im = imgOf(id); return `<button type="button" class="choice ${cls}${im ? ' with-img' : ''}" ${attr}="${esc(id)}" aria-pressed="${on}">${im}<span>${esc(text)}</span></button>`; };
    h += `<div class="q-status">${open ? '<span class="pill" style="background:#d8f5ef;color:#0f766e">● 正在作答</span>' : q.status === 'ready' ? '<span class="pill" style="background:#fff3c4;color:#8a5a00">⏳ 請先看題目，等老師說「開始」</span>' : q.status === 'idle' ? '<span class="pill" style="background:#ece6f7;color:#5b4a7a">未開放作答</span>' : '<span class="pill" style="background:#fde2e7;color:#be123c">作答已結束</span>'}</div>`;
    h += `<h2 class="q-title">${esc(q.prompt)}</h2>`;
    if (q.figure === 'mud') h += '<div class="q-figure"><div class="mud" role="img" aria-label="四邊形泥印"></div></div>';
    if (q.compare) h += `<div class="cmp-student">${GD.compareHTML(q.compare)}</div>`;
    if (q.clue) h += `<div class="evidence-card"><div class="lbl">🔎 ${esc(q.clue.title)}</div><ul>${q.clue.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`;
    if (q.testimony) h += '<p class="pick-hint">用特徵簿核對證詞，可以選多於一個</p>';
    h += `<fieldset ${open ? '' : 'disabled'}>`;
    if (q.type === 'tf') h += `<div class="choices">${q.options.map(o => ch('data-single', o.id, d.choice === o.id, o.text)).join('')}</div>`;
    if (q.testimony) h += `<div class="choices testimony">${q.options.map(o => `<button type="button" class="choice multi say-choice" data-multi="${esc(o.id)}" aria-pressed="${d.choices.includes(o.id)}"><img src="${o.image}" alt=""><span><b>${esc(o.text)}</b><q>${esc(o.say)}</q></span></button>`).join('')}</div>`;
    else if (q.type === 'multi') h += `<p class="pick-hint">可以選多於一個</p><div class="choices img-grid">${q.options.map(o => ch('data-multi', o.id, d.choices.includes(o.id), o.text, 'multi')).join('')}</div>`;
    if (q.type === 'scan') h += `<div class="choices left">${q.options.map(o => ch('data-single', o.id, d.choice === o.id, `${o.id}. ${o.text}`, 'small')).join('')}</div>`;
    if (q.type === 'report') h += `<div class="choices img-grid">${q.options.map(o => ch('data-single', o.id, d.choice === o.id, o.text)).join('')}</div>`;
    h += '</fieldset>';
    if (open) h += '<div class="submit-wrap"><button type="button" class="btn-teal3d" id="submitBtn">➤ 提交答案</button></div>';
    h += '<div id="ansMsg"></div>';
    if (q.revealed && q.correct) h += `<div class="reveal"><b>📢 探長公布：</b><br>${esc(q.correct.text)}</div>`;
    if (q.ranking) {
      const mine = q.ranking.indexOf(state.groupLabel);
      h += `<div class="rank-box">🏆 最快破案：${q.ranking.length ? q.ranking.slice(0, 3).map((g, i) => `${['🥇', '🥈', '🥉'][i]} ${esc(g)}`).join('　') : '沒有組別答對'}${mine >= 0 ? `<br><small>你們是第 ${mine + 1} 個答對的組別！</small>` : ''}</div>`;
    }
    h += extras();
    box.innerHTML = h;
    updateMsg();
  }

  function updateMsg() {
    const box = $('#ansMsg');
    const q = state && state.question;
    if (!box || !q) return;
    const a = state.myAnswer;
    if (flash && flash.q === q.id && flash.err) { box.innerHTML = `<div class="msg-err">${esc(flash.err)}</div>`; return; }
    if (!a) { box.innerHTML = ''; return; }
    if (q.status === 'open' && !sameAsSubmitted(q, draft, a)) box.innerHTML = '<div class="msg-warn">✏️ 你修改了答案，記得再按「提交答案」。</div>';
    else box.innerHTML = `<div class="msg-ok">✅ 答案已成功提交！${q.status === 'open' ? '<br><small>探長關閉題目前，你仍可以修改答案。</small>' : ''}</div>`;
  }

  const main = $('#main');
  main.addEventListener('click', e => {
    const q = state && state.question;
    if (!q || q.status !== 'open') return;
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.multi) {
      const id = t.dataset.multi;
      draft.choices = draft.choices.includes(id) ? draft.choices.filter(x => x !== id) : draft.choices.concat(id);
      t.setAttribute('aria-pressed', String(draft.choices.includes(id)));
    } else if (t.dataset.single) {
      draft.choice = t.dataset.single;
      $$('[data-single]', main).forEach(b => b.setAttribute('aria-pressed', String(b === t)));
    } else if (t.id === 'submitBtn') {
      return submit();
    } else return;
    saveJSON(draftKey(q.id), draft);
    flash = null;
    updateMsg();
  });
  let submitting = false;
  async function submit() {
    if (submitting) return;
    const q = state.question, d = draft;
    const answer = q.type === 'multi' ? { choices: d.choices } : { choice: d.choice };
    submitting = true;
    const btn = $('#submitBtn');
    if (btn) { btn.disabled = true; btn.textContent = '提交中…'; }
    try {
      const r = await api('/api/student/answer', { method: 'POST', headers: H, body: { questionId: q.id, answer, clientId: Math.random().toString(36).slice(2) + Date.now() } });
      flash = null;
      state.myAnswer = r.answer;
      try { localStorage.removeItem(draftKey(q.id)); } catch (_) {}
      draft = fromAnswer(r.answer);
      renderMain(true);
      GD.toast('答案已成功提交！');
    } catch (err) {
      if (err.status === 401) return kicked();
      flash = { q: q.id, err: err.status ? err.message : '未能提交，請檢查網絡後再按一次。' };
      if (err.status === 409) renderMain(true); else updateMsg();
    } finally {
      submitting = false;
      const b = $('#submitBtn');
      if (b) { b.disabled = false; b.textContent = '➤ 提交答案'; }
    }
  }

  function kicked() {
    localStorage.removeItem('gd_student');
    try { localStorage.removeItem(LKEY); localStorage.removeItem(PKEY); } catch (_) {}
    location.replace('/?new=1&msg=' + encodeURIComponent('老師已重設課堂，請重新選擇組別。'));
  }

  // ---------- 即時連線 ----------
  // 伺服器重新啟動後（資料消失），自動補回本組的特徵簿排除狀態
  const LKEY = 'gd_last_' + me.group;
  function recoverAfterRestart(s) {
    const saved = loadJSON(LKEY, null);
    if (saved && saved.boot && saved.boot !== s.boot && !!saved.case2 === !!s.case2 && s.elims.every(x => !x) && Array.isArray(saved.elims) && saved.elims.some(x => x)) {
      saved.elims.forEach((v, i) => { if (v && suspects[i]) pending[suspects[i].id] = true; });
      saveJSON(PKEY, pending);
      flushPending();
    }
  }

  let bookCmdSeen = null;
  function onState(s) {
    const prevQ = state && state.question && state.question.id;
    // 追捕共犯：新案件，特徵簿重新開始
    if (state && !!state.case2 !== !!s.case2) {
      pending = {}; saveJSON(PKEY, pending);
      if (s.case2) GD.toast('🚨 新案件！特徵簿已重新開始');
    }
    $('#case2Banner').classList.toggle('hidden', !s.case2);
    // 老師控制打開／收起特徵簿（只理會新的指令）
    const cmd = s.bookCmd;
    if (cmd && (!state || !state.bookCmd || state.bookCmd.at !== cmd.at) && bookCmdSeen !== cmd.at) {
      bookCmdSeen = cmd.at;
      if (state && s.bookOpen) setTimeout(() => showBook(cmd.open), 0);
    }
    if (state && state.question && s.question && state.question.id === s.question.id && state.question.status === 'ready' && s.question.status === 'open') GD.toast('▶ 開始作答！');
    recoverAfterRestart(s);
    state = s;
    if (!s.question || s.question.id !== prevQ) flash = null;
    if ($('#bookView').classList.contains('hidden')) seenQ = qSig();
    renderHeader();
    renderKnown();
    const open = !!s.bookOpen;
    $('#openBook').disabled = !open;
    $('#openBook .lbl').textContent = open ? '嫌疑人特徵簿' : '🔒 嫌疑人特徵簿';
    if (!open && !$('#bookView').classList.contains('hidden')) showBook(false);
    renderBook();
    renderMain(false);
    updateNewQ();
    saveJSON(LKEY, { boot: s.boot, case2: !!s.case2, elims: elims() });
  }

  api('/api/suspects').then(r => {
    suspects = r.suspects;
    renderBook();
    GD.connect('/api/student/stream?t=' + encodeURIComponent(me.token), {
      onState,
      onStatus: st => {
        GD.setConn($('#conn'), st);
        if (st === 'online') wasOnline = true;
        $('#offline').classList.toggle('hidden', st === 'online' || !wasOnline);
        if (st === 'online' && Object.keys(pending).length) flushPending();
      },
      onEnded: kicked,
      onAuthFail: kicked,
      authCheck: () => api('/api/student/state', { headers: H }),
    });
  }).catch(() => setTimeout(() => location.reload(), 3000));
})();
