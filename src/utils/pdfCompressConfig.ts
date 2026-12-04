import {calcSavingsPercent} from './format';

export type PdfCompressionModeId = 'max' | 'recommended' | 'light';

export interface PdfCompressionMode {
  id: PdfCompressionModeId;
  title: string;
  description: string;
  renderScale: number;
  jpegQuality: number;
  specLabel: string;
  isDefault?: boolean;
}

export const PDF_COMPRESSION_MODES: readonly PdfCompressionMode[] = [
  {
    id: 'max',
    title: 'Максимальное сжатие',
    description:
      'Минимальный вес файла, среднее качество картинок (подходит для отправки по почте и в мессенджеры)',
    renderScale: 1.0,
    jpegQuality: 0.45,
    specLabel: '1.0x · JPEG 45%',
  },
  {
    id: 'recommended',
    title: 'Рекомендуемое',
    description: 'Оптимальный баланс между чёткостью текста и уменьшением веса',
    renderScale: 1.35,
    jpegQuality: 0.68,
    specLabel: '1.35x · JPEG 68%',
    isDefault: true,
  },
  {
    id: 'light',
    title: 'Лёгкое сжатие',
    description: 'Высокое качество печати и мелкого шрифта, умеренное уменьшение размера',
    renderScale: 1.8,
    jpegQuality: 0.85,
    specLabel: '1.8x · JPEG 85%',
  },
] as const;

export const DEFAULT_PDF_COMPRESSION_MODE: PdfCompressionModeId = 'recommended';

export function getPdfCompressionMode(id: PdfCompressionModeId): PdfCompressionMode {
  return PDF_COMPRESSION_MODES.find((m) => m.id === id) ?? PDF_COMPRESSION_MODES[1];
}

export function buildCompressedPdfFilename(originalName: string): string {
  const trimmed = originalName.trim() || 'document.pdf';
  const base = trimmed.replace(/\.pdf$/i, '');
  return `${base}-compressed.pdf`;
}

export function deduplicateFilenames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((rawName) => {
    const key = rawName.toLowerCase();
    const count = seen.get(key) ?? 0;
    seen.set(key, count + 1);
    if (count === 0) return rawName;

    const dotIdx = rawName.lastIndexOf('.');
    if (dotIdx > 0) {
      const stem = rawName.slice(0, dotIdx);
      const ext = rawName.slice(dotIdx);
      return `${stem} (${count + 1})${ext}`;
    }
    return `${rawName} (${count + 1})`;
  });
}

export interface PdfCompressionEvaluation {
  originalSize: number;
  compressedSize: number;
  isSmaller: boolean;
  isLargerOrEqual: boolean;
  savedBytes: number;
  savingsPct: number;
  recommendedSource: 'compressed' | 'original';
}

export function evaluatePdfCompressionOutcome(
  originalSize: number,
  compressedSize: number,
): PdfCompressionEvaluation {
  const isSmaller = compressedSize < originalSize;
  const isLargerOrEqual = compressedSize >= originalSize;
  const savedBytes = Math.max(0, originalSize - compressedSize);
  const savingsPct = calcSavingsPercent(originalSize, compressedSize);

  return {
    originalSize,
    compressedSize,
    isSmaller,
    isLargerOrEqual,
    savedBytes,
    savingsPct,
    recommendedSource: isSmaller ? 'compressed' : 'original',
  };
}
