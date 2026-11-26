
/* Booklet Imposer: UI layer (dropzone, preview, dropdown, switch, progress).
   Loaded after app.js. It keeps #file, #cover-type and #page-size in sync and
   fires normal 'change' events, so app.js keeps working unchanged.
   Dynamic styling is done by changing AtomAttr attributes (w, left, bg...). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var fire = function (el) { el.dispatchEvent(new Event('change', { bubbles: true })); };

  /* ---------- progress bars ---------- */
  // Sets the AtomAttr `w` attribute. If the library didn't react to the change,
  // falls back once to an inline width so the bar always moves.
  function makeBar(barId, trackId, pctId, labelId) {
    var bar = $(barId), track = $(trackId), pctEl = $(pctId), labelEl = $(labelId);
    var inline = false, t = null;
    return function (pct, label) {
      pct = Math.max(0, Math.min(100, Math.round(pct)));
      bar.setAttribute('w', pct + '%');
      if (inline) bar.style.width = pct + '%';
      track.setAttribute('aria-valuenow', pct);
      pctEl.textContent = pct + '%';
      if (label) labelEl.textContent = label;
      clearTimeout(t);
      t = setTimeout(function () {
        var tw = track.clientWidth;
        if (tw && Math.abs(bar.getBoundingClientRect().width / tw * 100 - pct) > 1.5) {
          inline = true; bar.style.width = pct + '%';
        }
      }, 450);
    };
  }
  var setRead = makeBar('read-bar', 'read-track', 'read-pct', 'read-label');
  var setBuild = makeBar('build-bar', 'build-track', 'build-pct', 'build-label');

  /* ---------- theme ---------- */
  var themeToggle = $('theme-toggle'), themeLabel = $('theme-label'), themeIcon = $('theme-icon');
  function syncThemeButton() {
    var dark = document.documentElement.classList.contains('dark');
    themeToggle.setAttribute('aria-pressed', dark ? 'true' : 'false');
    if (themeLabel) themeLabel.textContent = dark ? 'Dark' : 'Light';
    themeIcon.className = dark ? 'ri-moon-line' : 'ri-sun-line';
    themeToggle.setAttribute('bg', dark ? 'surface' : 'surface');
  }
  if (themeToggle) {
    themeToggle.addEventListener('click', function () {
      var dark = !document.documentElement.classList.contains('dark');
      if (window.BookletTheme && typeof window.BookletTheme.set === 'function') {
        window.BookletTheme.set(dark ? 'dark' : 'light');
      } else {
        document.documentElement.classList.toggle('dark', dark);
        document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      }
      syncThemeButton();
    });
    document.addEventListener('booklet:themechange', syncThemeButton);
    syncThemeButton();
  }

  /* ---------- upload + preview ---------- */
  var fileInput = $('file'), dzWrap = $('dz-wrap'), dropzone = $('dropzone'),
      dzError = $('dz-error'), preview = $('preview'), pdfObj = $('pdf-preview'),
      readBox = $('read-progress'), meta = $('file-meta'), objectUrl = null, job = 0;

  function fmtBytes(n) {
    return n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
  }
  function dzError_(msg) { dzError.textContent = msg || ''; dzError.hidden = !msg; }

  function showFile(file) {
    var id = ++job;
    dzError_('');
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(file);
    $('file-name').textContent = file.name;
    meta.textContent = fmtBytes(file.size);
    pdfObj.setAttribute('data', objectUrl + '#toolbar=0&navpanes=0&view=FitH');
    dzWrap.hidden = true; preview.hidden = false; readBox.hidden = false;
    setRead(0, 'Reading file…');

    var reader = new FileReader();
    reader.onprogress = function (e) {
      if (id === job && e.lengthComputable) setRead(e.loaded / e.total * 80, 'Reading file…');
    };
    reader.onerror = function () { if (id === job) setRead(0, 'Could not read this file'); };
    reader.onload = function () {
      if (id !== job) return;
      setRead(88, 'Counting pages…');
      PDFLib.PDFDocument.load(reader.result, { ignoreEncryption: true, updateMetadata: false })
        .then(function (doc) {
          if (id !== job) return;
          var sz = doc.getPage(0).getSize(), n = doc.getPageCount();
          var w = Math.round(sz.width * 25.4 / 72 * 10) / 10, h = Math.round(sz.height * 25.4 / 72 * 10) / 10;
          meta.textContent = fmtBytes(file.size) + ' · ' + n + (n === 1 ? ' page' : ' pages') + ' · ' + w + ' × ' + h + ' mm';
          setRead(100, 'Ready');
          setTimeout(function () { if (id === job) readBox.hidden = true; }, 900);
        })
        .catch(function () { if (id === job) setRead(0, 'This PDF could not be read'); });
    };
    reader.readAsArrayBuffer(file);
  }

  function clearFile() {
    job++;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
    fileInput.value = '';
    pdfObj.removeAttribute('data');
    preview.hidden = true; dzWrap.hidden = false;
    fire(fileInput);
  }

  function isPdf(f) { return f && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)); }

  fileInput.addEventListener('change', function () {
    var f = fileInput.files && fileInput.files[0];
    if (!f) return;
    if (!isPdf(f)) { fileInput.value = ''; dzError_('That file isn\'t a PDF. Choose a .pdf file.'); return; }
    showFile(f);
  });
  $('remove-file').addEventListener('click', clearFile);
  $('replace-file').addEventListener('click', function () { fileInput.click(); });

  function dragState(on) {
    dropzone.setAttribute('bg', on ? 'primary/20' : 'primary/5');
    dropzone.setAttribute('border-color', on ? 'primary' : 'primary/40');
  }
  ['dragenter', 'dragover'].forEach(function (ev) {
    dropzone.addEventListener(ev, function (e) { e.preventDefault(); dragState(true); });
  });
  ['dragleave', 'dragend'].forEach(function (ev) {
    dropzone.addEventListener(ev, function () { dragState(false); });
  });
  dropzone.addEventListener('drop', function (e) {
    e.preventDefault(); dragState(false);
    var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!f) return;
    if (!isPdf(f)) { dzError_('That file isn\'t a PDF. Drop a .pdf file.'); return; }
    var dt = new DataTransfer(); dt.items.add(f);
    fileInput.files = dt.files;
    fire(fileInput);
  });
  // stop the browser opening a PDF dropped outside the zone
  ['dragover', 'drop'].forEach(function (ev) {
    window.addEventListener(ev, function (e) { e.preventDefault(); });
  });

  /* ---------- switch (printed behind covers) ---------- */
  var sw = $('cover-printed'), knob = $('switch-knob'), coverType = $('cover-type');
  function syncSwitch(userAction) {
    var on = sw.checked, target = on ? '22px' : '2px';
    sw.setAttribute('aria-checked', on);
    knob.setAttribute('left', target);
    setTimeout(function () { if (getComputedStyle(knob).left !== target) knob.style.left = target; }, 300);
    coverType.value = on ? 'printed' : 'plain';
    var hint = $('cover-hint');
    if (hint) {
      hint.textContent = on
        ? 'On: each cover is two pages (outside + inside).'
        : 'Off: each cover is a single page.';
    }
    $('front').placeholder = on ? 'e.g. 1-2' : 'e.g. 1';
    $('back').placeholder = on ? 'e.g. 25-26' : 'e.g. 26';
    if (userAction) fire(coverType);
  }
  sw.addEventListener('change', function () { syncSwitch(true); });
  syncSwitch(false);

  /* ---------- accessible AtomAttr dropdowns ---------- */
  function makeDropdown(config) {
    var root = $(config.root), trigger = $(config.trigger), list = $(config.list),
        input = $(config.input), customWrap = config.customWrap ? $(config.customWrap) : null,
        label = $(config.label), opts = Array.prototype.slice.call(list.querySelectorAll('[role=option]'));

    function positionDropdown() {
      if (list.hidden || !trigger || !list) return;
      var triggerRect = trigger.getBoundingClientRect();
      var listHeight = list.offsetHeight || 260;
      var gap = 12;
      var placeAbove = (window.innerHeight - triggerRect.bottom) < listHeight + gap && triggerRect.top > listHeight + gap;
      list.style.top = placeAbove ? 'auto' : 'calc(100% + 0.5rem)';
      list.style.bottom = placeAbove ? 'calc(100% + 0.5rem)' : 'auto';
      list.style.left = '0';
      list.style.right = '0';
      list.style.marginBottom = placeAbove ? '0.5rem' : '0';
      list.style.marginTop = placeAbove ? '0' : '0.5rem';
    }

    function open(on) {
      list.hidden = !on;
      trigger.setAttribute('aria-expanded', on);
      if (on) {
        requestAnimationFrame(positionDropdown);
        var selected = opts.filter(function (o) { return o.getAttribute('aria-selected') === 'true'; })[0] || opts[0];
        opts.forEach(function (option) { option.tabIndex = option === selected ? 0 : -1; });
        selected.focus();
      }
    }
    function select(value, userAction) {
      var chosen = opts.filter(function (o) { return o.dataset.value === value; })[0] || opts[0];
      opts.forEach(function (o) {
        var sel = o === chosen;
        o.setAttribute('aria-selected', sel);
        o.tabIndex = sel ? 0 : -1;
        o.querySelector('[data-check]').hidden = !sel;
      });
      label.textContent = chosen.dataset.label === 'Custom' ? 'Custom…' : chosen.dataset.label;
      input.value = chosen.dataset.value;
      if (customWrap) customWrap.hidden = input.value !== 'custom';
      if (userAction) fire(input);
    }
    trigger.addEventListener('click', function () { open(list.hidden); });
    trigger.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(true); }
    });
    window.addEventListener('resize', function () { if (!list.hidden) positionDropdown(); });
    window.addEventListener('scroll', function () { if (!list.hidden) positionDropdown(); }, { passive: true });
    list.addEventListener('click', function (e) {
      var o = e.target.closest('[role=option]');
      if (!o) return;
      select(o.dataset.value, true); open(false); trigger.focus();
    });
    list.addEventListener('keydown', function (e) {
      var i = opts.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); opts[Math.min(i + 1, opts.length - 1)].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); opts[Math.max(i - 1, 0)].focus(); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (i > -1) { select(opts[i].dataset.value, true); open(false); trigger.focus(); } }
      else if (e.key === 'Home') { e.preventDefault(); opts[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); opts[opts.length - 1].focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); open(false); trigger.focus(); }
      else if (e.key === 'Tab') { open(false); }
    });
    document.addEventListener('click', function (e) { if (root && !root.contains(e.target) && !list.hidden) open(false); });

    return { select: select, open: open };
  }
  var sizeDropdown = makeDropdown({ root: 'size-dd', trigger: 'size-trigger', list: 'size-list', input: 'page-size', customWrap: 'custom-size', label: 'size-label' });
  var signatureDropdown = makeDropdown({ root: 'signature-dd', trigger: 'signature-trigger', list: 'signature-list', input: 'signature-sheets', customWrap: 'signature-custom-wrap', label: 'signature-label' });
  sizeDropdown.select('pdf', false);
  signatureDropdown.select('0', false);

  /* ---------- sheet navigator ---------- */
  var sheetNav = $('sheet-nav'), sheetPrev = $('sheet-prev'), sheetNext = $('sheet-next'), sheetStatus = $('sheet-status');
  var sheetIndex = 0, sheetCount = 0;

  function positionSheetNav() {
    if (!sheetNav || !sheetCount) return;
    var nav = sheetNav;
    var bottomGap = window.innerHeight - nav.getBoundingClientRect().bottom;
    if (bottomGap < 90) {
      nav.style.bottom = 'auto';
      nav.style.top = '1rem';
      nav.style.right = '1rem';
    } else {
      nav.style.bottom = '1rem';
      nav.style.top = 'auto';
      nav.style.right = '1rem';
    }
  }

  function updateSheetNav() {
    if (!sheetNav) return;
    sheetCount = Math.max(1, (document.querySelectorAll('#sheets > div').length || sheetCount || 1));
    sheetIndex = Math.min(sheetIndex, sheetCount - 1);
    sheetStatus.textContent = 'Sheet ' + (sheetIndex + 1) + ' / ' + sheetCount;
    sheetNav.hidden = sheetCount <= 1;
    positionSheetNav();
    var cards = Array.prototype.slice.call(document.querySelectorAll('#sheets > div'));
    if (cards.length) {
      cards.forEach(function (card, i) {
        card.style.border = i === sheetIndex ? '1px solid rgba(91, 92, 246, 0.65)' : '';
      });
    }
  }

  if (sheetPrev && sheetNext) {
    sheetPrev.addEventListener('click', function () {
      if (!sheetCount) return;
      sheetIndex = (sheetIndex - 1 + sheetCount) % sheetCount;
      updateSheetNav();
      var cards = Array.prototype.slice.call(document.querySelectorAll('#sheets > div'));
      if (cards[sheetIndex]) cards[sheetIndex].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    sheetNext.addEventListener('click', function () {
      if (!sheetCount) return;
      sheetIndex = (sheetIndex + 1) % sheetCount;
      updateSheetNav();
      var cards = Array.prototype.slice.call(document.querySelectorAll('#sheets > div'));
      if (cards[sheetIndex]) cards[sheetIndex].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    window.addEventListener('resize', positionSheetNav);
    window.addEventListener('scroll', positionSheetNav, { passive: true });
  }

  /* ---------- build progress ---------- */
  var build = $('build'), box = $('build-progress'), result = $('result'), error = $('error');
  var sim = null, hardStop = null, pct = 0, external = false;

  function stage(p) {
    return p < 20 ? 'Preparing pages…' : p < 65 ? 'Placing pages on sheets…' : 'Assembling your PDF…';
  }
  function stop() { clearInterval(sim); clearTimeout(hardStop); sim = null; }
  function start() {
    if (build.disabled) return;
    stop(); external = false; pct = 4;
    box.hidden = false; setBuild(pct, stage(pct));
    sim = setInterval(function () {
      if (external) return;
      pct += (92 - pct) * 0.06;
      setBuild(pct, stage(pct));
    }, 200);
    hardStop = setTimeout(function () { stop(); box.hidden = true; }, 90000);
  }
  function finish() {
    if (!sim && box.hidden) return;
    stop(); setBuild(100, 'Done');
    setTimeout(function () { box.hidden = true; }, 1000);
  }
  function fail() { stop(); box.hidden = true; }

  build.addEventListener('click', start);
  new MutationObserver(function () { if (!result.hidden) finish(); updateSheetNav(); }).observe(result, { attributes: true, attributeFilter: ['hidden'] });
  new MutationObserver(function () { if (!error.hidden) fail(); }).observe(error, { attributes: true, attributeFilter: ['hidden'] });

  var sheetsObserver = new MutationObserver(function () { updateSheetNav(); });
  if ($('sheets')) sheetsObserver.observe($('sheets'), { childList: true, subtree: true, attributes: true });

  // Optional hook for real progress, e.g. from impose.js:
  //   BookletUI.setProgress(done / total * 100, 'Imposing sheet ' + done + ' of ' + total);
  window.BookletUI = {
    setProgress: function (p, label) {
      external = true; stop();
      box.hidden = false; setBuild(p, label || stage(p));
      if (p >= 100) finish();
    }
  };
})();
