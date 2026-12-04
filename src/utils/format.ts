export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 Б';
  if (bytes === 0) return '0 Б';
  const k = 1024;
  const units = ['Б', 'КБ', 'МБ', 'ГБ'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), units.length - 1);
  if (i === 0) return `${Math.round(bytes)} Б`;
  const val = bytes / Math.pow(k, i);
  return `${val.toFixed(decimals)} ${units[i]}`;
}

export function calcSavingsPercent(originalBytes: number, compressedBytes: number): number {
  if (originalBytes <= 0) return 0;
  return Math.round(((originalBytes - compressedBytes) / originalBytes) * 100);
}

export function formatSavingsSummary(originalBytes: number, compressedBytes: number): string {
  if (originalBytes <= 0) return '';
  const diff = originalBytes - compressedBytes;
  const pct = calcSavingsPercent(originalBytes, compressedBytes);
  if (diff >= 0) {
    return `Готово: сэкономили ${pct}% (${formatBytes(diff)})`;
  }
  return `Размер вырос на ${Math.abs(pct)}% (+${formatBytes(Math.abs(diff))})`;
}

export function replaceFileExtension(filename: string, newExt: string): string {
  const cleanExt = newExt.replace(/^\./, '');
  const idx = filename.lastIndexOf('.');
  const base = idx > 0 ? filename.slice(0, idx) : filename;
  return `${base}.${cleanExt}`;
}
