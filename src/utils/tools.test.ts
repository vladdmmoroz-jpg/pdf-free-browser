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

test('pdfSequence extended formats, presets, 2-up/4-up grid slots, and cover crop math', async () => {
  const {
    PDF_CREATE_PRESETS,
    PDF_PAGE_FORMAT_SPECS,
    computeGridPageSlots,
    computeSlotImagePlacement,
    computeTotalPdfPages,
    resolveFixedPageSize,
  } = await import('./pdfSequence');

  assert.equal(PDF_CREATE_PRESETS.length, 4);
  assert.equal(PDF_PAGE_FORMAT_SPECS.length, 7);

  // 16:9 slide and 1:1 square ignore portrait/landscape flip
  const slide = resolveFixedPageSize('slide16x9', 'portrait');
  assert.equal(slide.pageWidth, 960);
  assert.equal(slide.pageHeight, 540);
  const sq = resolveFixedPageSize('square', 'landscape');
  assert.equal(sq.pageWidth, sq.pageHeight);

  // Page count respects 1/2/4-up layout and collapses to 1-up for 'fit'
  assert.equal(computeTotalPdfPages(5, 'a4', 1), 5);
  assert.equal(computeTotalPdfPages(5, 'a4', 2), 3);
  assert.equal(computeTotalPdfPages(5, 'a4', 4), 2);
  assert.equal(computeTotalPdfPages(5, 'fit', 4), 5);

  // 2-up portrait stacks top slot above bottom slot (PDF Y-up)
  const slots2 = computeGridPageSlots(600, 800, 20, 2, 10, 0);
  assert.equal(slots2.length, 2);
  assert.ok(slots2[0].y > slots2[1].y);

  // 4-up builds 2x2 grid in top-left, top-right, bottom-left, bottom-right order
  const slots4 = computeGridPageSlots(600, 800, 20, 4, 10, 0);
  assert.equal(slots4.length, 4);
  assert.ok(slots4[0].y > slots4[2].y);
  assert.ok(slots4[1].x > slots4[0].x);

  // Cover crop trims wide image centered horizontally to fill square slot
  const cover = computeSlotImagePlacement(2000, 1000, {x: 0, y: 0, width: 500, height: 500}, 'cover');
  assert.equal(cover.drawWidth, 500);
  assert.equal(cover.drawHeight, 500);
  assert.ok(Math.abs(cover.crop.sw - 0.5) < 0.001);
  assert.ok(Math.abs(cover.crop.sx - 0.25) < 0.001);
  assert.equal(cover.crop.sh, 1);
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

test('pdfCompressConfig defines 3 mobile-safe modes, filenames, and larger-file fallback', async () => {
  const {
    PDF_COMPRESSION_MODES,
    DEFAULT_PDF_COMPRESSION_MODE,
    getPdfCompressionMode,
    buildCompressedPdfFilename,
    deduplicateFilenames,
    evaluatePdfCompressionOutcome,
  } = await import('./pdfCompressConfig');

  assert.equal(PDF_COMPRESSION_MODES.length, 3);
  assert.equal(DEFAULT_PDF_COMPRESSION_MODE, 'recommended');

  const max = getPdfCompressionMode('max');
  const rec = getPdfCompressionMode('recommended');
  const light = getPdfCompressionMode('light');

  assert.equal(max.renderScale, 1.0);
  assert.equal(max.jpegQuality, 0.45);
  assert.equal(rec.renderScale, 1.35);
  assert.equal(rec.jpegQuality, 0.68);
  assert.equal(light.renderScale, 1.8);
  assert.equal(light.jpegQuality, 0.85);

  assert.equal(buildCompressedPdfFilename('report.PDF'), 'report-compressed.pdf');
  assert.equal(buildCompressedPdfFilename('scan'), 'scan-compressed.pdf');
  assert.deepEqual(
    deduplicateFilenames(['doc.pdf', 'doc.pdf', 'DOC.pdf', 'other.pdf']),
    ['doc.pdf', 'doc (2).pdf', 'DOC (3).pdf', 'other.pdf'],
  );

  const smaller = evaluatePdfCompressionOutcome(1000, 380);
  assert.equal(smaller.isSmaller, true);
  assert.equal(smaller.isLargerOrEqual, false);
  assert.equal(smaller.savingsPct, 62);
  assert.equal(smaller.savedBytes, 620);
  assert.equal(smaller.recommendedSource, 'compressed');

  const equal = evaluatePdfCompressionOutcome(500, 500);
  assert.equal(equal.isSmaller, false);
  assert.equal(equal.isLargerOrEqual, true);
  assert.equal(equal.recommendedSource, 'original');

  const larger = evaluatePdfCompressionOutcome(400, 620);
  assert.equal(larger.isSmaller, false);
  assert.equal(larger.isLargerOrEqual, true);
  assert.equal(larger.savedBytes, 0);
  assert.equal(larger.recommendedSource, 'original');
});

