import test from 'node:test';
import assert from 'node:assert/strict';

import {formatBytes, calcSavingsPercent, formatSavingsSummary, replaceFileExtension} from './format';
import {parsePageRange, formatPageRange} from './pdfRanges';
import {sortSequenceItems, computeImagePdfPlacement} from './pdfSequence';
import {
  clampCompressionPercent,
  compressionToQuality,
  getPhotoCompressionParams,
} from './compression';
import {
  applyAllFixes,
  applySingleFix,
  checkBasicSpellingRules,
  checkPunctuationAndCase,
  countSentences,
  findMandatoryYoIssues,
  preserveCase,
} from './spellingRules';
import {
  getTextStats,
  cleanWhitespace,
  applyRussianTypography,
  transformCase,
  transliterateGost,
  searchAndReplace,
  computeLineDiff,
} from './textTools';
import {
  validateJson,
  formatJson,
  minifyJson,
  jsonToCsv,
  csvToJson,
  encodeBase64Utf8,
  decodeBase64Utf8,
  decodeUrlSafe,
  decodeJwtToken,
} from './dataTools';
import {
  generateSecurePassword,
  calculatePasswordEntropy,
  generateIdBatch,
  computeHashHex,
  compareHashes,
} from './cryptoTools';

test('format utilities compute byte sizes and savings', () => {
  assert.equal(formatBytes(0), '0 Б');
  assert.equal(formatBytes(512), '512 Б');
  assert.equal(formatBytes(1024 * 1024 * 1.8), '1.8 МБ');
  assert.equal(calcSavingsPercent(1000, 360), 64);
  assert.match(formatSavingsSummary(1000, 360), /сэкономили 64%/);
  assert.equal(replaceFileExtension('photo.raw.png', 'webp'), 'photo.raw.webp');
});

test('PDF range parser handles ranges, single pages, reversal, and errors', () => {
  assert.deepEqual(parsePageRange('1-3, 7', 10), {pages: [1, 2, 3, 7], error: null});
  assert.deepEqual(parsePageRange('5-3, 3, 1', 10), {pages: [1, 3, 4, 5], error: null});
  assert.ok(parsePageRange('1-15', 10).error);
  assert.ok(parsePageRange('abc', 10).error);
  assert.equal(formatPageRange([1, 2, 3, 7, 8, 10]), '1-3, 7-8, 10');
});

test('text tools: stats, whitespace, typography, case, GOST, regex, diff', () => {
  const stats = getTextStats('Привет мир.\n\nВторой абзац текста.');
  assert.equal(stats.words, 5);
  assert.equal(stats.paragraphs, 2);

  assert.equal(cleanWhitespace('  Привет   мир  \n\n\n  строка  '), 'Привет мир\nстрока');
  assert.equal(applyRussianTypography('Он сказал: "Привет" - и ушёл...'), 'Он сказал: «Привет» — и ушёл…');
  assert.equal(transformCase('привет мир. как дела?', 'sentence'), 'Привет мир. Как дела?');
  assert.equal(transliterateGost('Привет, щука и цирк!'), 'Privet, shhuka i cirk!');

  const replaced = searchAndReplace('cat 12, dog 34', '(\\w+)\\s(\\d+)', '$1=[$2]', {
    useRegex: true,
    caseSensitive: false,
  });
  assert.equal(replaced.count, 2);
  assert.equal(replaced.result, 'cat=[12], dog=[34]');

  const lookbehind = searchAndReplace('id:10 id:20', '(?<=id:)\\d+', 'XX', {
    useRegex: true,
    caseSensitive: false,
  });
  assert.equal(lookbehind.count, 2);
  assert.equal(lookbehind.result, 'id:XX id:XX');

  const literalDollar = searchAndReplace('price: 100', '100', '$100', {
    useRegex: false,
    caseSensitive: false,
  });
  assert.equal(literalDollar.result, 'price: $100');

  const diff = computeLineDiff('строка 1\nстарая строка\nстрока 3', 'строка 1\nновая строка\nстрока 3');
  assert.equal(diff.removed, 1);
  assert.equal(diff.added, 1);
  assert.equal(diff.unchanged, 2);
});

test('data tools: JSON validation with line errors, CSV roundtrip, Base64 UTF-8, URL, JWT', () => {
  const bad = validateJson('{\n  "a": 1,\n  "b": \n}');
  assert.equal(bad.valid, false);
  assert.ok(bad.errorLine && bad.errorLine >= 3);

  const formatted = formatJson('{"a":1,"b":[2,3]}');
  assert.equal(formatted.error, null);
  assert.ok(formatted.output.includes('\n'));
  assert.equal(minifyJson(formatted.output).output, '{"a":1,"b":[2,3]}');

  const csvOut = jsonToCsv('[{"name":"Иван, А.","age":30},{"name":"Анна","age":25}]');
  assert.equal(csvOut.error, null);
  assert.deepEqual(csvOut.headers, ['name', 'age']);
  assert.ok(csvOut.csv.includes('"Иван, А."'));

  const backToJson = csvToJson(csvOut.csv);
  assert.equal(backToJson.error, null);
  assert.deepEqual(JSON.parse(backToJson.json), [
    {name: 'Иван, А.', age: 30},
    {name: 'Анна', age: 25},
  ]);

  const b64 = encodeBase64Utf8('Верстак — локально!');
  assert.deepEqual(decodeBase64Utf8(b64), {output: 'Верстак — локально!', error: null});

  const url = decodeUrlSafe('https://example.com/?q=%D1%82%D0%B5%D1%81%D1%82&page=2');
  assert.equal(url.error, null);
  assert.equal(url.params.length, 2);
  assert.equal(url.params[0].value, 'тест');

  const header = encodeBase64Utf8(JSON.stringify({alg: 'HS256', typ: 'JWT'})).replace(/=/g, '');
  const payload = encodeBase64Utf8(JSON.stringify({sub: '42', name: 'Алексей', exp: 1893456000})).replace(/=/g, '');
  const jwt = decodeJwtToken(`${header}.${payload}.sig123`, 1700000000000);
  assert.equal(jwt.error, null);
  assert.equal(jwt.decoded?.payload.name, 'Алексей');
  assert.equal(jwt.decoded?.isExpired, false);
});

test('crypto tools: CSPRNG passwords, ambiguous exclusion, entropy, UUID/NanoID, SHA-256/512', async () => {
  const pw = generateSecurePassword({
    length: 24,
    uppercase: true,
    lowercase: true,
    digits: true,
    symbols: false,
    excludeAmbiguous: true,
  });
  assert.equal(pw.password.length, 24);
  assert.ok(!/[0Oo1lI|]/.test(pw.password));
  assert.ok(pw.entropyBits > 100);
  assert.equal(calculatePasswordEntropy(16, 62).level, 3);

  const uuids = generateIdBatch('uuid', 10);
  assert.equal(uuids.length, 10);
  for (const u of uuids) {
    assert.match(u, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  }

  const nanos = generateIdBatch('nanoid', 5, 16);
  assert.equal(nanos.length, 5);
  assert.equal(nanos[0].length, 16);

  const sha256 = await computeHashHex('hello', 'SHA-256');
  assert.equal(sha256, '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
  assert.equal(compareHashes(sha256, sha256.toUpperCase()), 'match');
  assert.equal(compareHashes(sha256, 'deadbeef'), 'mismatch');

  const sha512 = await computeHashHex('hello', 'SHA-512');
  assert.equal(sha512.length, 128);
});

test('pdfSequence natural sorting, reversing, and A4 placement math', () => {
  const files = [
    {name: 'scan_10.jpg', size: 300, lastModified: 200},
    {name: 'scan_2.jpg', size: 100, lastModified: 300},
    {name: 'scan_1.jpg', size: 200, lastModified: 100},
  ];

  assert.deepEqual(
    sortSequenceItems(files, 'name-asc').map((f) => f.name),
    ['scan_1.jpg', 'scan_2.jpg', 'scan_10.jpg'],
  );
  assert.deepEqual(
    sortSequenceItems(files, 'name-desc').map((f) => f.name),
    ['scan_10.jpg', 'scan_2.jpg', 'scan_1.jpg'],
  );
  assert.deepEqual(
    sortSequenceItems(files, 'size-asc').map((f) => f.name),
    ['scan_2.jpg', 'scan_1.jpg', 'scan_10.jpg'],
  );
  assert.deepEqual(
    sortSequenceItems(files, 'reverse').map((f) => f.name),
    ['scan_1.jpg', 'scan_2.jpg', 'scan_10.jpg'],
  );

  // Landscape photo in auto A4 -> landscape page
  const landscape = computeImagePdfPlacement(1600, 900, 'a4', 'auto', 28);
  assert.ok(landscape.pageWidth > landscape.pageHeight);
  assert.ok(landscape.drawX >= 28 && landscape.drawY >= 28);
  assert.ok(Math.abs(landscape.drawWidth / landscape.drawHeight - 1600 / 900) < 0.01);

  // Fit mode preserves image aspect ratio with margins
  const fit = computeImagePdfPlacement(800, 600, 'fit', 'auto', 10);
  assert.equal(fit.pageWidth, 620);
  assert.equal(fit.pageHeight, 470);
});

test('compression scale maps 0% to original quality and 100% to maximum compression', () => {
  assert.equal(clampCompressionPercent(-15), 0);
  assert.equal(clampCompressionPercent(140), 100);
  assert.equal(clampCompressionPercent(42.6), 43);

  // 0% compression => max quality (1.0), 100% compression => min quality (0.12)
  assert.equal(compressionToQuality(0), 1);
  assert.equal(compressionToQuality(100), 0.12);
  assert.ok(compressionToQuality(20) > compressionToQuality(50));
  assert.ok(compressionToQuality(50) > compressionToQuality(80));
  assert.ok(compressionToQuality(80) > compressionToQuality(100));

  // Photo-to-PDF params preserve original at 0% and tighten quality + resolution up to 100%
  const zero = getPhotoCompressionParams(0);
  const low = getPhotoCompressionParams(20);
  const mid = getPhotoCompressionParams(60);
  const max = getPhotoCompressionParams(100);

  assert.equal(zero.preserveOriginal, true);
  assert.equal(low.preserveOriginal, false);
  assert.ok(low.quality > mid.quality);
  assert.ok(mid.quality > max.quality);
  assert.ok(low.maxDim > mid.maxDim);
  assert.ok(mid.maxDim > max.maxDim);
  assert.equal(max.maxDim, 900);
});

test('spellingRules: typos, homoglyphs, punctuation, case, mandatory yo, and batch fixes', () => {
  assert.equal(preserveCase('Сдесь', 'здесь'), 'Здесь');
  assert.equal(preserveCase('СДЕСЬ', 'здесь'), 'ЗДЕСЬ');
  assert.equal(countSentences('Привет! Как дела? Всё хорошо.'), 3);

  // Common typos, multi-word phrases, homoglyphs, and repeated words
  const spellInput = 'Сдесь агенство зделало текcт по тому что в в файле ошыбка.';
  const spellIssues = checkBasicSpellingRules(spellInput, 'ru');
  assert.ok(spellIssues.length >= 6);
  const spellFixed = applyAllFixes(spellInput, spellIssues);
  assert.equal(spellFixed, 'Здесь агентство сделало текст потому что в файле ошибка.');

  // Punctuation & capitalization (Textovod color categories)
  const punctInput = 'привет , мир. конечно это тест но он нужен чтобы проверить.';
  const punctIssues = checkPunctuationAndCase(punctInput, 'ru');
  assert.ok(punctIssues.some((i) => i.kind === 'case'));
  assert.ok(punctIssues.some((i) => i.kind === 'error'));
  assert.ok(punctIssues.some((i) => i.kind === 'added'));
  const punctFixed = applyAllFixes(punctInput, punctIssues);
  assert.equal(punctFixed, 'Привет, мир. Конечно, это тест, но он нужен, чтобы проверить.');

  // Single issue replacement
  const single = applySingleFix('сдесь дом', checkBasicSpellingRules('сдесь дом', 'ru')[0], 'здесь');
  assert.equal(single, 'здесь дом');

  // Mandatory 'ё' fixes unambiguous words and preserves meaning-dependent 'все'
  const yoInput = 'Он еще не пришел и все ждут отчет.';
  const yoIssues = findMandatoryYoIssues(yoInput);
  const yoFixed = applyAllFixes(yoInput, yoIssues);
  assert.equal(yoFixed, 'Он ещё не пришёл и все ждут отчёт.');
});
