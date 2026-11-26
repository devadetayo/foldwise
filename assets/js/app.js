/*
 * Foldwise — app.js
 *
 * UI/controller layer.
 *
 * Requires:
 *   - PDF.js
 *   - pdf-lib
 *   - impose.js
 *
 * PDF.js is used ONLY for preview.
 * pdf-lib is used for the final vector PDF.
 */

(function () {
  'use strict';

  var $ = function (id) {
    return document.getElementById(id);
  };

  var el = {
    file: $('file'),
    fileInfo: $('file-info'),

    coverType: $('cover-type'),
    hasCover: $('has-cover'),
    coverFields: $('cover-fields'),
    front: $('front'),
    back: $('back'),

    pageStart: $('page-start'),
    pageEnd: $('page-end'),
    pageSize: $('page-size'),
    signatureSheets: $('signature-sheets'),
    signatureCustomWrap: $('signature-custom-wrap'),
    signatureCustom: $('signature-custom'),
    signatureTrigger: $('signature-trigger'),
    signatureList: $('signature-list'),
    signatureLabel: $('signature-label'),
    signatureLabelText: $('signature-label-text'),
    sequenceCount: $('sequence-count'),
    sequenceCustomWrap: $('sequence-custom-wrap'),
    sequenceCustom: $('sequence-custom'),
    method: $('binding-method'),
    layoutWrap: $('layout-wrap'),
    layout: $('layout-method'),
    methodHelp: $('method-help'),
    backRotation: $('back-rotation'),
    pressStock: $('press-stock'),
    customStockWrap: $('custom-stock-wrap'),
    stockW: $('stock-w'),
    stockH: $('stock-h'),
    marginMm: $('margin-mm'),
    gutterMm: $('gutter-mm'),
    bleedMm: $('bleed-mm'),
    customWrap: $('custom-size'),
    customW: $('custom-w'),
    customH: $('custom-h'),
    sizeTrigger: $('size-trigger'),
    sizeList: $('size-list'),
    sizeLabel: $('size-label'),
    sizeNote: $('size-note'),

    build: $('build'),
    error: $('error'),

    preview: $('preview'),
    pdfPreview: $('pdf-preview'),
    fileName: $('file-name'),
    removeFile: $('remove-file'),

    result: $('result'),
    summary: $('summary'),
    sheets: $('sheets'),
    previewGroup: $('preview-group'),
    previewSheet: $('preview-sheet'),
    previewSide: $('preview-side'),
    download: $('download')
  };

  var state = {
    bytes: null,
    name: 'booklet',

    total: 0,

    srcWmm: 0,
    srcHmm: 0,

    url: null,

    pdfjs: null,

    sourcePreview: {
      page: 1,
      total: 0
    },
    plan: null,
    preview: { group: 0, sheet: 0, side: 0 }
  };

  var PT_TO_MM = 25.4 / 72;

  function round1(value) {
    return Math.round(value * 10) / 10;
  }

  function showError(message) {
    if (!el.error) return;

    el.error.textContent =
      message || '';

    el.error.hidden =
      !message;
  }

  function signatureSheetCount() {
    if (!el.signatureSheets) return 4;
    var value = el.signatureSheets.value === 'custom'
      ? Number(el.signatureCustom && el.signatureCustom.value)
      : Number(el.signatureSheets.value);
    if (!Number.isInteger(value) || value < 1 || value > 32) {
      throw new Error('Sheets per signature must be between 1 and 32.');
    }
    return value;
  }

  function updateSignatureControls() {
    if (el.signatureCustomWrap) {
      el.signatureCustomWrap.hidden = !el.signatureSheets || el.signatureSheets.value !== 'custom';
    }
    if (el.result) el.result.hidden = true;
  }

  function foldedMethod() {
    return !el.method || el.method.value === 'saddle-stitch' || el.method.value === 'section-sewn';
  }

  function currentLayout() {
    return el.layout ? el.layout.value : (foldedMethod() ? 'folded-4up' : 'cut-gather-2up');
  }

  function updateMethodControls() {
    var folded = foldedMethod();
    var sectionSewn = el.method && el.method.value === 'section-sewn';
    if (el.layoutWrap) el.layoutWrap.hidden = false;
    if (el.signatureCustomWrap) el.signatureCustomWrap.hidden = !sectionSewn || el.signatureSheets.value !== 'custom';
    if (el.signatureSheets && el.signatureSheets.parentNode) el.signatureSheets.parentNode.parentNode.hidden = !sectionSewn;
    if (el.signatureLabelText) el.signatureLabelText.textContent = 'Maximum sheets in each sewn section';
    if (el.methodHelp) {
      el.methodHelp.textContent = folded
        ? 'Saddle stitch keeps one booklet sequence. Section-sewn divides pages into sections: 8-up carries 16 pages per sheet; 16-up carries 32.'
        : 'Count means unique logical inside pages. Each cut-and-gather grid position becomes a page pile; forms are stacked, then piles are gathered in grid order.';
    }
    syncLayoutChoices();
    if (el.result) el.result.hidden = true;
    updateSizeNote();
  }

  function syncLayoutChoices() {
    var list = $('layout-method-list');
    if (!list || !el.layout) return;
    var folded = foldedMethod();
    var options = Array.prototype.slice.call(list.querySelectorAll('[role="option"]'));
    options.forEach(function (option) {
      var show = option.getAttribute('data-value').indexOf(folded ? 'folded-' : 'cut-gather-') === 0;
      option.hidden = !show;
      option.setAttribute('aria-selected', option.getAttribute('data-value') === el.layout.value ? 'true' : 'false');
      var check = option.querySelector('[data-check]'); if (check) check.hidden = option.getAttribute('data-value') !== el.layout.value;
    });
    var selected = options.find(function (option) { return option.getAttribute('data-value') === el.layout.value; });
    if (!selected || selected.hidden) {
      el.layout.value = folded ? 'folded-4up' : 'cut-gather-2up';
      selected = options.find(function (option) { return option.getAttribute('data-value') === el.layout.value; });
    }
    if (selected) $('layout-method-label').textContent = selected.getAttribute('data-label');
  }

  function sequenceCount() {
    if (!el.sequenceCount || el.sequenceCount.value === '0') return 0;
    var count = el.sequenceCount.value === 'custom' ? Number(el.sequenceCustom.value) : Number(el.sequenceCount.value);
    if (!Number.isInteger(count) || count < 1) throw new Error('Enter a whole number of pages for the sequence.');
    return count;
  }

  function stockOptions(page) {
    return {
      method: el.method ? el.method.value : 'saddle-stitch', layout: currentLayout(),
      pageWmm: page.w, pageHmm: page.h, marginMm: Number(el.marginMm.value || 0), gutterMm: Number(el.gutterMm.value || 0), bleedMm: Number(el.bleedMm.value || 0),
      customStock: el.pressStock && el.pressStock.value === 'custom' ? { widthMm: Number(el.stockW.value), heightMm: Number(el.stockH.value) } : null
    };
  }

  function setupDropdown(trigger, list, input, label, customWrap) {
    if (!trigger || !list || !input || !label) return null;
    var options = Array.prototype.slice.call(list.querySelectorAll('[role="option"]'));
    list.style.position = 'absolute';
    list.style.zIndex = '100';
    list.style.maxHeight = 'min(70vh, 26rem)';
    list.style.overflowY = 'auto';
    list.style.width = '100%';
    trigger.parentNode.style.position = 'relative';

    function close(returnFocus) {
      list.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
      if (returnFocus) trigger.focus();
    }

    function choose(option, dispatchChange) {
      if (!option) return;
      options.forEach(function (item) {
        var selected = item === option;
        item.setAttribute('aria-selected', String(selected));
        item.tabIndex = selected ? 0 : -1;
        var check = item.querySelector('[data-check]');
        if (check) check.hidden = !selected;
      });
      input.value = option.dataset.value;
      label.textContent = option.dataset.label === 'Custom' ? 'Custom…' : option.dataset.label;
      if (customWrap) customWrap.hidden = input.value !== 'custom';
      if (dispatchChange) input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    trigger.addEventListener('click', function () {
      var opening = list.hidden;
      list.hidden = !opening;
      if (opening) {
        list.style.top = 'calc(100% + 0.5rem)';
        list.style.bottom = 'auto';
        var triggerRect = trigger.getBoundingClientRect();
        if (window.innerHeight - triggerRect.bottom < 280 && triggerRect.top > 280) {
          list.style.top = 'auto';
          list.style.bottom = 'calc(100% + 0.5rem)';
        }
      }
      trigger.setAttribute('aria-expanded', String(opening));
      if (opening) {
        var selected = options.filter(function (item) { return item.getAttribute('aria-selected') === 'true'; })[0] || options[0];
        if (!selected) return;
        options.forEach(function (item) { item.tabIndex = item === selected ? 0 : -1; });
        selected.focus();
      }
    });

    list.addEventListener('click', function (event) {
      var option = event.target.closest('[role="option"]');
      if (!option || !list.contains(option)) return;
      choose(option, true);
      close(true);
    });

    list.addEventListener('keydown', function (event) {
      var index = options.indexOf(document.activeElement);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        options[Math.max(0, Math.min(options.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))].focus();
      } else if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        options[event.key === 'Home' ? 0 : options.length - 1].focus();
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (index >= 0) {
          choose(options[index], true);
          close(true);
        }
      } else if (event.key === 'Escape') {
        event.preventDefault();
        close(true);
      }
    });

    trigger.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        trigger.click();
      }
    });

    document.addEventListener('click', function (event) {
      if (!list.hidden && !trigger.parentNode.contains(event.target)) close(false);
    });

    var initial = options.filter(function (option) { return option.dataset.value === input.value; })[0] || options[0];
    if (initial) choose(initial, false);
    return {
      setOptions: function (items, value) {
        list.textContent = '';
        (items || []).forEach(function (item, index) {
          var option = document.createElement('button');
          option.type = 'button'; option.setAttribute('role', 'option');
          option.dataset.value = String(item.value); option.dataset.label = item.label;
          option.setAttribute('aria-selected', 'false'); option.tabIndex = -1;
          option.setAttribute('font', 'mono'); option.setAttribute('text-size', 'sm');
          option.setAttribute('display', 'flex'); option.setAttribute('items', 'center'); option.setAttribute('justify', 'between');
          option.setAttribute('w', 'full'); option.setAttribute('px', '3'); option.setAttribute('py', '3');
          option.setAttribute('bg', '#ffffff'); option.setAttribute('dark-bg', '#0b0b0c'); option.setAttribute('text', '#0b0b0c'); option.setAttribute('dark-text', '#ffffff'); option.setAttribute('hover-bg', '#ffd400');
          var text = document.createElement('span'); text.textContent = item.label;
          var check = document.createElement('span'); check.setAttribute('data-check', ''); check.setAttribute('aria-hidden', 'true'); check.textContent = '✓'; check.hidden = true;
          option.appendChild(text); option.appendChild(check); list.appendChild(option);
        });
        options = Array.prototype.slice.call(list.querySelectorAll('[role="option"]'));
        var selected = options.filter(function (option) { return option.dataset.value === String(value); })[0] || options[0];
        if (selected) choose(selected, false);
        refreshAtomAttr();
      },
      setValue: function (value) {
        var selected = options.filter(function (option) { return option.dataset.value === String(value); })[0];
        if (selected) choose(selected, false);
      }
    };
  }

  /*
   * Start AtomAttr processing for dynamically
   * generated attributes.
   */
  function refreshAtomAttr() {
    var api =
      window.AtomAttr ||
      window.atomattr;

    if (!api) {
      return;
    }

    try {
      if (
        typeof api.refreshAtomAttr ===
        'function'
      ) {
        api.refreshAtomAttr();
      }
    } catch (e) {
      /*
       * AtomAttr versions can differ.
       * Dynamic nodes still receive the
       * fallback inline styles below.
       */
    }
  }

  /*
   * Cover presets.
   */
  function coverEnabled() {
    if (!el.hasCover) return true;
    if (typeof el.hasCover.checked === 'boolean') return el.hasCover.checked;
    return el.hasCover.getAttribute('aria-checked') !== 'false';
  }

  function syncCoverSwitch() {
    if (!el.hasCover) return;
    var enabled = coverEnabled();
    el.hasCover.setAttribute('aria-checked', String(enabled));
    el.hasCover.setAttribute('bg', enabled ? '#0b0b0c' : '#d4d4d8');
    el.hasCover.setAttribute('dark-bg', enabled ? '#ffffff' : '#3f3f46');
    if (el.coverFields) el.coverFields.hidden = !enabled;
    var knob = document.getElementById('has-cover-knob');
    if (knob) {
      knob.setAttribute('left', enabled ? '1.5rem' : '0.25rem');
      knob.style.left = enabled ? '1.5rem' : '0.25rem';
    }
    if (el.front) el.front.disabled = !enabled;
    if (el.back) el.back.disabled = !enabled;
  }

  function applyCoverDefaults() {
    if (!state.total) {
      return;
    }

    if (!coverEnabled()) {
      if (el.front) el.front.value = '';
      if (el.back) el.back.value = '';
      syncCoverSwitch();
      return;
    }

    syncCoverSwitch();

    var total = state.total;

    if (
      el.coverType &&
      el.coverType.value === 'plain'
    ) {
      el.front.value = '1';
      el.back.value = String(total);
      return;
    }

    el.front.value = '1-2';

    if (total >= 2) {
      el.back.value =
        (total - 1) +
        '-' +
        total;
    }
  }

  /*
   * Get selected page size.
   */
  function pageSizeMm() {
    var value =
      el.pageSize.value;

    if (value === 'pdf') {
      return {
        w: state.srcWmm,
        h: state.srcHmm
      };
    }

    if (value === 'custom') {
      var width =
        parseFloat(el.customW.value);

      var height =
        parseFloat(el.customH.value);

      if (
        !(width > 0) ||
        !(height > 0)
      ) {
        throw new Error(
          'Enter a width and height in mm for the custom page size.'
        );
      }

      return {
        w: width,
        h: height
      };
    }

    var preset =
      Imposer.PAGE_PRESETS[value];

    if (!preset) {
      throw new Error(
        'Unknown page size.'
      );
    }

    return {
      w: preset.w,
      h: preset.h
    };
  }

  /*
   * Update size information.
   */
  function updateSizeNote() {
    if (el.customWrap) el.customWrap.hidden = el.pageSize.value !== 'custom';
    if (el.customStockWrap) el.customStockWrap.hidden = !el.pressStock || el.pressStock.value !== 'custom';
    if (!el.sizeNote) return;

    try {
      if (!state.total) {
        el.sizeNote.textContent = '';
        return;
      }

      var page =
        pageSizeMm();

      var stock = Imposer.resolveStock(stockOptions(page)).stock;

      var text =
        'Each page ' +
        round1(page.w) +
        ' × ' +
        round1(page.h) +
        ' mm → sheet ' +
        round1(stock.w) +
        ' × ' +
        round1(stock.h) +
        ' mm';

      text += ' (' + stock.name + ' ' + stock.orientation + ', ' + stockOptions(page).layout.replace(/^.*?-(\\d+)up$/, '$1-up') + ' · ' + Imposer.resolveStock(stockOptions(page)).columns + '×' + Imposer.resolveStock(stockOptions(page)).rows + ' grid)';

      text += '.';

      el.sizeNote.textContent =
        text;

    } catch (error) {
      el.sizeNote.textContent = '';
    }
  }

  /*
   * Create the page-by-page source preview.
   *
   * This replaces the browser's <object PDF viewer>.
   */
  function setupSourcePreview() {
    var previous =
      document.getElementById('preview-prev');

    var next =
      document.getElementById('preview-next');

    if (!previous || !next) {
      return;
    }

    if (previous.dataset.previewBound === 'true') {
      return;
    }

    previous.dataset.previewBound = 'true';
    next.dataset.previewBound = 'true';

    function movePreviewPage(direction) {
      if (!state.sourcePreview.total) {
        return;
      }

      var nextPage = Math.min(
        state.sourcePreview.total,
        Math.max(1, state.sourcePreview.page + direction)
      );

      if (nextPage === state.sourcePreview.page) {
        return;
      }

      state.sourcePreview.page = nextPage;
      renderSourcePage(nextPage);
    }

    previous.onclick = function () {
      movePreviewPage(-1);
    };

    next.onclick = function () {
      movePreviewPage(1);
    };

    previous.onkeydown = function (event) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        movePreviewPage(-1);
      }
    };

    next.onkeydown = function (event) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        movePreviewPage(1);
      }
    };

    refreshAtomAttr();
  }

  function syncPreviewButtons() {
    var previous = document.getElementById('preview-prev');
    var next = document.getElementById('preview-next');

    if (!previous || !next) {
      return;
    }

    previous.disabled = state.sourcePreview.page <= 1 || !state.pdfjs;
    next.disabled = state.sourcePreview.page >= state.sourcePreview.total || !state.pdfjs;
  }

  /*
   * Render one source page.
   */
  async function renderSourcePage(
    pageNumber
  ) {
    if (!state.pdfjs) {
      return;
    }

    var pdf =
      state.pdfjs;

    var page =
      await pdf.getPage(
        pageNumber
      );

    var canvas =
      document.getElementById(
        'preview-canvas'
      );

    var label =
      document.getElementById(
        'preview-page-label'
      );

    if (!canvas) {
      return;
    }

    var viewport =
      page.getViewport({
        scale: 1.5
      });

    var context =
      canvas.getContext(
        '2d',
        {
          alpha: false
        }
      );

    canvas.width =
      Math.ceil(viewport.width);

    canvas.height =
      Math.ceil(viewport.height);

    await page.render({
      canvasContext: context,
      viewport: viewport
    }).promise;

    if (label) {
      label.textContent =
        'Page ' +
        pageNumber +
        ' / ' +
        state.sourcePreview.total;
    }

    syncPreviewButtons();
  }

  /*
   * Load the PDF into PDF.js.
   */
  async function loadSourcePreview(
    bytes
  ) {
    if (!window.pdfjsLib) {
      throw new Error(
        'PDF.js is not loaded. Add pdf.min.js and pdf.worker.min.js to the vendor folder.'
      );
    }

    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'assets/vendor/pdf.worker.min.js';

    /*
     * PDF.js can detach/transfer the ArrayBuffer.
     * Use a copy so pdf-lib can still use the original bytes.
     */
    var previewBytes =
      new Uint8Array(
        bytes
      );

    var task =
      window.pdfjsLib.getDocument({
        data: previewBytes
      });

    state.pdfjs =
      await task.promise;

    state.sourcePreview.total =
      state.pdfjs.numPages;

    state.sourcePreview.page = 1;

    if (el.preview) {
      el.preview.hidden = false;
    }

    await renderSourcePage(1);
  }

  /*
   * Create an actual rendered PDF page
   * for the imposed sheet preview.
   */
  async function renderPageIntoCanvas(
    pageNumber,
    canvas,
    options
  ) {
    options =
      options || {};

    if (
      pageNumber == null ||
      !state.pdfjs
    ) {
      return;
    }

    var page =
      await state.pdfjs.getPage(
        pageNumber
      );

    var scale =
      options.scale || 0.65;

    var viewport =
      page.getViewport({
        scale: scale
      });

    canvas.width =
      Math.ceil(viewport.width);

    canvas.height =
      Math.ceil(viewport.height);

    var context =
      canvas.getContext(
        '2d',
        {
          alpha: false
        }
      );

    await page.render({
      canvasContext: context,
      viewport: viewport
    }).promise;
  }

  /*
   * Visual page cell.
   */
  function createPageCell(
    slot,
    small
  ) {
    var pageNumber = slot && slot.kind === 'page' ? slot.sourcePage : null;
    var cell =
      document.createElement('div');

    cell.setAttribute(
      'display',
      'flex'
    );

    cell.setAttribute(
      'flex-col',
      ''
    );

    cell.setAttribute(
      'gap',
      '2'
    );

    cell.setAttribute(
      'items',
      'center'
    );

    cell.setAttribute(
      'justify',
      'center'
    );

    cell.setAttribute(
      'bg',
      '#ffffff'
    );

    cell.setAttribute(
      'dark-bg',
      '#18181b'
    );

    cell.setAttribute(
      'p',
      '2'
    );

    cell.setAttribute(
      'min-h',
      small ? '24' : '32'
    );

    cell.setAttribute(
      'overflow',
      'hidden'
    );

    cell.style.minWidth =
      '0';

    cell.style.border =
      '1px solid rgba(11,11,12,.18)';

    if (pageNumber == null) {
      var blank =
        document.createElement('div');

      blank.setAttribute(
        'display',
        'flex'
      );

      blank.setAttribute(
        'items',
        'center'
      );

      blank.setAttribute(
        'justify',
        'center'
      );

      blank.setAttribute(
        'font',
        'mono'
      );

      blank.setAttribute(
        'text-size',
        'xs'
      );

      blank.setAttribute(
        'font-weight',
        'bold'
      );

      blank.setAttribute(
        'text',
        '#777777'
      );

      blank.textContent = slot && slot.reason === 'signature-padding' ? 'PADDING BLANK' : slot && slot.reason === 'unused-form' ? 'UNUSED' : slot && slot.reason === 'intentional-cover' ? 'BLANK COVER' : 'BLANK';

      cell.appendChild(
        blank
      );

      return {
        element: cell,
        canvas: null,
        page: null
      };
    }

    var canvas =
      document.createElement(
        'canvas'
      );

    canvas.style.display =
      'block';

    canvas.style.width =
      '100%';

    canvas.style.height =
      'auto';

    canvas.style.maxHeight =
      small ? '220px' : '360px';

    canvas.style.objectFit =
      'contain';

    cell.appendChild(
      canvas
    );

    var number =
      document.createElement(
        'span'
      );

    number.setAttribute(
      'font',
      'mono'
    );

    number.setAttribute(
      'text-size',
      'xs'
    );

    number.setAttribute(
      'font-weight',
      'bold'
    );

    number.textContent =
      'Page ' +
      pageNumber;

    cell.appendChild(
      number
    );

    return {
      element: cell,
      canvas: canvas,
      page: pageNumber
    };
  }

  /*
   * Create the visual arrangement for one side.
   */
  async function renderSide(side) {
    var sideCol = document.createElement('div');
    sideCol.setAttribute('display', 'flex'); sideCol.setAttribute('flex-col', ''); sideCol.setAttribute('gap', '2');
    var label = document.createElement('span'); label.setAttribute('font', 'mono'); label.setAttribute('text-size', 'xs'); label.setAttribute('font-weight', 'bold');
    label.textContent = side.name + ' — ' + side.positions.map(function (slot, i) { return (i + 1) + ': ' + (slot.kind === 'page' ? 'Page ' + slot.sourcePage : slot.reason === 'signature-padding' ? 'Padding blank' : slot.reason === 'intentional-cover' ? 'Blank cover' : 'Unused position') + (side.positionRotations && side.positionRotations[i] ? ' (180°)' : ''); }).join(' · ');
    var grid = document.createElement('div'); grid.setAttribute('display', 'grid'); grid.setAttribute('gap', '2');
    grid.style.gridTemplateColumns = 'repeat(' + side.columns + ', minmax(0, 1fr))';
    sideCol.appendChild(label); sideCol.appendChild(grid);
    var cells = side.positions.map(function (slot, index) {
      var cell = createPageCell(slot, true);
      if (side.positionRotations && side.positionRotations[index] === 180) cell.element.style.transform = 'rotate(180deg)';
      return cell;
    });
    cells.forEach(function (cell) { grid.appendChild(cell.element); });
    for (var i = 0; i < cells.length; i++) {
      if (cells[i].page != null) await renderPageIntoCanvas(cells[i].page, cells[i].canvas, { scale: 0.65 });
    }
    return sideCol;
  }

  /*
   * Render one complete physical sheet.
   */
  async function renderSheet(sheet, formIndex) {
    var card = document.createElement('article');
    card.setAttribute('display', 'flex'); card.setAttribute('flex-col', ''); card.setAttribute('gap', '4');
    card.setAttribute('bg', '#ffffff'); card.setAttribute('dark-bg', '#0b0b0c'); card.setAttribute('p', '4');
    card.setAttribute('*border*', '2px'); card.setAttribute('border-style', 'solid'); card.setAttribute('border-color', '#0b0b0c'); card.setAttribute('dark-border-color', '#ffffff');
    var heading = document.createElement('div'); heading.setAttribute('display', 'flex'); heading.setAttribute('items', 'center'); heading.setAttribute('justify', 'between');
    var title = document.createElement('strong'); title.setAttribute('text-size', 'lg'); title.textContent = sheet.label + ' · ' + sheet.forms[formIndex].name;
    var type = document.createElement('span'); type.setAttribute('font', 'mono'); type.setAttribute('text-size', 'xs'); type.setAttribute('font-weight', 'bold'); type.setAttribute('text', '#ff2e93'); type.textContent = sheet.kind === 'cover' ? 'COVER' : 'PRINT SIDE';
    heading.appendChild(title); heading.appendChild(type);
    var rendered = await renderSide(sheet.forms[formIndex]);
    card.appendChild(heading); card.appendChild(rendered);
    return card;
  }

  /*
   * Describe covers in the metrics.
   */
  function describeCover(
    label,
    pages,
    blank
  ) {
    if (blank) {
      return (
        label +
        ': blank'
      );
    }

    if (!pages.length) {
      return null;
    }

    if (pages.length === 1) {
      return (
        label +
        ': page ' +
        pages[0]
      );
    }

    return (
      label +
      ': pages ' +
      pages.join('-')
    );
  }

  /*
   * Render the visual summary.
   *
   * The important part is that the summary
   * now shows the physical pages rather than
   * only text metrics.
   */
  async function renderSummary(
    result
  ) {
    var summary =
      result.summary;

    el.summary.textContent =
      '';

    var metrics = [
      {
        label: 'Source pages',
        value: String(summary.total)
      },
      {
        label: 'Inside sequence pages',
        value: String(summary.sequencePages)
      },
      {
        label: 'Signatures',
        value: String(summary.signatureCount)
      },
      {
        label: 'Press sheets',
        value: String(summary.physicalSheets)
      },
      {
        label: 'Front / back forms',
        value: summary.frontForms + ' / ' + summary.backForms
      },
      {
        label: 'Padding blanks',
        value: String(summary.paddingBlanks)
      },
      {
        label: 'Blank cover positions',
        value: String(summary.blankCoverPositions)
      }
    ];

    metrics.forEach(function (item) {
      var metric = document.createElement('div');
      metric.setAttribute('display', 'flex');
      metric.setAttribute('flex-col', '');
      metric.setAttribute('gap', '1');
      metric.setAttribute('p', '3');
      metric.setAttribute('bg', '#ffffff');
      metric.setAttribute('dark-bg', '#0b0b0c');
      metric.setAttribute('*border*', '1px');
      metric.setAttribute('border-style', 'solid');
      metric.setAttribute('border-color', '#cccccc');

      var label = document.createElement('span');
      label.setAttribute('text-size', 'xs');
      label.setAttribute('font-weight', 'bold');
      label.setAttribute('text', '#777777');
      label.textContent = item.label;

      var value = document.createElement('strong');
      value.setAttribute('text-size', 'lg');
      value.textContent = item.value;

      metric.appendChild(label);
      metric.appendChild(value);
      el.summary.appendChild(metric);
    });

    var coverDescriptions = [
      describeCover('Front', summary.frontCover, summary.frontBlank),
      describeCover('Back', summary.backCover, summary.backBlank)
    ].filter(Boolean);

    if (coverDescriptions.length) {
      var coverNote = document.createElement('p');
      coverNote.setAttribute('grid-column', '1 / -1');
      coverNote.setAttribute('text-size', 'sm');
      coverNote.setAttribute('text', '#555555');
      coverNote.setAttribute('dark-text', '#a1a1aa');
      coverNote.textContent = coverDescriptions.join(' · ');
      el.summary.appendChild(coverNote);
    }

    var signatureNote = document.createElement('p');
    signatureNote.setAttribute('grid-column', '1 / -1');
    signatureNote.setAttribute('text-size', 'sm');
    signatureNote.setAttribute('text', '#555555');
    signatureNote.setAttribute('dark-text', '#a1a1aa');
    signatureNote.textContent = summary.assembly + ' · ' + summary.sheet.name + ' ' + round1(summary.sheet.w) + ' × ' + round1(summary.sheet.h) + ' mm (' + summary.grid.columns + '×' + summary.grid.rows + ' grid, ' + summary.grid.pagesPerForm + ' positions per side)' + (summary.sheetsPerSignature.length ? ' · sheets/signature: ' + summary.sheetsPerSignature.join(' + ') : '') + (summary.omittedBodyPages ? ' · ' + summary.omittedBodyPages + ' remaining inside page(s) outside this sequence' : '');
    el.summary.appendChild(signatureNote);

    refreshAtomAttr();
  }

  /*
   * Render every physical sheet.
   */
  function previewGroups(result) {
    var groups = [];
    var coverIndex = result.sheets.findIndex(function (sheet) { return sheet.kind === 'cover'; });
    if (coverIndex >= 0) groups.push({ label: 'Cover', sheetIndexes: [coverIndex] });
    if (result.layout.indexOf('folded-') === 0) {
      result.signatures.forEach(function (signature) {
        groups.push({ label: 'Signature ' + signature.index, sheetIndexes: signature.sheets.map(function (sheet) { return result.sheets.indexOf(sheet); }) });
      });
    } else {
      result.sheets.forEach(function (sheet, index) { if (sheet.kind === 'body') groups.push({ label: sheet.label, sheetIndexes: [index] }); });
    }
    return groups;
  }

  async function renderSelectedPreview() {
    if (!state.plan || !el.sheets) return;
    var groups = previewGroups(state.plan);
    if (!groups.length) { el.sheets.textContent = 'No forms in this sequence.'; return; }
    var groupIndex = Math.max(0, Math.min(groups.length - 1, Number(el.previewGroup.value || 0)));
    var group = groups[groupIndex];
    var sheetIndex = Math.max(0, Math.min(group.sheetIndexes.length - 1, Number(el.previewSheet.value || 0)));
    var physicalIndex = group.sheetIndexes[sheetIndex];
    var sheet = state.plan.sheets[physicalIndex];
    var side = Number(el.previewSide.value || 0);
    el.sheets.textContent = '';
    el.sheets.style.gridTemplateColumns = 'minmax(0, 1fr)';
    el.sheets.appendChild(await renderSheet(sheet, side));
    refreshAtomAttr();
  }

  async function renderPlan(result) {
    state.plan = result;
    await renderSummary(result);
    var groups = previewGroups(result);
    previewDropdowns.group.setOptions(groups.map(function (group, index) { return { value: index, label: group.label }; }), 0);
    previewDropdowns.side.setValue(0);
    function updateSheets() {
      var group = groups[Number(el.previewGroup.value || 0)];
      previewDropdowns.sheet.setOptions((group ? group.sheetIndexes : []).map(function (_sheet, index) { return { value: index, label: 'Sheet ' + (index + 1) }; }), 0);
      renderSelectedPreview();
    }
    el.previewGroup.onchange = updateSheets;
    el.previewSheet.onchange = renderSelectedPreview;
    el.previewSide.onchange = renderSelectedPreview;
    updateSheets();
    refreshAtomAttr();
  }

  /*
   * Read uploaded PDF.
   */
  async function onFile() {
    showError('');

    el.result.hidden =
      true;

    var file =
      el.file.files[0];

    if (!file) {
      return;
    }

    try {
      var bytes =
        new Uint8Array(
          await file.arrayBuffer()
        );

      /*
       * pdf-lib reads the PDF and gives us
       * page count/dimensions.
       */
      var doc =
        await PDFLib.PDFDocument.load(
          bytes,
          {
            ignoreEncryption: true
          }
        );

      if (doc.getPageCount() < 1) {
        throw new Error(
          'The PDF contains no pages.'
        );
      }

      var first =
        doc.getPage(0).getSize();

      state.bytes =
        bytes;

      state.name =
        file.name.replace(
          /\.pdf$/i,
          ''
        );

      state.total =
        doc.getPageCount();

      state.srcWmm =
        first.width *
        PT_TO_MM;

      state.srcHmm =
        first.height *
        PT_TO_MM;

      state.sourcePreview.page =
        1;

      state.sourcePreview.total =
        state.total;

      if (el.pageStart) {
        el.pageStart.value = '1';
      }
      if (el.pageEnd) {
        el.pageEnd.value = String(state.total);
      }

      el.fileInfo.textContent =
        file.name +
        ' — ' +
        state.total +
        ' pages, ' +
        round1(state.srcWmm) +
        ' × ' +
        round1(state.srcHmm) +
        ' mm each.';

      if (el.fileName) {
        el.fileName.textContent =
          file.name;
      }

      applyCoverDefaults();

      updateSizeNote();

      /*
       * Load source PDF into PDF.js.
       */
      await loadSourcePreview(
        bytes
      );

      el.build.disabled =
        false;

    } catch (error) {
      state.bytes =
        null;

      state.total =
        0;

      state.pdfjs =
        null;

      el.build.disabled =
        true;

      el.fileInfo.textContent =
        '';

      if (el.preview) {
        el.preview.hidden =
          true;
      }

      showError(
        'Could not read that PDF: ' +
        error.message
      );
    }
  }

  /*
   * Build final booklet.
   */
  async function onBuild() {
    showError('');

    el.build.disabled =
      true;

    try {
      if (!state.bytes) {
        throw new Error(
          'Choose a PDF first.'
        );
      }

      /* Reserve source cover pages first, then plan by method and selected count. */
      var result =
        Imposer.plan({
          total:
            state.total,
          hasCover: coverEnabled(),
          pageStart: el.pageStart && el.pageStart.value !== '' ? Number(el.pageStart.value) : 1,
          pageEnd: el.pageEnd && el.pageEnd.value !== '' ? Number(el.pageEnd.value) : state.total,

          front:
            el.front.value,

          back:
            el.back.value,

          method: el.method.value,
          layout: currentLayout(),
          sequenceCount: sequenceCount(),
          signatureSheets:
            signatureSheetCount(),
          pageWmm: pageSizeMm().w,
          pageHmm: pageSizeMm().h,
          marginMm: Number(el.marginMm.value || 0),
          gutterMm: Number(el.gutterMm.value || 0),
          bleedMm: Number(el.bleedMm.value || 0),
          customStock: el.pressStock.value === 'custom' ? { widthMm: Number(el.stockW.value), heightMm: Number(el.stockH.value) } : null,
          backRotation: Number(el.backRotation.value)
        });

      var pageSize =
        pageSizeMm();

      var sheet = Imposer.resolveStock(stockOptions(pageSize)).stock;

      /*
       * Render the arrangement first.
       */
      el.result.hidden =
        false;

      await renderPlan(
        result
      );

      /*
       * Build actual PDF.
       */
      var output =
        await Imposer.build(
          state.bytes,
          result,
          {
            sheetW: sheet.w,
            sheetH: sheet.h
          },
          PDFLib,
          stockOptions(pageSize)
        );

      /*
       * Clean up old download URL.
       */
      if (state.url) {
        URL.revokeObjectURL(
          state.url
        );
      }

      state.url =
        URL.createObjectURL(
          new Blob(
            [output],
            {
              type:
                'application/pdf'
            }
          )
        );

      el.download.href =
        state.url;

      el.download.download =
        state.name +
        '-booklet.pdf';

    } catch (error) {
      el.result.hidden =
        true;

      showError(
        error.message
      );

    } finally {
      el.build.disabled =
        !state.bytes;
    }
  }

  /*
   * Remove uploaded PDF.
   */
  function removeFile() {
    if (state.url) {
      URL.revokeObjectURL(
        state.url
      );

      state.url =
        null;
    }

    state.bytes =
      null;

    state.total =
      0;

    state.pdfjs =
      null;

    state.sourcePreview.page =
      1;

    state.sourcePreview.total =
      0;

    el.file.value =
      '';

    el.fileInfo.textContent =
      '';

    if (el.fileName) {
      el.fileName.textContent =
        '';
    }

    if (el.preview) {
      el.preview.hidden =
        true;
    }

    if (el.pageStart) {
      el.pageStart.value = '1';
    }
    if (el.pageEnd) {
      el.pageEnd.value = '1';
    }

    el.result.hidden =
      true;

    el.build.disabled =
      true;

    showError('');

    if (el.coverType) {
      applyCoverDefaults();
    }

    updateSizeNote();
  }

  /*
   * Events.
   */
  if (el.file) {
    el.file.addEventListener(
      'change',
      onFile
    );
  }

  if (el.removeFile) {
    el.removeFile.addEventListener(
      'click',
      removeFile
    );
  }

  if (el.coverType) {
    el.coverType.addEventListener(
      'change',
      applyCoverDefaults
    );
  }

  if (el.hasCover) {
    el.hasCover.addEventListener('click', function () {
      var enabled = coverEnabled();
      if (el.hasCover.type === 'checkbox') {
        el.hasCover.checked = !enabled;
      } else {
        el.hasCover.setAttribute('aria-checked', String(!enabled));
      }
      syncCoverSwitch();
      applyCoverDefaults();
      if (el.result) el.result.hidden = true;
    });
    syncCoverSwitch();
  }

  if (el.pageStart || el.pageEnd) {
    [el.pageStart, el.pageEnd].forEach(function (input) {
      if (!input) return;
      input.addEventListener('input', function () { if (el.result) el.result.hidden = true; });
      input.addEventListener('change', function () { if (el.result) el.result.hidden = true; });
    });
  }

  if (el.pageSize) {
    el.pageSize.addEventListener(
      'change',
      updateSizeNote
    );
  }

  setupDropdown(el.sizeTrigger, el.sizeList, el.pageSize, el.sizeLabel, el.customWrap);
  setupDropdown(el.signatureTrigger, el.signatureList, el.signatureSheets, el.signatureLabel, el.signatureCustomWrap);
  var previewDropdowns = {
    group: setupDropdown($('preview-group-trigger'), $('preview-group-list'), el.previewGroup, $('preview-group-label')),
    sheet: setupDropdown($('preview-sheet-trigger'), $('preview-sheet-list'), el.previewSheet, $('preview-sheet-label')),
    side: setupDropdown($('preview-side-trigger'), $('preview-side-list'), el.previewSide, $('preview-side-label'))
  };
  setupDropdown($('sequence-count-trigger'), $('sequence-count-list'), el.sequenceCount, $('sequence-count-label'));
  setupDropdown($('binding-method-trigger'), $('binding-method-list'), el.method, $('binding-method-label'));
  setupDropdown($('layout-method-trigger'), $('layout-method-list'), el.layout, $('layout-method-label'));
  syncLayoutChoices();
  setupDropdown($('press-stock-trigger'), $('press-stock-list'), el.pressStock, $('press-stock-label'));
  setupDropdown($('back-rotation-trigger'), $('back-rotation-list'), el.backRotation, $('back-rotation-label'));

  if (el.method) el.method.addEventListener('change', updateMethodControls);
  if (el.layout) el.layout.addEventListener('change', updateSizeNote);
  if (el.pressStock) el.pressStock.addEventListener('change', updateSizeNote);
  if (el.sequenceCount) el.sequenceCount.addEventListener('change', function () {
    el.sequenceCustomWrap.hidden = el.sequenceCount.value !== 'custom';
    if (el.result) el.result.hidden = true;
  });
  [el.sequenceCustom, el.signatureCustom, el.backRotation, el.stockW, el.stockH, el.marginMm, el.gutterMm, el.bleedMm].forEach(function (input) {
    if (!input) return;
    input.addEventListener('input', function () { if (el.result) el.result.hidden = true; updateSizeNote(); });
    input.addEventListener('change', function () { if (el.result) el.result.hidden = true; updateSizeNote(); });
  });

  if (el.signatureSheets) {
    el.signatureSheets.addEventListener('change', updateSignatureControls);
  }

  if (el.signatureCustom) {
    el.signatureCustom.addEventListener('input', function () {
      if (el.result) el.result.hidden = true;
    });
  }

  if (el.customW) {
    el.customW.addEventListener(
      'input',
      updateSizeNote
    );
  }

  if (el.customH) {
    el.customH.addEventListener(
      'input',
      updateSizeNote
    );
  }

  if (el.build) {
    el.build.addEventListener(
      'click',
      onBuild
    );
  }

  /*
   * Replace the browser's PDF object with
   * our controlled PDF.js viewer.
   */
  setupSourcePreview();
  updateSignatureControls();
  updateMethodControls();

  /*
   * Initial UI state.
   */
  if (el.build) {
    el.build.disabled =
      !state.bytes;
  }

})();
