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

  $('#groupBox').textContent = `第${me.group}組`;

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
  function renderBook() {
    const el = elims();
    const grid = $('#grid');
    if (!grid.children.length) {
      grid.innerHTML = suspects.map((s, i) => GD.cardHTML(s, el[i])).join('');
    } else {
      suspects.forEach((s, i) => {
        const c = grid.querySelector(`.card[data-id="${s.id}"]`);
        const out = el[i];
        if (c.classList.contains('out') !== out) {
          c.classList.toggle('out', out);
          c.setAttribute('aria-pressed', String(out));
          c.querySelector('.badge').textContent = out ? '沒有嫌疑' : '仍有嫌疑';
          c.setAttribute('aria-label', `${s.name}：${out ? '沒有嫌疑，再按一次恢復' : '仍有嫌疑，按一下標示沒有嫌疑'}`);
        }
      });
    }
    const txt = `仍有嫌疑：${el.filter(x => !x).length} / ${suspects.length}`;
    $('#count').textContent = txt;
    $('#bookCount').textContent = txt;
  }
  $('#grid').addEventListener('click', e => {
    const c = e.target.closest('.card');
    if (!c) return;
    const id = Number(c.dataset.id);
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
  const emptyDraft = () => ({ choice: null, choices: [], evidence: [], text: '', reason: '' });
  const fromAnswer = a => ({ choice: a.answer.choice || null, choices: a.answer.choices || [], evidence: a.answer.evidence || [], text: a.answer.text || '', reason: a.reason || '' });
  function sameAsSubmitted(q, d, a) {
    if (!a) return false;
    const x = fromAnswer(a);
    return JSON.stringify([x.choice, x.choices.slice().sort(), x.evidence.slice().sort(), x.text.trim(), x.reason.trim()]) ===
      JSON.stringify([d.choice, d.choices.slice().sort(), d.evidence.slice().sort(), d.text.trim(), q.withReason ? d.reason.trim() : '']);
  }
  const cleanTitle = t => t.replace(/^[^一-鿿]+/, '');

  function renderHeader() {
    const st = state.stage;
    $('#stageTitle').textContent = '🔍 ' + (st.id === 'intro' ? '神秘寶石失竊案' : cleanTitle(st.title));
  }

  function renderMain(force) {
    const q = state.question;
    const key = q ? ['q', q.id, q.status, q.revealed, state.myAnswer ? state.myAnswer.updatedAt : 0, state.scan.length, !!state.culprit].join('|')
      : ['s', state.stage.id, JSON.stringify(state.stage.clue), state.stage.task, state.scan.length, !!state.culprit].join('|');
    if (!force && key === mainKey) return;
    mainKey = key;
    const box = $('#main');
    if (q) return renderQuestion(box, q);
    draftQ = null;
    renderStage(box);
  }

  function extras() {
    let h = '';
    if (state.scan.length) h += `<div class="scan-list"><div>📡 掃描結果</div>${state.scan.map(r => `<div>${esc(r.id)}. ${esc(r.text)} → <b>${esc(r.reply)}</b></div>`).join('')}</div>`;
    if (state.culprit) h += `<div class="culprit-banner">🎉 真相大白！小偷就是 ${esc(state.culprit.name)}！</div>`;
    return h;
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
    if (draftQ !== q.id) {
      draftQ = q.id;
      draft = loadJSON(draftKey(q.id), null) || (a ? fromAnswer(a) : emptyDraft());
    }
    const d = draft;
    const open = q.status === 'open';
    const ch = (attr, id, on, text, cls = '') => `<button type="button" class="choice ${cls}" ${attr}="${esc(id)}" aria-pressed="${on}">${esc(text)}</button>`;
    let h = `<div class="q-status">${open ? '<span class="pill pill-teal" style="background:#d8f5ef;color:#0f766e">● 正在作答</span>' : q.status === 'idle' ? '<span class="pill" style="background:#ece6f7;color:#5b4a7a">未開放作答</span>' : '<span class="pill" style="background:#fde2e7;color:#be123c">作答已關閉</span>'}</div>`;
    h += `<h2 class="q-title">${esc(q.prompt)}</h2>`;
    if (q.figure === 'mud') h += '<div class="q-figure"><div class="mud" role="img" aria-label="四邊形泥印"></div></div>';
    h += `<fieldset ${open ? '' : 'disabled'}>`;
    if (q.type === 'tf') h += `<div class="choices">${q.options.map(o => ch('data-single', o.id, d.choice === o.id, o.text)).join('')}</div>`;
    if (q.type === 'multi') h += `<div class="choices">${q.options.map(o => ch('data-multi', o.id, d.choices.includes(o.id), o.text, 'multi small')).join('')}</div>`;
    if (q.type === 'scan') h += `<div class="choices left">${q.options.map(o => ch('data-single', o.id, d.choice === o.id, `${o.id}. ${o.text}`, 'small')).join('')}</div>`;
    if (q.type === 'report') {
      h += `<div class="sub-h">① 小偷是誰？</div><div class="choices left">${q.options.map(o => ch('data-single', o.id, d.choice === o.id, o.text, 'small')).join('')}</div>
        <div class="sub-h">② 有甚麼證據？（可選多項）</div><div class="choices left">${q.evidence.map(e => ch('data-ev', e.id, d.evidence.includes(e.id), e.text, 'multi small')).join('')}</div>`;
    }
    const field = q.type === 'text' ? 'text' : 'reason';
    if (q.type === 'text' || q.withReason) {
      h += `<div class="reason-label">${q.type === 'text' ? '寫下你的想法' : '說說你的理由'}</div>
        <textarea class="reason-box" data-f="${field}" maxlength="200" rows="2" placeholder="${esc((q.frames || [])[0] || '我認為……，因為……')}">${esc(d[field])}</textarea>
        <div class="helpers">${(q.frames || []).map(f => `<button type="button" class="helper frame" data-ins="${esc(f)}">${esc(f)}</button>`).join('')}${(q.words || []).map(w => `<button type="button" class="helper" data-ins="${esc(w)}">${esc(w)}</button>`).join('')}</div>`;
    }
    h += '</fieldset>';
    if (open) h += '<div class="submit-wrap"><button type="button" class="btn-teal3d" id="submitBtn">➤ 提交答案</button></div>';
    h += '<div id="ansMsg"></div>';
    if (q.revealed && q.correct) {
      h += `<div class="reveal"><b>📢 探長公布：</b><br>${esc(q.correct.text)}</div>`;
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
    if (!a) { box.innerHTML = q.status === 'closed' ? '<div class="msg-warn">你們沒有提交這題的答案。</div>' : ''; return; }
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
    } else if (t.dataset.ev) {
      const id = t.dataset.ev;
      draft.evidence = draft.evidence.includes(id) ? draft.evidence.filter(x => x !== id) : draft.evidence.concat(id);
      t.setAttribute('aria-pressed', String(draft.evidence.includes(id)));
    } else if (t.dataset.ins) {
      const ta = $('textarea.reason-box', main);
      if (!ta) return;
      const pos = document.activeElement === ta && typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length;
      ta.value = (ta.value.slice(0, pos) + t.dataset.ins + ta.value.slice(pos)).slice(0, 200);
      draft[ta.dataset.f] = ta.value;
    } else if (t.id === 'submitBtn') {
      return submit();
    } else return;
    saveJSON(draftKey(q.id), draft);
    flash = null;
    updateMsg();
  });
  main.addEventListener('input', e => {
    const ta = e.target.closest('textarea');
    if (!ta || !draft || !state.question) return;
    draft[ta.dataset.f] = ta.value;
    saveJSON(draftKey(state.question.id), draft);
    flash = null;
    updateMsg();
  });

  let submitting = false;
  async function submit() {
    if (submitting) return;
    const q = state.question, d = draft;
    const answer = q.type === 'text' ? { text: d.text } : q.type === 'multi' ? { choices: d.choices } : q.type === 'report' ? { choice: d.choice, evidence: d.evidence } : { choice: d.choice };
    submitting = true;
    const btn = $('#submitBtn');
    if (btn) { btn.disabled = true; btn.textContent = '提交中…'; }
    try {
      const r = await api('/api/student/answer', { method: 'POST', headers: H, body: { questionId: q.id, answer, reason: d.reason, clientId: Math.random().toString(36).slice(2) + Date.now() } });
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
    location.replace('/?new=1&msg=' + encodeURIComponent('老師已重設課堂，請重新選擇組別。'));
  }

  // ---------- 即時連線 ----------
  function onState(s) {
    const prevQ = state && state.question && state.question.id;
    state = s;
    if (!s.question || s.question.id !== prevQ) flash = null;
    if ($('#bookView').classList.contains('hidden')) seenQ = qSig();
    renderHeader();
    renderKnown();
    renderBook();
    renderMain(false);
    updateNewQ();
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
