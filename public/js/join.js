(function () {
  'use strict';
  const { $, api } = GD;
  const params = new URLSearchParams(location.search);
  let max = 8;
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

  api('/api/info').then(r => { max = r.groupCount; }).catch(() => { $('#err').textContent = '未能連線，請檢查 Wi-Fi 後重新整理。'; });

  const input = $('#group');
  input.addEventListener('input', () => {
    input.value = input.value.replace(/[^0-9]/g, '').slice(0, 2);
    $('#enter').disabled = !input.value;
    $('#err').textContent = '';
  });

  $('#joinForm').addEventListener('submit', async e => {
    e.preventDefault();
    const group = Number(input.value);
    if (!(group >= 1 && group <= max)) { $('#err').textContent = `請輸入 1 至 ${max} 的組號`; input.focus(); return; }
    $('#enter').disabled = true;
    try {
      const r = await api('/api/join', { method: 'POST', body: { group } });
      localStorage.setItem('gd_student', JSON.stringify({ token: r.token, group: r.group }));
      location.href = '/student';
    } catch (err) {
      $('#err').textContent = err.message;
      $('#enter').disabled = false;
    }
  });
})();
