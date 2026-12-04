(function () {
  'use strict';
  const { $, api } = GD;
  const params = new URLSearchParams(location.search);
  if (params.get('msg')) $('#err').textContent = params.get('msg');

  // 已加入過：直接回到學生版面
  try {
    const saved = JSON.parse(localStorage.getItem('gd_student') || 'null');
    if (saved && saved.token && !params.has('new')) {
      api('/api/student/state', { headers: { 'X-Group-Token': saved.token } })
        .then(() => location.replace('/student'))
        .catch(() => localStorage.removeItem('gd_student'));
    }
  } catch (_) {}

  api('/api/info').catch(() => { $('#err').textContent = '未能連線，請檢查 Wi-Fi 後重新整理。'; });

  const input = $('#group');
  input.addEventListener('input', () => {
    $('#enter').disabled = !input.value.trim();
    $('#err').textContent = '';
  });

  $('#joinForm').addEventListener('submit', async e => {
    e.preventDefault();
    const group = input.value.trim();
    if (!group) { $('#err').textContent = '請輸入組別名稱'; input.focus(); return; }
    $('#enter').disabled = true;
    try {
      const r = await api('/api/join', { method: 'POST', body: { group } });
      localStorage.setItem('gd_student', JSON.stringify({ token: r.token, group: r.group, label: r.label }));
      location.href = '/student';
    } catch (err) {
      $('#err').textContent = err.message;
      $('#enter').disabled = false;
    }
  });
})();
