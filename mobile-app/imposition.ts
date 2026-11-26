/** Pure print imposition model. Page counts, signatures, forms and press sheets are separate units. */
export type BindingMethod = 'saddle-stitch' | 'section-sewn' | 'perfect-bound' | 'side-stitch' | 'wire-o' | 'spiral' | 'comb';
export type LayoutId = 'folded-4up' | 'folded-8up' | 'folded-16up' | 'cut-gather-2up' | 'cut-gather-4up' | 'cut-gather-8up' | 'cut-gather-16up';
export type PrintedSide = 'front' | 'back' | 'outside' | 'inside';
export type GridPosition = { column: number; row: number };
export type PlacementMetadata = {
  sourcePageIndex: number | null;
  originalPageNumber: number | null;
  logicalPageNumber: number | null;
  signatureIndex: number | null;
  sheetIndex: number | null;
  globalSheetIndex: number | null;
  printedSide: PrintedSide | null;
  gridPosition: GridPosition;
  placedPageWidthMm: number | null;
  placedPageHeightMm: number | null;
  rotationDegrees: 0 | 90 | 180 | 270;
  transform: { a: number; b: number; c: number; d: number; e: number; f: number };
  pageType: 'cover' | 'inside' | 'padding' | 'blank';
  automaticPadding: boolean;
  intentionalBlank: boolean;
  mirrored: boolean;
};
export type PageSlot = { kind: 'page'; sourcePage: number } & Partial<PlacementMetadata>;
export type BlankSlot = { kind: 'blank'; reason: 'signature-padding' | 'unused-form' | 'intentional-cover' } & Partial<PlacementMetadata>;
export type Slot = PageSlot | BlankSlot;
export type Form = { name: 'Front' | 'Back' | 'Outside' | 'Inside'; columns: number; rows: number; positions: Slot[]; rotation: 0 | 180; positionRotations: (0 | 180)[] };
export type Sheet = { kind: 'cover' | 'body'; label: string; signatureIndex?: number; signatureSheet?: number; forms: [Form, Form] };
export type Signature = { index: number; originalPages: number[]; paddingBlanks: number; logicalPositions: Slot[]; sheets: Sheet[]; signaturePageCapacity: number };
export type Stock = { name: string; widthMm: number; heightMm: number; orientation: 'portrait' | 'landscape' | 'custom' };
export type PlanOptions = {
  method?: BindingMethod;
  layout?: LayoutId;
  sequenceCount?: number;
  maxSheetsPerSignature?: number;
  backRotation?: 0 | 180;
  finishedWidthMm: number;
  finishedHeightMm: number;
  marginMm?: number;
  gutterMm?: number;
  bleedMm?: number;
  customStock?: { widthMm: number; heightMm: number } | null;
};
export type Summary = {
  total: number;
  originalPages: number;
  logicalSequencePages: number;
  pressForms: number;
  frontCover: number[];
  backCover: number[];
  frontBlank: boolean;
  backBlank: boolean;
  bodyPages: number;
  sequencePages: number;
  omittedBodyPages: number;
  sequenceSourcePages: number[];
  bodySheets: number;
  paddingBlanks: number;
  blankCoverPositions: number;
  unusedFormPositions: number;
  signatureCount: number;
  sheetsPerSignature: number[];
  physicalSheets: number;
  formCount: number;
  frontForms: number;
  backForms: number;
  grid: { columns: number; rows: number; pagesPerForm: number };
  requiredSheet: { widthMm: number; heightMm: number };
  sheet: Stock;
  outputPages: number;
  assembly: string;
};
export type PlacementRecord = PlacementMetadata & { formName: 'Front' | 'Back' | 'Outside' | 'Inside'; sheetLabel: string; slotReason?: 'signature-padding' | 'unused-form' | 'intentional-cover'; };
export type Plan = { method: BindingMethod; layout: LayoutId; sheets: Sheet[]; signatures: Signature[]; placements: PlacementRecord[]; summary: Summary };

const STANDARD_STOCKS = [
  { name: 'A6', widthMm: 105, heightMm: 148 },
  { name: 'A5', widthMm: 148, heightMm: 210 },
  { name: 'A4', widthMm: 210, heightMm: 297 },
  { name: 'A3', widthMm: 297, heightMm: 420 },
  { name: 'A2', widthMm: 420, heightMm: 594 },
  { name: 'A1', widthMm: 594, heightMm: 841 },
];

const round1 = (n: number) => Math.round(n * 10) / 10;

function normalizeRotationDegrees(value: number): 0 | 90 | 180 | 270 {
  const normalized = ((value % 360) + 360) % 360;
  if (normalized === 90) return 90;
  if (normalized === 180) return 180;
  if (normalized === 270) return 270;
  return 0;
}

function withPlacementMetadata(slot: Slot, meta: Partial<PlacementMetadata> = {}): Slot {
  const base: PlacementMetadata = {
    sourcePageIndex: slot.kind === 'page' ? slot.sourcePage - 1 : null,
    originalPageNumber: slot.kind === 'page' ? slot.sourcePage : null,
    logicalPageNumber: slot.kind === 'page' ? slot.sourcePage : null,
    signatureIndex: null,
    sheetIndex: null,
    globalSheetIndex: null,
    printedSide: null,
    gridPosition: { column: 0, row: 0 },
    placedPageWidthMm: null,
    placedPageHeightMm: null,
    rotationDegrees: 0,
    transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    pageType: slot.kind === 'blank' ? 'blank' : 'inside',
    automaticPadding: slot.kind === 'blank' && slot.reason === 'signature-padding',
    intentionalBlank: slot.kind === 'blank' && slot.reason === 'intentional-cover',
    mirrored: false,
  };
  return {
    ...slot,
    ...base,
    ...meta,
    gridPosition: meta.gridPosition ?? base.gridPosition,
    transform: meta.transform ?? base.transform,
    rotationDegrees: normalizeRotationDegrees(meta.rotationDegrees ?? base.rotationDegrees),
    sourcePageIndex: slot.kind === 'page' ? (meta.sourcePageIndex ?? slot.sourcePage - 1) : (meta.sourcePageIndex ?? null),
    originalPageNumber: slot.kind === 'page' ? (meta.originalPageNumber ?? slot.sourcePage) : (meta.originalPageNumber ?? null),
    logicalPageNumber: slot.kind === 'page' ? (meta.logicalPageNumber ?? slot.sourcePage) : (meta.logicalPageNumber ?? null),
    pageType: meta.pageType ?? base.pageType,
    automaticPadding: meta.automaticPadding ?? base.automaticPadding,
    intentionalBlank: meta.intentionalBlank ?? base.intentionalBlank,
  } as Slot;
}

function page(sourcePage: number, meta: Partial<PlacementMetadata> = {}): Slot {
  return withPlacementMetadata({ kind: 'page', sourcePage }, meta);
}
function blank(reason: Extract<Slot, { kind: 'blank' }>['reason'], meta: Partial<PlacementMetadata> = {}): Slot {
  return withPlacementMetadata({ kind: 'blank', reason }, { pageType: reason === 'intentional-cover' ? 'cover' : reason === 'signature-padding' ? 'padding' : 'blank', ...meta });
}
function parseRange(text: string, total: number, label: string): number[] {
  const s = String(text ?? '').trim();
  if (!s) return [];
  const m = s.match(/^(\d+)\s*(?:[-–,]\s*(\d+))?$/);
  if (!m) throw new Error(`${label}: "${s}" is not a page number or a range like 1-2.`);
  const a = Number(m[1]);
  const b = m[2] ? Number(m[2]) : a;
  if (a < 1 || b < a || b > total) throw new Error(`${label}: pages must be between 1 and ${total}.`);
  return Array.from({ length: b - a + 1 }, (_, index) => a + index);
}
function parseCover(text: string, total: number, label: string) {
  const value = String(text ?? '').trim();
  if (!value) return { pages: [] as number[], blank: false };
  if (['blank', 'empty', 'none'].includes(value.toLowerCase())) return { pages: [] as number[], blank: true };
  return { pages: parseRange(value, total, label), blank: false };
}

export function resolveStock(options: PlanOptions): { stock: Stock; columns: number; rows: number; requiredWidthMm: number; requiredHeightMm: number } {
  const method = options.method ?? 'saddle-stitch';
  const folded = method === 'saddle-stitch' || method === 'section-sewn';
  const layout = options.layout ?? (folded ? 'folded-4up' : 'cut-gather-2up');
  if ((folded && !layout.startsWith('folded-')) || (!folded && !layout.startsWith('cut-gather-'))) {
    throw new Error(`${layout} is not supported with ${method}.`);
  }
  const foldedUp = Number(layout.match(/folded-(\d+)up/)?.[1] ?? 0);
  const pagePositions = folded ? foldedUp / 2 : Number(layout.match(/cut-gather-(\d+)up/)?.[1] ?? 2);
  const columns = pagePositions <= 4 ? 2 : 4;
  const rows = pagePositions / columns;
  const margin = options.marginMm ?? 0;
  const gutter = options.gutterMm ?? 0;
  const bleed = options.bleedMm ?? 0;
  if ([options.finishedWidthMm, options.finishedHeightMm, margin, gutter, bleed].some((value) => !Number.isFinite(value) || value < 0) || options.finishedWidthMm <= 0 || options.finishedHeightMm <= 0) {
    throw new Error('Finished size, margins, gutters, and bleed must be valid non-negative dimensions.');
  }
  const neededW = columns * (options.finishedWidthMm + bleed * 2) + gutter * (columns - 1) + margin * 2;
  const neededH = rows * (options.finishedHeightMm + bleed * 2) + gutter * (rows - 1) + margin * 2;
  if (options.customStock) {
    const { widthMm, heightMm } = options.customStock;
    if (!(widthMm > 0) || !(heightMm > 0)) throw new Error('Enter valid custom press-sheet dimensions.');
    if (widthMm + 0.001 < neededW || heightMm + 0.001 < neededH) throw new Error(`Custom sheet is too small; this layout needs at least ${round1(neededW)} × ${round1(neededH)} mm.`);
    return { stock: { name: 'Custom', widthMm, heightMm, orientation: widthMm >= heightMm ? 'landscape' : 'portrait' }, columns, rows, requiredWidthMm: neededW, requiredHeightMm: neededH };
  }
  const fits = STANDARD_STOCKS.flatMap((stock) => [
    { ...stock, orientation: 'portrait' as const },
    { ...stock, widthMm: stock.heightMm, heightMm: stock.widthMm, orientation: 'landscape' as const },
  ]).filter((stock) => stock.widthMm + 0.001 >= neededW && stock.heightMm + 0.001 >= neededH)
    .sort((a, b) => a.widthMm * a.heightMm - b.widthMm * b.heightMm);
  if (!fits.length) throw new Error(`No standard sheet fits this layout (${round1(neededW)} × ${round1(neededH)} mm required). Choose custom stock.`);
  const fit = fits[0];
  return { stock: { ...fit, name: fit.name }, columns, rows, requiredWidthMm: neededW, requiredHeightMm: neededH };
}

function pageForm(name: Form['name'], columns: number, rows: number, positions: Slot[], rotation: 0 | 180 = 0, positionRotations: (0 | 180)[] = []): Form {
  return { name, columns, rows, positions, rotation, positionRotations: positionRotations.length ? positionRotations : positions.map(() => 0) };
}

function gridPositionRotations(columns: number, rows: number): (0 | 180)[] {
  return Array.from({ length: columns * rows }, (_, index) => rows > 1 && index < columns ? 180 : 0);
}

function annotateForm(form: Form, side: PrintedSide, signatureIndex: number | null, sheetIndex: number | null, globalSheetIndex: number | null, sheetLabel: string): Form {
  return {
    ...form,
    positions: form.positions.map((slot, positionIndex) => {
      const column = positionIndex % form.columns;
      const row = Math.floor(positionIndex / form.columns);
      const formRotation = ((form.rotation ?? 0) + (form.positionRotations[positionIndex] ?? 0)) % 360;
      const normalizedRotation = normalizeRotationDegrees(formRotation);
      const basePageType = slot.kind === 'blank'
        ? (slot.reason === 'intentional-cover' ? 'cover' : slot.reason === 'signature-padding' ? 'padding' : 'blank')
        : 'inside';
      const placementMeta: Partial<PlacementMetadata> = {
        sourcePageIndex: slot.kind === 'page' ? (slot.sourcePage - 1) : null,
        originalPageNumber: slot.kind === 'page' ? slot.sourcePage : null,
        logicalPageNumber: slot.kind === 'page' ? slot.sourcePage : null,
        signatureIndex,
        sheetIndex,
        globalSheetIndex,
        printedSide: side,
        gridPosition: { column, row },
        rotationDegrees: normalizedRotation,
        pageType: basePageType,
        automaticPadding: slot.kind === 'blank' && slot.reason === 'signature-padding',
        intentionalBlank: slot.kind === 'blank' && slot.reason === 'intentional-cover',
        mirrored: false,
        transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
      };
      return withPlacementMetadata(slot, placementMeta);
    }),
  };
}

function makeCover(front: number[], back: number[], frontBlank: boolean, backBlank: boolean, layout: LayoutId, backRotation: 0 | 180): Sheet | null {
  if (!front.length && !back.length && !frontBlank && !backBlank) return null;
  const blankCover = () => blank('intentional-cover');
  const frontOutside = frontBlank ? blankCover() : front.length ? page(front[0]) : blankCover();
  const frontInside = frontBlank ? blankCover() : front.length > 1 ? page(front[1]) : blankCover();
  const backOutside = backBlank ? blankCover() : back.length ? page(back[back.length - 1]) : blankCover();
  const backInside = backBlank ? blankCover() : back.length > 1 ? page(back[0]) : blankCover();
  const positionsPerSide = Number(layout.match(/(?:folded|cut-gather)-(\d+)up/)?.[1] ?? 2) / (layout.startsWith('folded-') ? 2 : 1);
  const columns = positionsPerSide <= 4 ? 2 : 4;
  const rows = positionsPerSide / columns;
  const grid = { columns, rows };
  const coverSlots = positionsPerSide;
  const positions = (left: Slot, right: Slot) => [left, right, ...Array.from({ length: coverSlots - 2 }, blankCover)];
  return {
    kind: 'cover', label: 'Cover',
    forms: [
      pageForm('Outside', grid.columns, grid.rows, positions(backOutside, frontOutside), 0, gridPositionRotations(grid.columns, grid.rows)),
      pageForm('Inside', grid.columns, grid.rows, positions(frontInside, backInside), backRotation, gridPositionRotations(grid.columns, grid.rows)),
    ],
  };
}

/** A count of four is four logical pages, not four sheets or four signatures. */
export function planBooklet(total: number, frontRaw: string, backRaw: string, options: PlanOptions): Plan {
  if (!Number.isInteger(total) || total < 1) throw new Error('The PDF must contain at least one page.');
  const method = options.method ?? 'saddle-stitch';
  const folded = method === 'saddle-stitch' || method === 'section-sewn';
  const layout: LayoutId = options.layout ?? (folded ? 'folded-4up' : 'cut-gather-2up');
  if ((folded && !layout.startsWith('folded-')) || (!folded && !layout.startsWith('cut-gather-'))) {
    throw new Error(`${layout} is not supported with ${method}.`);
  }
  const resolved = resolveStock(options);
  const frontSelection = parseCover(frontRaw, total, 'Front cover');
  const backSelection = parseCover(backRaw, total, 'Back cover');
  const front = frontSelection.pages;
  const back = backSelection.pages;
  if (front.length > 2) throw new Error('Front cover can contain one or two pages.');
  if (back.length > 2) throw new Error('Back cover can contain one or two pages.');
  if (front.length && front[0] !== 1) throw new Error('Front cover must start at page 1.');
  if (back.length && back[back.length - 1] !== total) throw new Error(`Back cover must end at the last page (${total}).`);
  if (front.some((sourcePage) => back.includes(sourcePage))) throw new Error('Front and back cover selections overlap.');
  if (folded && (!Number.isInteger(options.maxSheetsPerSignature) || (options.maxSheetsPerSignature ?? 0) < 1 || (options.maxSheetsPerSignature ?? 0) > 32)) {
    throw new Error('Sheets per signature must be between 1 and 32.');
  }

  const reserved = new Set([...front, ...back]);
  const body = Array.from({ length: total }, (_, index) => index + 1).filter((sourcePage) => !reserved.has(sourcePage));
  const requestedCount = options.sequenceCount ?? 0;
  if (requestedCount !== 0 && (!Number.isInteger(requestedCount) || requestedCount < 1 || requestedCount > body.length)) {
    throw new Error(`Sequence count must be between 1 and ${body.length} pages, or choose All.`);
  }
  const sequence = requestedCount === 0 ? body : body.slice(0, requestedCount);
  const sheets: Sheet[] = [];
  const backRotation = options.backRotation ?? 0;
  const cover = makeCover(front, back, frontSelection.blank, backSelection.blank, layout, backRotation);
  if (cover) {
    const coverSheet = {
      ...cover,
      forms: [
        annotateForm(cover.forms[0], 'outside', null, null, sheets.length + 1, 'Cover'),
        annotateForm(cover.forms[1], 'inside', null, null, sheets.length + 1, 'Cover'),
      ],
    } as Sheet;
    sheets.push(coverSheet);
  }
  const signatures: Signature[] = [];
  let paddingBlanks = 0;
  let globalSheetIndex = sheets.length;

  if (folded) {
    const up = Number(layout.match(/folded-(\d+)up/)?.[1] ?? 4);
    const positionsPerSide = up / 2;
    const pagesPerSheet = up;
    const maxPages = (options.maxSheetsPerSignature as number) * pagesPerSheet;
    for (let start = 0; start < sequence.length;) {
      const originalPages = sequence.slice(start, start + maxPages);
      const logicalPositions = originalPages.map((sourcePage) => page(sourcePage));
      const blanksNeeded = (pagesPerSheet - (logicalPositions.length % pagesPerSheet)) % pagesPerSheet;
      logicalPositions.push(...Array.from({ length: blanksNeeded }, (_, index) => blank('signature-padding', { pageType: 'padding', automaticPadding: true, intentionalBlank: false, rotationDegrees: 0, gridPosition: { column: 0, row: 0 }, sourcePageIndex: null, originalPageNumber: null, logicalPageNumber: null }))); 
      paddingBlanks += blanksNeeded;
      const signatureIndex = signatures.length + 1;
      const signatureSheets: Sheet[] = [];
      const pageAt = (index: number) => logicalPositions[index] ?? blank('signature-padding');
      for (let sheetIndex = 0; sheetIndex < logicalPositions.length / pagesPerSheet; sheetIndex++) {
        const n = logicalPositions.length;
        const frontPositions: Slot[] = [];
        const backPositions: Slot[] = [];
        if (up === 8) {
          const i = sheetIndex;
          frontPositions.push(pageAt(n / 2 + 2 * i), pageAt(n / 2 - 1 - 2 * i), pageAt(n - 1 - 2 * i), pageAt(2 * i));
          backPositions.push(pageAt(n / 2 - 2 - 2 * i), pageAt(n / 2 + 1 + 2 * i), pageAt(1 + 2 * i), pageAt(n - 2 - 2 * i));
        } else {
          const spreadsPerSheet = up / 4;
          for (let spread = 0; spread < spreadsPerSheet; spread++) {
            const spreadIndex = sheetIndex * spreadsPerSheet + spread;
            frontPositions.push(pageAt(n - 1 - 2 * spreadIndex), pageAt(2 * spreadIndex));
            backPositions.push(pageAt(2 * spreadIndex + 1), pageAt(n - 2 - 2 * spreadIndex));
          }
        }
        const cols = positionsPerSide <= 4 ? 2 : 4;
        const rows = positionsPerSide / cols;
        const positionRotations = gridPositionRotations(cols, rows);
        const imposed: Sheet = { kind: 'body', label: `Signature ${signatureIndex} · sheet ${sheetIndex + 1}`, signatureIndex, signatureSheet: sheetIndex + 1, forms: [
          pageForm('Front', cols, rows, frontPositions, 0, positionRotations),
          pageForm('Back', cols, rows, backPositions, backRotation, positionRotations),
        ] };
        const annotated = {
          ...imposed,
          forms: [
            annotateForm(imposed.forms[0], 'front', signatureIndex, sheetIndex, globalSheetIndex + 1, imposed.label),
            annotateForm(imposed.forms[1], 'back', signatureIndex, sheetIndex, globalSheetIndex + 1, imposed.label),
          ],
        } as Sheet;
        signatureSheets.push(annotated);
        sheets.push(annotated);
        globalSheetIndex += 1;
      }
      signatures.push({ index: signatureIndex, originalPages, paddingBlanks: blanksNeeded, logicalPositions, sheets: signatureSheets, signaturePageCapacity: maxPages });
      start += originalPages.length;
    }
  } else {
    const cells = resolved.columns * resolved.rows;
    const pagesPerPile = Math.ceil(sequence.length / cells);
    const formCount = Math.ceil(pagesPerPile / 2);
    for (let formIndex = 0; formIndex < formCount; formIndex++) {
      const frontPositions: Slot[] = [];
      const backPositions: Slot[] = [];
      for (let cell = 0; cell < cells; cell++) {
        const pileStart = cell * pagesPerPile;
        const first = pileStart + formIndex * 2;
        const pileEnd = Math.min(pileStart + pagesPerPile, sequence.length);
        frontPositions.push(first < pileEnd ? page(sequence[first]) : blank('unused-form'));
        backPositions.push(first + 1 < pileEnd ? page(sequence[first + 1]) : blank('unused-form'));
      }
      const sheet: Sheet = {
        kind: 'body', label: `Form ${formIndex + 1}`,
        forms: [
          pageForm('Front', resolved.columns, resolved.rows, frontPositions),
          pageForm('Back', resolved.columns, resolved.rows, backPositions, backRotation),
        ],
      };
      const annotated = {
        ...sheet,
        forms: [
          annotateForm(sheet.forms[0], 'front', null, null, globalSheetIndex + 1, sheet.label),
          annotateForm(sheet.forms[1], 'back', null, null, globalSheetIndex + 1, sheet.label),
        ],
      } as Sheet;
      sheets.push(annotated);
      globalSheetIndex += 1;
    }
  }

  const formSlots = sheets.flatMap((sheet) => sheet.forms.flatMap((form) => form.positions));
  const blankCoverPositions = formSlots.filter((slot) => slot.kind === 'blank' && slot.reason === 'intentional-cover').length;
  const unusedFormPositions = formSlots.filter((slot) => slot.kind === 'blank' && slot.reason === 'unused-form').length;
  const physicalSheets = sheets.length;
  const bodySheets = sheets.filter((sheet) => sheet.kind === 'body');
  const grid = { columns: resolved.columns, rows: resolved.rows, pagesPerForm: folded ? Number(layout.match(/folded-(\d+)up/)?.[1] ?? 4) / 2 : resolved.columns * resolved.rows };
  const assembly = folded
    ? (method === 'saddle-stitch'
      ? 'Fold each signature sheet, nest sheets in signature order, then staple or stitch along the fold.'
      : 'Fold each signature sheet, gather signatures in reading order, then sew through the folds.')
    : method === 'perfect-bound'
      ? 'Cut each form into page piles, stack forms in order, gather piles in grid order, trim, then glue the spine.'
      : method === 'wire-o' || method === 'spiral' || method === 'comb'
        ? 'Cut each form into page piles, stack forms in order, gather piles in grid order, then punch and bind the edge.'
        : 'Cut each form into page piles, stack forms in order, gather piles in grid order, then stitch the side edge.';
  const frontForms = physicalSheets;
  const backForms = physicalSheets;
  const placements = sheets.flatMap((sheet) =>
    sheet.forms.flatMap((form, formIndex) =>
      form.positions.map((slot, positionIndex) => ({
        ...(slot as Partial<PlacementMetadata>),
        formName: form.name,
        sheetLabel: sheet.label,
        slotReason: slot.kind === 'blank' ? slot.reason : undefined,
      } as PlacementRecord)),
    ),
  );
  return {
    method, layout, sheets, signatures, placements,
    summary: {
      total, originalPages: total, logicalSequencePages: sequence.length,
      pressForms: physicalSheets * 2, frontCover: front, backCover: back,
      frontBlank: frontSelection.blank, backBlank: backSelection.blank,
      bodyPages: body.length, sequencePages: sequence.length, omittedBodyPages: body.length - sequence.length, sequenceSourcePages: sequence, bodySheets: bodySheets.length,
      paddingBlanks, blankCoverPositions, unusedFormPositions,
      signatureCount: signatures.length, sheetsPerSignature: signatures.map((signature) => signature.sheets.length),
      physicalSheets, formCount: frontForms + backForms, frontForms, backForms,
      grid, sheet: resolved.stock, requiredSheet: { widthMm: resolved.requiredWidthMm, heightMm: resolved.requiredHeightMm }, outputPages: physicalSheets * 2, assembly,
    },
  };
}
