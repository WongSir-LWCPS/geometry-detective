(function () {
  'use strict';
  const { $, api } = GD;
  api('/api/teacher/me').then(() => location.replace('/teacher')).catch(() => {});
  $('#f').addEventListener('submit', async e => {
    e.preventDefault();
    $('#err').textContent = '';
    try {
      await api('/api/teacher/login', { method: 'POST', body: { password: $('#pw').value } });
      location.replace('/teacher');
    } catch (err) {
      $('#err').textContent = err.message;
    }
  });
})();
