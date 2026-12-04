// 另開投影視窗（有兩個螢幕時使用）：與教師控制台的主畫面相同
(function () {
  'use strict';
  const { $, api } = GD;
  let suspects = [];
  $('#fs').addEventListener('click', () => {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
    else if (document.exitFullscreen) document.exitFullscreen();
  });
  api('/api/suspects').then(r => {
    suspects = r.suspects;
    GD.connect('/api/project/LESSON/stream', {
      onState: P => GD.renderStage($('#stage'), P, suspects),
      onStatus: s => GD.setConn($('#conn'), s),
      onAuthFail: () => location.replace('/teacher-login.html'),
      authCheck: () => api('/api/teacher/me'),
    });
  });
})();
