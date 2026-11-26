const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(new URL('../imposition.ts', `file://${__filename}`), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const compiledModule = { exports: {} };
vm.runInNewContext(js, { exports: compiledModule.exports, module: compiledModule });
const { planBooklet, resolveStock } = compiledModule.exports;

const opts = (method = 'saddle-stitch', more = {}) => ({
  method, layout: method === 'saddle-stitch' || method === 'section-sewn' ? 'folded-4up' : 'cut-gather-2up', maxSheetsPerSignature: 4, finishedWidthMm: 148.5, finishedHeightMm: 210, ...more,
});
const fourUp = (method = 'side-stitch', more = {}) => opts(method, { layout: 'cut-gather-4up', ...more });
const pageNo = (slot) => slot.kind === 'page' ? slot.sourcePage : null;

function saddleReadingOrder(signature) {
  const spreads = [];
  for (const sheet of signature.sheets) {
    for (let i = 0; i < sheet.forms[0].positions.length; i += 2) {
      spreads.push({ forms: [
        { positions: sheet.forms[0].positions.slice(i, i + 2) },
        { positions: sheet.forms[1].positions.slice(i, i + 2) },
      ] });
    }
  }
  const pages = [];
  for (const sheet of spreads) pages.push(pageNo(sheet.forms[0].positions[1]), pageNo(sheet.forms[1].positions[0]));
  for (const sheet of spreads.slice().reverse()) pages.push(pageNo(sheet.forms[1].positions[1]), pageNo(sheet.forms[0].positions[0]));
  return pages.filter((page) => page !== null);
}

function cutGatherReadingOrder(plan) {
  const bodySheets = plan.sheets.filter((sheet) => sheet.kind === 'body');
  const pileOrder = [];
  const cellCount = plan.summary.grid.columns * plan.summary.grid.rows;
  for (let cell = 0; cell < cellCount; cell++) {
    for (const sheet of bodySheets) {
      pileOrder.push(pageNo(sheet.forms[0].positions[cell]), pageNo(sheet.forms[1].positions[cell]));
    }
  }
  return pileOrder.filter((page) => page !== null);
}

function assertPlanInvariants(plan) {
  const cover = plan.sheets.find((sheet) => sheet.kind === 'cover');
  const printedCoverPages = cover
    ? cover.forms.flatMap((form) => form.positions.map(pageNo)).filter((page) => page !== null).sort((a, b) => a - b)
    : [];
  assert.deepEqual(Array.from(printedCoverPages), [...plan.summary.frontCover, ...plan.summary.backCover].sort((a, b) => a - b));
  const printedSourcePages = plan.sheets.flatMap((sheet) => sheet.forms.flatMap((form) => form.positions.map(pageNo))).filter((page) => page !== null);
  const intendedPages = [...plan.summary.frontCover, ...plan.summary.backCover, ...plan.summary.sequenceSourcePages].sort((a, b) => a - b);
  assert.deepEqual(Array.from(printedSourcePages).sort((a, b) => a - b), intendedPages);
  assert.equal(plan.summary.physicalSheets, plan.sheets.length);
  assert.equal(plan.summary.formCount, plan.summary.frontForms + plan.summary.backForms);
  for (const sheet of plan.sheets) {
    assert.equal(sheet.forms.length, 2);
    for (const form of sheet.forms) {
      assert.equal(form.positions.length, form.columns * form.rows);
      for (const slot of form.positions) assert.ok(slot.kind === 'page' || slot.kind === 'blank');
    }
  }
  for (const signature of plan.signatures) {
    assert.equal(signature.logicalPositions.length % 4, 0);
    assert.equal(signature.paddingBlanks, signature.logicalPositions.filter((slot) => slot.kind === 'blank' && slot.reason === 'signature-padding').length);
    if (plan.layout !== 'folded-8up') assert.deepEqual(Array.from(saddleReadingOrder(signature)), Array.from(signature.originalPages));
  }
  if (!plan.layout.startsWith('folded-')) {
    assert.deepEqual(Array.from(cutGatherReadingOrder(plan)), Array.from(plan.summary.sequenceSourcePages));
    assert.equal(plan.summary.paddingBlanks, 0);
  }
}

test('saddle stitch: 4 logical pages make one folded sheet', () => {
  const plan = planBooklet(4, '', '', opts());
  assertPlanInvariants(plan);
  assert.deepEqual(Array.from(plan.sheets[0].forms[0].positions, pageNo), [4, 1]);
  assert.deepEqual(Array.from(plan.sheets[0].forms[1].positions, pageNo), [2, 3]);
  assert.deepEqual(Array.from(plan.summary.sheetsPerSignature), [1]);
});

test('saddle stitch: 8 logical pages fold and nest in reading order', () => {
  const plan = planBooklet(8, '', '', opts());
  assertPlanInvariants(plan);
  assert.deepEqual(Array.from(plan.summary.sheetsPerSignature), [2]);
  assert.deepEqual(Array.from(plan.sheets, (sheet) => [Array.from(sheet.forms[0].positions, pageNo), Array.from(sheet.forms[1].positions, pageNo)]), [
    [[8, 1], [2, 7]], [[6, 3], [4, 5]],
  ]);
});

test('saddle stitch: 16 logical pages make four sheets in one signature', () => {
  const plan = planBooklet(16, '', '', opts());
  assertPlanInvariants(plan);
  assert.deepEqual(Array.from(plan.summary.sheetsPerSignature), [4]);
  assert.deepEqual(Array.from(plan.sheets, (sheet) => [Array.from(sheet.forms[0].positions, pageNo), Array.from(sheet.forms[1].positions, pageNo)]), [
    [[16, 1], [2, 15]], [[14, 3], [4, 13]], [[12, 5], [6, 11]], [[10, 7], [8, 9]],
  ]);
});

test('folded 4-up, 8-up, and 16-up divide each sheet into two reading halves and rotate top rows', () => {
  for (const [up, pagesPerSheet] of [[4, 4], [8, 8], [16, 16]]) {
    const plan = planBooklet(pagesPerSheet, '', '', opts('saddle-stitch', { layout: `folded-${up}up`, maxSheetsPerSignature: 1 }));
    assertPlanInvariants(plan);
    const sheet = plan.signatures[0].sheets[0];
    const half = up / 2;
    assert.equal(sheet.forms[0].positions.length, half);
    assert.equal(sheet.forms[1].positions.length, half);
    const columns = half <= 4 ? 2 : 4;
    const rows = half / columns;
    assert.deepEqual(Array.from(sheet.forms[0].positionRotations), Array.from({ length: half }, (_, i) => rows > 1 && i < columns ? 180 : 0));
    const allPages = sheet.forms.flatMap((form) => form.positions.map(pageNo)).filter((page) => page !== null).sort((a,b)=>a-b);
    assert.deepEqual(Array.from(allPages), Array.from({ length: pagesPerSheet }, (_, i) => i + 1));
    assert.equal(plan.summary.grid.pagesPerForm, up / 2);
    assert.equal(plan.summary.physicalSheets, 1);
  }
});

test('4-up head-to-head uses the documented 8-page-per-sheet fold order for a 32-page signature', () => {
  const plan = planBooklet(32, '', '', opts('saddle-stitch', { layout: 'folded-8up', maxSheetsPerSignature: 4 }));
  assertPlanInvariants(plan);
  assert.deepEqual(Array.from(plan.summary.sheetsPerSignature), [4]);
  assert.deepEqual(Array.from(plan.signatures[0].sheets, (sheet) => Array.from(sheet.forms, (form) => Array.from(form.positions, pageNo))), [
    [[17, 16, 32, 1], [15, 18, 2, 31]],
    [[19, 14, 30, 3], [13, 20, 4, 29]],
    [[21, 12, 28, 5], [11, 22, 6, 27]],
    [[23, 10, 26, 7], [9, 24, 8, 25]],
  ]);
});

test('multi-sheet folded 4-up sequence reads in source order and pads only the final signature', () => {
  const plan = planBooklet(19, '', '', opts('section-sewn', { layout: 'folded-4up', maxSheetsPerSignature: 2 }));
  assert.deepEqual(Array.from(plan.summary.sheetsPerSignature), [2, 2, 1]);
  assert.deepEqual(Array.from(plan.signatures.map((signature) => signature.paddingBlanks)), [0, 0, 1]);
  assert.deepEqual(Array.from(plan.signatures.flatMap((signature) => signature.originalPages)), Array.from({ length: 19 }, (_, i) => i + 1));
});

test('saddle stitch splits full signatures and pads only an incomplete final signature', () => {
  const plan = planBooklet(31, '1', '31', opts('saddle-stitch', { maxSheetsPerSignature: 4 }));
  assertPlanInvariants(plan);
  assert.deepEqual(Array.from(plan.summary.sheetsPerSignature), [4, 4]);
  assert.equal(plan.signatures[1].paddingBlanks, 3);
  assert.equal(plan.summary.paddingBlanks, 3);
});

test('a partially filled final signature is independently padded and retains source order', () => {
  const plan = planBooklet(19, '', '', opts('saddle-stitch', { maxSheetsPerSignature: 2 }));
  assertPlanInvariants(plan);
  assert.deepEqual(Array.from(plan.summary.sheetsPerSignature), [2, 2, 1]);
  assert.deepEqual(Array.from(plan.signatures.map((signature) => signature.paddingBlanks)), [0, 0, 1]);
  assert.equal(plan.summary.paddingBlanks, 1);
});

test('four-up cut-and-gather: count 4 uses four front positions and a blank back', () => {
  const plan = planBooklet(4, '', '', fourUp());
  assertPlanInvariants(plan);
  assert.deepEqual(Array.from(plan.sheets[0].forms[0].positions, pageNo), [1, 2, 3, 4]);
  assert.deepEqual(Array.from(plan.sheets[0].forms[1].positions, pageNo), [null, null, null, null]);
});

test('four-up cut-and-gather: count 8 pairs duplex pages at each grid position', () => {
  const plan = planBooklet(8, '', '', fourUp());
  assertPlanInvariants(plan);
  assert.equal(plan.summary.physicalSheets, 1);
  assert.deepEqual(Array.from(plan.sheets[0].forms[0].positions, pageNo), [1, 3, 5, 7]);
  assert.deepEqual(Array.from(plan.sheets[0].forms[1].positions, pageNo), [2, 4, 6, 8]);
  assert.deepEqual(Array.from(cutGatherReadingOrder(plan)), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('four-up cut-and-gather: count 16 gathers two forms into four ordered piles', () => {
  const plan = planBooklet(16, '', '', fourUp());
  assertPlanInvariants(plan);
  assert.equal(plan.summary.physicalSheets, 2);
  assert.deepEqual(Array.from(plan.sheets, (sheet) => [Array.from(sheet.forms[0].positions, pageNo), Array.from(sheet.forms[1].positions, pageNo)]), [
    [[1, 5, 9, 13], [2, 6, 10, 14]],
    [[3, 7, 11, 15], [4, 8, 12, 16]],
  ]);
  assert.deepEqual(Array.from(cutGatherReadingOrder(plan)), Array.from({ length: 16 }, (_, index) => index + 1));
});

test('8-up and 16-up cut-and-gather expose full grids without booklet fold rotations', () => {
  for (const count of [8, 16]) {
    const plan = planBooklet(count, '', '', opts('side-stitch', { layout: `cut-gather-${count}up` }));
    assertPlanInvariants(plan);
    const form = plan.sheets[0].forms[0];
    assert.equal(form.positions.length, count);
    assert.deepEqual(Array.from(form.positionRotations), Array(count).fill(0));
    assert.deepEqual(Array.from(cutGatherReadingOrder(plan)), Array.from({ length: count }, (_, index) => index + 1));
  }
});

test('two-up cut-and-gather uses two page piles and keeps both duplex sequences ordered', () => {
  const plan = planBooklet(16, '', '', opts('wire-o'));
  assertPlanInvariants(plan);
  assert.equal(plan.summary.grid.pagesPerForm, 2);
  assert.equal(plan.summary.physicalSheets, 4);
  assert.deepEqual(Array.from(cutGatherReadingOrder(plan)), Array.from({ length: 16 }, (_, index) => index + 1));
});

test('all selectable cut-and-gather finishing methods preserve sequence and expose distinct assembly steps', () => {
  for (const method of ['perfect-bound', 'side-stitch', 'wire-o', 'spiral', 'comb']) {
    const plan = planBooklet(12, '', '', fourUp(method));
    assertPlanInvariants(plan);
    assert.deepEqual(Array.from(cutGatherReadingOrder(plan)), Array.from({ length: 12 }, (_, index) => index + 1), method);
    assert.ok(plan.summary.assembly.length > 0);
  }
});

test('section-sewn folded signatures retain reading order', () => {
  const plan = planBooklet(12, '', '', opts('section-sewn', { maxSheetsPerSignature: 2 }));
  assertPlanInvariants(plan);
  assert.deepEqual(Array.from(plan.summary.sheetsPerSignature), [2, 1]);
  assert.match(plan.summary.assembly, /sew through the folds/);
});

test('cut-and-gather does not add signature padding for odd page counts', () => {
  const plan = planBooklet(9, '', '', opts('side-stitch'));
  assertPlanInvariants(plan);
  assert.equal(plan.summary.paddingBlanks, 0);
  assert.ok(plan.summary.unusedFormPositions > 0);
  assert.deepEqual(Array.from(cutGatherReadingOrder(plan)), Array.from({ length: 9 }, (_, index) => index + 1));
});

test('blank front or back cover keeps physical blank positions distinct from source pages', () => {
  const front = planBooklet(8, 'blank', '8', opts());
  assertPlanInvariants(front);
  assert.equal(front.summary.frontBlank, true);
  assert.equal(front.summary.blankCoverPositions, 3);
  const back = planBooklet(8, '1', 'blank', opts());
  assertPlanInvariants(back);
  assert.equal(back.summary.backBlank, true);
  assert.equal(back.summary.blankCoverPositions, 3);
});

test('two-page covers are reserved before calculating body pages and preserve original numbering', () => {
  const plan = planBooklet(12, '1-2', '11-12', opts('saddle-stitch', { sequenceCount: 8 }));
  assertPlanInvariants(plan);
  assert.equal(plan.summary.bodyPages, 8);
  assert.deepEqual(Array.from(plan.summary.sequenceSourcePages), [3, 4, 5, 6, 7, 8, 9, 10]);
});

test('already divisible body page count receives no padding blanks', () => {
  const plan = planBooklet(16, '', '', opts());
  assertPlanInvariants(plan);
  assert.equal(plan.summary.paddingBlanks, 0);
  assert.deepEqual(Array.from(plan.summary.sheetsPerSignature), [4]);
});

test('covers retain original page identity and intentional blanks are counted separately', () => {
  const covers = planBooklet(12, '1-2', '11-12', opts());
  assertPlanInvariants(covers);
  assert.deepEqual(Array.from(covers.summary.frontCover), [1, 2]);
  assert.deepEqual(Array.from(covers.summary.backCover), [11, 12]);
  const blankCover = planBooklet(8, 'blank', 'blank', opts('side-stitch'));
  assertPlanInvariants(blankCover);
  assert.equal(blankCover.summary.blankCoverPositions, 4);
  assert.equal(blankCover.summary.paddingBlanks, 0);
  const blankFront = planBooklet(8, 'blank', '', opts());
  assertPlanInvariants(blankFront);
  assert.equal(blankFront.summary.frontBlank, true);
  assert.equal(blankFront.summary.backBlank, false);
});


test('sequence count selects original body pages after cover reservation and reports omitted pages', () => {
  const plan = planBooklet(10, '1', '10', opts('side-stitch', { sequenceCount: 4 }));
  assertPlanInvariants(plan);
  assert.deepEqual(Array.from(plan.summary.sequenceSourcePages), [2, 3, 4, 5]);
  assert.equal(plan.summary.omittedBodyPages, 4);
  assert.deepEqual(Array.from(cutGatherReadingOrder(plan)), [2, 3, 4, 5]);
});

test('A5 stock geometry resolves to A4 for two-up and A3 for four-up in either orientation', () => {
  const saddle = resolveStock(opts());
  assert.deepEqual([saddle.stock.name, saddle.stock.orientation, saddle.stock.widthMm, saddle.stock.heightMm], ['A4', 'landscape', 297, 210]);
  const fourUpPortrait = resolveStock(fourUp());
  assert.deepEqual([fourUpPortrait.stock.name, fourUpPortrait.stock.orientation, fourUpPortrait.stock.widthMm, fourUpPortrait.stock.heightMm], ['A3', 'portrait', 297, 420]);
  const fourUpLandscape = resolveStock(fourUp('side-stitch', { finishedWidthMm: 210, finishedHeightMm: 148.5 }));
  assert.deepEqual([fourUpLandscape.stock.name, fourUpLandscape.stock.orientation, fourUpLandscape.stock.widthMm, fourUpLandscape.stock.heightMm], ['A3', 'landscape', 420, 297]);
  const sixteenUp = resolveStock(fourUp('side-stitch', { layout: 'cut-gather-16up' }));
  assert.deepEqual([sixteenUp.stock.name, sixteenUp.stock.widthMm, sixteenUp.stock.heightMm], ['A1', 594, 841]);
});

test('margins, gutter, bleed, and custom stock are included in fit calculations', () => {
  const required = resolveStock(fourUp('side-stitch', { marginMm: 3, gutterMm: 2, bleedMm: 1 }));
  assert.equal(required.requiredWidthMm, 309);
  assert.equal(required.requiredHeightMm, 432);
  assert.equal(required.stock.name, 'A2');
  const custom = resolveStock(fourUp('side-stitch', { customStock: { widthMm: 310, heightMm: 440 } }));
  assert.equal(custom.stock.name, 'Custom');
  assert.throws(() => resolveStock(fourUp('side-stitch', { customStock: { widthMm: 300, heightMm: 420 }, marginMm: 3, gutterMm: 2, bleedMm: 1 })), /too small/);
});

test('duplex back rotation applies to back forms and unsupported signature sizes are rejected', () => {
  const rotated = planBooklet(8, '', '', opts('saddle-stitch', { backRotation: 180 }));
  assert.equal(rotated.sheets[0].forms[1].rotation, 180);
  const unrotated = planBooklet(8, '', '', opts('saddle-stitch', { backRotation: 0 }));
  assert.equal(unrotated.sheets[0].forms[1].rotation, 0);
  assert.throws(() => planBooklet(20, '1', '20', opts('saddle-stitch', { maxSheetsPerSignature: 1.5 })), /between 1 and 32/);
  assert.throws(() => resolveStock(opts('saddle-stitch', { layout: 'cut-gather-4up' })), /not supported/);
  assert.throws(() => resolveStock(opts('side-stitch', { layout: 'folded-4up' })), /not supported/);
  assert.throws(() => resolveStock(opts('side-stitch', { finishedWidthMm: 1000, finishedHeightMm: 2000 })), /No standard sheet fits/);
});

test('placement metadata tracks original page indexes, logical page numbers, grid position, and rotation', () => {
  const plan = planBooklet(16, '', '', opts('saddle-stitch', { layout: 'folded-8up', maxSheetsPerSignature: 2 }));
  const firstFront = plan.sheets[0].forms[0].positions[0];
  assert.ok(firstFront.kind === 'page');
  assert.equal(firstFront.sourcePageIndex, 8);
  assert.equal(firstFront.originalPageNumber, 9);
  assert.equal(firstFront.logicalPageNumber, 9);
  assert.equal(firstFront.signatureIndex, 1);
  assert.equal(firstFront.sheetIndex, 0);
  assert.equal(firstFront.gridPosition.column, 0);
  assert.equal(firstFront.gridPosition.row, 0);
  assert.equal(firstFront.rotationDegrees, 180);
});
