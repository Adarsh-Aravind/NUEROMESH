// Shared page behaviour: toasts, the mobile menu, gentle reveals.
(function () {
  document.documentElement.classList.remove('no-js');

  window.showToast = function (message, type) {
    type = type || 'success';
    var box = document.getElementById('toast-container');
    if (!box) {
      box = document.createElement('div');
      box.id = 'toast-container';
      box.setAttribute('role', 'status');
      box.setAttribute('aria-live', 'polite');
      document.body.appendChild(box);
    }
    var t = document.createElement('div');
    t.className = 'toast ' + type;
    var b = document.createElement('b');
    b.textContent = type === 'error' ? 'Error' : type === 'info' ? 'Note' : 'Done';
    var s = document.createElement('span');
    s.textContent = message;
    t.append(b, s);
    box.appendChild(t);
    void t.offsetWidth;
    t.classList.add('show');
    setTimeout(function () { t.classList.remove('show'); setTimeout(function () { t.remove(); }, 300); }, 6000);
  };

  document.addEventListener('DOMContentLoaded', function () {
    var bar = document.querySelector('.bar');
    var menu = document.querySelector('.bar__menu');
    if (bar && menu) {
      menu.addEventListener('click', function () {
        var open = bar.getAttribute('data-open') === 'true';
        bar.setAttribute('data-open', String(!open));
        menu.setAttribute('aria-expanded', String(!open));
        menu.textContent = open ? 'Menu' : 'Close';
      });
    }

    var items = document.querySelectorAll('.rv');
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
        });
      }, { rootMargin: '0px 0px -8% 0px' });
      items.forEach(function (el, i) { el.style.transitionDelay = (i % 4) * 50 + 'ms'; io.observe(el); });
    } else {
      items.forEach(function (el) { el.classList.add('in'); });
    }
  });
})();
