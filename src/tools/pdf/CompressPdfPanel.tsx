import {useCallback, useEffect, useRef, useState} from 'react';
import {PDFDocument} from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileDown,
  FileInput,
  Minimize2,
} from 'lucide-react';
import {
  calcSavingsPercent,
  formatBytes,
  formatSavingsSummary,
} from '../../utils/format';
import {compressionToQuality} from '../../utils/compression';

interface CompressPdfPanelProps {
  onNotify: (msg: string) => void;
}

type PresetId = 'max' | 'strong' | 'balanced' | 'high';

const PRESETS: Record<PresetId, {label: string; dpi: number; compression: number; hint: string}> = {
  max: {label: 'Макс. (72 DPI)', dpi: 72, compression: 85, hint: 'Минимальный вес для мессенджеров'},
  strong: {label: 'Сильное (100 DPI)', dpi: 100, compression: 65, hint: 'Для почты и быстрой отправки'},
  balanced: {label: 'Баланс (150 DPI)', dpi: 150, compression: 40, hint: 'Для чтения с экрана'},
  high: {label: 'Качество (220 DPI)', dpi: 220, compression: 20, hint: 'Для печати и архивов'},
};

const AUTO_EXACT_PAGE_LIMIT = 15;

interface LoadedPdf {
  name: string;
  size: number;
  pageCount: number;
  bytes: Uint8Array;
}

interface CompressedOutcome {
  bytes: Uint8Array | null;
  size: number;
  isEstimate: boolean;
  method: 'raster' | 'lossless';
  previewUrl: string | null;
}

async function createHeavySamplePdf(): Promise<File> {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= 3; i++) {
    const w = 1100;
    const h = 1550;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#F5F4F0';
    ctx.fillRect(0, 0, w, h);

    const grad = ctx.createLinearGradient(0, 0, w, 420);
    grad.addColorStop(0, '#18181B');
    grad.addColorStop(1, i === 2 ? '#EA580C' : '#27272A');
    ctx.fillStyle = grad;
    ctx.fillRect(70, 70, w - 140, 260);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 44px sans-serif';
    ctx.fillText(`SCAN REPORT — PAGE 0${i}`, 110, 215);

    const imgData = ctx.getImageData(70, 380, w - 140, 520);
    let seed = i * 9973;
    for (let k = 0; k < imgData.data.length; k += 4) {
      seed = (seed * 16807) % 2147483647;
      const x = ((k / 4) % (w - 140)) / (w - 140);
      const y = Math.floor(k / 4 / (w - 140)) / 520;
      const base = 180 + Math.sin(x * 18) * Math.cos(y * 14) * 35;
      const grain = (seed % 40) - 20;
      const v = Math.max(20, Math.min(245, base + grain));
      imgData.data[k] = v;
      imgData.data[k + 1] = v * 0.96;
      imgData.data[k + 2] = v * 0.9;
      imgData.data[k + 3] = 255;
    }
    ctx.putImageData(imgData, 70, 380);

    ctx.fillStyle = '#18181B';
    ctx.font = '500 28px sans-serif';
    ctx.fillText('Технический отчёт с высоким разрешением (несжатый скан)', 70, 990);
    for (let line = 0; line < 7; line++) {
      ctx.fillStyle = '#D4D4D8';
      ctx.fillRect(70, 1040 + line * 54, w - 140 - (line % 3) * 110, 24);
    }

    const pngBlob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b!), 'image/png'),
    );
    const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
    const embedded = await doc.embedPng(pngBytes);
    const page = doc.addPage([595.28, 841.89]);
    page.drawImage(embedded, {x: 0, y: 0, width: 595.28, height: 841.89});
  }

  const out = await doc.save({useObjectStreams: false});
  return new File([out.slice().buffer], 'heavy-scan-report.pdf', {type: 'application/pdf'});
}

async function compressPdfPages(
  sourcePdf: LoadedPdf,
  options: {dpi: number; compression: number; grayscale: boolean; maxPages?: number},
  isCancelled: () => boolean,
  onProgress?: (current: number, total: number) => void,
): Promise<CompressedOutcome | null> {
  const jpegQuality = compressionToQuality(options.compression, 0.12, 0.96);
  const loadingTask = pdfjsLib.getDocument({data: sourcePdf.bytes.slice()});
  try {
    const pdf = await loadingTask.promise;
    if (isCancelled()) return null;

    const pagesToProcess = options.maxPages
      ? Math.min(pdf.numPages, options.maxPages)
      : pdf.numPages;
    const isEstimate = pagesToProcess < pdf.numPages;

    const outDoc = await PDFDocument.create();
    const renderScale = options.dpi / 72;
    let firstPreviewUrl: string | null = null;

    for (let pageNum = 1; pageNum <= pagesToProcess; pageNum++) {
      if (isCancelled()) return null;
      onProgress?.(pageNum, pagesToProcess);

      const page = await pdf.getPage(pageNum);
      const origViewport = page.getViewport({scale: 1});
      const scaledViewport = page.getViewport({scale: renderScale});

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(scaledViewport.width));
      canvas.height = Math.max(1, Math.floor(scaledViewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D недоступен');

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({canvas, canvasContext: ctx, viewport: scaledViewport}).promise;

      if (isCancelled()) {
        page.cleanup();
        return null;
      }

      if (options.grayscale) {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
          d[i] = lum;
          d[i + 1] = lum;
          d[i + 2] = lum;
        }
        ctx.putImageData(imgData, 0, 0);
      }

      if (pageNum === 1) {
        firstPreviewUrl = canvas.toDataURL('image/jpeg', jpegQuality);
      }

      const jpegBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Ошибка сжатия страницы'))),
          'image/jpeg',
          jpegQuality,
        );
      });
      const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
      const embedded = await outDoc.embedJpg(jpegBytes);
      const newPage = outDoc.addPage([origViewport.width, origViewport.height]);
      newPage.drawImage(embedded, {
        x: 0,
        y: 0,
        width: origViewport.width,
        height: origViewport.height,
      });
      page.cleanup();
    }

    if (isCancelled()) return null;

    const rasterBytes = await outDoc.save({useObjectStreams: true});
    if (isEstimate) {
      const estimatedSize = Math.round((rasterBytes.length / pagesToProcess) * pdf.numPages);
      return {
        bytes: null,
        size: estimatedSize,
        isEstimate: true,
        method: 'raster',
        previewUrl: firstPreviewUrl,
      };
    }

    // If not grayscale and rasterizing grew a vector PDF, check lossless stream compaction
    let finalBytes = rasterBytes;
    let method: 'raster' | 'lossless' = 'raster';

    if (!options.grayscale && rasterBytes.length >= sourcePdf.size) {
      const losslessDoc = await PDFDocument.load(sourcePdf.bytes, {ignoreEncryption: true});
      const losslessBytes = await losslessDoc.save({useObjectStreams: true});
      if (losslessBytes.length < rasterBytes.length) {
        finalBytes = losslessBytes;
        method = 'lossless';
      }
    }

    return {
      bytes: finalBytes,
      size: finalBytes.length,
      isEstimate: false,
      method,
      previewUrl: firstPreviewUrl,
    };
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
}

export function CompressPdfPanel({onNotify}: CompressPdfPanelProps) {
  const [sourcePdf, setSourcePdf] = useState<LoadedPdf | null>(null);
  const [preset, setPreset] = useState<PresetId>('balanced');
  const [dpi, setDpi] = useState<number>(PRESETS.balanced.dpi);
  const [compression, setCompression] = useState<number>(PRESETS.balanced.compression);
  const [grayscale, setGrayscale] = useState<boolean>(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);
  const [progress, setProgress] = useState<{current: number; total: number} | null>(null);
  const [result, setResult] = useState<CompressedOutcome | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const runIdRef = useRef(0);

  // Cancel any in-flight compression on unmount
  useEffect(() => {
    return () => {
      runIdRef.current++;
    };
  }, []);

  const selectPreset = (id: PresetId) => {
    setPreset(id);
    setDpi(PRESETS[id].dpi);
    setCompression(PRESETS[id].compression);
  };

  // Auto-calculate live final size whenever PDF or compression settings change
  useEffect(() => {
    if (!sourcePdf) {
      setResult(null);
      setIsCompressing(false);
      setProgress(null);
      return;
    }

    const currentRun = ++runIdRef.current;
    const isCancelled = () => runIdRef.current !== currentRun;

    const timer = window.setTimeout(async () => {
      if (isCancelled()) return;
      setIsCompressing(true);
      const isLarge = sourcePdf.pageCount > AUTO_EXACT_PAGE_LIMIT;
      setProgress({
        current: 0,
        total: isLarge ? 2 : sourcePdf.pageCount,
      });

      try {
        const outcome = await compressPdfPages(
          sourcePdf,
          {dpi, compression, grayscale, maxPages: isLarge ? 2 : undefined},
          isCancelled,
          (cur, tot) => {
            if (!isCancelled()) setProgress({current: cur, total: tot});
          },
        );
        if (!isCancelled() && outcome) {
          setResult(outcome);
        }
      } catch {
        if (!isCancelled()) {
          onNotify('Не удалось рассчитать сжатие PDF');
        }
      } finally {
        if (!isCancelled()) {
          setIsCompressing(false);
          setProgress(null);
        }
      }
    }, 240);

    return () => {
      window.clearTimeout(timer);
      runIdRef.current++;
    };
  }, [sourcePdf, dpi, compression, grayscale, onNotify]);

  const loadPdfFile = async (file: File) => {
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      onNotify('Выберите файл в формате PDF');
      return;
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const doc = await PDFDocument.load(bytes, {ignoreEncryption: true});
      setResult(null);
      setSourcePdf({
        name: file.name,
        size: file.size,
        pageCount: doc.getPageCount(),
        bytes,
      });
    } catch {
      onNotify('Не удалось открыть PDF-файл');
    }
  };

  const handleLoadSample = async () => {
    const sample = await createHeavySamplePdf();
    await loadPdfFile(sample);
    onNotify(`Загружен тестовый скан PDF (${formatBytes(sample.size)})`);
  };

  const handleFullCompress = useCallback(async () => {
    if (!sourcePdf) return;
    const currentRun = ++runIdRef.current;
    const isCancelled = () => runIdRef.current !== currentRun;

    setIsCompressing(true);
    setProgress({current: 0, total: sourcePdf.pageCount});

    try {
      const outcome = await compressPdfPages(
        sourcePdf,
        {dpi, compression, grayscale},
        isCancelled,
        (cur, tot) => {
          if (!isCancelled()) setProgress({current: cur, total: tot});
        },
      );
      if (!isCancelled() && outcome) {
        setResult(outcome);
        const pct = calcSavingsPercent(sourcePdf.size, outcome.size);
        onNotify(
          pct > 0
            ? formatSavingsSummary(sourcePdf.size, outcome.size)
            : 'Файл готов — для меньшего веса снизьте DPI или увеличьте силу сжатия',
        );
      }
    } catch {
      if (!isCancelled()) {
        onNotify('Не удалось сжать PDF-файл');
      }
    } finally {
      if (!isCancelled()) {
        setIsCompressing(false);
        setProgress(null);
      }
    }
  }, [sourcePdf, dpi, compression, grayscale, onNotify]);

  const handleDownloadCompressed = () => {
    if (!sourcePdf || !result?.bytes) return;
    const blob = new Blob([result.bytes.slice().buffer], {type: 'application/pdf'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const base = sourcePdf.name.replace(/\.pdf$/i, '');
    a.download = `${base}-compressed.pdf`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    onNotify(`Скачан ${base}-compressed.pdf (${formatBytes(result.size)})`);
  };

  const savingsPct =
    sourcePdf && result ? calcSavingsPercent(sourcePdf.size, result.size) : 0;
  const diffBytes = sourcePdf && result ? sourcePdf.size - result.size : 0;

  return (
    <div className="space-y-4">
      {/* Compression Settings */}
      <section
        aria-label="Настройки сжатия PDF"
        className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] p-4 space-y-4"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          {/* Presets */}
          <div className="lg:col-span-6">
            <span className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
              Профиль сжатия
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113]">
              {(Object.keys(PRESETS) as PresetId[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => selectPreset(id)}
                  className={`py-1.5 px-1 text-[11px] font-medium rounded-[4px] transition-colors truncate ${
                    preset === id
                      ? 'bg-[#EA580C] text-white'
                      : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                  }`}
                >
                  {PRESETS[id].label}
                </button>
              ))}
            </div>
          </div>

          {/* Compression Level Slider (0% = minimal, 100% = maximum compression) */}
          <div className="lg:col-span-3">
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="pdf-compress-strength"
                className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]"
              >
                Сила сжатия ({dpi} DPI)
              </label>
              <span className="font-mono text-xs font-semibold tabular-nums text-[#18181B] dark:text-[#F4F4F5]">
                {compression === 0 ? '0% (мин.)' : `${compression}%`}
              </span>
            </div>
            <input
              id="pdf-compress-strength"
              type="range"
              min={0}
              max={100}
              value={compression}
              onChange={(e) => setCompression(Number(e.target.value))}
              className="w-full h-9 cursor-pointer"
            />
          </div>

          {/* Grayscale */}
          <div className="lg:col-span-3 flex items-center h-9">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none text-xs text-[#18181B] dark:text-[#F4F4F5]">
              <input
                type="checkbox"
                checked={grayscale}
                onChange={(e) => setGrayscale(e.target.checked)}
                className="w-4 h-4 accent-[#EA580C]"
              />
              <span>Чёрно-белый (экономия)</span>
            </label>
          </div>
        </div>
      </section>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingOver(true);
        }}
        onDragLeave={() => setIsDraggingOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingOver(false);
          const f = e.dataTransfer.files[0];
          if (f) void loadPdfFile(f);
        }}
        className={`rounded-[10px] border border-dashed transition-colors ${
          isDraggingOver
            ? 'border-[#EA580C] bg-[#EA580C]/5'
            : 'border-[#D4D4D8] dark:border-[#3F3F46] bg-[#FFFFFF] dark:bg-[#18181B]'
        } ${sourcePdf ? 'p-4' : 'p-8 md:p-10'}`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          aria-label="Выбрать PDF-файл для сжатия"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void loadPdfFile(f);
            e.target.value = '';
          }}
        />

        <div
          className={`flex flex-col ${
            sourcePdf
              ? 'sm:flex-row sm:items-center sm:justify-between gap-3'
              : 'items-center text-center gap-3'
          }`}
        >
          <div className={`flex items-center gap-3 ${sourcePdf ? '' : 'flex-col'}`}>
            <div className="w-10 h-10 rounded-[8px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] flex items-center justify-center shrink-0">
              <FileDown className="w-5 h-5 text-[#EA580C]" strokeWidth={1.5} />
            </div>
            <div>
              <p className="text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                {sourcePdf
                  ? `${sourcePdf.name} · ${sourcePdf.pageCount} стр. (${formatBytes(sourcePdf.size)})`
                  : 'Перетащите PDF сюда — уменьшим вес без отправки на сервер'}
              </p>
              <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                {PRESETS[preset].hint} · итоговый размер пересчитывается сразу при смене настроек
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3.5 py-2 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors whitespace-nowrap"
            >
              {sourcePdf ? 'Другой PDF' : 'Выбрать PDF'}
            </button>
            <button
              type="button"
              onClick={() => void handleLoadSample()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors whitespace-nowrap"
            >
              <FileInput className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.5} />
              Тестовый PDF
            </button>
          </div>
        </div>
      </div>

      {/* Live Source -> Final Size Panel */}
      {sourcePdf && (
        <section
          aria-label="Сравнение исходного и итогового размера PDF"
          data-testid="pdf-compress-result"
          className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] p-4 space-y-4"
        >
          {/* Prominent Before -> After Readout */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
            <div className="md:col-span-8 flex flex-wrap items-center gap-4">
              {result?.previewUrl && (
                <img
                  src={result.previewUrl}
                  alt="Превью первой страницы сжатого PDF"
                  className="w-14 h-[72px] object-contain rounded-[4px] border border-[#E4E4E7] dark:border-[#27272A] bg-white shrink-0"
                />
              )}

              <div className="flex flex-wrap items-center gap-3 sm:gap-5">
                {/* Original Size */}
                <div>
                  <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                    Исходный размер
                  </div>
                  <div className="font-mono text-lg font-semibold tabular-nums text-[#18181B] dark:text-[#F4F4F5]">
                    {formatBytes(sourcePdf.size)}
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-[#71717A]">
                    {sourcePdf.pageCount} стр.
                  </div>
                </div>

                <ArrowRight className="w-4 h-4 text-[#71717A] shrink-0" strokeWidth={1.5} />

                {/* Final Size */}
                <div>
                  <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                    {result?.isEstimate ? 'Ожидаемый размер' : 'Итоговый размер'}
                  </div>
                  <div
                    data-testid="pdf-final-size"
                    className={`font-mono text-lg font-semibold tabular-nums ${
                      isCompressing
                        ? 'text-[#71717A]'
                        : result && diffBytes > 0
                          ? 'text-[#10B981]'
                          : result && diffBytes < 0
                            ? 'text-[#EA580C]'
                            : 'text-[#18181B] dark:text-[#F4F4F5]'
                    }`}
                  >
                    {isCompressing
                      ? 'Расчёт…'
                      : result
                        ? `${result.isEstimate ? '~' : ''}${formatBytes(result.size)}`
                        : '—'}
                  </div>
                  <div className="font-mono text-[11px] tabular-nums">
                    {isCompressing && progress ? (
                      <span className="text-[#EA580C]">
                        Стр. {progress.current} из {progress.total}
                      </span>
                    ) : result ? (
                      diffBytes > 0 ? (
                        <span className="text-[#10B981]">
                          −{savingsPct}% (меньше на {formatBytes(diffBytes)})
                        </span>
                      ) : diffBytes === 0 ? (
                        <span className="text-[#71717A]">Без изменений</span>
                      ) : (
                        <span className="text-[#EA580C]">
                          +{Math.abs(savingsPct)}% (+{formatBytes(Math.abs(diffBytes))})
                        </span>
                      )
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="md:col-span-4 flex flex-wrap md:justify-end items-center gap-2">
              {result?.bytes && !result.isEstimate ? (
                <button
                  type="button"
                  disabled={isCompressing}
                  onClick={handleDownloadCompressed}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[6px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-xs font-medium disabled:opacity-40 active:scale-[0.99] transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Скачать PDF ({formatBytes(result.size)})
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isCompressing}
                  onClick={() => void handleFullCompress()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[6px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-xs font-medium disabled:opacity-40 active:scale-[0.99] transition-colors whitespace-nowrap"
                >
                  <Minimize2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  {isCompressing ? 'Сжимаем…' : `Сжать весь PDF (${sourcePdf.pageCount} стр.)`}
                </button>
              )}
            </div>
          </div>

          {progress && (
            <div className="h-1.5 w-full rounded-[3px] bg-[#E4E4E7] dark:bg-[#27272A] overflow-hidden">
              <div
                style={{
                  width: `${Math.round((progress.current / Math.max(1, progress.total)) * 100)}%`,
                }}
                className="h-full bg-[#EA580C] transition-all"
              />
            </div>
          )}

          {result && !isCompressing && (
            <div className="pt-3 border-t border-[#E4E4E7] dark:border-[#27272A] flex items-center gap-2 text-xs text-[#52525B] dark:text-[#A1A1AA]">
              {diffBytes > 0 ? (
                <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" strokeWidth={1.75} />
              ) : (
                <AlertCircle className="w-4 h-4 text-[#EA580C] shrink-0" strokeWidth={1.75} />
              )}
              <span>
                {diffBytes > 0
                  ? `${formatSavingsSummary(sourcePdf.size, result.size)} · ${dpi} DPI, сжатие ${compression}%${grayscale ? ', ч/б' : ''}${result.isEstimate ? ' (оценка по первым 2 стр.)' : ''}.`
                  : result.method === 'lossless'
                    ? 'Файл уже максимально сжат без потерь. Чтобы уменьшить вес сильнее, выберите профиль «Макс. (72 DPI)» или увеличьте силу сжатия.'
                    : `При ${dpi} DPI и сжатии ${compression}% файл стал больше исходного — выберите меньший DPI или увеличьте силу сжатия.`}
              </span>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
