// Reads the local backend's health route and says plainly whether it is up.
(function () {
  var el = document.querySelector('[data-engine]');
  if (!el) return;
  var ctrl = 'AbortController' in window ? new AbortController() : null;
  var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 3500);
  fetch('http://127.0.0.1:8000/', { signal: ctrl ? ctrl.signal : undefined })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      clearTimeout(timer);
      if (d.engine_ready === false) {
        el.dataset.state = 'offline';
        el.textContent = 'Backend running, but the 3D engine is not installed (see HUNYUAN3D_SETUP.md).';
        return;
      }
      el.dataset.state = 'online';
      var parts = ['Engine online', d.engine || ''];
      if (d.gpu_name) parts.push(d.gpu_name); else if (d.gpu === false) parts.push('no GPU found');
      el.textContent = parts.filter(Boolean).join(' · ');
    })
    .catch(function () {
      clearTimeout(timer);
      el.dataset.state = 'offline';
      el.textContent = 'Engine offline. Start the backend (python server.py) on this machine.';
    });
})();
