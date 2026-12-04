export interface PasswordOptions {
  length: number;
  uppercase: boolean;
  lowercase: boolean;
  digits: boolean;
  symbols: boolean;
  excludeAmbiguous: boolean;
}

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';
const SYMBOLS = '!@#$%^&*()-_=+[]{};:,.?/';
const AMBIGUOUS = new Set(['0', 'O', 'o', '1', 'l', 'I', '|']);

function filterAmbiguous(chars: string, exclude: boolean): string {
  if (!exclude) return chars;
  return Array.from(chars)
    .filter((ch) => !AMBIGUOUS.has(ch))
    .join('');
}

function secureRandomIndex(max: number): number {
  if (max <= 1) return 0;
  const maxUint32 = 0xffffffff;
  const limit = maxUint32 - ((maxUint32 + 1) % max);
  const buf = new Uint32Array(1);
  let val = 0;
  do {
    globalThis.crypto.getRandomValues(buf);
    val = buf[0];
  } while (val >= limit);
  return val % max;
}

export function getPasswordCharset(options: PasswordOptions): {
  pool: string;
  groups: string[];
} {
  const groups: string[] = [];
  if (options.uppercase) groups.push(filterAmbiguous(UPPER, options.excludeAmbiguous));
  if (options.lowercase) groups.push(filterAmbiguous(LOWER, options.excludeAmbiguous));
  if (options.digits) groups.push(filterAmbiguous(DIGITS, options.excludeAmbiguous));
  if (options.symbols) groups.push(filterAmbiguous(SYMBOLS, options.excludeAmbiguous));

  const validGroups = groups.filter((g) => g.length > 0);
  const pool = validGroups.join('');
  return {pool, groups: validGroups};
}

export function calculatePasswordEntropy(length: number, poolSize: number): {
  bits: number;
  label: 'Слабый' | 'Средний' | 'Надёжный' | 'Максимальный';
  level: 1 | 2 | 3 | 4;
} {
  if (length <= 0 || poolSize <= 1) {
    return {bits: 0, label: 'Слабый', level: 1};
  }
  const bits = Math.round(length * Math.log2(poolSize) * 10) / 10;
  if (bits < 50) return {bits, label: 'Слабый', level: 1};
  if (bits < 75) return {bits, label: 'Средний', level: 2};
  if (bits < 105) return {bits, label: 'Надёжный', level: 3};
  return {bits, label: 'Максимальный', level: 4};
}

export function generateSecurePassword(options: PasswordOptions): {
  password: string;
  entropyBits: number;
  strengthLabel: 'Слабый' | 'Средний' | 'Надёжный' | 'Максимальный';
  strengthLevel: 1 | 2 | 3 | 4;
  poolSize: number;
} {
  const {pool, groups} = getPasswordCharset(options);
  if (!pool) {
    return {
      password: '',
      entropyBits: 0,
      strengthLabel: 'Слабый',
      strengthLevel: 1,
      poolSize: 0,
    };
  }

  const length = Math.max(4, Math.min(128, Math.floor(options.length)));
  const chars: string[] = [];

  // Guarantee at least one character from each selected group when length allows
  for (const group of groups) {
    if (chars.length < length) {
      chars.push(group[secureRandomIndex(group.length)]);
    }
  }
  while (chars.length < length) {
    chars.push(pool[secureRandomIndex(pool.length)]);
  }

  // Cryptographic Fisher-Yates shuffle
  for (let i = chars.length - 1; i > 0; i--) {
    const j = secureRandomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  const entropy = calculatePasswordEntropy(length, pool.length);
  return {
    password: chars.join(''),
    entropyBits: entropy.bits,
    strengthLabel: entropy.label,
    strengthLevel: entropy.level,
    poolSize: pool.length,
  };
}

export function generateUuidV4(): string {
  if (typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const NANOID_ALPHABET = 'useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict';

export function generateNanoId(size = 21): string {
  const len = Math.max(6, Math.min(64, Math.floor(size)));
  const bytes = new Uint8Array(len);
  globalThis.crypto.getRandomValues(bytes);
  let id = '';
  for (let i = 0; i < len; i++) {
    id += NANOID_ALPHABET[bytes[i] & 63];
  }
  return id;
}

export function generateIdBatch(type: 'uuid' | 'nanoid', count: number, nanoSize = 21): string[] {
  const safeCount = Math.max(1, Math.min(50, Math.floor(count)));
  return Array.from({length: safeCount}, () =>
    type === 'uuid' ? generateUuidV4() : generateNanoId(nanoSize),
  );
}

export async function computeHashHex(
  data: ArrayBuffer | Uint8Array | string,
  algorithm: 'SHA-256' | 'SHA-512',
): Promise<string> {
  const raw =
    typeof data === 'string'
      ? new TextEncoder().encode(data)
      : data instanceof Uint8Array
        ? data
        : new Uint8Array(data);
  const buffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
  const digest = await globalThis.crypto.subtle.digest(algorithm, buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function compareHashes(computed: string, expected: string): 'empty' | 'match' | 'mismatch' {
  const normExpected = expected.trim().toLowerCase().replace(/\s+/g, '');
  if (!normExpected) return 'empty';
  return computed.trim().toLowerCase() === normExpected ? 'match' : 'mismatch';
}
