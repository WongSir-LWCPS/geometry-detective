// 教師控制台（精簡版）：只需按「下一步」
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

  $('#openProj').addEventListener('click', () => window.open('/project', 'gd_projector'));
  $('#prev').addEventListener('click', () => go((T.step ?? 0) - 1));
  $('#next').addEventListener('click', () => {
    if ($('#next').dataset.goto) return go(Number($('#next').dataset.goto));
    go(T.step == null ? 0 : T.step + 1);
  });
  document.addEventListener('keydown', e => {
    if (!T || e.target.closest('input, textarea, select') || document.querySelector('.modal-back')) return;
    if (['ArrowRight', 'PageDown'].includes(e.key)) { e.preventDefault(); $('#next').click(); }
    if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); $('#prev').click(); }
  });
  // 教師頁面開啟期間，每4分鐘通知伺服器一次，避免免費雲端服務在課堂中休眠
  setInterval(() => fetch('/api/health', { cache: 'no-store' }).catch(() => {}), 4 * 60 * 1000);

  // ---------- ⋯ 選單 ----------
  $('#more').addEventListener('click', () => {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `<div class="modal" style="max-width:520px"><h3>⋯ 其他</h3><div class="menu">
        <select id="jump" aria-label="跳到某一步"><option value="">跳到某一步…</option>${L.steps.map((s, i) => `<option value="${i}">${i + 1}. ${esc(s.title)}</option>`).join('')}</select>
        <a href="/api/teacher/session/${code}/export.csv">⬇ 下載學生答案（CSV）</a>
        <button class="danger" data-m="delete" type="button">🗑 清除所有學生資料（試行後／下課後）</button>
        <button data-m="logout" type="button">登出</button>
      </div><div class="actions"><button class="btn btn-ghost" data-m="close" type="button">關閉</button></div></div>`;
    document.body.appendChild(back);
    back.querySelector('#jump').addEventListener('change', e => { if (e.target.value !== '') { back.remove(); go(Number(e.target.value)); } });
    back.addEventListener('click', async e => {
      if (e.target === back) return back.remove();
      const m = e.target.getAttribute('data-m');
      if (!m) return;
      back.remove();
      if (m === 'logout') { await api('/api/teacher/logout', { method: 'POST' }).catch(() => {}); return location.replace('/teacher-login.html'); }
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
  function render() {
    const total = L.steps.length;
    const joined = T.groups.filter(g => g.online).length;
    $('#clsLine').textContent = `${T.session.className}班`;
    $('#online').textContent = `iPad 在線：${joined} / ${T.session.groupCount} 組`;

    const n = T.step;
    const st = n == null ? null : L.steps[n];
    const lost = lostStep();
    const stageLabel = id => (L.stages.find(s => s.id === id) || {}).label || '';
    $('#bar').style.width = `${n == null ? 0 : ((n + 1) / total) * 100}%`;
    delete $('#next').dataset.goto;

    if (!st && lost != null) {
      $('#where').textContent = '⚠️ 伺服器剛重新啟動';
      $('#title').textContent = `課堂停在第 ${lost + 1} 步`;
      $('#say').textContent = '學生的特徵簿會自動補回，請按下面的綠色按鈕繼續。';
      $('#expectBox').classList.add('hidden');
      $('#prev').disabled = true;
      $('#nextLabel').textContent = `↩ 回到第 ${lost + 1} 步`;
      $('#nextTitle').textContent = L.steps[lost].title;
      $('#next').dataset.goto = lost;
    } else if (!st) {
      $('#where').textContent = '未開始';
      $('#title').textContent = '準備上課';
      $('#say').textContent = '① 按右上角「📽 開啟投影畫面」，把視窗拖到投影機並按全螢幕。② 學生用 iPad 輸入組號加入。③ 按「開始上課」。';
      $('#expectBox').classList.add('hidden');
      $('#prev').disabled = true;
      $('#nextLabel').textContent = '▶ 開始上課';
      $('#nextTitle').textContent = '第1步：' + L.steps[0].title;
    } else {
      $('#where').textContent = `${stageLabel(st.stage)} · 第 ${n + 1} / ${total} 步`;
      $('#title').textContent = st.title;
      $('#say').textContent = st.say || '';
      $('#expectBox').classList.toggle('hidden', !st.expect);
      $('#expect').textContent = st.expect || '';
      $('#prev').disabled = n === 0;
      const nx = L.steps[n + 1];
      $('#next').disabled = !nx;
      $('#nextLabel').textContent = nx ? '下一步 ➡' : '課堂完結 🎉';
      $('#nextTitle').textContent = nx ? nx.title : '';
    }
    renderStudents(st);
  }

  // 學生情況：iPad 題目時顯示答案；其他時候顯示各組仍有嫌疑人數
  function renderStudents(st) {
    const q = st && st.q && L.questions.find(x => x.id === st.q);
    const box = $('#students');
    if (q && q.type !== 'oral') {
      const done = T.groups.filter(g => g.answers[q.id]).length;
      box.innerHTML = `<h2>📱 學生答案</h2><div class="count"><b>${done}</b> / ${T.groups.length} 組已提交</div>
        <div class="ans">${T.groups.map(g => { const a = g.answers[q.id]; return `<div><b>第${g.group}組</b> ${a ? esc(a.display) : '<span class="none">未提交</span>'}</div>`; }).join('')}</div>`;
      return;
    }
    if (!st) { box.innerHTML = ''; return; }
    box.innerHTML = `<h2>📒 各組仍有嫌疑人數</h2><div class="groups">${T.groups.map(g => `<span class="${g.joined ? '' : 'off'}">第${g.group}組 <b>${g.remaining}</b></span>`).join('')}</div>`;
  }

  api('/api/teacher/lesson').then(lesson => {
    L = lesson;
    GD.connect(`/api/teacher/session/${code}/stream`, {
      onState: s => { T = s; render(); },
      onStatus: s => { if (s !== 'online' && T) $('#online').textContent = s === 'offline' ? '⚠️ 網絡中斷' : '正在連線…'; },
      onAuthFail: () => location.replace('/teacher-login.html'),
      authCheck: () => api(`/api/teacher/session/${code}/state`),
    });
  }).catch(err => { if (err.status === 401) location.replace('/teacher-login.html'); else GD.toast(err.message, true); });
})();
