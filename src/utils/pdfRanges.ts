export interface PageRangeResult {
  pages: number[];
  error: string | null;
}

/**
 * Parses a human page-range expression like "1-3, 7, 9-10" into sorted unique 1-based page numbers.
 */
export function parsePageRange(input: string, maxPages: number): PageRangeResult {
  const trimmed = input.trim();
  if (!trimmed) {
    return {pages: [], error: null};
  }
  if (maxPages < 1) {
    return {pages: [], error: 'В документе нет страниц'};
  }

  const pageSet = new Set<number>();
  const parts = trimmed.split(/[,;]+/).map((p) => p.trim()).filter(Boolean);

  for (const part of parts) {
    const rangeMatch = /^(\d+)\s*[-–—]\s*(\d+)$/.exec(part);
    if (rangeMatch) {
      let start = Number.parseInt(rangeMatch[1], 10);
      let end = Number.parseInt(rangeMatch[2], 10);
      if (start < 1 || end < 1 || start > maxPages || end > maxPages) {
        return {
          pages: [],
          error: `Диапазон «${part}» выходит за пределы 1–${maxPages}`,
        };
      }
      if (start > end) {
        [start, end] = [end, start];
      }
      for (let p = start; p <= end; p++) {
        pageSet.add(p);
      }
      continue;
    }

    const singleMatch = /^(\d+)$/.exec(part);
    if (singleMatch) {
      const num = Number.parseInt(singleMatch[1], 10);
      if (num < 1 || num > maxPages) {
        return {
          pages: [],
          error: `Страница ${num} вне диапазона 1–${maxPages}`,
        };
      }
      pageSet.add(num);
      continue;
    }

    return {
      pages: [],
      error: `Неверный фрагмент «${part}». Пример: 1-3, 7`,
    };
  }

  return {
    pages: Array.from(pageSet).sort((a, b) => a - b),
    error: null,
  };
}

/**
 * Formats an array of 1-based page numbers into a compact range string like "1-3, 7".
 */
export function formatPageRange(pages: number[]): string {
  const sorted = Array.from(new Set(pages.filter((n) => Number.isInteger(n) && n >= 1))).sort(
    (a, b) => a - b,
  );
  if (sorted.length === 0) return '';

  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];

  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    if (cur === prev + 1) {
      prev = cur;
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = cur;
      prev = cur;
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return ranges.join(', ');
}
