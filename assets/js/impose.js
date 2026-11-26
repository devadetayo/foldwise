/*
 * Foldwise — impose.js
 *
 * Pure booklet/imposition logic.
 *
 * Rules:
 * - Covers are removed from the BODY before padding.
 * - Reserved covers are removed before selecting the body sequence.
 * - Each folded signature is padded independently to the chosen sheet capacity.
 * - Cover pages are never counted as body pages.
 * - 1 cover page = outside of that cover.
 * - 2 cover pages = outside + inside of that cover.
 * - "blank" = physical cover side exists but contains no source page.
 *
 * Folded imposition (saddle stitch AND section sewn, per signature):
 *
 * One folded sheet g (0 = outermost) of a signature of n pages carries:
 *
 *   OUTER SPREAD:  [n-1-2g] [2g]          (0-based page indices)
 *   INNER SPREAD:  [2g+1]   [n-2-2g]
 *
 * Example body of 32 pages (1-based):
 *
 *   Folded sheet 1:  outer 32 | 1    inner  2 | 31
 *   Folded sheet 2:  outer 30 | 3    inner  4 | 29
 *
 * A press sheet side with more than 2 positions carries several nested
 * folded sheets, one spread slot each. Each cut piece must hold BOTH sides
 * of ONE folded sheet, so the back side is derived from the front by
 * mirroring columns (long-edge flip) and swapping every page for the page
 * printed on its reverse. 4-up (2 x 2) for 32 pages, press sheet 1:
 *
 *   FRONT (top row rotated 180):   1  32      BACK (top row rotated 180):  31  2
 *   FRONT (bottom row upright):    4  29      BACK (bottom row upright):   30  3
 *
 * Rows in the top half show a folded sheet's outer spread and are rotated
 * 180 degrees (head-to-head); rotated rows list their pages reversed so the
 * piece reads correctly once turned upright. Rows in the bottom half show
 * the inner spread, upright.
 *
 * Section sewn: each press sheet is ONE folded section (not cut apart).
 * An 8-up sheet (4 x 2 per side) is folded V, H, V into a 16-page section
 * holding pages 1-16 in reading order; the next sheet holds 17-32, and so
 * on, stacked and sewn through the last fold (the spine). The cell layout
 * is derived by simulating the physical folds (see foldedSectionLayout),
 * e.g. 16 pages, side with page 1:   5r 12r  9r  8r
 *                                    4  13  16   1
 *                  other side:       7r 10r 11r  6r
 *                                    2  15  14   3     (r = rotated 180)
 *
 * Output remains vector PDF content when built with pdf-lib.
 */

(function (global) {
  'use strict';

  var STANDARD_SHEETS = [
    { name: 'A1', w: 841, h: 594 },
    { name: 'A2', w: 594, h: 420 },
    { name: 'A3', w: 420, h: 297 },
    { name: 'A4', w: 297, h: 210 },
    { name: 'A5', w: 210, h: 148 },
    { name: 'A6', w: 148, h: 105 }
  ];

  var SNAP_MM = 1.5;

  var PAGE_PRESETS = {
    A6: { w: 105, h: 148 },
    A5: { w: 148.5, h: 210 },
    B5: { w: 176, h: 250 },
    A4: { w: 210, h: 297 }
  };

  var MM_TO_PT = 72 / 25.4;

  function round1(value) {
    return Math.round(Number(value) * 10) / 10;
  }

  /*
   * Parse:
   *
   * 1
   * 1-2
   * 25-26
   *
   * "blank" is handled separately by parseCover().
   */
  function parseRange(text, total, label) {
    var value = String(text == null ? '' : text).trim();

    if (!value) {
      return [];
    }

    var match = value.match(/^(\d+)\s*(?:[-–]\s*(\d+))?$/);

    if (!match) {
      throw new Error(
        label +
        ': "' +
        value +
        '" is not a page number or range like 1-2.'
      );
    }

    var start = Number(match[1]);
    var end = match[2] ? Number(match[2]) : start;

    if (start < 1 || end < start || end > total) {
      throw new Error(
        label +
        ': pages must be between 1 and ' +
        total +
        '.'
      );
    }

    var pages = [];

    for (var i = start; i <= end; i++) {
      pages.push(i);
    }

    return pages;
  }

  /*
   * "blank" means the physical cover exists,
   * but there is no source PDF page assigned to it.
   */
  function parseCover(text, total, label) {
    var value = String(text == null ? '' : text).trim();

    if (!value) {
      return {
        pages: [],
        blank: false
      };
    }

    var key = value.toLowerCase();

    if (
      key === 'blank' ||
      key === 'empty' ||
      key === 'none'
    ) {
      return {
        pages: [],
        blank: true
      };
    }

    return {
      pages: parseRange(value, total, label),
      blank: false
    };
  }

  function validateCovers(total, frontCover, backCover) {
    var front = frontCover.pages;
    var back = backCover.pages;

    if (front.length > 2) {
      throw new Error(
        'Front cover can contain only 1 page or 2 pages.'
      );
    }

    if (back.length > 2) {
      throw new Error(
        'Back cover can contain only 1 page or 2 pages.'
      );
    }

    if (front.length && front[0] !== 1) {
      throw new Error(
        'Front cover must start at page 1.'
      );
    }

    if (back.length && back[back.length - 1] !== total) {
      throw new Error(
        'Back cover must end at the last page (' +
        total +
        ').'
      );
    }

    /*
     * Make sure the selected cover ranges don't overlap.
     */
    var used = {};

    front.forEach(function (page) {
      used[page] = 'front';
    });

    back.forEach(function (page) {
      if (used[page]) {
        throw new Error(
          'Front and back cover selections overlap at page ' +
          page +
          '.'
        );
      }

      used[page] = 'back';
    });
  }

  function resolvePageRange(total, input) {
    var startValue = input && (input.pageStart == null || input.pageStart === '' ? 1 : Number(input.pageStart));
    var endValue = input && (input.pageEnd == null || input.pageEnd === '' ? total : Number(input.pageEnd));

    if (!Number.isInteger(startValue) || startValue < 1 || startValue > total) {
      throw new Error('Page start must be between 1 and ' + total + '.');
    }

    if (!Number.isInteger(endValue) || endValue < 1 || endValue > total || endValue < startValue) {
      throw new Error('Page end must be between ' + startValue + ' and ' + total + '.');
    }

    return {
      start: startValue,
      end: endValue
    };
  }

  /*
   * Build the body after removing covers.
   *
   * IMPORTANT:
   * Padding happens ONLY in plan(), per signature, after this.
   *
   * This means covers never affect where the blank pages are inserted.
   */
  function buildBody(total, frontCover, backCover) {
    var reserved = new Set(frontCover.pages.concat(backCover.pages));
    var body = [];
    for (var page = 1; page <= total; page++) if (!reserved.has(page)) body.push(page);
    return { body: body, padded: body.slice(), blanks: 0 };
  }

  /*
   * Create physical cover sheet.
   *
   * Outside:
   *
   *   [back outside] [front outside]
   *
   * Inside:
   *
   *   [front inside] [back inside]
   *
   * A one-page front cover:
   *   outside = page 1
   *   inside  = blank
   *
   * A two-page front cover:
   *   outside = page 1
   *   inside  = page 2
   */
  function normalizeRotationDegrees(value) {
    var normalized = ((Number(value) % 360) + 360) % 360;
    if (normalized === 90) return 90;
    if (normalized === 180) return 180;
    if (normalized === 270) return 270;
    return 0;
  }

  function withPlacementMetadata(slot, meta) {
    meta = meta || {};
    var base = {
      sourcePageIndex: slot && slot.kind === 'page' ? slot.sourcePage - 1 : null,
      originalPageNumber: slot && slot.kind === 'page' ? slot.sourcePage : null,
      logicalPageNumber: slot && slot.kind === 'page' ? slot.sourcePage : null,
      signatureIndex: null,
      sheetIndex: null,
      globalSheetIndex: null,
      printedSide: null,
      gridPosition: { column: 0, row: 0 },
      placedPageWidthMm: null,
      placedPageHeightMm: null,
      rotationDegrees: 0,
      transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
      pageType: slot && slot.kind === 'blank' ? 'blank' : 'inside',
      automaticPadding: slot && slot.kind === 'blank' && slot.reason === 'signature-padding',
      intentionalBlank: slot && slot.kind === 'blank' && slot.reason === 'intentional-cover',
      mirrored: false
    };
    var merged = Object.assign({}, slot, base, meta, {
      gridPosition: meta.gridPosition || base.gridPosition,
      transform: meta.transform || base.transform,
      rotationDegrees: normalizeRotationDegrees(meta.rotationDegrees == null ? base.rotationDegrees : meta.rotationDegrees),
      sourcePageIndex: slot && slot.kind === 'page' ? (meta.sourcePageIndex == null ? slot.sourcePage - 1 : meta.sourcePageIndex) : (meta.sourcePageIndex == null ? null : meta.sourcePageIndex),
      originalPageNumber: slot && slot.kind === 'page' ? (meta.originalPageNumber == null ? slot.sourcePage : meta.originalPageNumber) : (meta.originalPageNumber == null ? null : meta.originalPageNumber),
      logicalPageNumber: slot && slot.kind === 'page' ? (meta.logicalPageNumber == null ? slot.sourcePage : meta.logicalPageNumber) : (meta.logicalPageNumber == null ? null : meta.logicalPageNumber),
      pageType: meta.pageType || base.pageType,
      automaticPadding: meta.automaticPadding == null ? base.automaticPadding : meta.automaticPadding,
      intentionalBlank: meta.intentionalBlank == null ? base.intentionalBlank : meta.intentionalBlank
    });
    return merged;
  }

  function blank(reason, meta) {
    var normalizedReason = reason || 'intentional-cover';
    return withPlacementMetadata({ kind: 'blank', reason: normalizedReason }, Object.assign({
      pageType: normalizedReason === 'intentional-cover' ? 'cover' : normalizedReason === 'signature-padding' ? 'padding' : 'blank',
      automaticPadding: normalizedReason === 'signature-padding',
      intentionalBlank: normalizedReason === 'intentional-cover'
    }, meta || {}));
  }
  function page(sourcePage, meta) { return withPlacementMetadata({ kind: 'page', sourcePage: sourcePage }, meta || {}); }
  function slotPage(slot) { return slot && slot.kind === 'page' ? slot.sourcePage : null; }
  function form(name, columns, rows, positions, rotation) {
    return { name: name, columns: columns, rows: rows, positions: positions, rotation: rotation || 0, positionRotations: positions.map(function () { return 0; }) };
  }
  function setPositionRotations(formDef, rotations) { formDef.positionRotations = rotations; return formDef; }

  /*
   * Head-to-head rotation pattern for folded multi-row grids:
   * every cell in the TOP HALF of the rows is rotated 180 degrees.
   *   2 rows -> row 0;  4 rows -> rows 0 and 1;  1 row -> nothing.
   */
  function gridRotations(columns, rows) {
    return Array.from({ length: columns * rows }, function (_, index) {
      return rows > 1 && Math.floor(index / columns) * 2 < rows ? 180 : 0;
    });
  }
  function noRotations(columns, rows) {
    return Array.from({ length: columns * rows }, function () { return 0; });
  }


  /*
   * Fold simulation for ONE press sheet folded into ONE section.
   *
   * The sheet has `cols` x `rows` cells per side (power-of-two cell count).
   * Folds alternate, the LAST fold is always vertical (its crease is the
   * spine), e.g. 4 x 2: V, H, V; 2 x 2: H, V; 2 x 1: V; 4 x 4: H, V, H, V.
   * Every layer carries a 2x2 linear map and a flip flag; folding reflects
   * the moving half over the retained half and stacks it on top. The final
   * stack, read from the top, gives leaf k = pages 2k+1 (up face) and
   * 2k+2 (face seen after turning the leaf). Rotation of each cell is the
   * angle needed so the page reads upright in the finished section.
   *
   * Of the possible fold directions, the one used is the standard one:
   * last fold left over right (spine on the left), and page 1 upright in the
   * bottom-right cell of the first printed side.
   */
  var sectionLayoutCache = {};
  function mat2(a, b) { return [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3]]; }
  function matAngle(m) {
    if (m[0] === 1 && m[3] === 1 && !m[1] && !m[2]) return 0;
    if (m[0] === -1 && m[3] === -1 && !m[1] && !m[2]) return 180;
    return null;
  }
  function simulateSectionFold(cols, rows, dirs) {
    var MX = [-1, 0, 0, 1], MY = [1, 0, 0, -1], ID = [1, 0, 0, 1];
    var folds = Math.round(Math.log(cols * rows) / Math.LN2);
    var grid = [], r, c, i;
    for (r = 0; r < rows; r++) { grid.push([]); for (c = 0; c < cols; c++) grid[r].push([{ id: r * cols + c, flip: 0, lin: ID }]); }
    var curR = rows, curC = cols, axes = [];
    function moveLayers(stack, reflect) {
      return stack.slice().reverse().map(function (l) { return { id: l.id, flip: l.flip ^ 1, lin: mat2(reflect, l.lin) }; });
    }
    for (i = 1; i <= folds; i++) {
      var axis = (folds - i) % 2 === 0 ? 'V' : 'H', dir = dirs[i - 1], next = [];
      axes.push(axis);
      if (axis === 'V') {
        if (curC < 2) return null;
        var halfC = curC / 2;
        for (r = 0; r < curR; r++) {
          next.push([]);
          for (c = 0; c < halfC; c++) {
            var keepC = dir === 'L' ? halfC + c : c;
            next[r].push(grid[r][keepC].concat(moveLayers(grid[r][curC - 1 - keepC], MX)));
          }
        }
        curC = halfC;
      } else {
        if (curR < 2) return null;
        var halfR = curR / 2;
        for (r = 0; r < halfR; r++) {
          next.push([]);
          var keepR = dir === 'T' ? halfR + r : r;
          for (c = 0; c < curC; c++) next[r].push(grid[keepR][c].concat(moveLayers(grid[curR - 1 - keepR][c], MY)));
        }
        curR = halfR;
      }
      grid = next;
    }
    var stack = grid[0][0].slice().reverse();   // top layer first
    var sideA = new Array(cols * rows), sideB = new Array(cols * rows);
    for (var k = 0; k < stack.length; k++) {
      var L = stack[k], r0 = Math.floor(L.id / cols), c0 = L.id % cols;
      var mirrorId = r0 * cols + (cols - 1 - c0);        // same region seen from the other side (long-edge flip)
      var upIsFront = L.flip === 0;
      var viewFront = upIsFront ? L.lin : mat2(MX, L.lin);
      var viewBackBase = mat2(L.lin, MX);
      var viewBack = upIsFront ? mat2(MX, viewBackBase) : viewBackBase;
      var rotFront = matAngle(viewFront), rotBack = matAngle(viewBack);
      if (rotFront == null || rotBack == null) return null;
      sideA[L.id] = { page: upIsFront ? 2 * k : 2 * k + 1, rot: rotFront };
      sideB[mirrorId] = { page: upIsFront ? 2 * k + 1 : 2 * k, rot: rotBack };
    }
    return { sideA: sideA, sideB: sideB, axes: axes, lastDir: dirs[folds - 1], topIsFront: stack[0].flip === 0, topId: stack[0].id };
  }
  function foldedSectionLayout(cols, rows) {
    var key = cols + 'x' + rows;
    if (sectionLayoutCache[key]) return sectionLayoutCache[key];
    var cells = cols * rows, folds = Math.round(Math.log(cells) / Math.LN2);
    if (Math.pow(2, folds) !== cells) throw new Error('Section-sewn needs a power-of-two grid; ' + key + ' is not supported.');
    for (var mask = 0; mask < (1 << folds); mask++) {
      var dirs = [];
      for (var i = 1; i <= folds; i++) {
        var bit = (mask >> (i - 1)) & 1, isV = (folds - i) % 2 === 0;
        dirs.push(isV ? (bit ? 'R' : 'L') : (bit ? 'B' : 'T'));
      }
      var sim = simulateSectionFold(cols, rows, dirs);
      if (!sim || sim.lastDir !== 'L') continue;
      var first = sim.topIsFront ? sim.sideA : sim.sideB, second = sim.topIsFront ? sim.sideB : sim.sideA;
      var p1 = first[(rows - 1) * cols + (cols - 1)];
      if (!p1 || p1.page !== 0 || p1.rot !== 0) continue;
      var layout = {
        first: first, second: second,
        folds: sim.axes.map(function (axis, idx) { return { sequence: idx + 1, axis: axis === 'V' ? 'vertical' : 'horizontal', moves: dirs[idx] === 'L' ? 'left over right' : dirs[idx] === 'R' ? 'right over left' : dirs[idx] === 'T' ? 'top over bottom' : 'bottom over top' }; })
      };
      sectionLayoutCache[key] = layout;
      return layout;
    }
    throw new Error('No validated fold sequence for a ' + cols + ' x ' + rows + ' section.');
  }

  function annotateForm(formDef, side, signatureIndex, sheetIndex, globalSheetIndex, sheetLabel) {
    return Object.assign({}, formDef, {
      positions: formDef.positions.map(function (slot, positionIndex) {
        var column = positionIndex % formDef.columns;
        var row = Math.floor(positionIndex / formDef.columns);
        var formRotation = ((formDef.rotation || 0) + (formDef.positionRotations[positionIndex] || 0)) % 360;
        var normalizedRotation = normalizeRotationDegrees(formRotation);
        var basePageType = slot && slot.kind === 'blank'
          ? (slot.reason === 'intentional-cover' ? 'cover' : slot.reason === 'signature-padding' ? 'padding' : 'blank')
          : 'inside';
        var placementMeta = {
          sourcePageIndex: slot && slot.kind === 'page' ? slot.sourcePage - 1 : null,
          originalPageNumber: slot && slot.kind === 'page' ? slot.sourcePage : null,
          logicalPageNumber: slot && slot.kind === 'page' ? slot.sourcePage : null,
          signatureIndex: signatureIndex,
          sheetIndex: sheetIndex,
          globalSheetIndex: globalSheetIndex,
          printedSide: side,
          gridPosition: { column: column, row: row },
          placedPageWidthMm: null,
          placedPageHeightMm: null,
          rotationDegrees: normalizedRotation,
          transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
          pageType: basePageType,
          automaticPadding: slot && slot.kind === 'blank' && slot.reason === 'signature-padding',
          intentionalBlank: slot && slot.kind === 'blank' && slot.reason === 'intentional-cover',
          mirrored: false
        };
        return withPlacementMetadata(slot, placementMeta);
      })
    });
  }
  function isFolded(method) { return method === 'saddle-stitch' || method === 'section-sewn'; }

  function resolveStock(input) {
    var method = input.method || 'saddle-stitch';
    var layout = input.layout || (isFolded(method) ? 'folded-4up' : 'cut-gather-2up');
    if ((isFolded(method) && layout.indexOf('folded-') !== 0) || (!isFolded(method) && layout.indexOf('cut-gather-') !== 0)) {
      throw new Error(layout + ' is not supported with ' + method + '.');
    }
    var positions = Number((layout.match(/(?:folded|cut-gather)-(\d+)up/) || [])[1] || 2) / (layout.indexOf('folded-') === 0 ? 2 : 1);
    var cols = positions <= 4 ? 2 : 4;
    var rows = positions / cols;
    var margin = Number(input.marginMm || 0), gutter = Number(input.gutterMm || 0), bleed = Number(input.bleedMm || 0);
    var pw = Number(input.pageWmm), ph = Number(input.pageHmm);
    if (![pw, ph, margin, gutter, bleed].every(Number.isFinite) || pw <= 0 || ph <= 0 || margin < 0 || gutter < 0 || bleed < 0) {
      throw new Error('Page size, margins, gutters, and bleed clearance must be valid dimensions.');
    }
    var neededW = cols * (pw + bleed * 2) + gutter * (cols - 1) + margin * 2;
    var neededH = rows * (ph + bleed * 2) + gutter * (rows - 1) + margin * 2;
    var stock;
    if (input.customStock) {
      var cw = Number(input.customStock.widthMm), ch = Number(input.customStock.heightMm);
      if (!(cw > 0) || !(ch > 0)) throw new Error('Enter valid custom press-sheet dimensions.');
      if (cw + 0.001 < neededW || ch + 0.001 < neededH) throw new Error('Custom sheet is too small; this layout needs at least ' + round1(neededW) + ' × ' + round1(neededH) + ' mm.');
      stock = { name: 'Custom', w: cw, h: ch, orientation: cw >= ch ? 'landscape' : 'portrait' };
    } else {
      var fits = [];
      STANDARD_SHEETS.forEach(function (item) {
        var shortEdge = Math.min(item.w, item.h), longEdge = Math.max(item.w, item.h);
        [{ w: shortEdge, h: longEdge, orientation: 'portrait' }, { w: longEdge, h: shortEdge, orientation: 'landscape' }].forEach(function (oriented) {
          if (oriented.w + 0.001 >= neededW && oriented.h + 0.001 >= neededH) fits.push({ name: item.name, w: oriented.w, h: oriented.h, orientation: oriented.orientation });
        });
      });
      fits.sort(function (a, b) { return a.w * a.h - b.w * b.h; });
      if (!fits.length) throw new Error('No standard sheet fits this layout (' + round1(neededW) + ' × ' + round1(neededH) + ' mm required). Choose custom stock.');
      stock = fits[0];
    }
    return { stock: stock, columns: cols, rows: rows, requiredWidthMm: neededW, requiredHeightMm: neededH, layout: layout };
  }

  function buildCoverSheet(frontCover, backCover, layout, backRotation) {
    var front = frontCover.pages, back = backCover.pages;
    if (!front.length && !back.length && !frontCover.blank && !backCover.blank) return null;
    var blankCover = function () { return blank('intentional-cover'); };
    var outside = [backCover.blank ? blankCover() : (back.length ? page(back[back.length - 1]) : blankCover()), frontCover.blank ? blankCover() : (front.length ? page(front[0]) : blankCover())];
    var inside = [frontCover.blank ? blankCover() : (front.length > 1 ? page(front[1]) : blankCover()), backCover.blank ? blankCover() : (back.length > 1 ? page(back[0]) : blankCover())];
    var count = Number((layout.match(/(?:folded|cut-gather)-(\d+)up/) || [])[1] || 2) / (layout.indexOf('folded-') === 0 ? 2 : 1);
    var cols = count <= 4 ? 2 : 4, rows = count / cols;
    while (outside.length < count) outside.push(blankCover());
    while (inside.length < count) inside.push(blankCover());
    // The cover is a single folded sheet, so it is never head-to-head rotated.
    return {
      kind: 'cover',
      label: 'Cover',
      forms: [
        annotateForm(setPositionRotations(form('Outside', cols, rows, outside), noRotations(cols, rows)), 'outside', null, null, 1, 'Cover'),
        annotateForm(setPositionRotations(form('Inside', cols, rows, inside, backRotation), noRotations(cols, rows)), 'inside', null, null, 1, 'Cover')
      ]
    };
  }

  /*
   * Main planning function.
   */
  function plan(input) {
    input = input || {};
    var total = Number(input.total), method = input.method || 'saddle-stitch';
    if (!Number.isInteger(total) || total < 1) throw new Error('The PDF must contain at least one page.');
    var folded = isFolded(method);
    var layout = input.layout || (folded ? 'folded-4up' : 'cut-gather-2up');
    var resolved = resolveStock({ method: method, layout: layout, pageWmm: input.pageWmm, pageHmm: input.pageHmm, marginMm: input.marginMm, gutterMm: input.gutterMm, bleedMm: input.bleedMm, customStock: input.customStock });
    var signatureSheets = Number(input.signatureSheets || 0);
    if (method === 'saddle-stitch' && (!Number.isInteger(signatureSheets) || signatureSheets < 1 || signatureSheets > 32)) throw new Error('Sheets per signature must be between 1 and 32.');
    var hasCover = input.hasCover !== false;
    var frontCover = hasCover ? parseCover(input.front, total, 'Front cover') : { pages: [], blank: false }, backCover = hasCover ? parseCover(input.back, total, 'Back cover') : { pages: [], blank: false };
    if (hasCover) validateCovers(total, frontCover, backCover);
    var body = buildBody(total, frontCover, backCover).body;
    var range = resolvePageRange(total, input);
    var allowedBody = body.filter(function (page) { return page >= range.start && page <= range.end; });
    var requestedCount = Number(input.sequenceCount || 0);
    if (requestedCount && (!Number.isInteger(requestedCount) || requestedCount < 1 || requestedCount > allowedBody.length)) throw new Error('Sequence count must be between 1 and ' + allowedBody.length + ' pages, or choose All.');
    var sequence = requestedCount ? allowedBody.slice(0, requestedCount) : allowedBody.slice();
    var rotation = Number(input.backRotation || 0) === 180 ? 180 : 0;
    var sheets = [], signatures = [], paddingBlanks = 0;
    var cover = buildCoverSheet(frontCover, backCover, layout, rotation);
    var globalSheetIndex = cover ? 1 : 0;
    if (cover) sheets.push(cover);
    if (folded) {
      var up = Number((layout.match(/folded-(\d+)up/) || [])[1] || 4);
      var positionsPerSide = up / 2;
      var pagesPerSheet = up;
      // Saddle stitch is one booklet sequence. Section sewn makes every press
      // sheet its own folded section of consecutive pages (1-16, 17-32, ...),
      // so the sheets-per-signature control does not apply to it.
      var maxPages = method === 'saddle-stitch' ? sequence.length : pagesPerSheet;
      for (var start = 0; start < sequence.length;) {
        var originals = sequence.slice(start, start + maxPages), logical = originals.slice();
        var pad = (pagesPerSheet - logical.length % pagesPerSheet) % pagesPerSheet;
        for (var b = 0; b < pad; b++) logical.push(null);
        paddingBlanks += pad;
        var signatureSheetsList = [];
        var signatureIndex = signatures.length + 1;
        var n = logical.length;
        var at = function (i) { var p = logical[i]; return p == null ? blank('signature-padding') : page(p); };
        // Page printed on the reverse of page index i within this signature.
        var partner = function (i) { return i < n / 2 ? (i ^ 1) : n - 1 - ((n - 1 - i) ^ 1); };
        var cols = positionsPerSide <= 4 ? 2 : 4, rows = positionsPerSide / cols, rotations = gridRotations(cols, rows);
        var foldedPerPress = positionsPerSide / 2;   // nested folded sheets on one press sheet
        var slotsPerRow = cols / 2;                  // spreads (2 cells) per row
        var sect = method === 'section-sewn' ? foldedSectionLayout(cols, rows) : null;
        for (var si = 0; si < logical.length / pagesPerSheet; si++) {
          var frontPositions, backPositions, frontRot = rotations, backRot = rotations;
          if (sect) {
            // One press sheet = one folded section of consecutive pages.
            var unitPages = [], uj;
            for (uj = 0; uj < pagesPerSheet; uj++) unitPages.push(si * pagesPerSheet + uj);
            frontPositions = sect.first.map(function (cell) { return at(unitPages[cell.page]); });
            backPositions = sect.second.map(function (cell) { return at(unitPages[cell.page]); });
            frontRot = sect.first.map(function (cell) { return cell.rot; });
            backRot = sect.second.map(function (cell) { return cell.rot; });
          } else {
            var frontIdx = new Array(positionsPerSide), backIdx = new Array(positionsPerSide);
            for (var slot = 0; slot < foldedPerPress; slot++) {
              var g = si * foldedPerPress + slot;      // nesting index of the folded sheet (0 = outermost)
              var srow = Math.floor(slot / slotsPerRow), scol = slot % slotsPerRow;
              var topHalf = srow * 2 < rows;           // top half: outer spread; bottom half: inner spread
              var spreadL = topHalf ? n - 1 - 2 * g : 2 * g + 1;
              var spreadR = topHalf ? 2 * g : n - 2 - 2 * g;
              var rotatedRow = rows > 1 && topHalf;    // rotated rows list pages reversed
              frontIdx[srow * cols + scol * 2] = rotatedRow ? spreadR : spreadL;
              frontIdx[srow * cols + scol * 2 + 1] = rotatedRow ? spreadL : spreadR;
            }
            for (var br = 0; br < rows; br++) {
              for (var bc = 0; bc < cols; bc++) {
                // Long-edge flip mirrors columns; each cell shows the reverse of the front page.
                backIdx[br * cols + (cols - 1 - bc)] = partner(frontIdx[br * cols + bc]);
              }
            }
            frontPositions = frontIdx.map(function (i) { return at(i); });
            backPositions = backIdx.map(function (i) { return at(i); });
          }
          var imposed = { kind: 'body', label: 'Signature ' + signatureIndex + ' · sheet ' + (si + 1), signatureIndex: signatureIndex, signatureSheet: si + 1, forms: [
            setPositionRotations(form('Front', cols, rows, frontPositions), frontRot),
            setPositionRotations(form('Back', cols, rows, backPositions, rotation), backRot)
          ] };
          var annotatedSheet = {
            kind: 'body',
            label: imposed.label,
            signatureIndex: signatureIndex,
            signatureSheet: si + 1,
            forms: [
              annotateForm(imposed.forms[0], 'front', signatureIndex, si, globalSheetIndex + 1, imposed.label),
              annotateForm(imposed.forms[1], 'back', signatureIndex, si, globalSheetIndex + 1, imposed.label)
            ]
          };
          signatureSheetsList.push(annotatedSheet); sheets.push(annotatedSheet); globalSheetIndex += 1;
        }
        signatures.push({ index: signatureIndex, foldSequence: sect ? sect.folds : null, originalPages: originals, paddingBlanks: pad, logicalPositions: logical.map(function (p) { return p == null ? blank('signature-padding') : page(p); }), sheets: signatureSheetsList });
        start += originals.length;
      }
    } else {
      var cells = resolved.columns * resolved.rows;
      var pagesPerPile = Math.ceil(sequence.length / cells);
      var formsCount = Math.ceil(pagesPerPile / 2);
      for (var fi = 0; fi < formsCount; fi++) {
        var frontPositions = [], backPositions = [];
        for (var cell = 0; cell < cells; cell++) {
          var pileStart = cell * pagesPerPile, first = pileStart + fi * 2, pileEnd = Math.min(pileStart + pagesPerPile, sequence.length);
          frontPositions.push(first < pileEnd ? page(sequence[first]) : blank('unused-form'));
          backPositions.push(first + 1 < pileEnd ? page(sequence[first + 1]) : blank('unused-form'));
        }
        var formSheet = { kind: 'body', label: 'Form ' + (fi + 1), forms: [form('Front', resolved.columns, resolved.rows, frontPositions), form('Back', resolved.columns, resolved.rows, backPositions, rotation)] };
        var annotatedFormSheet = {
          kind: 'body',
          label: formSheet.label,
          forms: [
            annotateForm(formSheet.forms[0], 'front', null, null, globalSheetIndex + 1, formSheet.label),
            annotateForm(formSheet.forms[1], 'back', null, null, globalSheetIndex + 1, formSheet.label)
          ]
        };
        sheets.push(annotatedFormSheet); globalSheetIndex += 1;
      }
    }
    var allSlots = sheets.reduce(function (acc, sh) { return acc.concat(sh.forms.reduce(function (formsAcc, f) { return formsAcc.concat(f.positions); }, [])); }, []);
    var blankCoverPositions = allSlots.filter(function (s) { return s.kind === 'blank' && s.reason === 'intentional-cover'; }).length;
    var unusedFormPositions = allSlots.filter(function (s) { return s.kind === 'blank' && s.reason === 'unused-form'; }).length;
    var bodySheets = sheets.filter(function (s) { return s.kind === 'body'; });
    var assembly = folded ? (method === 'saddle-stitch' ? 'Print duplex (long-edge flip), cut the press sheet into its folded sheets, fold each, nest them in signature order, then stitch along the fold.' : 'Print duplex (long-edge flip). Do NOT cut: fold each press sheet in the listed fold sequence into one section, trim the head and fore-edge folds, nest sections of a signature, stack sections in order, then sew through the spine fold.') : method === 'perfect-bound' ? 'Cut forms into page piles, stack forms in order, gather piles in grid order, trim, then glue the spine.' : (method === 'wire-o' || method === 'spiral' || method === 'comb') ? 'Cut forms into page piles, stack forms in order, gather piles in grid order, then punch and bind the edge.' : 'Cut forms into page piles, stack forms in order, gather piles in grid order, then stitch the side edge.';
    var placements = sheets.reduce(function (acc, sh) {
      return acc.concat(sh.forms.reduce(function (formsAcc, f) {
        return formsAcc.concat(f.positions.map(function (slot) {
          return Object.assign({}, slot, { formName: f.name, sheetLabel: sh.label, slotReason: slot.kind === 'blank' ? slot.reason : undefined });
        }));
      }, []));
    }, []);
    return {
      method: method, layout: layout, sheets: sheets, signatures: signatures,
      placements: placements,
      summary: {
        total: total, originalPages: total, frontCover: frontCover.pages.slice(), backCover: backCover.pages.slice(), frontBlank: frontCover.blank, backBlank: backCover.blank,
        bodyPages: body.length, sequencePages: sequence.length, sequenceSourcePages: sequence.slice(), omittedBodyPages: body.length - sequence.length, selectedRange: { start: range.start, end: range.end },
        signatureCount: signatures.length, sheetsPerSignature: signatures.map(function (s) { return s.sheets.length; }), paddingBlanks: paddingBlanks, blanksAdded: paddingBlanks,
        blankCoverPositions: blankCoverPositions, unusedFormPositions: unusedFormPositions, bodySheets: bodySheets.length,
        physicalSheets: sheets.length, frontForms: sheets.length, backForms: sheets.length, pressForms: sheets.length * 2, formCount: sheets.length * 2,
        grid: { columns: resolved.columns, rows: resolved.rows, pagesPerForm: folded ? Number((layout.match(/folded-(\d+)up/) || [])[1] || 4) / 2 : cellsPerForm(resolved) }, sheet: resolved.stock,
        requiredSheet: { widthMm: resolved.requiredWidthMm, heightMm: resolved.requiredHeightMm }, assembly: assembly, outputPages: sheets.length * 2
      }
    };
  }

  function cellsPerForm(resolved) { return resolved.columns * resolved.rows; }

  /*
   * Determine the physical sheet size.
   *
   * Example:
   *
   * A5 = 148.5 × 210
   *
   * Two A5 pages side by side:
   *
   * 297 × 210
   *
   * → A4 landscape.
   */
  function sheetFor(pageWmm, pageHmm, options) {
    options = options || {};
    var resolved = resolveStock({
      method: options.method || 'saddle-stitch', layout: options.layout,
      pageWmm: pageWmm, pageHmm: pageHmm, marginMm: options.marginMm, gutterMm: options.gutterMm,
      bleedMm: options.bleedMm, customStock: options.customStock
    });
    return { w: resolved.stock.w, h: resolved.stock.h, name: resolved.stock.name, orientation: resolved.stock.orientation, snapped: true, columns: resolved.columns, rows: resolved.rows };
  }

  /*
   * Create the final PDF.
   *
   * Source pages are embedded directly into the output PDF.
   * They are NOT rendered to images.
   */
  async function build(srcBytes, result, size, PDFLib, options) {
    if (!PDFLib || !PDFLib.PDFDocument) throw new Error('pdf-lib is not loaded.');
    options = options || {};
    var output = await PDFLib.PDFDocument.create();
    var source = await PDFLib.PDFDocument.load(srcBytes, { ignoreEncryption: true });
    var embedded = await output.embedPdf(source, source.getPageIndices());
    var sheetW = Number(size.sheetW) * MM_TO_PT, sheetH = Number(size.sheetH) * MM_TO_PT;
    var gutter = Number(options.gutterMm || 0) * MM_TO_PT, clearance = Number(options.bleedMm || 0) * MM_TO_PT;
    var pageW = Number(options.pageWmm) * MM_TO_PT, pageH = Number(options.pageHmm) * MM_TO_PT;
    function place(pageOut, slot, formDef, posIndex) {
      var pageNumber = slotPage(slot);
      if (pageNumber == null) return;
      var emb = embedded[pageNumber - 1]; if (!emb) throw new Error('Could not embed source page ' + pageNumber + '.');
      var scale = Math.min(pageW / emb.width, pageH / emb.height), w = emb.width * scale, h = emb.height * scale;
      var slotW = pageW + clearance * 2, slotH = pageH + clearance * 2;
      var contentW = formDef.columns * slotW + (formDef.columns - 1) * gutter;
      var contentH = formDef.rows * slotH + (formDef.rows - 1) * gutter;
      var ox = (sheetW - contentW) / 2, oy = (sheetH - contentH) / 2;
      var positionRotation = formDef.positionRotations && formDef.positionRotations[posIndex] || 0;
      var idx = formDef.rotation === 180 ? formDef.positions.length - 1 - posIndex : posIndex;
      var col = idx % formDef.columns, row = Math.floor(idx / formDef.columns);
      var x = ox + col * (slotW + gutter) + clearance + (pageW - w) / 2;
      var y = sheetH - oy - (row + 1) * slotH - row * gutter + clearance + (pageH - h) / 2;
      var totalRotation = (formDef.rotation + positionRotation) % 360;
      pageOut.drawPage(emb, { x: totalRotation === 180 ? x + w : x, y: totalRotation === 180 ? y + h : y, width: w, height: h, rotate: PDFLib.degrees ? PDFLib.degrees(totalRotation) : undefined });
    }
    result.sheets.forEach(function (sheet) {
      sheet.forms.forEach(function (formDef) {
        var pageOut = output.addPage([sheetW, sheetH]);
        formDef.positions.forEach(function (slot, index) { place(pageOut, slot, formDef, index); });
      });
    });
    output.setTitle('Foldwise — Imposed Booklet');
    return output.save();
  }

  global.Imposer = {
    PAGE_PRESETS: PAGE_PRESETS,

    parseRange: parseRange,
    parseCover: parseCover,

    arrangeBodyPages: function (input) {
      var front = parseCover(
        input.front,
        input.total,
        'Front cover'
      );

      var back = parseCover(
        input.back,
        input.total,
        'Back cover'
      );

      validateCovers(
        input.total,
        front,
        back
      );

      return buildBody(
        input.total,
        front,
        back
      ).padded;
    },

    plan: plan,

    sheetFor: sheetFor,
    resolveStock: resolveStock,

    build: build
  };

})(typeof window !== 'undefined'
  ? window
  : globalThis);