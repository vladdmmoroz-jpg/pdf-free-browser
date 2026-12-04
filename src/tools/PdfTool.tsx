import {useEffect, useRef, useState} from 'react';
import {PDFDocument, StandardFonts, rgb} from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ArrowDown,
  ArrowDownAZ,
  ArrowUp,
  ArrowUpDown,
  ArrowUpZA,
  Check,
  Download,
  FileDown,
  FilePlus2,
  GripVertical,
  ImagePlus,
  Scissors,
  FileInput,
  Trash2,
} from 'lucide-react';
import {formatBytes} from '../utils/format';
import {formatPageRange, parsePageRange} from '../utils/pdfRanges';
import {sortSequenceItems, type SequenceSortMode} from '../utils/pdfSequence';
import {PhotoToPdfPanel} from './pdf/PhotoToPdfPanel';
import {CompressPdfPanel} from './pdf/CompressPdfPanel';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type PdfSubTab = 'photos' | 'compress' | 'merge' | 'extract';

interface PdfToolProps {
  onNotify: (msg: string) => void;
  initialSubTab?: PdfSubTab;
}

interface MergeItem {
  id: string;
  name: string;
  size: number;
  lastModified: number;
  pageCount: number;
  bytes: Uint8Array;
}

interface PageThumb {
  pageNumber: number;
  dataUrl: string;
}

async function createSamplePdf(title: string, pages: number, accentRgb: [number, number, number]): Promise<File> {
  const doc = await PDFDocument.create();
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontReg = await doc.embedFont(StandardFonts.Helvetica);

  for (let i = 1; i <= pages; i++) {
    const page = doc.addPage([595, 842]);
    page.drawRectangle({x: 0, y: 0, width: 595, height: 842, color: rgb(0.96, 0.96, 0.94)});
    page.drawRectangle({
      x: 48,
      y: 730,
      width: 499,
      height: 64,
      color: rgb(accentRgb[0], accentRgb[1], accentRgb[2]),
    });
    page.drawText(`${title} — PAGE ${i} / ${pages}`, {
      x: 68,
      y: 754,
      size: 20,
      font: fontBold,
      color: rgb(1, 1, 1),
    });

    // Technical grid lines
    for (let row = 0; row < 6; row++) {
      const y = 640 - row * 84;
      page.drawRectangle({
        x: 48,
        y,
        width: 499,
        height: 54,
        borderColor: rgb(0.82, 0.82, 0.84),
        borderWidth: 1,
        color: rgb(1, 1, 1),
      });
      page.drawText(`SECTION 0${row + 1}  |  PAGE ${i}  |  LOCAL BROWSER PDF`, {
        x: 68,
        y: y + 22,
        size: 11,
        font: fontReg,
        color: rgb(0.18, 0.18, 0.2),
      });
    }

    page.drawText(`VERSTAK SAMPLE DOCUMENT — ${i}`, {
      x: 48,
      y: 52,
      size: 10,
      font: fontReg,
      color: rgb(0.45, 0.45, 0.48),
    });
  }

  const pdfBytes = await doc.save();
  const safeName = title.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.pdf';
  return new File([pdfBytes.slice().buffer], safeName, {type: 'application/pdf'});
}

function downloadBytesAsPdf(bytes: Uint8Array, filename: string) {
  const blob = new Blob([bytes.slice().buffer], {type: 'application/pdf'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function PdfTool({onNotify, initialSubTab = 'photos'}: PdfToolProps) {
  const [subTab, setSubTab] = useState<PdfSubTab>(initialSubTab);

  // Merge state
  const [mergeItems, setMergeItems] = useState<MergeItem[]>([]);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [isDraggingMerge, setIsDraggingMerge] = useState(false);
  const [isMerging, setIsMerging] = useState(false);
  const mergeInputRef = useRef<HTMLInputElement>(null);

  // Extract state
  const [extractDoc, setExtractDoc] = useState<{
    name: string;
    size: number;
    bytes: Uint8Array;
    pageCount: number;
  } | null>(null);
  const [thumbs, setThumbs] = useState<PageThumb[]>([]);
  const [isRenderingThumbs, setIsRenderingThumbs] = useState(false);
  const [selectedPages, setSelectedPages] = useState<number[]>([]);
  const [rangeInput, setRangeInput] = useState('');
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [isDraggingExtract, setIsDraggingExtract] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractPreviewSize, setExtractPreviewSize] = useState<number | null>(null);
  const [mergePreviewSize, setMergePreviewSize] = useState<number | null>(null);
  const extractInputRef = useRef<HTMLInputElement>(null);
  const renderTokenRef = useRef(0);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  // Cancel any in-flight thumbnail rendering on unmount
  useEffect(() => {
    return () => {
      renderTokenRef.current++;
    };
  }, []);

  // Compute live merged PDF size when mergeItems change
  const mergeKey = mergeItems.map((i) => i.id).join(',');
  useEffect(() => {
    if (mergeItems.length < 2) {
      setMergePreviewSize(mergeItems.length === 1 ? mergeItems[0].size : null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const merged = await PDFDocument.create();
        for (const item of mergeItems) {
          if (cancelled) return;
          const src = await PDFDocument.load(item.bytes, {ignoreEncryption: true});
          const copied = await merged.copyPages(src, src.getPageIndices());
          copied.forEach((p) => merged.addPage(p));
        }
        const outBytes = await merged.save({useObjectStreams: true});
        if (!cancelled) setMergePreviewSize(outBytes.length);
      } catch {
        if (!cancelled) setMergePreviewSize(null);
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mergeKey]);

  // Compute live extracted PDF size whenever selectedPages change
  const extractKey = `${extractDoc?.name ?? ''}:${selectedPages.join(',')}`;
  useEffect(() => {
    if (!extractDoc || selectedPages.length === 0) {
      setExtractPreviewSize(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const src = await PDFDocument.load(extractDoc.bytes, {ignoreEncryption: true});
        if (cancelled) return;
        const out = await PDFDocument.create();
        const copied = await out.copyPages(
          src,
          selectedPages.map((p) => p - 1),
        );
        copied.forEach((p) => out.addPage(p));
        const outBytes = await out.save({useObjectStreams: true});
        if (!cancelled) setExtractPreviewSize(outBytes.length);
      } catch {
        if (!cancelled) setExtractPreviewSize(null);
      }
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [extractKey]);

  // --- Merge handlers ---
  const addMergeFiles = async (files: File[]) => {
    const pdfs = files.filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
    );
    if (pdfs.length === 0) {
      onNotify('Выберите файлы в формате PDF');
      return;
    }

    const added: MergeItem[] = [];
    for (const file of pdfs) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const doc = await PDFDocument.load(bytes, {ignoreEncryption: true});
        added.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          size: file.size,
          lastModified: file.lastModified || Date.now(),
          pageCount: doc.getPageCount(),
          bytes,
        });
      } catch {
        onNotify(`Не удалось прочитать «${file.name}»`);
      }
    }

    if (added.length > 0) {
      setMergeItems((prev) => [...prev, ...added]);
    }
  };

  const handleLoadMergeSamples = async () => {
    const f1 = await createSamplePdf('SPEC-PART-A', 2, [0.92, 0.35, 0.05]);
    const f2 = await createSamplePdf('SPEC-PART-B', 3, [0.15, 0.15, 0.18]);
    await addMergeFiles([f1, f2]);
    onNotify('Загружены 2 тестовых PDF для склейки');
  };

  const moveMergeItem = (from: number, to: number) => {
    if (to < 0 || to >= mergeItems.length || from === to) return;
    setMergeItems((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };

  const handleMergeDownload = async () => {
    if (mergeItems.length < 2) {
      onNotify('Добавьте хотя бы два PDF-файла для склейки');
      return;
    }
    setIsMerging(true);
    try {
      const merged = await PDFDocument.create();
      for (const item of mergeItems) {
        const src = await PDFDocument.load(item.bytes, {ignoreEncryption: true});
        const copied = await merged.copyPages(src, src.getPageIndices());
        copied.forEach((p) => merged.addPage(p));
      }
      const outBytes = await merged.save();
      downloadBytesAsPdf(outBytes, 'verstak-merged.pdf');
      onNotify(`Готово: склеено ${merged.getPageCount()} стр. (${formatBytes(outBytes.length)})`);
    } catch {
      onNotify('Не удалось склеить PDF-файлы');
    } finally {
      setIsMerging(false);
    }
  };

  // --- Extract handlers ---
  const loadExtractPdf = async (file: File) => {
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      onNotify('Выберите файл в формате PDF');
      return;
    }

    const token = ++renderTokenRef.current;
    setIsRenderingThumbs(true);
    setThumbs([]);
    setRangeError(null);

    try {
      const rawBytes = new Uint8Array(await file.arrayBuffer());
      const libDoc = await PDFDocument.load(rawBytes, {ignoreEncryption: true});
      const pageCount = libDoc.getPageCount();
      setExtractDoc({name: file.name, size: file.size, bytes: rawBytes, pageCount});
      setSelectedPages([]);
      setRangeInput('');

      // Render thumbnails via pdfjs-dist using a separate copy so pdfjs worker transfer doesn't detach rawBytes
      const loadingTask = pdfjsLib.getDocument({data: rawBytes.slice()});
      const pdf = await loadingTask.promise;
      const rendered: PageThumb[] = [];

      for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
        if (renderTokenRef.current !== token) {
          await loadingTask.destroy();
          return;
        }
        const page = await pdf.getPage(pageNum);
        const viewport = page.getViewport({scale: 0.42});
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          await page.render({canvas, canvasContext: ctx, viewport}).promise;
          rendered.push({
            pageNumber: pageNum,
            dataUrl: canvas.toDataURL('image/jpeg', 0.8),
          });
        }
        page.cleanup();
        setThumbs([...rendered]);
      }
      await loadingTask.destroy();
    } catch (err) {
      console.error(err);
      onNotify('Не удалось открыть PDF-документ');
      setExtractDoc(null);
    } finally {
      if (renderTokenRef.current === token) {
        setIsRenderingThumbs(false);
      }
    }
  };

  const handleLoadExtractSample = async () => {
    const sample = await createSamplePdf('MANUAL-2026', 6, [0.92, 0.35, 0.05]);
    await loadExtractPdf(sample);
    onNotify('Загружен тестовый 6-страничный PDF');
  };

  const toggleExtractPage = (pageNum: number) => {
    setSelectedPages((prev) => {
      const exists = prev.includes(pageNum);
      const next = exists
        ? prev.filter((p) => p !== pageNum)
        : [...prev, pageNum].sort((a, b) => a - b);
      setRangeInput(formatPageRange(next));
      setRangeError(null);
      return next;
    });
  };

  const handleRangeChange = (value: string) => {
    setRangeInput(value);
    if (!extractDoc) return;
    const parsed = parsePageRange(value, extractDoc.pageCount);
    setRangeError(parsed.error);
    if (!parsed.error) {
      setSelectedPages(parsed.pages);
    }
  };

  const handleExtractDownload = async () => {
    if (!extractDoc || selectedPages.length === 0) {
      onNotify('Выберите хотя бы одну страницу');
      return;
    }
    setIsExtracting(true);
    try {
      const src = await PDFDocument.load(extractDoc.bytes, {ignoreEncryption: true});
      const out = await PDFDocument.create();
      const indices = selectedPages.map((p) => p - 1);
      const copied = await out.copyPages(src, indices);
      copied.forEach((p) => out.addPage(p));
      const outBytes = await out.save();
      const base = extractDoc.name.replace(/\.pdf$/i, '');
      downloadBytesAsPdf(outBytes, `${base}-pages-${formatPageRange(selectedPages).replace(/\s+/g, '')}.pdf`);
      onNotify(`Сохранено страниц: ${selectedPages.length} (${formatBytes(outBytes.length)})`);
    } catch {
      onNotify('Ошибка при сохранении выбранных страниц');
    } finally {
      setIsExtracting(false);
    }
  };

  const totalMergePages = mergeItems.reduce((sum, item) => sum + item.pageCount, 0);
  const totalMergeInputBytes = mergeItems.reduce((sum, item) => sum + item.size, 0);

  return (
    <div className="space-y-4">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Режим работы с PDF"
          className="inline-flex flex-wrap p-1 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] gap-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'photos'}
            onClick={() => setSubTab('photos')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[4px] transition-colors whitespace-nowrap ${
              subTab === 'photos'
                ? 'bg-[#EA580C] text-white'
                : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
            }`}
          >
            <ImagePlus className="w-3.5 h-3.5" strokeWidth={1.5} />
            Из фото
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'compress'}
            onClick={() => setSubTab('compress')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[4px] transition-colors whitespace-nowrap ${
              subTab === 'compress'
                ? 'bg-[#EA580C] text-white'
                : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
            }`}
          >
            <FileDown className="w-3.5 h-3.5" strokeWidth={1.5} />
            Сжать PDF
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'merge'}
            onClick={() => setSubTab('merge')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[4px] transition-colors whitespace-nowrap ${
              subTab === 'merge'
                ? 'bg-[#EA580C] text-white'
                : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
            }`}
          >
            <FilePlus2 className="w-3.5 h-3.5" strokeWidth={1.5} />
            Склеить
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'extract'}
            onClick={() => setSubTab('extract')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[4px] transition-colors whitespace-nowrap ${
              subTab === 'extract'
                ? 'bg-[#EA580C] text-white'
                : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
            }`}
          >
            <Scissors className="w-3.5 h-3.5" strokeWidth={1.5} />
            Вытащить страницы
          </button>
        </div>
      </div>

      {subTab === 'photos' && <PhotoToPdfPanel onNotify={onNotify} />}

      {subTab === 'compress' && <CompressPdfPanel onNotify={onNotify} />}

      {subTab === 'merge' && (
        <div className="space-y-4">
          {/* Merge Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingMerge(true);
            }}
            onDragLeave={() => setIsDraggingMerge(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingMerge(false);
              void addMergeFiles(Array.from(e.dataTransfer.files));
            }}
            className={`rounded-[10px] border border-dashed transition-colors ${
              isDraggingMerge
                ? 'border-[#EA580C] bg-[#EA580C]/5'
                : 'border-[#D4D4D8] dark:border-[#3F3F46] bg-[#FFFFFF] dark:bg-[#18181B]'
            } ${mergeItems.length > 0 ? 'p-4' : 'p-8 md:p-10'}`}
          >
            <input
              ref={mergeInputRef}
              type="file"
              multiple
              accept="application/pdf,.pdf"
              aria-label="Выбрать PDF-файлы для склейки"
              className="sr-only"
              onChange={(e) => {
                const list = e.target.files ? Array.from(e.target.files) : [];
                if (list.length) void addMergeFiles(list);
                e.target.value = '';
              }}
            />
            <div
              className={`flex flex-col ${
                mergeItems.length > 0
                  ? 'sm:flex-row sm:items-center sm:justify-between gap-3'
                  : 'items-center text-center gap-3'
              }`}
            >
              <div className={`flex items-center gap-3 ${mergeItems.length > 0 ? '' : 'flex-col'}`}>
                <div className="w-10 h-10 rounded-[8px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] flex items-center justify-center shrink-0">
                  <FilePlus2 className="w-5 h-5 text-[#EA580C]" strokeWidth={1.5} />
                </div>
                <div>
                  <p className="text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                    Перетащите несколько PDF сюда — соберём в один файл
                  </p>
                  <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                    Порядок можно менять перетаскиванием карточек или стрелками
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => mergeInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-[6px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-xs font-medium active:scale-[0.99] transition-colors whitespace-nowrap"
                >
                  Добавить PDF
                </button>
                <button
                  type="button"
                  onClick={() => void handleLoadMergeSamples()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors whitespace-nowrap"
                >
                  <FileInput className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.5} />
                  Тестовые PDF
                </button>
              </div>
            </div>
          </div>

          {/* Sortable PDF Cards */}
          {mergeItems.length > 0 && (
            <section
              aria-label="Порядок файлов для склейки"
              className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#27272A] flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="text-xs font-mono tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
                    Файлов: <strong className="text-[#18181B] dark:text-[#F4F4F5]">{mergeItems.length}</strong> ·
                    Страниц:{' '}
                    <strong className="text-[#18181B] dark:text-[#F4F4F5]">{totalMergePages}</strong> ·
                    Исходный:{' '}
                    <strong className="text-[#18181B] dark:text-[#F4F4F5]">{formatBytes(totalMergeInputBytes)}</strong>
                    {mergePreviewSize !== null && (
                      <>
                        {' → Итоговый: '}
                        <strong className="text-[#10B981]">{formatBytes(mergePreviewSize)}</strong>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        {mode: 'name-asc' as SequenceSortMode, icon: ArrowDownAZ, label: 'А→Я'},
                        {mode: 'name-desc' as SequenceSortMode, icon: ArrowUpZA, label: 'Я→А'},
                        {mode: 'reverse' as SequenceSortMode, icon: ArrowUpDown, label: 'Развернуть'},
                      ]
                    ).map((s) => {
                      const Icon = s.icon;
                      return (
                        <button
                          key={s.mode}
                          type="button"
                          onClick={() => setMergeItems((prev) => sortSequenceItems(prev, s.mode))}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-[11px] text-[#52525B] dark:text-[#A1A1AA] hover:border-[#EA580C] hover:text-[#18181B] dark:hover:text-[#F4F4F5]"
                        >
                          <Icon className="w-3 h-3" strokeWidth={1.5} />
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMergeItems([])}
                    className="px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] text-xs text-[#71717A] hover:text-red-500 transition-colors"
                  >
                    Очистить
                  </button>
                  <button
                    type="button"
                    disabled={mergeItems.length < 2 || isMerging}
                    onClick={() => void handleMergeDownload()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[6px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-xs font-medium disabled:opacity-40 active:scale-[0.99] transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                    {isMerging ? 'Сборка…' : 'Склеить и скачать PDF'}
                  </button>
                </div>
              </div>

              <ul className="divide-y divide-[#E4E4E7] dark:divide-[#27272A]">
                {mergeItems.map((item, idx) => (
                  <li
                    key={item.id}
                    draggable
                    onDragStart={() => setDragIndex(idx)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragIndex !== null && dragIndex !== idx) {
                        moveMergeItem(dragIndex, idx);
                        setDragIndex(idx);
                      }
                    }}
                    onDragEnd={() => setDragIndex(null)}
                    className={`px-4 py-3 flex items-center gap-3 transition-colors cursor-grab active:cursor-grabbing ${
                      dragIndex === idx ? 'bg-[#EA580C]/10' : 'hover:bg-[#F5F4F0]/60 dark:hover:bg-[#111113]/60'
                    }`}
                  >
                    <GripVertical className="w-4 h-4 text-[#71717A] shrink-0" strokeWidth={1.5} />
                    <span className="font-mono text-xs tabular-nums w-6 text-[#71717A] shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-[#18181B] dark:text-[#F4F4F5] truncate">
                        {item.name}
                      </div>
                      <div className="font-mono text-xs tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                        {item.pageCount} стр. · {formatBytes(item.size)}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveMergeItem(idx, idx - 1)}
                        aria-label={`Поднять ${item.name} выше`}
                        className="p-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] text-[#52525B] dark:text-[#A1A1AA] hover:border-[#EA580C] disabled:opacity-30"
                      >
                        <ArrowUp className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                      <button
                        type="button"
                        disabled={idx === mergeItems.length - 1}
                        onClick={() => moveMergeItem(idx, idx + 1)}
                        aria-label={`Опустить ${item.name} ниже`}
                        className="p-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] text-[#52525B] dark:text-[#A1A1AA] hover:border-[#EA580C] disabled:opacity-30"
                      >
                        <ArrowDown className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setMergeItems((prev) => prev.filter((p) => p.id !== item.id))}
                        aria-label={`Удалить ${item.name}`}
                        className="p-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] text-[#71717A] hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {subTab === 'extract' && (
        /* Extract Pages Mode */
        <div className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingExtract(true);
            }}
            onDragLeave={() => setIsDraggingExtract(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingExtract(false);
              const f = e.dataTransfer.files[0];
              if (f) void loadExtractPdf(f);
            }}
            className={`rounded-[10px] border border-dashed transition-colors ${
              isDraggingExtract
                ? 'border-[#EA580C] bg-[#EA580C]/5'
                : 'border-[#D4D4D8] dark:border-[#3F3F46] bg-[#FFFFFF] dark:bg-[#18181B]'
            } ${extractDoc ? 'p-4' : 'p-8 md:p-10'}`}
          >
            <input
              ref={extractInputRef}
              type="file"
              accept="application/pdf,.pdf"
              aria-label="Выбрать PDF для извлечения страниц"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void loadExtractPdf(f);
                e.target.value = '';
              }}
            />
            <div
              className={`flex flex-col ${
                extractDoc
                  ? 'sm:flex-row sm:items-center sm:justify-between gap-3'
                  : 'items-center text-center gap-3'
              }`}
            >
              <div className={`flex items-center gap-3 ${extractDoc ? '' : 'flex-col'}`}>
                <div className="w-10 h-10 rounded-[8px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] flex items-center justify-center shrink-0">
                  <Scissors className="w-5 h-5 text-[#EA580C]" strokeWidth={1.5} />
                </div>
                <div>
                  <p className="text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                    {extractDoc
                      ? `${extractDoc.name} · ${extractDoc.pageCount} стр. (${formatBytes(extractDoc.size)})`
                      : 'Перетащите PDF сюда, чтобы вытащить нужные страницы'}
                  </p>
                  <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                    Выбирайте страницы кликом по миниатюрам или введите диапазон вроде 1-3, 7
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => extractInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-[6px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-xs font-medium active:scale-[0.99] transition-colors whitespace-nowrap"
                >
                  {extractDoc ? 'Другой PDF' : 'Открыть PDF'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleLoadExtractSample()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors whitespace-nowrap"
                >
                  <FileInput className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.5} />
                  Тестовый PDF
                </button>
              </div>
            </div>
          </div>

          {extractDoc && (
            <section
              aria-label="Выбор страниц PDF"
              className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden"
            >
              {/* Range Toolbar */}
              <div className="p-4 border-b border-[#E4E4E7] dark:border-[#27272A] flex flex-col md:flex-row md:items-center gap-3 justify-between">
                <div className="flex flex-1 items-center gap-2.5">
                  <label
                    htmlFor="pdf-range"
                    className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] whitespace-nowrap"
                  >
                    Диапазон:
                  </label>
                  <input
                    id="pdf-range"
                    type="text"
                    value={rangeInput}
                    onChange={(e) => handleRangeChange(e.target.value)}
                    placeholder={`Например: 1-3, ${extractDoc.pageCount}`}
                    className="flex-1 max-w-xs h-8 px-2.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] font-mono text-xs text-[#18181B] dark:text-[#F4F4F5] focus:outline-none focus:border-[#EA580C]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const all = Array.from({length: extractDoc.pageCount}, (_, i) => i + 1);
                      setSelectedPages(all);
                      setRangeInput(formatPageRange(all));
                      setRangeError(null);
                    }}
                    className="px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] text-xs text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] whitespace-nowrap"
                  >
                    Все
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPages([]);
                      setRangeInput('');
                      setRangeError(null);
                    }}
                    className="px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] text-xs text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] whitespace-nowrap"
                  >
                    Сброс
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="font-mono text-xs tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
                    Исходный: <strong className="text-[#18181B] dark:text-[#F4F4F5]">{formatBytes(extractDoc.size)}</strong>
                    {extractPreviewSize !== null && (
                      <>
                        {' → Итоговый: '}
                        <strong className="text-[#10B981]">{formatBytes(extractPreviewSize)}</strong>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={selectedPages.length === 0 || Boolean(rangeError) || isExtracting}
                    onClick={() => void handleExtractDownload()}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[6px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-xs font-medium disabled:opacity-40 active:scale-[0.99] transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                    {isExtracting
                      ? 'Сохранение…'
                      : `Сохранить PDF (${selectedPages.length} стр.)`}
                  </button>
                </div>
              </div>

              {rangeError && (
                <div className="px-4 py-2 bg-red-500/10 border-b border-red-500/30 text-xs font-mono text-red-500">
                  {rangeError}
                </div>
              )}

              {/* Thumbnails Grid */}
              <div className="p-4">
                {isRenderingThumbs && thumbs.length === 0 ? (
                  <div className="py-10 text-center text-xs font-mono text-[#71717A]">
                    Рендеринг миниатюр страниц…
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                    {thumbs.map((thumb) => {
                      const isSelected = selectedPages.includes(thumb.pageNumber);
                      return (
                        <button
                          key={thumb.pageNumber}
                          type="button"
                          onClick={() => toggleExtractPage(thumb.pageNumber)}
                          aria-pressed={isSelected}
                          aria-label={`Страница ${thumb.pageNumber}`}
                          className={`group relative rounded-[8px] border p-2 text-left transition-colors active:scale-[0.99] ${
                            isSelected
                              ? 'border-[#EA580C] bg-[#EA580C]/10'
                              : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] hover:border-[#EA580C]/60'
                          }`}
                        >
                          <div className="relative aspect-[3/4] w-full overflow-hidden rounded-[4px] bg-white border border-[#E4E4E7] dark:border-[#27272A]">
                            <img
                              src={thumb.dataUrl}
                              alt={`Страница ${thumb.pageNumber}`}
                              className="w-full h-full object-contain"
                            />
                            {isSelected && (
                              <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-[4px] bg-[#EA580C] text-white flex items-center justify-center">
                                <Check className="w-3.5 h-3.5" strokeWidth={2} />
                              </span>
                            )}
                          </div>
                          <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] tabular-nums">
                            <span
                              className={
                                isSelected
                                  ? 'text-[#EA580C] font-semibold'
                                  : 'text-[#52525B] dark:text-[#A1A1AA]'
                              }
                            >
                              Стр. {thumb.pageNumber}
                            </span>
                            {isSelected && (
                              <span className="text-[10px] text-[#EA580C]">Выбрано</span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
