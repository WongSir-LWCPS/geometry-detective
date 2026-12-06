// 共用工具：API、即時連線、嫌疑人資料卡
(function () {
  'use strict';
  const GD = (window.GD = {});

  GD.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  GD.$ = (sel, root = document) => root.querySelector(sel);
  GD.$$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  GD.api = async function (path, { method = 'GET', body, headers = {} } = {}) {
    const res = await fetch(path, {
      method, credentials: 'same-origin',
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    let data = {};
    try { data = await res.json(); } catch (_) {}
    if (!res.ok) { const e = new Error(data.error || '網絡錯誤'); e.status = res.status; throw e; }
    return data;
  };

  // 即時連線（Server-Sent Events）＋自動重新連線＋心跳監察
  GD.connect = function (url, { onState, onStatus, onEnded, onAuthFail, authCheck }) {
    let es = null, lastBeat = 0, closedByUs = false, retry = 1000, timer = null;
    const status = s => onStatus && onStatus(s);
    function open() {
      clearTimeout(timer);
      if (es) { es.close(); es = null; }
      status('connecting');
      es = new EventSource(url);
      es.addEventListener('state', e => { lastBeat = Date.now(); retry = 1000; status('online'); onState(JSON.parse(e.data)); });
      es.addEventListener('ping', () => { lastBeat = Date.now(); status('online'); });
      es.addEventListener('ended', () => { closedByUs = true; es.close(); onEnded && onEnded(); });
      es.onerror = async () => {
        if (closedByUs) return;
        status(navigator.onLine === false ? 'offline' : 'connecting');
        if (es.readyState === EventSource.CLOSED) {
          // 可能是權限問題：檢查一次
          if (authCheck) {
            try { await authCheck(); } catch (err) { if (err.status === 401 || err.status === 404) { closedByUs = true; onAuthFail && onAuthFail(); return; } }
          }
          timer = setTimeout(open, retry);
          retry = Math.min(retry * 2, 8000);
        }
      };
    }
    // 心跳：超過 35 秒沒有任何訊息就重新連線（例如 iPad 休眠後）
    setInterval(() => {
      if (closedByUs) return;
      if (lastBeat && Date.now() - lastBeat > 35000) { lastBeat = Date.now(); open(); }
    }, 5000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !closedByUs && (!es || es.readyState !== EventSource.OPEN || Date.now() - lastBeat > 20000)) open();
    });
    window.addEventListener('online', () => { if (!closedByUs) open(); });
    window.addEventListener('offline', () => status('offline'));
    open();
    return { reconnect: open, close() { closedByUs = true; es && es.close(); } };
  };

  GD.setConn = function (el, s) {
    el.className = 'conn ' + s;
    el.textContent = s === 'online' ? '已連線' : s === 'offline' ? '網絡中斷' : '正在連線…';
  };

  GD.toast = function (msg, isErr) {
    const t = document.createElement('div');
    t.className = 'toast' + (isErr ? ' err' : '');
    t.setAttribute('role', 'status');
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2600);
  };

  GD.confirm = function (title, text, okLabel = '確定', danger = true) {
    return new Promise(resolve => {
      const back = document.createElement('div');
      back.className = 'modal-back';
      back.innerHTML = `<div class="modal" role="dialog" aria-modal="true" style="max-width:520px">
        <h3>${GD.esc(title)}</h3><p style="font-size:1.1rem;line-height:1.6">${GD.esc(text)}</p>
        <div class="actions"><button class="btn btn-ghost" data-v="0">取消</button><button class="btn ${danger ? 'btn-red' : 'btn-teal'}" data-v="1">${GD.esc(okLabel)}</button></div></div>`;
      back.addEventListener('click', e => {
        const v = e.target.getAttribute('data-v');
        if (v !== null || e.target === back) { back.remove(); resolve(v === '1'); }
      });
      document.body.appendChild(back);
    });
  };

  // 嫌疑人資料卡（設計 01）
  GD.cardHTML = function (s, out, { button = true } = {}) {
    const tag = button ? 'button' : 'div';
    return `<${tag} class="card${out ? ' out' : ''}" data-id="${s.id}" ${button ? `type="button" aria-pressed="${out}" aria-label="${GD.esc(s.name)}：${out ? '沒有嫌疑，再按一次恢復' : '仍有嫌疑，按一下標示沒有嫌疑'}"` : ''}>
      <div class="head"><div class="name">${GD.esc(s.name)}</div>
        <div class="pic"><img src="${s.image}" alt="${GD.esc(s.name)}" draggable="false"><span class="badge">${out ? '沒有嫌疑' : '仍有嫌疑'}</span></div></div>
      <table>
        <tr><td>底的數量</td><td>${s.baseCount}</td></tr>
        <tr><td>底的形狀</td><td>${GD.esc(s.baseShape)}</td></tr>
        <tr><td>側面的數量</td><td>${s.sideCount}</td></tr>
        <tr><td>側面的形狀</td><td>${GD.esc(s.sideShape)}</td></tr>
        <tr><td>面的總數</td><td>${s.totalFaces}</td></tr>
        <tr><td>曲面</td><td>${s.hasCurvedSurface ? '有' : '沒有'}</td></tr>
      </table>
      <span class="stamp" aria-hidden="true">沒有嫌疑</span>
    </${tag}>`;
  };

  // 題目6：比較兩位嫌疑人的資料
  GD.compareHTML = function (list) {
    const rows = [['底的數量', s => s.baseCount + '個'], ['底的形狀', s => s.baseShape], ['側面的數量', s => s.sideCount + '個'],
      ['側面的形狀', s => s.sideShape], ['面的總數', s => s.totalFaces + '個'], ['曲面', s => (s.hasCurvedSurface ? '有' : '沒有')]];
    return `<table class="compare"><thead><tr><th></th>${list.map(s => `<th><img src="${s.image}" alt=""><span>${GD.esc(s.name)}</span></th>`).join('')}</tr></thead>
      <tbody>${rows.map(([label, f]) => `<tr><td>${label}</td>${list.map(s => `<td>${GD.esc(f(s))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  };

  GD.logoSVG = '<svg class="logo" viewBox="0 0 40 40" aria-hidden="true"><circle cx="17" cy="17" r="11" fill="none" stroke="#fbbf24" stroke-width="4"/><path d="M25 25l10 10" stroke="#fbbf24" stroke-width="5" stroke-linecap="round"/><path d="M12 21l5-9 5 9z" fill="#2dd4bf"/></svg>';
})();
