// 教師控制台：一部電腦同時控制及投影
// 上面是主畫面（學生在投影看到的內容），下面是控制列
(function () {
  'use strict';
  const { $, api, esc } = GD;
  const code = 'LESSON';
  let L = null, T = null, busy = false;

  const act = async (type, extra = {}) => {
    try { await api(`/api/teacher/session/${code}/action`, { method: 'POST', body: { type, ...extra } }); }
    catch (err) { if (err.status === 401) return location.replace('/teacher-login.html'); GD.toast(err.message, true); }
  };
  async function go(n) {
    if (busy || !L || n < 0 || n >= L.steps.length) return;
    busy = true;
    try { await act('goStep', { step: n }); } finally { setTimeout(() => (busy = false), 250); }
  }

  // ---------- 控制列 ----------
  $('#prev').addEventListener('click', () => go((T.step ?? 0) - 1));
  $('#next').addEventListener('click', () => {
    if ($('#next').dataset.goto) return go(Number($('#next').dataset.goto));
    if ($('#next').dataset.start) { // 題目等待中：先開始作答
      if (busy) return;
      busy = true;
      return act('startAnswer').finally(() => setTimeout(() => (busy = false), 250));
    }
    go(T.step == null ? 0 : T.step + 1);
  });
  const toggle = (pop, btn) => { const on = $(pop).classList.toggle('hidden'); $(btn).classList.toggle('on', !on); };
  $('#notesBtn').addEventListener('click', () => toggle('#notesPop', '#notesBtn'));
  // 重温特徵簿：點一下「？」顯示答案；點名稱顯示整張卡
  $('#stage').addEventListener('click', e => {
    const b = e.target.closest('[data-feat]');
    if (b) act('revealFeature', { key: b.dataset.feat });
  });

  // ---------- 廣東話旁白 ----------
  const N = GD.narrator;
  let speakKey = null, speakLines = [], warned = false;
  function updateTtsBtn() {
    const on = N.supported && N.on;
    $('#ttsBtn').classList.toggle('on', on);
    $('#ttsBtn').setAttribute('aria-pressed', String(on));
    $('#ttsBtn').firstChild.textContent = on ? '🔊' : '🔇';
    $('#ttsLabel').textContent = on ? '粵語旁白' : '旁白已關';
  }
  function warnNoVoice() {
    if (warned || !N.on || N.hasCantonese()) return;
    warned = true;
    GD.toast('這部電腦未有廣東話語音，請按說明書「廣東話旁白」一節安裝', true);
  }
  $('#ttsBtn').addEventListener('click', () => {
    if (!N.supported) return GD.toast('這個瀏覽器不支援語音，請使用 Chrome 或 Safari', true);
    N.on = !N.on;
    updateTtsBtn();
    if (N.on) { warnNoVoice(); N.say(speakLines); }
  });
  updateTtsBtn();

  // 音效：與旁白分開控制
  function updateSfxBtn() {
    const on = GD.sfx.on;
    $('#sfxBtn').classList.toggle('on', on);
    $('#sfxBtn').setAttribute('aria-pressed', String(on));
    $('#sfxBtn').firstChild.textContent = on ? '🔔' : '🔕';
    $('#sfxLabel').textContent = on ? '音效' : '音效已關';
  }
  $('#sfxBtn').addEventListener('click', () => {
    GD.sfx.on = !GD.sfx.on;
    updateSfxBtn();
    if (GD.sfx.on) GD.sfx.play('chime'); // 試聽
  });
  updateSfxBtn();

  // 決定這一刻應讀出甚麼：題目／提問，或故事旁白
  function narration(P) {
    const q = P.question;
    if (P.showShapes) return { key: 'shapes', lines: [P.prompt || '各個立體圖形有甚麼特徵？'] };
    if (P.summary) return { key: 'sum|' + P.summary.title, lines: [P.summary.title.replace(/「|」/g, ''), P.summary.text, ...(P.summary.steps || [])] };
    if (P.featureBook) return { key: 'book', lines: ['我們一起完成嫌疑人特徵簿。'] };
    if (P.discuss) return { key: 'discuss|' + P.discuss.startedAt, lines: ['小組討論：' + P.discuss.text] };
    if (q || P.prompt) {
      const lines = [];
      if (q && q.revealed && q.correct) {
        lines.push('答案及解說：' + q.correct.text);
        if (q.ranking && q.ranking.length) lines.push('最快破案的是' + q.ranking.slice(0, 3).join('、') + '！');
      } else if (q) {
        lines.push(`${q.label}：${q.prompt}`);
        if (q.testimony) q.options.forEach(o => lines.push(`${o.text}說：${o.say}`));
      }
      if (P.prompt) lines.push(P.prompt);
      return { key: `q|${q ? q.id + (q.status === 'ready' ? 'open' : q.status) + q.revealed : ''}|${P.prompt || ''}`, lines };
    }
    const sc = P.story.scenes[P.story.scene];
    if (!sc || !P.story.playing) return { key: speakKey, lines: speakLines };
    const c = P.stage.clue;
    const sKey = `s|${P.story.token}|${P.story.scene}|`;
    // 同一幕只是新公布線索：只讀線索，不重複整段故事
    const onlyClue = speakKey && speakKey.startsWith(sKey) && c && c.text && sc.type.startsWith('accomplice');
    const lines = onlyClue ? [] : sc.lines.slice();
    if (c && c.text && ['record', 'mudprint', 'lab', 'accomplice', 'accomplice2', 'accomplice3'].includes(sc.type)) lines.push(c.title + '：' + c.text);
    if (c && c.items && !['record', 'mudprint', 'lab'].includes(sc.type)) lines.push(c.title + '：' + c.items.join('，'));
    return { key: `s|${P.story.token}|${P.story.scene}|${c ? c.title : ''}`, lines };
  }
  function narrate(P, first, delay) {
    const n = narration(P);
    if (n.key === speakKey) return;
    speakKey = n.key; speakLines = n.lines;
    if (first) return; // 打開或重新整理頁面時不自動讀出
    warnNoVoice();
    const lines = speakLines;
    if (delay) setTimeout(() => { if (speakLines === lines) N.say(lines); }, delay);
    else N.say(lines);
  }

  // ---------- 音效 ----------
  let prev = null;
  // 每一幕故事都有音效
  const SCENE_SFX = {
    planet: 'sparkle', museum: 'sparkle', blackout: 'powerDown', gemGone: 'alarm', suspects: 'suspense', detective: 'chime',
    meeting: 'chime', security: 'computer', record: 'computer', backdoor: 'footsteps', mudprint: 'discover', lab: 'computer',
    scanner: 'scan', report: 'suspense', solved: 'fanfare', challenge: 'sparkle', interrogate: 'suspense', accomplice: 'alarm', accomplice2: 'footsteps', accomplice3: 'computer', caught: 'fanfare',
  };
  // 比較前後狀態，決定播放甚麼音效；回傳延遲旁白的毫秒數
  function soundFor(P, T) {
    const sc = P.story.scenes[P.story.scene] || {};
    const cur = {
      story: `${P.story.token}|${P.story.scene}`, scene: sc.type, clue: P.stage.clue ? P.stage.clue.title : '',
      q: P.question ? `${P.question.id}|${P.question.status}` : '', rev: !!(P.question && P.question.revealed),
      focus: `${!!P.showShapes}|${!!P.featureBook}|${P.discuss ? P.discuss.startedAt : ''}|${P.prompt || ''}|${P.summary ? P.summary.title : ''}`,
      feat: (P.featureRevealed || []).length,
      subs: T.groups.reduce((n, g) => n + Object.keys(g.answers).length, 0),
    };
    const p = prev; prev = cur;
    if (!p) return 0;
    let name = null;
    if (cur.rev && !p.rev) name = P.question.ranking ? 'fanfare' : 'answer';
    else if (cur.clue && cur.clue !== p.clue) name = 'discover';
    else if (cur.story !== p.story && SCENE_SFX[cur.scene]) name = SCENE_SFX[cur.scene];
    else if (cur.q !== p.q && cur.q) name = cur.q.endsWith('|open') && cur.q.split('|')[0] === p.q.split('|')[0] ? 'bell' : 'chime';
    else if (cur.focus !== p.focus) name = cur.focus.startsWith('false|false||') && !P.prompt ? 'whoosh' : 'chime';
    else if (cur.story !== p.story) name = 'whoosh';
    else if (cur.feat > p.feat) name = 'pop';
    else if (cur.subs > p.subs) name = 'tick';
    if (!name) return 0;
    GD.sfx.play(name);
    return { powerDown: 1300, alarm: 1500, fanfare: 1400, scan: 1000, discover: 600, answer: 600, suspense: 1200, footsteps: 1200, sparkle: 500, computer: 600 }[name] || 0;
  }
  document.addEventListener('gd-timer-end', () => GD.sfx.play('bell'));
  $('#ansBtn').addEventListener('click', () => toggle('#ansPop', '#ansBtn'));
  $('#bookBtn').addEventListener('click', () => {
    const open = !(T.bookCmd && T.bookCmd.open);
    act('bookCmd', { open }).then(() => GD.toast(open ? '📒 已打開所有學生的特徵簿' : '📕 已收起所有學生的特徵簿'));
  });
  document.querySelectorAll('.pop [data-close]').forEach(b => b.addEventListener('click', () => {
    const pop = b.closest('.pop'); pop.classList.add('hidden');
    $(pop.id === 'notesPop' ? '#notesBtn' : '#ansBtn').classList.remove('on');
  }));
  document.addEventListener('keydown', e => {
    if (!T || e.target.closest('input, textarea, select') || document.querySelector('.modal-back')) return;
    if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); $('#next').click(); }
    if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); $('#prev').click(); }
  });
  // 教師頁面開啟期間，每4分鐘通知伺服器一次，避免免費雲端服務在課堂中休眠
  setInterval(() => fetch('/api/health', { cache: 'no-store' }).catch(() => {}), 4 * 60 * 1000);

  // ---------- 章節（跳到某一步用） ----------
  function chapters() {
    const list = [];
    L.steps.forEach((s, i) => {
      const name = s.shapes || s.book ? '重温特徵簿' : (L.stages.find(x => x.id === s.stage) || {}).label || s.stage;
      const last = list[list.length - 1];
      if (last && last.name === name) last.steps.push(i);
      else list.push({ name, steps: [i] });
    });
    return list;
  }

  // ---------- ⋯ 選單 ----------
  $('#more').addEventListener('click', () => {
    const back = document.createElement('div');
    back.className = 'modal-back';
    const fs = !!document.fullscreenElement;
    back.innerHTML = `<div class="modal" style="max-width:760px"><h3>⋯ 其他</h3><div class="menu">
        <button data-m="fullscreen" type="button">${fs ? '🗗 離開全螢幕' : '⛶ 全螢幕'}</button>
        <div class="jump"><div class="jump-h">📑 跳到某一步：先選章節</div>
          <div class="chapters">${chapters().map((c, k) => `<button type="button" class="ch${c.steps.includes(T.step) ? ' cur' : ''}" data-ch="${k}">${esc(c.name)}<small>第 ${c.steps[0] + 1}–${c.steps[c.steps.length - 1] + 1} 步</small></button>`).join('')}</div>
          <div class="jump-steps" id="jumpSteps"></div></div>
        <button data-m="story" type="button">🔁 重播這一幕故事</button>
        <button data-m="sayAgain" type="button">🔊 再讀一次旁白／題目</button>
        <button data-m="projector" type="button">📽 另開投影視窗（有兩個螢幕時才需要）</button>
        <a href="/api/teacher/session/${code}/export.csv">⬇ 下載學生答案（CSV）</a>
        <button class="danger" data-m="delete" type="button">🗑 清除所有學生資料（試行後／下課後）</button>
      </div><div class="actions"><button class="btn btn-ghost" data-m="close" type="button">關閉</button></div></div>`;
    document.body.appendChild(back);
    const showCh = k => {
      const c = chapters()[k];
      back.querySelectorAll('.ch').forEach(b => b.classList.toggle('on', Number(b.dataset.ch) === k));
      back.querySelector('#jumpSteps').innerHTML = `<div class="jump-h">${esc(c.name)}</div>` + c.steps.map(i => `<button type="button" class="st${i === T.step ? ' cur' : ''}" data-step="${i}"><b>${i + 1}</b>${esc(L.steps[i].title)}</button>`).join('');
    };
    const curCh = chapters().findIndex(c => c.steps.includes(T.step));
    showCh(curCh < 0 ? 0 : curCh);
    back.querySelector('.jump').addEventListener('click', e => {
      const ch = e.target.closest('[data-ch]');
      if (ch) return showCh(Number(ch.dataset.ch));
      const st = e.target.closest('[data-step]');
      if (st) { back.remove(); go(Number(st.dataset.step)); }
    });
    back.addEventListener('click', async e => {
      if (e.target === back) return back.remove();
      const m = e.target.getAttribute('data-m');
      if (!m) return;
      back.remove();
      if (m === 'fullscreen') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen && document.documentElement.requestFullscreen(); }
      if (m === 'story') act('replay');
      if (m === 'sayAgain') { if (!N.on) { N.on = true; updateTtsBtn(); } N.say(speakLines); }
      if (m === 'projector') window.open('/project', 'gd_projector');
      if (m === 'logout') { await api('/api/teacher/logout', { method: 'POST' }).catch(() => {}); location.replace('/teacher-login.html'); }
      if (m === 'logout') N.stop();
      if (m === 'delete' && await GD.confirm('清除所有學生資料？', '所有答案及嫌疑人卡會刪除，課堂回到未開始，各 iPad 需要重新輸入組號。', '清除')) {
        await api('/api/teacher/session/' + code, { method: 'DELETE' });
        GD.toast('已清除');
      }
    });
  });

  // ---------- 伺服器重新啟動後的恢復 ----------
  const TKEY = 'gd_teacher_last';
  function lostStep() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(TKEY) || 'null'); } catch (_) {}
    const lost = saved && saved.boot !== T.boot && T.step == null && saved.step != null;
    if (!lost) { try { localStorage.setItem(TKEY, JSON.stringify({ boot: T.boot, step: T.step })); } catch (_) {} }
    return lost ? saved.step : null;
  }

  // ---------- 繪畫 ----------
  let rendered = false;
  function render() {
    GD.renderStage($('#stage'), T.projector, L.suspects);
    const delay = soundFor(T.projector, T);
    narrate(T.projector, !rendered, delay);
    rendered = true;

    const total = L.steps.length;
    const n = T.step;
    const st = n == null ? null : L.steps[n];
    const lost = lostStep();
    const stageLabel = id => (L.stages.find(s => s.id === id) || {}).label || '';
    const online = T.groups.filter(g => g.online).length;
    delete $('#next').dataset.goto;
    delete $('#next').dataset.start;
    $('#next').classList.remove('start');

    if (!st && lost != null) {
      $('#where').textContent = '⚠️ 伺服器剛重新啟動';
      $('#title').textContent = `課堂停在第 ${lost + 1} 步，按右邊綠色按鈕繼續`;
      $('#say').textContent = '學生的特徵簿會自動補回。';
      $('#expectBox').classList.add('hidden');
      $('#prev').disabled = true;
      $('#nextLabel').textContent = `↩ 回到第 ${lost + 1} 步`;
      $('#nextTitle').textContent = L.steps[lost].title;
      $('#next').dataset.goto = lost;
    } else if (!st) {
      $('#where').textContent = `未開始 · 已加入 ${T.groups.length} 組（在線 ${online}）`;
      $('#title').textContent = '請學生用 iPad 輸入組號加入，然後按「開始上課」';
      $('#say').textContent = '建議按「⋯」→「全螢幕」。投影時請確保學生看不到「老師提示」。';
      $('#expectBox').classList.add('hidden');
      $('#prev').disabled = true;
      $('#next').disabled = false;
      $('#nextLabel').textContent = '▶ 開始上課';
      $('#nextTitle').textContent = '第1步：' + L.steps[0].title;
    } else {
      $('#where').textContent = `${stageLabel(st.stage)} · 第 ${n + 1} / ${total} 步 · 已加入 ${T.groups.length} 組（在線 ${online}）`;
      $('#title').textContent = st.title;
      $('#say').textContent = st.say || '';
      $('#expectBox').classList.toggle('hidden', !st.expect);
      $('#expect').textContent = st.expect || '';
      $('#prev').disabled = n === 0;
      const nx = L.steps[n + 1];
      $('#next').disabled = !nx;
      $('#nextLabel').textContent = nx ? '下一步 ➡' : '完結 🎉';
      $('#nextTitle').textContent = nx ? nx.title : '';
      const aq = T.activeQ && T.questions[T.activeQ];
      if (aq && aq.status === 'ready') {
        $('#next').dataset.start = '1';
        $('#next').classList.add('start');
        $('#next').disabled = false;
        $('#nextLabel').textContent = '▶ 開始作答';
        $('#nextTitle').textContent = '學生按下後才可以揀選答案';
      }
    }
    // 控制學生的特徵簿
    const bookShown = !!(T.bookCmd && T.bookCmd.open);
    $('#bookBtn').disabled = !T.bookOpen;
    $('#bookBtn').classList.toggle('on', bookShown);
    $('#bookBtn').setAttribute('aria-pressed', String(bookShown));
    $('#bookLabel').textContent = !T.bookOpen ? '特徵簿未開放' : bookShown ? '收起特徵簿' : '打開特徵簿';
    renderStudents(st);
  }

  // 答案旁顯示所選立體圖形
  function answerHTML(q, a) {
    const ids = a.answer.choices || (a.answer.choice ? [a.answer.choice] : []);
    const imgs = ids.map(id => (q.options || []).find(o => o.id === id)).filter(o => o && o.image).map(o => `<img class="ans-img" src="${o.image}" alt="" title="${esc(o.text)}">`).join('');
    return `${imgs}${esc(a.display)}`;
  }

  // 學生情況：答案（iPad 題目）及各組仍有嫌疑人數
  function renderStudents(st) {
    const q = st && st.q && L.questions.find(x => x.id === st.q);
    let h = '';
    if (q && q.type !== 'oral') {
      const done = T.groups.filter(g => g.answers[q.id]).length;
      // ans grid
      $('#ansBtnLabel').textContent = `已提交 ${done}/${T.groups.length}`;
      h += `<div class="sub-h">${esc(q.label)}：${esc(q.prompt)}</div><div class="count"><b>${done}</b> / ${T.groups.length} 組已提交</div>
        <div class="ans">${T.groups.map(g => { const a = g.answers[q.id]; return `<div><b>${esc(g.label)}</b> ${a ? answerHTML(q, a) : '<span class="none">未提交</span>'}</div>`; }).join('')}</div>`;
    } else {
      $('#ansBtnLabel').textContent = '學生情況';
    }
    h += `<div class="sub-h">📒 各組仍有嫌疑人數</div><div class="groups">${T.groups.length ? T.groups.map(g => `<span class="${g.online ? '' : 'off'}">${esc(g.label)} <b>${g.remaining}</b></span>`).join('') : '<span class="off">未有組別加入</span>'}</div>`;
    if ($('#ansBody').dataset.html !== h) { $('#ansBody').innerHTML = h; $('#ansBody').dataset.html = h; }
  }

  api('/api/teacher/lesson').then(lesson => {
    L = lesson;
    GD.connect(`/api/teacher/session/${code}/stream`, {
      onState: s => { T = s; render(); },
      onStatus: s => { if (s !== 'online' && T) $('#where').textContent = s === 'offline' ? '⚠️ 網絡中斷，正在重新連線…' : '正在連線…'; },
      onAuthFail: () => location.replace('/teacher-login.html'),
      authCheck: () => api(`/api/teacher/session/${code}/state`),
    });
  }).catch(err => { if (err.status === 401) location.replace('/teacher-login.html'); else GD.toast(err.message, true); });
})();
