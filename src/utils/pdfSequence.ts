export type SequenceSortMode =
  | 'name-asc'
  | 'name-desc'
  | 'date-asc'
  | 'date-desc'
  | 'size-asc'
  | 'size-desc'
  | 'reverse';

export interface SequenceSortable {
  name: string;
  size: number;
  lastModified: number;
}

const naturalCollator = new Intl.Collator('ru', {
  numeric: true,
  sensitivity: 'base',
});

export function naturalCompare(a: string, b: string): number {
  return naturalCollator.compare(a, b);
}

export function sortSequenceItems<T extends SequenceSortable>(
  items: T[],
  mode: SequenceSortMode,
): T[] {
  const copy = [...items];
  switch (mode) {
    case 'name-asc':
      return copy.sort((a, b) => naturalCompare(a.name, b.name));
    case 'name-desc':
      return copy.sort((a, b) => naturalCompare(b.name, a.name));
    case 'date-asc':
      return copy.sort((a, b) => a.lastModified - b.lastModified);
    case 'date-desc':
      return copy.sort((a, b) => b.lastModified - a.lastModified);
    case 'size-asc':
      return copy.sort((a, b) => a.size - b.size);
    case 'size-desc':
      return copy.sort((a, b) => b.size - a.size);
    case 'reverse':
      return copy.reverse();
  }
}

export type PdfPageFormat = 'a4' | 'a5' | 'a3' | 'letter' | 'square' | 'slide16x9' | 'fit';
export type PdfOrientation = 'auto' | 'portrait' | 'landscape';
export type PdfFitMode = 'contain' | 'cover';
export type PdfGridLayout = 1 | 2 | 4;
export type PdfMarginMm = 0 | 5 | 10 | 20;

export type PdfCreatePresetId =
  | 'document-a4'
  | 'photo-album'
  | 'presentation-16x9'
  | 'compact-mail';

export interface PdfPageFormatSpec {
  id: PdfPageFormat;
  label: string;
  dimensionsLabel: string;
  /** Base [width, height] in PDF points (portrait unless inherently landscape/square), null for 'fit' */
  points: [number, number] | null;
  supportsOrientation: boolean;
}

export const PDF_PAGE_FORMAT_SPECS: readonly PdfPageFormatSpec[] = [
  {id: 'a4', label: 'A4', dimensionsLabel: '210×297 мм', points: [595.28, 841.89], supportsOrientation: true},
  {id: 'a5', label: 'A5', dimensionsLabel: '148×210 мм', points: [419.53, 595.28], supportsOrientation: true},
  {id: 'a3', label: 'A3', dimensionsLabel: '297×420 мм', points: [841.89, 1190.55], supportsOrientation: true},
  {id: 'letter', label: 'Letter', dimensionsLabel: '216×279 мм', points: [612, 792], supportsOrientation: true},
  {id: 'square', label: '1:1', dimensionsLabel: '210×210 мм', points: [595.28, 595.28], supportsOrientation: false},
  {id: 'slide16x9', label: '16:9', dimensionsLabel: 'Слайд HD', points: [960, 540], supportsOrientation: false},
  {id: 'fit', label: 'По фото', dimensionsLabel: '1:1 с кадром', points: null, supportsOrientation: false},
] as const;

export interface PdfCreatePreset {
  id: PdfCreatePresetId;
  title: string;
  description: string;
  specLabel: string;
  isDefault?: boolean;
  format: PdfPageFormat;
  orientation: PdfOrientation;
  marginMm: PdfMarginMm;
  fitMode: PdfFitMode;
  gridLayout: PdfGridLayout;
  compression: number;
  pageNumbers: boolean;
}

export const PDF_CREATE_PRESETS: readonly PdfCreatePreset[] = [
  {
    id: 'document-a4',
    title: 'Документ A4',
    description: 'Стандартный лист для сканов, договоров, заявлений и распечатки',
    specLabel: 'A4 · Поля 10 мм · Сжатие 25%',
    isDefault: true,
    format: 'a4',
    orientation: 'auto',
    marginMm: 10,
    fitMode: 'contain',
    gridLayout: 1,
    compression: 25,
    pageNumbers: false,
  },
  {
    id: 'photo-album',
    title: 'Фотоальбом',
    description: 'Каждое фото в полный кадр без белых полей и обрезки',
    specLabel: 'По фото · 0 мм · Сжатие 15%',
    format: 'fit',
    orientation: 'auto',
    marginMm: 0,
    fitMode: 'contain',
    gridLayout: 1,
    compression: 15,
    pageNumbers: false,
  },
  {
    id: 'presentation-16x9',
    title: 'Презентация 16:9',
    description: 'Широкоформатные слайды для экрана, портфолио и показа на проекторе',
    specLabel: '16:9 · Вписать · Поля 5 мм',
    format: 'slide16x9',
    orientation: 'landscape',
    marginMm: 5,
    fitMode: 'contain',
    gridLayout: 1,
    compression: 20,
    pageNumbers: true,
  },
  {
    id: 'compact-mail',
    title: 'Компакт для отправки',
    description: 'Лёгкий A4 с сильным сжатием для почты, мессенджеров и порталов с лимитом МБ',
    specLabel: 'A4 · Поля 5 мм · Сжатие 65%',
    format: 'a4',
    orientation: 'auto',
    marginMm: 5,
    fitMode: 'contain',
    gridLayout: 1,
    compression: 65,
    pageNumbers: false,
  },
] as const;

export function getPdfPageFormatSpec(format: PdfPageFormat): PdfPageFormatSpec {
  return PDF_PAGE_FORMAT_SPECS.find((s) => s.id === format) ?? PDF_PAGE_FORMAT_SPECS[0];
}

export function getPdfCreatePreset(id: PdfCreatePresetId): PdfCreatePreset {
  return PDF_CREATE_PRESETS.find((p) => p.id === id) ?? PDF_CREATE_PRESETS[0];
}

export function computeEffectiveGridLayout(
  format: PdfPageFormat,
  gridLayout: PdfGridLayout,
): PdfGridLayout {
  return format === 'fit' ? 1 : gridLayout;
}

export function computeTotalPdfPages(
  photoCount: number,
  format: PdfPageFormat,
  gridLayout: PdfGridLayout,
): number {
  if (photoCount <= 0) return 0;
  const effective = computeEffectiveGridLayout(format, gridLayout);
  return Math.ceil(photoCount / effective);
}

export interface PdfPlacement {
  pageWidth: number;
  pageHeight: number;
  drawX: number;
  drawY: number;
  drawWidth: number;
  drawHeight: number;
}

export interface PdfSlotRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NormalizedCropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface PdfSlotPlacement {
  drawX: number;
  drawY: number;
  drawWidth: number;
  drawHeight: number;
  crop: NormalizedCropRect;
}

/**
 * Resolves page dimensions in PDF points for fixed formats (A4, A5, A3, Letter, 1:1, 16:9).
 */
export function resolveFixedPageSize(
  format: Exclude<PdfPageFormat, 'fit'>,
  orientation: PdfOrientation,
  referenceLandscape = false,
): {pageWidth: number; pageHeight: number} {
  const spec = getPdfPageFormatSpec(format);
  const [baseW, baseH] = spec.points ?? [595.28, 841.89];

  if (!spec.supportsOrientation) {
    return {pageWidth: baseW, pageHeight: baseH};
  }

  const isLandscape =
    orientation === 'landscape' || (orientation === 'auto' && referenceLandscape);
  return {
    pageWidth: isLandscape ? baseH : baseW,
    pageHeight: isLandscape ? baseW : baseH,
  };
}

/**
 * Divides a PDF page (origin at bottom-left, top-to-bottom reading order) into 1, 2, or 4 image slots.
 */
export function computeGridPageSlots(
  pageWidth: number,
  pageHeight: number,
  marginPt: number,
  layout: PdfGridLayout,
  gapPt = 12,
  footerReservePt = 0,
): PdfSlotRect[] {
  const safeMargin = Math.max(0, marginPt);
  const safeGap = Math.max(0, gapPt);
  const bottomInset = safeMargin + Math.max(0, footerReservePt);
  const availW = Math.max(10, pageWidth - safeMargin * 2);
  const availH = Math.max(10, pageHeight - safeMargin - bottomInset);

  if (layout === 1) {
    return [{x: safeMargin, y: bottomInset, width: availW, height: availH}];
  }

  if (layout === 2) {
    const isLandscape = pageWidth > pageHeight;
    if (isLandscape) {
      const slotW = Math.max(10, (availW - safeGap) / 2);
      return [
        {x: safeMargin, y: bottomInset, width: slotW, height: availH},
        {x: safeMargin + slotW + safeGap, y: bottomInset, width: slotW, height: availH},
      ];
    }
    const slotH = Math.max(10, (availH - safeGap) / 2);
    // Top slot first in reading order (larger Y in PDF coordinate space)
    return [
      {x: safeMargin, y: bottomInset + slotH + safeGap, width: availW, height: slotH},
      {x: safeMargin, y: bottomInset, width: availW, height: slotH},
    ];
  }

  // 2x2 grid in top-left -> top-right -> bottom-left -> bottom-right reading order
  const slotW = Math.max(10, (availW - safeGap) / 2);
  const slotH = Math.max(10, (availH - safeGap) / 2);
  const topY = bottomInset + slotH + safeGap;
  const rightX = safeMargin + slotW + safeGap;

  return [
    {x: safeMargin, y: topY, width: slotW, height: slotH},
    {x: rightX, y: topY, width: slotW, height: slotH},
    {x: safeMargin, y: bottomInset, width: slotW, height: slotH},
    {x: rightX, y: bottomInset, width: slotW, height: slotH},
  ];
}

/**
 * Computes draw box inside a slot and normalized source crop rect for 'contain' or 'cover' fit modes.
 */
export function computeSlotImagePlacement(
  imgWidth: number,
  imgHeight: number,
  slot: PdfSlotRect,
  fitMode: PdfFitMode,
): PdfSlotPlacement {
  const safeW = Math.max(1, imgWidth);
  const safeH = Math.max(1, imgHeight);

  if (fitMode === 'cover') {
    const imgRatio = safeW / safeH;
    const slotRatio = slot.width / Math.max(1, slot.height);

    let sx = 0;
    let sy = 0;
    let sw = 1;
    let sh = 1;

    if (imgRatio > slotRatio) {
      // Image is wider than slot: crop horizontally centered
      sw = slotRatio / imgRatio;
      sx = (1 - sw) / 2;
    } else if (imgRatio < slotRatio) {
      // Image is taller than slot: crop vertically centered
      sh = imgRatio / slotRatio;
      sy = (1 - sh) / 2;
    }

    return {
      drawX: slot.x,
      drawY: slot.y,
      drawWidth: slot.width,
      drawHeight: slot.height,
      crop: {sx, sy, sw, sh},
    };
  }

  const scale = Math.min(slot.width / safeW, slot.height / safeH);
  const drawWidth = safeW * scale;
  const drawHeight = safeH * scale;
  const drawX = slot.x + (slot.width - drawWidth) / 2;
  const drawY = slot.y + (slot.height - drawHeight) / 2;

  return {
    drawX,
    drawY,
    drawWidth,
    drawHeight,
    crop: {sx: 0, sy: 0, sw: 1, sh: 1},
  };
}

/**
 * Computes exact PDF page size and aspect-preserving centered image placement in PDF points (1 pt = 1/72 inch).
 */
export function computeImagePdfPlacement(
  imgWidth: number,
  imgHeight: number,
  format: PdfPageFormat,
  orientation: PdfOrientation,
  marginPt: number,
): PdfPlacement {
  const safeW = Math.max(1, imgWidth);
  const safeH = Math.max(1, imgHeight);
  const safeMargin = Math.max(0, marginPt);

  if (format === 'fit') {
    // Convert pixel dimensions to points assuming 96 DPI -> 72 pt/in (0.75 scale)
    const drawWidth = safeW * 0.75;
    const drawHeight = safeH * 0.75;
    return {
      pageWidth: drawWidth + safeMargin * 2,
      pageHeight: drawHeight + safeMargin * 2,
      drawX: safeMargin,
      drawY: safeMargin,
      drawWidth,
      drawHeight,
    };
  }

  const {pageWidth, pageHeight} = resolveFixedPageSize(format, orientation, safeW > safeH);
  const [slot] = computeGridPageSlots(pageWidth, pageHeight, safeMargin, 1, 0, 0);
  const placed = computeSlotImagePlacement(safeW, safeH, slot, 'contain');

  return {
    pageWidth,
    pageHeight,
    drawX: placed.drawX,
    drawY: placed.drawY,
    drawWidth: placed.drawWidth,
    drawHeight: placed.drawHeight,
  };
}
