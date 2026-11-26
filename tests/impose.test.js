const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const code = fs.readFileSync(require('node:path').join(__dirname, '../assets/js/impose.js'), 'utf8');
const context = { console };
context.globalThis = context.window = context;
vm.createContext(context);
vm.runInContext(code, context);
const Imposer = context.Imposer;
const opts = (method = 'saddle-stitch', extra = {}) => ({ method, layout: method === 'saddle-stitch' || method === 'section-sewn' ? 'folded-4up' : 'cut-gather-2up', pageWmm: 148.5, pageHmm: 210, signatureSheets: 4, ...extra });
const pageNo = (slot) => slot.kind === 'page' ? slot.sourcePage : null;
const same = (actual, expected) => assert.equal(JSON.stringify(actual), JSON.stringify(expected));
function saddleRead(signature) {
  const pages = [];
  signature.sheets.forEach((sheet) => {
    const front = sheet.forms[0].positions, back = sheet.forms[1].positions;
    for (let i = 0; i < front.length; i += 2) pages.push(pageNo(front[i]), pageNo(front[i + 1]), pageNo(back[i]), pageNo(back[i + 1]));
  });
  return pages.filter((p) => p !== null);
}
function sectionPairOrder(signature) {
  const pages = [];
  signature.sheets.forEach((sheet) => {
    const front = sheet.forms[0].positions, back = sheet.forms[1].positions;
    for (let i = 0; i < front.length; i++) pages.push(pageNo(front[i]), pageNo(back[i]));
  });
  return pages.filter((p) => p !== null);
}
function outsideIn(pages) {
  const result = [];
  for (let i = 0; i < pages.length / 2; i++) result.push(pages[i], pages[pages.length - 1 - i]);
  return result;
}
function gatherRead(plan) {
  const sheets = plan.sheets.filter((s) => s.kind === 'body');
  const pages = [];
  for (let cell = 0; cell < plan.summary.grid.pagesPerForm; cell++) sheets.forEach((s) => pages.push(pageNo(s.forms[0].positions[cell]), pageNo(s.forms[1].positions[cell])));
  return pages.filter((p) => p !== null);
}
function assertPlan(plan) {
  const source = plan.sheets.flatMap((s) => s.forms.flatMap((f) => f.positions.map(pageNo))).filter((p) => p !== null);
  const intended = [...plan.summary.frontCover, ...plan.summary.backCover, ...plan.summary.sequenceSourcePages].sort((a,b) => a-b);
  same(source.slice().sort((a,b) => a-b), intended);
  assert.equal(new Set(source).size, source.length);
  assert.equal(plan.summary.physicalSheets, plan.sheets.length);
  plan.sheets.forEach((sheet) => {
    assert.equal(sheet.forms.length, 2);
    sheet.forms.forEach((form) => assert.equal(form.positions.length, form.columns * form.rows));
  });
  if (plan.layout.startsWith('folded-')) plan.signatures.forEach((sig) => {
    assert.equal(sig.logicalPositions.length % 4, 0);
    const expectedPairs = outsideIn(sig.logicalPositions.map(pageNo)).filter((p) => p !== null);
    if (plan.method === 'saddle-stitch') same(saddleRead(sig), expectedPairs);
    else same(sectionPairOrder(sig), expectedPairs);
  });
  else same(gatherRead(plan), plan.summary.sequenceSourcePages);
}

test('saddle stitch uses one outer-in booklet sequence for counts 4, 8, 16 and 32', () => {
  for (const count of [4, 8, 16, 32]) {
    const plan = Imposer.plan({ ...opts(), total: count, front: '', back: '' });
    assertPlan(plan);
    same(plan.summary.sequenceSourcePages, Array.from({ length: count }, (_, i) => i + 1));
  }
  const four = Imposer.plan({ ...opts(), total: 4, front: '', back: '' });
  same(four.sheets[0].forms.map((f) => f.positions.map(pageNo)), [[1, 4], [2, 3]]);
  const thirtyTwo = Imposer.plan({ ...opts(), total: 32, front: '', back: '' });
  same(saddleRead(thirtyTwo.signatures[0]).slice(0, 8), [1, 32, 2, 31, 3, 30, 4, 29]);
  assert.equal(thirtyTwo.summary.signatureCount, 1);
});

test('folded 4-up, 8-up, and 16-up expose the correct page capacity, grid, maps, and orientation', () => {
  for (const [up, pagesPerSheet] of [[4, 4], [8, 8], [16, 16]]) {
    const plan = Imposer.plan({ ...opts('saddle-stitch', { layout: `folded-${up}up`, signatureSheets: 1 }), total: pagesPerSheet, front: '', back: '' });
    assertPlan(plan);
    const sheet = plan.signatures[0].sheets[0];
    const half = up / 2;
    assert.equal(sheet.forms[0].positions.length, up === 4 ? 2 : up === 8 ? 4 : 8);
    assert.equal(sheet.forms[1].positions.length, up === 4 ? 2 : up === 8 ? 4 : 8);
    const positionsPerSide = up / 2;
    const columns = positionsPerSide <= 4 ? 2 : 4;
    const rows = positionsPerSide / columns;
    same(sheet.forms[0].positionRotations, Array.from({ length: positionsPerSide }, (_, i) => rows > 1 && i < columns ? 180 : 0));
    const allPages = sheet.forms.flatMap((form) => form.positions.map(pageNo)).filter((p) => p !== null).sort((a,b)=>a-b);
    same(allPages, Array.from({ length: pagesPerSheet }, (_, i) => i + 1));
    assert.equal(plan.summary.grid.pagesPerForm, positionsPerSide);
    assert.equal(plan.summary.physicalSheets, 1);
  }
});

test('saddle stitch keeps outer-in pairs when the selected sheet has 8 positions per side', () => {
  const plan = Imposer.plan({ ...opts('saddle-stitch', { layout: 'folded-16up', signatureSheets: 1 }), total: 16, front: '', back: '' });
  assertPlan(plan);
  same(plan.signatures[0].sheets[0].forms.map((form) => form.positions.map(pageNo)),
    [[1, 16, 3, 14, 5, 12, 7, 10], [2, 15, 4, 13, 6, 11, 8, 9]]);
  same(plan.signatures[0].sheets[0].forms.map((form) => form.positionRotations), [
    [180, 180, 180, 180, 0, 0, 0, 0],
    [180, 180, 180, 180, 0, 0, 0, 0],
  ]);
});

test('section sewn 4-up positions preserve outer-in pairs across a 32-page section', () => {
  const plan = Imposer.plan({ ...opts('section-sewn', { layout: 'folded-8up', signatureSheets: 4 }), total: 32, front: '', back: '' });
  assertPlan(plan);
  same(sectionPairOrder(plan.signatures[0]).slice(0, 8), [1, 32, 2, 31, 3, 30, 4, 29]);
  same(plan.summary.sheetsPerSignature, [4]);
});

test('section-sewn 16-up maps a 32-page section as paired front and back page runs', () => {
  const plan = Imposer.plan({ ...opts('section-sewn', { layout: 'folded-32up', signatureSheets: 1 }), total: 32, front: '', back: '' });
  assertPlan(plan);
  const sheet = plan.signatures[0].sheets[0];
  same(sheet.forms.map((form) => form.positions.map(pageNo)), [
    Array.from({ length: 16 }, (_, i) => i + 1),
    Array.from({ length: 16 }, (_, i) => 32 - i),
  ]);
  same(sectionPairOrder(plan.signatures[0]).slice(0, 8), [1, 32, 2, 31, 3, 30, 4, 29]);
});

test('section-sewn 8-up keeps covers separate and pairs the 16-page section from both ends', () => {
  const plan = Imposer.plan({
    ...opts('section-sewn', { layout: 'folded-16up', signatureSheets: 1 }),
    total: 18,
    front: '1',
    back: '18',
  });
  assertPlan(plan);
  same(plan.summary.frontCover, [1]);
  same(plan.summary.backCover, [18]);
  same(plan.summary.sheetsPerSignature, [1]);
  same(plan.signatures[0].originalPages, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
  same(plan.signatures[0].sheets[0].forms.map((form) => form.positions.map(pageNo)),
    [[2, 3, 4, 5, 6, 7, 8, 9], [17, 16, 15, 14, 13, 12, 11, 10]]);
  assert.equal(plan.sheets[0].kind, 'cover');
  same(plan.sheets.slice(1).map((sheet) => sheet.signatureIndex), [1]);
});

test('section-sewn final signature pads independently and keeps page order', () => {
  const plan = Imposer.plan({ ...opts('section-sewn', { signatureSheets: 2 }), total: 19, front: '', back: '' });
  assertPlan(plan);
  same(plan.summary.sheetsPerSignature, [2, 2, 1]);
  same(plan.signatures.map((s) => s.paddingBlanks), [0, 0, 1]);
  assert.equal(plan.summary.paddingBlanks, 1);
});

test('covers are excluded before the requested sequence and never duplicated', () => {
  const plan = Imposer.plan({ ...opts('side-stitch', { layout: 'cut-gather-4up' }), total: 12, front: '1-2', back: '11-12', sequenceCount: 8 });
  assertPlan(plan);
  same(plan.summary.sequenceSourcePages, [3,4,5,6,7,8,9,10]);
});

test('coverless jobs can use a page range and skip the cover sheet', () => {
  const plan = Imposer.plan({ ...opts(), total: 20, hasCover: false, pageStart: 4, pageEnd: 16 });
  assertPlan(plan);
  assert.equal(plan.sheets.some((sheet) => sheet.kind === 'cover'), false);
  same(plan.summary.sequenceSourcePages, [4,5,6,7,8,9,10,11,12,13,14,15,16]);
  assert.equal(plan.summary.omittedBodyPages, 7);
});

test('blank covers, two-page covers and intentionally blank cover positions are separate', () => {
  const blank = Imposer.plan({ ...opts(), total: 8, front: 'blank', back: '8' });
  assertPlan(blank);
  assert.equal(blank.summary.frontBlank, true);
  assert.equal(blank.summary.blankCoverPositions, 3);
  const pair = Imposer.plan({ ...opts(), total: 12, front: '1-2', back: '11-12' });
  assertPlan(pair);
  same(pair.summary.frontCover, [1,2]);
  same(pair.summary.backCover, [11,12]);
});

test('four-up cut-and-gather maps counts 4, 8 and 16 into ordered page piles', () => {
  for (const count of [4, 8, 16]) {
    const plan = Imposer.plan({ ...opts('side-stitch', { layout: 'cut-gather-4up' }), total: count, front: '', back: '' });
    assertPlan(plan);
    same(gatherRead(plan), Array.from({ length: count }, (_, i) => i + 1));
  }
  const eight = Imposer.plan({ ...opts('side-stitch', { layout: 'cut-gather-4up' }), total: 8, front: '', back: '' });
  same(eight.sheets[0].forms.map((f) => f.positions.map(pageNo)), [[1,3,5,7],[2,4,6,8]]);
});

test('8-up and 16-up cut-and-gather expose full grids without booklet fold rotations', () => {
  for (const count of [8, 16]) {
    const plan = Imposer.plan({ ...opts('side-stitch', { layout: `cut-gather-${count}up` }), total: count, front: '', back: '' });
    assertPlan(plan);
    const form = plan.sheets[0].forms[0];
    assert.equal(form.positions.length, count);
    same(form.positionRotations, Array(count).fill(0));
    same(gatherRead(plan), Array.from({ length: count }, (_, i) => i + 1));
  }
});

test('two-up cut-and-gather works with odd counts and only has unused positions', () => {
  const plan = Imposer.plan({ ...opts('wire-o'), total: 9, front: '', back: '' });
  assertPlan(plan);
  assert.equal(plan.summary.paddingBlanks, 0);
  assert.ok(plan.summary.unusedFormPositions > 0);
});

test('every supported finishing method uses its matching fold or cut-and-gather workflow', () => {
  for (const method of ['section-sewn','perfect-bound','side-stitch','wire-o','spiral','comb']) {
    const layout = method === 'section-sewn' ? 'folded-4up' : 'cut-gather-4up';
    const plan = Imposer.plan({ ...opts(method, { layout }), total: 16, front: '', back: '' });
    assertPlan(plan);
  }
});

test('A5 two-up fits A4 landscape and A5 four-up fits A3 portrait/landscape', () => {
  const two = Imposer.resolveStock({ ...opts(), pageWmm: 148.5, pageHmm: 210 });
  same([two.stock.name,two.stock.w,two.stock.h,two.stock.orientation], ['A4',297,210,'landscape']);
  const fourPortrait = Imposer.resolveStock({ ...opts('side-stitch',{layout:'cut-gather-4up'}), pageWmm:148.5,pageHmm:210 });
  same([fourPortrait.stock.name,fourPortrait.stock.w,fourPortrait.stock.h], ['A3',297,420]);
  const fourLandscape = Imposer.resolveStock({ ...opts('side-stitch',{layout:'cut-gather-4up'}), pageWmm:210,pageHmm:148.5 });
  same([fourLandscape.stock.name,fourLandscape.stock.w,fourLandscape.stock.h], ['A3',420,297]);
  const sixteen = Imposer.resolveStock({ ...opts('side-stitch', { layout: 'cut-gather-16up' }), pageWmm: 148.5, pageHmm: 210 });
  same([sixteen.stock.name, sixteen.stock.w, sixteen.stock.h], ['A1', 594, 841]);
  assert.throws(() => Imposer.resolveStock({ ...opts('side-stitch', { layout: 'cut-gather-4up', customStock: { widthMm: 200, heightMm: 200 } }), pageWmm: 148.5, pageHmm: 210 }), /needs at least 297 × 420 mm/);
});

test('plan tracks an explicit placement record for every physical page slot', () => {
  const plan = Imposer.plan({ ...opts('saddle-stitch', { layout: 'folded-8up', signatureSheets: 1 }), total: 8, front: '', back: '' });
  assert.ok(Array.isArray(plan.placements));
  assert.equal(plan.placements.length, plan.sheets.reduce((total, sheet) => total + sheet.forms.reduce((sum, form) => sum + form.positions.length, 0), 0));
  const pagePlacement = plan.placements.find((slot) => slot.originalPageNumber === 1);
  assert.ok(pagePlacement);
  assert.equal(pagePlacement.formName, 'Front');
  assert.equal(pagePlacement.printedSide, 'front');
  same(pagePlacement.gridPosition, { column: 0, row: 0 });
  assert.equal(pagePlacement.rotationDegrees, 180);
  assert.equal(typeof pagePlacement.sheetLabel, 'string');
  assert.equal(pagePlacement.sourcePageIndex, 0);
});

test('already divisible body count has no padding and invalid method/layout pair is rejected', () => {
  const plan = Imposer.plan({ ...opts(), total: 16, front: '', back: '' });
  assertPlan(plan);
  assert.equal(plan.summary.paddingBlanks, 0);
  assert.throws(() => Imposer.plan({ ...opts('saddle-stitch',{layout:'cut-gather-4up'}), total: 8, front:'', back:'' }), /not supported/);
});

test('browser pdf-lib output contains two vector press sides per physical sheet', async () => {
  const browserContext = { console, TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, DataView, atob, btoa, Blob, URL, Promise, Set, Map, WeakMap, Math, Date, RegExp, Error, Uint8ClampedArray };
  browserContext.globalThis = browserContext.window = browserContext;
  vm.createContext(browserContext);
  vm.runInContext(fs.readFileSync(require('node:path').join(__dirname, '../assets/vendor/pdf-lib.min.js'), 'utf8'), browserContext);
  vm.runInContext(code, browserContext);
  const sourceBytes = await vm.runInContext('(async()=>{const doc=await PDFLib.PDFDocument.create();doc.addPage().drawText("source 1");doc.addPage().drawText("source 2");return doc.save()})()', browserContext);
  const plan = browserContext.Imposer.plan({ ...opts('side-stitch', { layout: 'cut-gather-4up' }), total: 2, front: '', back: '' });
  const output = await browserContext.Imposer.build(sourceBytes, plan, { sheetW: 297, sheetH: 420 }, browserContext.PDFLib, { pageWmm: 148.5, pageHmm: 210 });
  const outputDoc = await browserContext.PDFLib.PDFDocument.load(output);
  assert.equal(outputDoc.getPageCount(), plan.summary.physicalSheets * 2);
  assert.ok(Math.abs(outputDoc.getPage(0).getWidth() - 297 * 72 / 25.4) < 1e-8);
});
