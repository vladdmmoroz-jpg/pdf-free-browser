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

export type PdfPageFormat = 'a4' | 'letter' | 'fit';
export type PdfOrientation = 'auto' | 'portrait' | 'landscape';

export interface PdfPlacement {
  pageWidth: number;
  pageHeight: number;
  drawX: number;
  drawY: number;
  drawWidth: number;
  drawHeight: number;
}

const PAGE_DIMS: Record<'a4' | 'letter', [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
};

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

  const [baseW, baseH] = PAGE_DIMS[format];
  const isLandscape =
    orientation === 'landscape' || (orientation === 'auto' && safeW > safeH);
  const pageWidth = isLandscape ? baseH : baseW;
  const pageHeight = isLandscape ? baseW : baseH;

  const availW = Math.max(10, pageWidth - safeMargin * 2);
  const availH = Math.max(10, pageHeight - safeMargin * 2);
  const scale = Math.min(availW / safeW, availH / safeH);

  const drawWidth = safeW * scale;
  const drawHeight = safeH * scale;
  const drawX = (pageWidth - drawWidth) / 2;
  const drawY = (pageHeight - drawHeight) / 2;

  return {
    pageWidth,
    pageHeight,
    drawX,
    drawY,
    drawWidth,
    drawHeight,
  };
}
