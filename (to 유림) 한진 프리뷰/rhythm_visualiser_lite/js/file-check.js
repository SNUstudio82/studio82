// Opened straight from disk (file://), browsers refuse ES modules, shaders and the jing sound.
// This plain script still runs there and explains how to start the piece instead.
if (location.protocol === 'file:') addEventListener('DOMContentLoaded', () => {
  const box = document.getElementById('error');
  box.hidden = false;
  box.textContent = '이 폴더의 start.bat 을 더블클릭해 실행하세요. (index.html 을 바로 열면 브라우저 보안 정책 때문에 재생되지 않습니다.) — Run start.bat in this folder.';
});
