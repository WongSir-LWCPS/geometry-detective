(function () {
  'use strict';
  const { $, api } = GD;
  const params = new URLSearchParams(location.search);
  if (params.get('msg')) $('#err').textContent = params.get('msg');

  // 已選擇過組別：直接回到學生版面
  try {
    const saved = JSON.parse(localStorage.getItem('gd_student') || 'null');
    if (saved && saved.token && !params.has('new')) {
      api('/api/student/state', { headers: { 'X-Group-Token': saved.token } })
        .then(() => location.replace('/student'))
        .catch(() => localStorage.removeItem('gd_student'));
    }
  } catch (_) {}

  api('/api/info').then(r => {
    $('#group').insertAdjacentHTML('beforeend', Array.from({ length: r.groupCount }, (_, i) => `<option value="${i + 1}">第 ${i + 1} 組</option>`).join(''));
  }).catch(() => { $('#err').textContent = '未能連線，請檢查 Wi-Fi 後重新整理。'; });

  $('#group').addEventListener('change', e => { $('#enter').disabled = !e.target.value; });

  $('#joinForm').addEventListener('submit', async e => {
    e.preventDefault();
    const group = Number($('#group').value);
    if (!group) return;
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
