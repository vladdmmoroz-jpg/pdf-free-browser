export interface TextStats {
  chars: number;
  charsNoSpaces: number;
  words: number;
  paragraphs: number;
  readingSeconds: number;
  readingLabel: string;
}

export function getTextStats(text: string): TextStats {
  const chars = text.length;
  const charsNoSpaces = text.replace(/\s/g, '').length;
  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const paragraphs = trimmed
    ? trimmed.split(/\n\s*\n/).filter((p) => p.trim().length > 0).length
    : 0;
  // Average Russian reading speed ~180 words per minute
  const readingSeconds = words > 0 ? Math.max(1, Math.round((words / 180) * 60)) : 0;

  let readingLabel = '0 сек';
  if (readingSeconds > 0 && readingSeconds < 60) {
    readingLabel = `${readingSeconds} сек`;
  } else if (readingSeconds >= 60) {
    const mins = Math.ceil(readingSeconds / 60);
    readingLabel = `~${mins} мин`;
  }

  return {chars, charsNoSpaces, words, paragraphs, readingSeconds, readingLabel};
}

export function cleanWhitespace(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

export function applyRussianTypography(text: string): string {
  let result = text;

  // Replace spaced hyphens and double hyphens with em-dash
  result = result.replace(/(^|\s)--(\s|$)/gm, '$1—$2');
  result = result.replace(/(\s)-(\s)/g, '$1—$2');
  result = result.replace(/^-\s+/gm, '— ');

  // Replace three dots with ellipsis
  result = result.replace(/\.{3}/g, '…');

  // Replace straight double quotes with Russian guillemets «...»
  // Handle nested quotes as „...“
  let depth = 0;
  let out = '';
  for (let i = 0; i < result.length; i++) {
    const ch = result[i];
    if (ch === '"') {
      const prev = i > 0 ? result[i - 1] : '';
      const isOpening = i === 0 || /[\s([{«„—\-]/.test(prev);
      if (isOpening) {
        out += depth === 0 ? '«' : '„';
        depth++;
      } else {
        depth = Math.max(0, depth - 1);
        out += depth === 0 ? '»' : '“';
      }
    } else {
      out += ch;
    }
  }

  // Remove space before punctuation
  out = out.replace(/[ \t]+([,.;:!?»])/g, '$1');
  // Remove space after opening guillemet
  out = out.replace(/«[ \t]+/g, '«');

  return out;
}

export type CaseMode = 'upper' | 'lower' | 'sentence' | 'title';

export function transformCase(text: string, mode: CaseMode): string {
  switch (mode) {
    case 'upper':
      return text.toLocaleUpperCase('ru-RU');
    case 'lower':
      return text.toLocaleLowerCase('ru-RU');
    case 'sentence': {
      const lower = text.toLocaleLowerCase('ru-RU');
      return lower.replace(/(^\s*|[.!?…]\s+|\n\s*)([a-zа-яё])/gi, (_, prefix: string, letter: string) => {
        return prefix + letter.toLocaleUpperCase('ru-RU');
      });
    }
    case 'title':
      return text
        .toLocaleLowerCase('ru-RU')
        .replace(/(^|[\s\-«("„])([a-zа-яё])/gi, (_, prefix: string, letter: string) => {
          return prefix + letter.toLocaleUpperCase('ru-RU');
        });
  }
}

// GOST 7.79-2000 (System B — Latin without diacritics)
const GOST_MAP: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'yo',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'j',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'x',
  ц: 'cz',
  ч: 'ch',
  ш: 'sh',
  щ: 'shh',
  ъ: "''",
  ы: 'y',
  ь: "'",
  э: 'e',
  ю: 'yu',
  я: 'ya',
};

export function transliterateGost(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const lower = ch.toLocaleLowerCase('ru-RU');
    if (!(lower in GOST_MAP)) {
      out += ch;
      continue;
    }

    const isUpper = ch !== lower;
    let mapped = GOST_MAP[lower];

    // GOST 7.79-2000 System B rule for Ц: 'c' before е, и, й, ы, otherwise 'cz'
    if (lower === 'ц') {
      const next = (text[i + 1] ?? '').toLocaleLowerCase('ru-RU');
      mapped = ['е', 'и', 'й', 'ы'].includes(next) ? 'c' : 'cz';
    }

    if (isUpper && mapped.length > 0) {
      const nextCh = text[i + 1] ?? '';
      const nextIsUpper = nextCh.length > 0 && nextCh === nextCh.toLocaleUpperCase('ru-RU') && nextCh !== nextCh.toLocaleLowerCase('ru-RU');
      mapped = nextIsUpper
        ? mapped.toUpperCase()
        : mapped[0].toUpperCase() + mapped.slice(1);
    }

    out += mapped;
  }
  return out;
}

export interface SearchReplaceResult {
  result: string;
  count: number;
  error: string | null;
}

export function searchAndReplace(
  text: string,
  query: string,
  replacement: string,
  options: {useRegex: boolean; caseSensitive: boolean},
): SearchReplaceResult {
  if (!query) {
    return {result: text, count: 0, error: null};
  }

  try {
    const flags = options.caseSensitive ? 'gm' : 'gim';
    const pattern = options.useRegex
      ? new RegExp(query, flags)
      : new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);

    const matches = text.match(pattern);
    const count = matches ? matches.length : 0;
    if (count === 0) {
      return {result: text, count: 0, error: null};
    }

    const result = options.useRegex
      ? text.replace(pattern, replacement)
      : text.replace(pattern, () => replacement);

    return {result, count, error: null};
  } catch (err) {
    return {
      result: text,
      count: 0,
      error: err instanceof Error ? `Ошибка регулярного выражения: ${err.message}` : 'Некорректное регулярное выражение',
    };
  }
}

export function countMatches(
  text: string,
  query: string,
  options: {useRegex: boolean; caseSensitive: boolean},
): {count: number; error: string | null} {
  if (!query) return {count: 0, error: null};
  try {
    const flags = options.caseSensitive ? 'g' : 'gi';
    const pattern = options.useRegex
      ? new RegExp(query, flags)
      : new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
    const matches = text.match(pattern);
    return {count: matches ? matches.length : 0, error: null};
  } catch (err) {
    return {
      count: 0,
      error: err instanceof Error ? err.message : 'Ошибка Regex',
    };
  }
}

export interface DiffPart {
  type: 'equal' | 'add' | 'remove';
  value: string;
}

export interface DiffLine {
  type: 'equal' | 'add' | 'remove';
  lineA: number | null;
  lineB: number | null;
  text: string;
  inlineParts?: DiffPart[];
}

function lcsDiff<T>(a: T[], b: T[]): Array<{type: 'equal' | 'add' | 'remove'; value: T}> {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({length: m + 1}, () => new Array<number>(n + 1).fill(0));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const ops: Array<{type: 'equal' | 'add' | 'remove'; value: T}> = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      ops.push({type: 'equal', value: a[i]});
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({type: 'remove', value: a[i]});
      i++;
    } else {
      ops.push({type: 'add', value: b[j]});
      j++;
    }
  }
  while (i < m) {
    ops.push({type: 'remove', value: a[i++]});
  }
  while (j < n) {
    ops.push({type: 'add', value: b[j++]});
  }
  return ops;
}

export function computeInlineWordDiff(lineA: string, lineB: string): {
  partsA: DiffPart[];
  partsB: DiffPart[];
} {
  const tokensA = lineA.split(/(\s+)/);
  const tokensB = lineB.split(/(\s+)/);
  const ops = lcsDiff(tokensA, tokensB);

  const partsA: DiffPart[] = [];
  const partsB: DiffPart[] = [];

  for (const op of ops) {
    if (op.type === 'equal') {
      partsA.push({type: 'equal', value: op.value});
      partsB.push({type: 'equal', value: op.value});
    } else if (op.type === 'remove') {
      partsA.push({type: 'remove', value: op.value});
    } else {
      partsB.push({type: 'add', value: op.value});
    }
  }

  return {partsA, partsB};
}

export function computeLineDiff(textA: string, textB: string): {
  lines: DiffLine[];
  added: number;
  removed: number;
  unchanged: number;
} {
  const linesA = textA.replace(/\r\n/g, '\n').split('\n');
  const linesB = textB.replace(/\r\n/g, '\n').split('\n');
  const rawOps = lcsDiff(linesA, linesB);

  const result: DiffLine[] = [];
  let lineA = 1;
  let lineB = 1;
  let added = 0;
  let removed = 0;
  let unchanged = 0;

  for (const op of rawOps) {
    if (op.type === 'equal') {
      result.push({type: 'equal', lineA: lineA++, lineB: lineB++, text: op.value});
      unchanged++;
    } else if (op.type === 'remove') {
      result.push({type: 'remove', lineA: lineA++, lineB: null, text: op.value});
      removed++;
    } else {
      result.push({type: 'add', lineA: null, lineB: lineB++, text: op.value});
      added++;
    }
  }

  // Enrich contiguous remove+add hunks with 1-to-1 inline word-level diff highlights
  let idx = 0;
  while (idx < result.length) {
    if (result[idx].type !== 'remove') {
      idx++;
      continue;
    }
    const remStart = idx;
    while (idx < result.length && result[idx].type === 'remove') idx++;
    const remCount = idx - remStart;

    const addStart = idx;
    while (idx < result.length && result[idx].type === 'add') idx++;
    const addCount = idx - addStart;

    const pairs = Math.min(remCount, addCount);
    for (let k = 0; k < pairs; k++) {
      const {partsA, partsB} = computeInlineWordDiff(
        result[remStart + k].text,
        result[addStart + k].text,
      );
      result[remStart + k].inlineParts = partsA;
      result[addStart + k].inlineParts = partsB;
    }
  }

  return {lines: result, added, removed, unchanged};
}
