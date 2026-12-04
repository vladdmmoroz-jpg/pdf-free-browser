export interface JsonParseOutcome {
  valid: boolean;
  value?: unknown;
  errorLine?: number;
  errorColumn?: number;
  errorMessage?: string;
}

export function validateJson(source: string): JsonParseOutcome {
  const trimmed = source.trim();
  if (!trimmed) {
    return {valid: false, errorMessage: 'Пустой ввод'};
  }

  try {
    const value = JSON.parse(source);
    return {valid: true, value};
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Синтаксическая ошибка JSON';

    // Try extracting "line X column Y" (Firefox/Safari/some engines)
    const lineColMatch = /line\s+(\d+)\s+column\s+(\d+)/i.exec(rawMsg);
    if (lineColMatch) {
      const errorLine = Number.parseInt(lineColMatch[1], 10);
      const errorColumn = Number.parseInt(lineColMatch[2], 10);
      return {
        valid: false,
        errorLine,
        errorColumn,
        errorMessage: `Ошибка в строке ${errorLine}, позиция ${errorColumn}: ${rawMsg}`,
      };
    }

    // Try extracting "position N" (V8 / Chromium)
    const posMatch = /position\s+(\d+)/i.exec(rawMsg);
    if (posMatch) {
      const pos = Number.parseInt(posMatch[1], 10);
      const slice = source.slice(0, pos);
      const lines = slice.split('\n');
      const errorLine = lines.length;
      const errorColumn = lines[lines.length - 1].length + 1;
      return {
        valid: false,
        errorLine,
        errorColumn,
        errorMessage: `Ошибка в строке ${errorLine}, позиция ${errorColumn}: ${rawMsg}`,
      };
    }

    // Fallback: locate the first broken line heuristically by incremental check
    const lines = source.split('\n');
    return {
      valid: false,
      errorLine: lines.length,
      errorColumn: 1,
      errorMessage: `Синтаксическая ошибка JSON: ${rawMsg}`,
    };
  }
}

export function formatJson(source: string, indent = 2): {output: string; error: string | null} {
  const res = validateJson(source);
  if (!res.valid) {
    return {output: source, error: res.errorMessage ?? 'Ошибка JSON'};
  }
  return {output: JSON.stringify(res.value, null, indent), error: null};
}

export function minifyJson(source: string): {output: string; error: string | null} {
  const res = validateJson(source);
  if (!res.valid) {
    return {output: source, error: res.errorMessage ?? 'Ошибка JSON'};
  }
  return {output: JSON.stringify(res.value), error: null};
}

function escapeCsvCell(value: unknown, delimiter = ','): string {
  if (value === null || value === undefined) return '';
  const str = typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (str.includes('"') || str.includes('\n') || str.includes('\r') || str.includes(delimiter)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function jsonToCsv(source: string, delimiter = ','): {
  csv: string;
  headers: string[];
  rows: string[][];
  error: string | null;
} {
  const parsed = validateJson(source);
  if (!parsed.valid) {
    return {csv: '', headers: [], rows: [], error: parsed.errorMessage ?? 'Некорректный JSON'};
  }

  let items: Record<string, unknown>[];
  if (Array.isArray(parsed.value)) {
    if (parsed.value.length === 0) {
      return {csv: '', headers: [], rows: [], error: 'Массив JSON пуст'};
    }
    if (!parsed.value.every((item) => item !== null && typeof item === 'object' && !Array.isArray(item))) {
      return {
        csv: '',
        headers: [],
        rows: [],
        error: 'Для перевода в CSV нужен массив объектов JSON (например, [{"id": 1}])',
      };
    }
    items = parsed.value as Record<string, unknown>[];
  } else if (parsed.value !== null && typeof parsed.value === 'object') {
    items = [parsed.value as Record<string, unknown>];
  } else {
    return {
      csv: '',
      headers: [],
      rows: [],
      error: 'Для перевода в CSV нужен объект или массив объектов JSON',
    };
  }

  const headerSet = new Set<string>();
  for (const item of items) {
    for (const key of Object.keys(item)) {
      headerSet.add(key);
    }
  }
  const headers = Array.from(headerSet);
  const rows = items.map((item) =>
    headers.map((h) => {
      const val = item[h];
      if (val === null || val === undefined) return '';
      return typeof val === 'object' ? JSON.stringify(val) : String(val);
    }),
  );

  const csvLines = [
    headers.map((h) => escapeCsvCell(h, delimiter)).join(delimiter),
    ...items.map((item) => headers.map((h) => escapeCsvCell(item[h], delimiter)).join(delimiter)),
  ];

  return {csv: csvLines.join('\n'), headers, rows, error: null};
}

export function parseCsvRows(csvText: string, delimiter = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const normalized = csvText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell);
  if (row.some((c) => c.length > 0)) {
    rows.push(row);
  }

  return rows;
}

function autoCastCsvValue(raw: string): unknown {
  const trimmed = raw.trim();
  if (trimmed === '') return '';
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (trimmed === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isFinite(num)) return num;
  }
  return raw;
}

export function csvToJson(csvText: string, delimiter = ','): {
  json: string;
  headers: string[];
  rows: string[][];
  error: string | null;
} {
  const trimmed = csvText.trim();
  if (!trimmed) {
    return {json: '', headers: [], rows: [], error: 'Введите данные CSV'};
  }

  const parsed = parseCsvRows(trimmed, delimiter);
  if (parsed.length < 2) {
    return {
      json: '',
      headers: parsed[0] ?? [],
      rows: [],
      error: 'Нужна строка заголовков и хотя бы одна строка данных',
    };
  }

  const headers = parsed[0].map((h, i) => h.trim() || `col_${i + 1}`);
  const dataRows = parsed.slice(1);
  const objects = dataRows.map((cells) => {
    const obj: Record<string, unknown> = {};
    headers.forEach((header, index) => {
      obj[header] = autoCastCsvValue(cells[index] ?? '');
    });
    return obj;
  });

  return {
    json: JSON.stringify(objects, null, 2),
    headers,
    rows: dataRows.map((cells) => headers.map((_, i) => cells[i] ?? '')),
    error: null,
  };
}

export function encodeBase64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function decodeBase64Utf8(input: string): {output: string; error: string | null} {
  try {
    const normalized = input.trim().replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4;
    const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return {output: new TextDecoder().decode(bytes), error: null};
  } catch {
    return {output: '', error: 'Некорректная строка Base64'};
  }
}

export function decodeUrlSafe(input: string): {
  decoded: string;
  params: Array<{key: string; value: string}>;
  error: string | null;
} {
  try {
    const decoded = decodeURIComponent(input);
    const params: Array<{key: string; value: string}> = [];
    const queryIndex = input.indexOf('?');
    const queryPart = queryIndex >= 0 ? input.slice(queryIndex + 1).split('#')[0] : input.includes('=') && !input.includes('://') ? input : '';
    if (queryPart) {
      const sp = new URLSearchParams(queryPart);
      sp.forEach((value, key) => {
        params.push({key, value});
      });
    }
    return {decoded, params, error: null};
  } catch {
    return {decoded: '', params: [], error: 'Некорректная URL-последовательность (%XX)'};
  }
}

export interface DecodedJwt {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signature: string;
  issuedAt: string | null;
  expiresAt: string | null;
  isExpired: boolean | null;
}

export function decodeJwtToken(token: string, nowMs = Date.now()): {
  decoded: DecodedJwt | null;
  error: string | null;
} {
  const cleaned = token.trim().replace(/^Bearer\s+/i, '');
  if (!cleaned) {
    return {decoded: null, error: null};
  }

  const parts = cleaned.split('.');
  if (parts.length !== 3) {
    return {
      decoded: null,
      error: 'JWT должен состоять из трёх частей, разделённых точками (header.payload.signature)',
    };
  }

  const headerDec = decodeBase64Utf8(parts[0]);
  const payloadDec = decodeBase64Utf8(parts[1]);
  if (headerDec.error || payloadDec.error) {
    return {decoded: null, error: 'Не удалось декодировать Base64URL части токена'};
  }

  try {
    const header = JSON.parse(headerDec.output) as Record<string, unknown>;
    const payload = JSON.parse(payloadDec.output) as Record<string, unknown>;

    const formatUnix = (val: unknown): string | null => {
      if (typeof val !== 'number' || !Number.isFinite(val)) return null;
      return new Date(val * 1000).toLocaleString('ru-RU');
    };

    const exp = typeof payload.exp === 'number' ? payload.exp : null;
    const isExpired = exp !== null ? exp * 1000 < nowMs : null;

    return {
      decoded: {
        header,
        payload,
        signature: parts[2],
        issuedAt: formatUnix(payload.iat),
        expiresAt: formatUnix(payload.exp),
        isExpired,
      },
      error: null,
    };
  } catch {
    return {decoded: null, error: 'Header или Payload не содержат валидный JSON'};
  }
}
