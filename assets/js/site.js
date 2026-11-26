(function () {
  'use strict';

  var root = document.documentElement;
  var toggle = document.getElementById('theme-toggle');
  var icon = document.getElementById('theme-icon');
  var label = document.getElementById('theme-label');
  var menuToggle = document.getElementById('menu-toggle');
  var mainNav = document.getElementById('main-nav');

  function ensureThemeIcon() {
    if (!toggle) return null;

    if (!icon) {
      icon = document.createElement('span');
      icon.id = 'theme-icon';
      icon.className = 'theme-icon-wrap ri-sun-line';
      icon.setAttribute('aria-hidden', 'true');
      toggle.insertBefore(icon, toggle.firstChild);
    }

    if (!label) {
      label = document.createElement('span');
      label.id = 'theme-label';
      label.className = 'sr-only';
      label.textContent = 'Toggle theme';
      toggle.appendChild(label);
    }

    return icon;
  }

  function applyTheme(dark) {
    root.classList.toggle('dark', dark);
    root.dataset.theme = dark ? 'dark' : 'light';

    try {
      window.localStorage.setItem('foldwise-theme', dark ? 'dark' : 'light');
    } catch (error) {}

    ensureThemeIcon();
    if (icon) {
      icon.className = 'theme-icon-wrap ' + (dark ? 'ri-moon-line' : 'ri-sun-line');
    }

    if (label) {
      label.textContent = dark ? 'Dark mode' : 'Light mode';
    }

    if (toggle) {
      toggle.setAttribute('aria-pressed', dark ? 'true' : 'false');
    }
    document.dispatchEvent(new CustomEvent('fold:themechange', { detail: dark ? 'dark' : 'light' }));
  }

  if (menuToggle && mainNav) {
    menuToggle.addEventListener('click', function () {
      var isHidden = mainNav.hidden;
      mainNav.hidden = !isHidden;
      menuToggle.setAttribute('aria-expanded', String(!isHidden));
      menuToggle.textContent = isHidden ? 'CLOSE' : 'MENU';
    });
  }

  if (toggle) {
    ensureThemeIcon();
    var stored = null;
    try {
      stored = window.localStorage.getItem('foldwise-theme');
    } catch (error) {}
    var initialDark = stored ? stored === 'dark' : window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(!!initialDark);

    toggle.addEventListener('click', function () {
      var next = !root.classList.contains('dark');
      applyTheme(next);
    });
  }
})();
