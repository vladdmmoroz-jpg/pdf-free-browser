import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import JSZip from 'jszip';
import {PDFDocument, StandardFonts, rgb} from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  Download,
  FileDown,
  FileInput,
  FileText,
  Minimize2,
  Trash2,
  X,
} from 'lucide-react';
import {formatBytes} from '../../utils/format';
import {
  DEFAULT_PDF_COMPRESSION_MODE,
  PDF_COMPRESSION_MODES,
  buildCompressedPdfFilename,
  deduplicateFilenames,
  evaluatePdfCompressionOutcome,
  getPdfCompressionMode,
  type PdfCompressionEvaluation,
  type PdfCompressionMode,
  type PdfCompressionModeId,
} from '../../utils/pdfCompressConfig';

interface CompressPdfPanelProps {
  onNotify: (msg: string) => void;
}

type QueueStatus = 'ready' | 'processing' | 'done' | 'error';

interface PdfQueueItem {
  id: string;
  name: string;
  size: number;
  pageCount: number;
  bytes: Uint8Array;
  status: QueueStatus;
  errorMessage?: string;
  compressedBytes?: Uint8Array;
  compressedSize?: number;
  evaluation?: PdfCompressionEvaluation;
}

interface ProgressState {
  fileIndex: number;
  fileTotal: number;
  fileName: string;
  pageCurrent: number;
  pageTotal: number;
  overallDonePages: number;
  overallTotalPages: number;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Generous timeout so iOS Safari "Файлы" save sheet can read the Blob safely
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function downloadPdfBytes(bytes: Uint8Array, filename: string) {
  const blob = new Blob([bytes.slice().buffer], {type: 'application/pdf'});
  triggerBlobDownload(blob, filename);
}

function pluralizeFiles(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} файл`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} файла`;
  return `${count} файлов`;
}

async function createHeavyScanSamplePdf(): Promise<File> {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= 3; i++) {
    const w = 1040;
    const h = 1470;
    const canvas = document.createElement('canvas');
    try {
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D недоступен');

      ctx.fillStyle = '#F5F4F0';
      ctx.fillRect(0, 0, w, h);

      const grad = ctx.createLinearGradient(0, 0, w, 400);
      grad.addColorStop(0, '#18181B');
      grad.addColorStop(1, i === 2 ? '#EA580C' : '#27272A');
      ctx.fillStyle = grad;
      ctx.fillRect(64, 64, w - 128, 240);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 40px sans-serif';
      ctx.fillText(`SCAN REPORT — PAGE 0${i}`, 100, 198);

      const imgData = ctx.getImageData(64, 350, w - 128, 500);
      let seed = i * 9973;
      for (let k = 0; k < imgData.data.length; k += 4) {
        seed = (seed * 16807) % 2147483647;
        const x = ((k / 4) % (w - 128)) / (w - 128);
        const y = Math.floor(k / 4 / (w - 128)) / 500;
        const base = 180 + Math.sin(x * 18) * Math.cos(y * 14) * 35;
        const grain = (seed % 40) - 20;
        const v = Math.max(20, Math.min(245, base + grain));
        imgData.data[k] = v;
        imgData.data[k + 1] = v * 0.96;
        imgData.data[k + 2] = v * 0.9;
        imgData.data[k + 3] = 255;
      }
      ctx.putImageData(imgData, 64, 350);

      ctx.fillStyle = '#18181B';
      ctx.font = '500 26px sans-serif';
      ctx.fillText('Технический отчёт с высоким разрешением (несжатый скан)', 64, 930);
      for (let line = 0; line < 7; line++) {
        ctx.fillStyle = '#D4D4D8';
        ctx.fillRect(64, 980 + line * 52, w - 128 - (line % 3) * 100, 22);
      }

      const pngBlob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG error'))), 'image/png'),
      );
      const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
      const embedded = await doc.embedPng(pngBytes);
      const page = doc.addPage([595.28, 841.89]);
      page.drawImage(embedded, {x: 0, y: 0, width: 595.28, height: 841.89});
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  const out = await doc.save({useObjectStreams: false});
  return new File([out.slice().buffer], 'heavy-scan-report.pdf', {type: 'application/pdf'});
}

async function createCompactVectorSamplePdf(): Promise<File> {
  const doc = await PDFDocument.create();
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontReg = await doc.embedFont(StandardFonts.Helvetica);

  for (let i = 1; i <= 2; i++) {
    const page = doc.addPage([595.28, 841.89]);
    page.drawRectangle({x: 48, y: 740, width: 499, height: 52, color: rgb(0.11, 0.11, 0.13)});
    page.drawText(`COMPACT VECTOR MEMO — PAGE ${i}`, {
      x: 64,
      y: 760,
      size: 16,
      font: fontBold,
      color: rgb(1, 1, 1),
    });
    page.drawText('Already optimized pure-vector PDF document (minimal byte footprint).', {
      x: 48,
      y: 690,
      size: 11,
      font: fontReg,
      color: rgb(0.2, 0.2, 0.23),
    });
  }

  const out = await doc.save({useObjectStreams: true});
  return new File([out.slice().buffer], 'compact-vector-memo.pdf', {type: 'application/pdf'});
}

/**
 * Compresses a single PDF strictly sequentially, page by page, explicitly releasing
 * temporary canvas bitmap memory after every page to keep RAM flat on iOS Safari.
 */
async function compressSinglePdfSequential(
  item: PdfQueueItem,
  mode: PdfCompressionMode,
  isCancelled: () => boolean,
  onPageProgress: (pageCurrent: number, pageTotal: number) => void,
): Promise<Uint8Array | null> {
  const loadingTask = pdfjsLib.getDocument({data: item.bytes.slice()});
  try {
    const pdf = await loadingTask.promise;
    if (isCancelled()) return null;

    const outDoc = await PDFDocument.create();
    const totalPages = pdf.numPages;

    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      if (isCancelled()) return null;
      onPageProgress(pageNum, totalPages);

      const page = await pdf.getPage(pageNum);
      const origViewport = page.getViewport({scale: 1});
      const scaledViewport = page.getViewport({scale: mode.renderScale});

      const canvas = document.createElement('canvas');
      try {
        canvas.width = Math.max(1, Math.floor(scaledViewport.width));
        canvas.height = Math.max(1, Math.floor(scaledViewport.height));
        const ctx = canvas.getContext('2d', {alpha: false});
        if (!ctx) throw new Error('Не удалось инициализировать Canvas 2D');

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({
          canvas,
          canvasContext: ctx,
          viewport: scaledViewport,
        }).promise;

        if (isCancelled()) return null;

        const jpegBlob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Не удалось сжать страницу в JPEG'))),
            'image/jpeg',
            mode.jpegQuality,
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
      } finally {
        // Explicit GPU/RAM release required for iPhone Safari stability
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup();
      }

      // Yield to UI thread so progress updates & Cancel button stay responsive on mobile
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    }

    if (isCancelled()) return null;
    return await outDoc.save({useObjectStreams: true});
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
}

export function CompressPdfPanel({onNotify}: CompressPdfPanelProps) {
  const [queue, setQueue] = useState<PdfQueueItem[]>([]);
  const [modeId, setModeId] = useState<PdfCompressionModeId>(DEFAULT_PDF_COMPRESSION_MODE);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [progress, setProgress] = useState<ProgressState | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const runIdRef = useRef(0);

  // Abort any active compression on unmount
  useEffect(() => {
    return () => {
      runIdRef.current++;
    };
  }, []);

  const selectedMode = useMemo(() => getPdfCompressionMode(modeId), [modeId]);

  const addPdfFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const pdfs = files.filter(
        (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
      );
      if (pdfs.length === 0) {
        onNotify('Выберите файлы в формате PDF');
        return;
      }

      setIsLoadingFiles(true);
      const added: PdfQueueItem[] = [];
      let failedCount = 0;

      for (const file of pdfs) {
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const doc = await PDFDocument.load(bytes, {ignoreEncryption: true});
          added.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            name: file.name,
            size: file.size || bytes.length,
            pageCount: doc.getPageCount(),
            bytes,
            status: 'ready',
          });
        } catch {
          failedCount++;
        }
      }

      setIsLoadingFiles(false);

      if (added.length > 0) {
        setQueue((prev) => [...prev, ...added]);
      }
      if (failedCount > 0) {
        onNotify(`Не удалось открыть ${pluralizeFiles(failedCount)} (повреждён или защищён)`);
      }
    },
    [onNotify],
  );

  const handleLoadSamples = async () => {
    if (isCompressing || isLoadingFiles) return;
    setIsLoadingFiles(true);
    try {
      const [heavy, compact] = await Promise.all([
        createHeavyScanSamplePdf(),
        createCompactVectorSamplePdf(),
      ]);
      await addPdfFiles([heavy, compact]);
      onNotify(`Добавлены 2 тестовых PDF (${formatBytes(heavy.size + compact.size)})`);
    } catch {
      onNotify('Не удалось создать тестовые PDF');
      setIsLoadingFiles(false);
    }
  };

  const handleSelectMode = (nextId: PdfCompressionModeId) => {
    if (isCompressing) return;
    setModeId(nextId);
    // Reset done statuses so the user can re-compress the queue with the newly chosen preset
    setQueue((prev) =>
      prev.map((item) =>
        item.status === 'ready'
          ? item
          : {
              ...item,
              status: 'ready',
              errorMessage: undefined,
              compressedBytes: undefined,
              compressedSize: undefined,
              evaluation: undefined,
            },
      ),
    );
  };

  const handleRemoveItem = (id: string) => {
    if (isCompressing) return;
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearQueue = () => {
    if (isCompressing) return;
    setQueue([]);
  };

  const handleCancel = () => {
    runIdRef.current++;
    setIsCompressing(false);
    setProgress(null);
    setQueue((prev) =>
      prev.map((item) => (item.status === 'processing' ? {...item, status: 'ready'} : item)),
    );
    onNotify('Сжатие отменено');
  };

  const handleCompressAll = async () => {
    if (queue.length === 0 || isCompressing) return;

    const currentRun = ++runIdRef.current;
    const isCancelled = () => runIdRef.current !== currentRun;

    const snapshot = queue.map((item) => ({
      ...item,
      status: 'ready' as QueueStatus,
      errorMessage: undefined,
      compressedBytes: undefined,
      compressedSize: undefined,
      evaluation: undefined,
    }));

    const totalPagesAcrossQueue = snapshot.reduce((acc, item) => acc + Math.max(1, item.pageCount), 0);
    let completedPagesBeforeFile = 0;

    setQueue(snapshot);
    setIsCompressing(true);

    let doneCount = 0;
    let totalSavedBytes = 0;

    for (let fileIdx = 0; fileIdx < snapshot.length; fileIdx++) {
      if (isCancelled()) return;
      const target = snapshot[fileIdx];

      setQueue((prev) =>
        prev.map((item) => (item.id === target.id ? {...item, status: 'processing'} : item)),
      );

      setProgress({
        fileIndex: fileIdx + 1,
        fileTotal: snapshot.length,
        fileName: target.name,
        pageCurrent: 1,
        pageTotal: target.pageCount,
        overallDonePages: completedPagesBeforeFile,
        overallTotalPages: totalPagesAcrossQueue,
      });

      try {
        const compressedBytes = await compressSinglePdfSequential(
          target,
          selectedMode,
          isCancelled,
          (pageCurrent, pageTotal) => {
            if (isCancelled()) return;
            setProgress({
              fileIndex: fileIdx + 1,
              fileTotal: snapshot.length,
              fileName: target.name,
              pageCurrent,
              pageTotal,
              overallDonePages: completedPagesBeforeFile + (pageCurrent - 1),
              overallTotalPages: totalPagesAcrossQueue,
            });
          },
        );

        if (isCancelled()) return;

        if (!compressedBytes) {
          return;
        }

        const evaluation = evaluatePdfCompressionOutcome(target.size, compressedBytes.length);
        doneCount++;
        totalSavedBytes += evaluation.savedBytes;
        completedPagesBeforeFile += Math.max(1, target.pageCount);

        setProgress({
          fileIndex: fileIdx + 1,
          fileTotal: snapshot.length,
          fileName: target.name,
          pageCurrent: target.pageCount,
          pageTotal: target.pageCount,
          overallDonePages: completedPagesBeforeFile,
          overallTotalPages: totalPagesAcrossQueue,
        });

        setQueue((prev) =>
          prev.map((item) =>
            item.id === target.id
              ? {
                  ...item,
                  status: 'done',
                  compressedBytes,
                  compressedSize: compressedBytes.length,
                  evaluation,
                }
              : item,
          ),
        );
      } catch (err) {
        if (isCancelled()) return;
        completedPagesBeforeFile += Math.max(1, target.pageCount);
        const message = err instanceof Error ? err.message : 'Ошибка сжатия PDF';
        setQueue((prev) =>
          prev.map((item) =>
            item.id === target.id ? {...item, status: 'error', errorMessage: message} : item,
          ),
        );
      }
    }

    if (!isCancelled()) {
      setIsCompressing(false);
      setProgress(null);
      if (doneCount > 0) {
        onNotify(
          totalSavedBytes > 0
            ? `Готово: обработано ${pluralizeFiles(doneCount)}, сэкономлено ${formatBytes(totalSavedBytes)}`
            : `Готово: обработано ${pluralizeFiles(doneCount)}`,
        );
      }
    }
  };

  const handleDownloadCompressed = (item: PdfQueueItem) => {
    if (!item.compressedBytes) return;
    const filename = buildCompressedPdfFilename(item.name);
    downloadPdfBytes(item.compressedBytes, filename);
    onNotify(`Скачан ${filename} (${formatBytes(item.compressedBytes.length)})`);
  };

  const handleDownloadOriginal = (item: PdfQueueItem) => {
    downloadPdfBytes(item.bytes, item.name);
    onNotify(`Скачан оригинал ${item.name} (${formatBytes(item.size)})`);
  };

  const completedItems = useMemo(
    () => queue.filter((item) => item.status === 'done' && item.compressedBytes && item.evaluation),
    [queue],
  );

  const handleDownloadZip = async () => {
    if (completedItems.length < 2 || isZipping) return;
    setIsZipping(true);
    try {
      const zip = new JSZip();
      const rawNames = completedItems.map((item) =>
        item.evaluation?.isSmaller ? buildCompressedPdfFilename(item.name) : item.name,
      );
      const uniqueNames = deduplicateFilenames(rawNames);

      completedItems.forEach((item, idx) => {
        const bytesToPack = item.evaluation?.isSmaller && item.compressedBytes
          ? item.compressedBytes
          : item.bytes;
        zip.file(uniqueNames[idx], bytesToPack);
      });

      const zipBlob = await zip.generateAsync({type: 'blob'});
      triggerBlobDownload(zipBlob, `verstak-compressed-${completedItems.length}.zip`);
      onNotify(`Архив ZIP скачан (${pluralizeFiles(completedItems.length)})`);
    } catch {
      onNotify('Не удалось собрать ZIP-архив');
    } finally {
      setIsZipping(false);
    }
  };

  const totalQueuePages = useMemo(
    () => queue.reduce((sum, item) => sum + item.pageCount, 0),
    [queue],
  );
  const totalQueueBytes = useMemo(
    () => queue.reduce((sum, item) => sum + item.size, 0),
    [queue],
  );

  const totalBatchSummary = useMemo(() => {
    if (completedItems.length === 0) return null;
    const orig = completedItems.reduce((sum, i) => sum + i.size, 0);
    const effectiveFinal = completedItems.reduce(
      (sum, i) => sum + (i.evaluation?.isSmaller && i.compressedSize ? i.compressedSize : i.size),
      0,
    );
    return evaluatePdfCompressionOutcome(orig, effectiveFinal);
  }, [completedItems]);

  const progressPct = progress
    ? Math.min(
        100,
        Math.round((progress.overallDonePages / Math.max(1, progress.overallTotalPages)) * 100),
      )
    : 0;

  return (
    <div className="space-y-4">
      {/* Step 1: Upload Zone (Mobile-first finger-friendly button + Desktop Drag-and-Drop) */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!isCompressing) setIsDraggingOver(true);
        }}
        onDragLeave={() => setIsDraggingOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingOver(false);
          if (isCompressing) return;
          void addPdfFiles(Array.from(e.dataTransfer.files));
        }}
        className={`rounded-[10px] border border-dashed transition-colors ${
          isDraggingOver
            ? 'border-[#EA580C] bg-[#EA580C]/5'
            : 'border-[#D4D4D8] dark:border-[#3F3F46] bg-[#FFFFFF] dark:bg-[#18181B]'
        } ${queue.length > 0 ? 'p-4' : 'p-6 sm:p-8'}`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          aria-label="Выбрать PDF-файлы для сжатия"
          className="sr-only"
          onChange={(e) => {
            const list = e.target.files ? Array.from(e.target.files) : [];
            if (list.length > 0) void addPdfFiles(list);
            e.target.value = '';
          }}
        />

        <div
          className={`flex flex-col ${
            queue.length > 0
              ? 'md:flex-row md:items-center md:justify-between gap-4'
              : 'items-center text-center gap-4'
          }`}
        >
          <div className={`flex items-center gap-3.5 ${queue.length > 0 ? '' : 'flex-col'}`}>
            <div className="w-11 h-11 rounded-[8px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] flex items-center justify-center shrink-0">
              <FileDown className="w-5 h-5 text-[#EA580C]" strokeWidth={1.5} />
            </div>
            <div>
              <p className="text-sm sm:text-[15px] font-medium text-[#18181B] dark:text-[#F4F4F5] tracking-tight">
                {queue.length > 0
                  ? `В очереди: ${pluralizeFiles(queue.length)} · ${totalQueuePages} стр. (${formatBytes(totalQueueBytes)})`
                  : 'Перетащите PDF-файлы сюда или выберите с устройства'}
              </p>
              <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                100% локально в браузере · постраничная обработка без перегрузки памяти iPhone и Android
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full md:w-auto shrink-0">
            <button
              type="button"
              disabled={isCompressing || isLoadingFiles}
              onClick={() => fileInputRef.current?.click()}
              data-testid="pdf-compress-pick-btn"
              className="inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3 rounded-[8px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-sm font-medium disabled:opacity-40 active:scale-[0.99] transition-colors whitespace-nowrap"
            >
              <FileDown className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              {isLoadingFiles
                ? 'Загрузка…'
                : queue.length > 0
                  ? 'Добавить PDF-файлы'
                  : 'Выбрать PDF-файлы'}
            </button>
            <button
              type="button"
              disabled={isCompressing || isLoadingFiles}
              onClick={() => void handleLoadSamples()}
              data-testid="pdf-compress-sample-btn"
              className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 py-3 rounded-[8px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs sm:text-sm font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] disabled:opacity-40 active:scale-[0.99] transition-colors whitespace-nowrap"
            >
              <FileInput className="w-4 h-4 text-[#EA580C] shrink-0" strokeWidth={1.5} />
              Тестовые PDF (2 шт.)
            </button>
          </div>
        </div>
      </div>

      {/* Step 2: Uploaded Queue List */}
      {queue.length > 0 && (
        <section
          aria-label="Очередь PDF-файлов"
          data-testid="pdf-compress-queue"
          className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
              <span>
                Очередь: <strong className="text-[#18181B] dark:text-[#F4F4F5]">{queue.length}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Страниц:{' '}
                <strong className="text-[#18181B] dark:text-[#F4F4F5]">{totalQueuePages}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Исходный вес:{' '}
                <strong className="text-[#18181B] dark:text-[#F4F4F5]">
                  {formatBytes(totalQueueBytes)}
                </strong>
              </span>
            </div>
            <button
              type="button"
              disabled={isCompressing}
              onClick={handleClearQueue}
              className="px-2.5 py-1.5 min-h-[36px] rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] text-xs text-[#71717A] hover:text-red-500 disabled:opacity-40 transition-colors shrink-0"
            >
              Очистить
            </button>
          </div>

          <ul className="divide-y divide-[#E4E4E7] dark:divide-[#27272A]">
            {queue.map((item, idx) => (
              <li
                key={item.id}
                className="px-4 py-3 flex items-center gap-3 justify-between"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className="font-mono text-xs tabular-nums text-[#71717A] w-5 shrink-0">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <div className="w-8 h-8 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] flex items-center justify-center shrink-0">
                    <FileText
                      className={`w-4 h-4 ${
                        item.status === 'done'
                          ? 'text-[#10B981]'
                          : item.status === 'processing'
                            ? 'text-[#EA580C]'
                            : 'text-[#71717A]'
                      }`}
                      strokeWidth={1.5}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-[#18181B] dark:text-[#F4F4F5] truncate">
                      {item.name}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                      <span>{item.pageCount} стр.</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatBytes(item.size)}</span>
                      {item.status === 'processing' && (
                        <span className="text-[#EA580C]">· обработка…</span>
                      )}
                      {item.status === 'done' && item.evaluation && (
                        <span
                          className={
                            item.evaluation.isSmaller ? 'text-[#10B981]' : 'text-[#EA580C]'
                          }
                        >
                          · готово
                        </span>
                      )}
                      {item.status === 'error' && (
                        <span className="text-red-500">· ошибка</span>
                      )}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isCompressing}
                  onClick={() => handleRemoveItem(item.id)}
                  aria-label={`Удалить ${item.name}`}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] text-[#71717A] hover:text-red-500 hover:border-red-500/40 disabled:opacity-30 transition-colors shrink-0"
                >
                  <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Step 3: Three Clickable Compression Mode Cards */}
      <section aria-label="Режим степени сжатия PDF" className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-medium uppercase tracking-wider text-[#71717A] dark:text-[#A1A1AA]">
            Степень сжатия
          </h2>
          <span className="font-mono text-[11px] tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
            {selectedMode.specLabel}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {PDF_COMPRESSION_MODES.map((mode) => {
            const isSelected = mode.id === modeId;
            return (
              <button
                key={mode.id}
                type="button"
                disabled={isCompressing}
                aria-pressed={isSelected}
                data-testid={`pdf-mode-${mode.id}`}
                onClick={() => handleSelectMode(mode.id)}
                className={`group relative rounded-[10px] border p-4 text-left transition-colors active:scale-[0.99] disabled:opacity-60 flex flex-col justify-between gap-3 ${
                  isSelected
                    ? 'border-[#EA580C] bg-[#EA580C]/[0.07] dark:bg-[#EA580C]/[0.11]'
                    : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] hover:border-[#EA580C]/60'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        aria-hidden="true"
                        className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${
                          isSelected
                            ? 'border-[#EA580C] bg-[#EA580C]'
                            : 'border-[#A1A1AA] dark:border-[#52525B]'
                        }`}
                      >
                        {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                      </span>
                      <span className="text-sm font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5]">
                        {mode.title}
                      </span>
                    </div>
                    {mode.isDefault && (
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-[4px] border border-[#EA580C]/40 bg-[#EA580C]/10 text-[#EA580C] shrink-0">
                        Баланс
                      </span>
                    )}
                  </div>

                  <p className="text-xs leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                    {mode.description}
                  </p>
                </div>

                <div className="pt-2 border-t border-[#E4E4E7]/70 dark:border-[#27272A]/80 flex items-center justify-between font-mono text-[11px] tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                  <span>Масштаб {mode.renderScale === 1 ? '1.0' : mode.renderScale}x</span>
                  <span>JPEG {Math.round(mode.jpegQuality * 100)}%</span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Step 4: Sticky Thumb-Zone Primary Action & Live Progress Bar */}
      {queue.length > 0 && (
        <section
          aria-label="Запуск и прогресс сжатия PDF"
          className={`${
            isCompressing || completedItems.length === 0
              ? 'sticky bottom-[calc(58px+env(safe-area-inset-bottom)+8px)] md:static z-30'
              : ''
          } rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] p-3.5 sm:p-4`}
        >
          {isCompressing && progress ? (
            <div className="space-y-3" data-testid="pdf-compress-progress">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                    Обработка файла{' '}
                    <span className="font-mono tabular-nums text-[#EA580C]">
                      {progress.fileIndex} из {progress.fileTotal}
                    </span>{' '}
                    — страница{' '}
                    <span className="font-mono tabular-nums text-[#EA580C]">
                      {progress.pageCurrent} из {progress.pageTotal}
                    </span>
                    …
                  </div>
                  <div className="text-xs text-[#71717A] dark:text-[#A1A1AA] truncate mt-0.5">
                    {progress.fileName}
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <span className="font-mono text-xs font-semibold tabular-nums text-[#18181B] dark:text-[#F4F4F5]">
                    {progressPct}%
                  </span>
                  <button
                    type="button"
                    onClick={handleCancel}
                    data-testid="pdf-compress-cancel-btn"
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-[8px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs sm:text-sm font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-red-500/60 hover:text-red-500 active:scale-[0.99] transition-colors whitespace-nowrap"
                  >
                    <X className="w-4 h-4" strokeWidth={1.75} />
                    Отмена
                  </button>
                </div>
              </div>

              <div className="h-2 w-full rounded-[4px] bg-[#E4E4E7] dark:bg-[#27272A] overflow-hidden">
                <div
                  style={{width: `${progressPct}%`}}
                  className="h-full bg-[#EA580C] transition-all duration-150"
                />
              </div>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                Режим:{' '}
                <strong className="text-[#18181B] dark:text-[#F4F4F5]">{selectedMode.title}</strong>
                <span className="font-mono tabular-nums ml-1.5">
                  ({pluralizeFiles(queue.length)}, {totalQueuePages} стр.)
                </span>
              </div>

              <button
                type="button"
                disabled={queue.length === 0 || isCompressing}
                onClick={() => void handleCompressAll()}
                data-testid="pdf-compress-start-btn"
                className="inline-flex items-center justify-center gap-2 min-h-[48px] w-full sm:w-auto px-6 py-3 rounded-[8px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-sm font-semibold disabled:opacity-40 active:scale-[0.99] transition-colors whitespace-nowrap"
              >
                <Minimize2 className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                {queue.length > 1 ? `Сжать PDF (${pluralizeFiles(queue.length)})` : 'Сжать PDF'}
              </button>
            </div>
          )}
        </section>
      )}

      {/* Step 5: Results Screen (Per-file Before -> After + Savings Badge + Batch ZIP) */}
      {completedItems.length > 0 && (
        <section
          aria-label="Результаты сжатия PDF"
          data-testid="pdf-compress-results"
          className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden"
        >
          {/* Results Header + ZIP Download */}
          <div className="px-4 py-3.5 border-b border-[#E4E4E7] dark:border-[#27272A] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" strokeWidth={1.75} />
                <h3 className="text-sm font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5]">
                  Результаты сжатия ({completedItems.length})
                </h3>
              </div>
              {totalBatchSummary && (
                <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
                  <span>Было: {formatBytes(totalBatchSummary.originalSize)}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#71717A]" strokeWidth={1.5} />
                  <span>
                    Стало:{' '}
                    <strong className="text-[#18181B] dark:text-[#F4F4F5]">
                      {formatBytes(totalBatchSummary.compressedSize)}
                    </strong>
                  </span>
                  {totalBatchSummary.isSmaller && (
                    <span className="px-1.5 py-0.5 rounded-[4px] bg-[#10B981]/15 text-[#10B981] font-semibold">
                      −{totalBatchSummary.savingsPct}%
                    </span>
                  )}
                </div>
              )}
            </div>

            {completedItems.length >= 2 && (
              <button
                type="button"
                disabled={isZipping}
                onClick={() => void handleDownloadZip()}
                data-testid="pdf-compress-zip-btn"
                className="inline-flex items-center justify-center gap-2 min-h-[44px] w-full sm:w-auto px-4 py-2.5 rounded-[8px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-xs sm:text-sm font-medium disabled:opacity-40 active:scale-[0.99] transition-colors whitespace-nowrap shrink-0"
              >
                <Archive className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                {isZipping ? 'Сборка ZIP…' : 'Скачать всё архивом (ZIP)'}
              </button>
            )}
          </div>

          {/* Per-File Result Rows */}
          <ul className="divide-y divide-[#E4E4E7] dark:divide-[#27272A]">
            {completedItems.map((item) => {
              const ev = item.evaluation!;
              return (
                <li
                  key={`res-${item.id}`}
                  data-testid="pdf-compress-result-item"
                  className="p-4 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="text-sm font-medium text-[#18181B] dark:text-[#F4F4F5] truncate">
                        {item.name}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 font-mono text-xs sm:text-sm tabular-nums">
                        <span className="text-[#71717A] dark:text-[#A1A1AA]">
                          Было: {formatBytes(ev.originalSize)}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#71717A] shrink-0" strokeWidth={1.5} />
                        <span
                          className={`font-semibold ${
                            ev.isSmaller
                              ? 'text-[#10B981]'
                              : 'text-[#EA580C]'
                          }`}
                        >
                          Стало: {formatBytes(ev.compressedSize)}
                        </span>
                        {ev.isSmaller && (
                          <span
                            data-testid="pdf-savings-badge"
                            className="px-2 py-0.5 rounded-[4px] bg-[#10B981]/15 border border-[#10B981]/30 text-[#10B981] text-xs font-semibold"
                          >
                            −{ev.savingsPct}%
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {ev.isSmaller ? (
                        <button
                          type="button"
                          onClick={() => handleDownloadCompressed(item)}
                          data-testid="pdf-download-compressed-btn"
                          className="inline-flex items-center justify-center gap-2 min-h-[44px] w-full sm:w-auto px-4 py-2 rounded-[8px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-xs sm:text-sm font-medium active:scale-[0.99] transition-colors whitespace-nowrap"
                        >
                          <Download className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                          Скачать
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleDownloadOriginal(item)}
                          data-testid="pdf-download-original-btn"
                          className="inline-flex items-center justify-center gap-2 min-h-[44px] w-full sm:w-auto px-4 py-2 rounded-[8px] border border-[#EA580C] bg-[#EA580C]/10 hover:bg-[#EA580C] text-[#EA580C] hover:text-white text-xs sm:text-sm font-medium active:scale-[0.99] transition-colors whitespace-nowrap"
                        >
                          <Download className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                          Скачать оригинал
                        </button>
                      )}
                    </div>
                  </div>

                  {ev.isLargerOrEqual && (
                    <div
                      role="note"
                      data-testid="pdf-larger-warning"
                      className="rounded-[8px] border border-[#EA580C]/40 bg-[#EA580C]/[0.07] px-3 py-2.5 flex items-start gap-2.5 text-xs text-[#18181B] dark:text-[#F4F4F5]"
                    >
                      <AlertTriangle
                        className="w-4 h-4 text-[#EA580C] shrink-0 mt-0.5"
                        strokeWidth={1.75}
                      />
                      <span>
                        Сжатый файл не стал меньше исходного (вероятно, PDF уже оптимизирован или
                        содержит только векторный текст). Лучше скачать оригинал без изменений или
                        попробовать режим «Максимальное сжатие».
                      </span>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
