import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {PDFDocument} from 'pdf-lib';
import {
  ArrowDown,
  ArrowDownAZ,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  ArrowUpZA,
  Download,
  FileInput,
  GripVertical,
  ImagePlus,
  RotateCw,
  Search,
  Trash2,
} from 'lucide-react';
import {calcSavingsPercent, formatBytes} from '../../utils/format';
import {
  computeImagePdfPlacement,
  sortSequenceItems,
  type PdfOrientation,
  type PdfPageFormat,
  type SequenceSortMode,
} from '../../utils/pdfSequence';
import {getPhotoCompressionParams} from '../../utils/compression';

interface PhotoItem {
  id: string;
  name: string;
  size: number;
  lastModified: number;
  file: File;
  url: string;
  width: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
  included: boolean;
}

interface PhotoToPdfPanelProps {
  onNotify: (msg: string) => void;
}

async function decodePhotoMeta(file: File): Promise<{url: string; width: number; height: number}> {
  const url = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({url, width: img.naturalWidth, height: img.naturalHeight});
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Не удалось прочитать изображение'));
    };
    img.src = url;
  });
}

async function renderPhotoForPdf(
  item: PhotoItem,
  compression: number,
): Promise<{bytes: Uint8Array; kind: 'jpg' | 'png'; width: number; height: number}> {
  const params = getPhotoCompressionParams(compression);

  // At 0% compression with no rotation, embed original JPEG/PNG bytes directly without re-encoding
  if (
    params.preserveOriginal &&
    item.rotation === 0 &&
    (item.file.type === 'image/jpeg' || item.file.type === 'image/png')
  ) {
    const raw = new Uint8Array(await item.file.arrayBuffer());
    return {
      bytes: raw,
      kind: item.file.type === 'image/png' ? 'png' : 'jpg',
      width: item.width,
      height: item.height,
    };
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Ошибка чтения фото'));
    el.src = item.url;
  });

  const swap = item.rotation === 90 || item.rotation === 270;
  const rawW = swap ? img.naturalHeight : img.naturalWidth;
  const rawH = swap ? img.naturalWidth : img.naturalHeight;
  const scale = Math.min(1, params.maxDim / Math.max(rawW, rawH));

  const outW = Math.max(1, Math.round(rawW * scale));
  const outH = Math.max(1, Math.round(rawH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D недоступен');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, outW, outH);
  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((item.rotation * Math.PI) / 180);
  const drawW = swap ? outH : outW;
  const drawH = swap ? outW : outH;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  const useLosslessPng = params.preserveOriginal && item.file.type === 'image/png';
  const mime = useLosslessPng ? 'image/png' : 'image/jpeg';

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Не удалось закодировать фото'))),
      mime,
      useLosslessPng ? undefined : params.quality,
    );
  });

  const encodedBytes = new Uint8Array(await blob.arrayBuffer());

  // Never bloat an unrotated JPEG when compressing lightly
  if (
    !useLosslessPng &&
    item.rotation === 0 &&
    item.file.type === 'image/jpeg' &&
    encodedBytes.length >= item.file.size
  ) {
    return {
      bytes: new Uint8Array(await item.file.arrayBuffer()),
      kind: 'jpg',
      width: item.width,
      height: item.height,
    };
  }

  return {
    bytes: encodedBytes,
    kind: useLosslessPng ? 'png' : 'jpg',
    width: outW,
    height: outH,
  };
}

async function buildPhotosPdfBytes(
  items: PhotoItem[],
  options: {format: PdfPageFormat; orientation: PdfOrientation; marginMm: number; compression: number},
  isCancelled: () => boolean,
): Promise<Uint8Array | null> {
  const doc = await PDFDocument.create();
  const marginPt = (options.marginMm / 25.4) * 72;

  for (const item of items) {
    if (isCancelled()) return null;
    const rendered = await renderPhotoForPdf(item, options.compression);
    if (isCancelled()) return null;
    const embedded =
      rendered.kind === 'png'
        ? await doc.embedPng(rendered.bytes)
        : await doc.embedJpg(rendered.bytes);
    const box = computeImagePdfPlacement(
      rendered.width,
      rendered.height,
      options.format,
      options.orientation,
      marginPt,
    );
    const page = doc.addPage([box.pageWidth, box.pageHeight]);
    page.drawImage(embedded, {
      x: box.drawX,
      y: box.drawY,
      width: box.drawWidth,
      height: box.drawHeight,
    });
  }

  if (isCancelled()) return null;
  return doc.save({useObjectStreams: true});
}

async function createSamplePhotos(): Promise<File[]> {
  const specs = [
    {
      name: 'scan_10_notes.png',
      w: 900,
      h: 1200,
      accent: '#10B981',
      label: 'ЛИСТ 10 — СХЕМА',
      modified: Date.now() - 1000 * 60 * 2,
    },
    {
      name: 'scan_2_passport.png',
      w: 1200,
      h: 820,
      accent: '#EA580C',
      label: 'ЛИСТ 02 — ЧЕРТЁЖ',
      modified: Date.now() - 1000 * 60 * 15,
    },
    {
      name: 'scan_1_cover.png',
      w: 900,
      h: 1200,
      accent: '#18181B',
      label: 'ЛИСТ 01 — ОБЛОЖКА',
      modified: Date.now() - 1000 * 60 * 30,
    },
  ];

  const files: File[] = [];
  for (const spec of specs) {
    const canvas = document.createElement('canvas');
    canvas.width = spec.w;
    canvas.height = spec.h;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#F5F4F0';
    ctx.fillRect(0, 0, spec.w, spec.h);

    ctx.strokeStyle = '#D4D4D8';
    ctx.lineWidth = 2;
    ctx.strokeRect(48, 48, spec.w - 96, spec.h - 96);

    ctx.fillStyle = spec.accent;
    ctx.fillRect(48, 48, spec.w - 96, 110);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 34px sans-serif';
    ctx.fillText(spec.label, 84, 114);

    // Photographic textured block so sample photos compress realistically like real scans/photos
    const photoX = 84;
    const photoY = 190;
    const photoW = spec.w - 168;
    const photoH = Math.min(380, spec.h - 320);
    const imgData = ctx.createImageData(photoW, photoH);
    let seed = spec.w * 31 + spec.h * 17;
    for (let k = 0; k < imgData.data.length; k += 4) {
      seed = (seed * 16807) % 2147483647;
      const px = ((k / 4) % photoW) / photoW;
      const py = Math.floor(k / 4 / photoW) / photoH;
      const wave = 145 + Math.sin(px * 16) * Math.cos(py * 12) * 55;
      const grain = (seed % 44) - 22;
      const v = Math.max(15, Math.min(245, wave + grain));
      imgData.data[k] = v;
      imgData.data[k + 1] = Math.min(255, v * 0.94);
      imgData.data[k + 2] = Math.min(255, v * 0.88);
      imgData.data[k + 3] = 255;
    }
    ctx.putImageData(imgData, photoX, photoY);

    ctx.fillStyle = '#E4E4E7';
    for (let i = 0; i < 4; i++) {
      const y = photoY + photoH + 36 + i * 74;
      if (y + 38 < spec.h - 60) {
        ctx.fillRect(84, y, spec.w - 168 - (i % 2) * 90, 34);
      }
    }

    const blob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b!), 'image/png'),
    );
    files.push(
      new File([blob], spec.name, {type: 'image/png', lastModified: spec.modified}),
    );
  }
  return files;
}

export function PhotoToPdfPanel({onNotify}: PhotoToPdfPanelProps) {
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [format, setFormat] = useState<PdfPageFormat>('a4');
  const [orientation, setOrientation] = useState<PdfOrientation>('auto');
  const [marginMm, setMarginMm] = useState<0 | 10 | 20>(10);
  const [compression, setCompression] = useState<number>(25);
  const [orientFilter, setOrientFilter] = useState<'all' | 'portrait' | 'landscape'>('all');
  const [nameFilter, setNameFilter] = useState('');
  const [activeSort, setActiveSort] = useState<SequenceSortMode | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const [isCalculating, setIsCalculating] = useState(false);
  const [livePdf, setLivePdf] = useState<{bytes: Uint8Array; size: number} | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const photosRef = useRef<PhotoItem[]>([]);
  const buildRunRef = useRef(0);
  photosRef.current = photos;

  useEffect(() => {
    return () => {
      buildRunRef.current++;
      photosRef.current.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, []);

  const addPhotoFiles = useCallback(
    async (fileList: File[]) => {
      const valid = fileList.filter((f) => f.type.startsWith('image/'));
      if (valid.length === 0) {
        onNotify('Добавьте изображения: PNG, JPG, WebP или AVIF');
        return;
      }

      const added: PhotoItem[] = [];
      for (const file of valid) {
        try {
          const meta = await decodePhotoMeta(file);
          added.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            name: file.name || `photo-${added.length + 1}.png`,
            size: file.size,
            lastModified: file.lastModified || Date.now(),
            file,
            url: meta.url,
            width: meta.width,
            height: meta.height,
            rotation: 0,
            included: true,
          });
        } catch {
          onNotify(`Не удалось открыть «${file.name}»`);
        }
      }

      if (added.length > 0) {
        setPhotos((prev) => [...prev, ...added]);
      }
    },
    [onNotify],
  );

  // Support Ctrl+V paste of photos directly into PDF creator
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith('image/')) {
          const f = items[i].getAsFile();
          if (f) {
            const ext = f.type.split('/')[1] || 'png';
            files.push(new File([f], f.name || `clipboard-${Date.now()}.${ext}`, {type: f.type}));
          }
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        void addPhotoFiles(files);
        onNotify(`Добавлено фото из буфера: ${files.length}`);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addPhotoFiles, onNotify]);

  const applySort = (mode: SequenceSortMode) => {
    setPhotos((prev) => sortSequenceItems(prev, mode));
    setActiveSort(mode);
  };

  const visiblePhotos = useMemo(() => {
    const q = nameFilter.trim().toLocaleLowerCase('ru-RU');
    return photos.filter((p) => {
      const effectiveW = p.rotation === 90 || p.rotation === 270 ? p.height : p.width;
      const effectiveH = p.rotation === 90 || p.rotation === 270 ? p.width : p.height;
      if (orientFilter === 'portrait' && effectiveW > effectiveH) return false;
      if (orientFilter === 'landscape' && effectiveH >= effectiveW) return false;
      if (q && !p.name.toLocaleLowerCase('ru-RU').includes(q)) return false;
      return true;
    });
  }, [photos, orientFilter, nameFilter]);

  const includedSequence = useMemo(
    () => visiblePhotos.filter((p) => p.included),
    [visiblePhotos],
  );

  const sourceTotalBytes = useMemo(
    () => includedSequence.reduce((acc, p) => acc + p.size, 0),
    [includedSequence],
  );

  const sequenceSignature = useMemo(
    () => includedSequence.map((p) => `${p.id}:${p.rotation}`).join('|'),
    [includedSequence],
  );

  // Live debounced build so source -> final PDF size updates immediately on every change
  useEffect(() => {
    if (includedSequence.length === 0) {
      setLivePdf(null);
      setIsCalculating(false);
      return;
    }

    const currentRun = ++buildRunRef.current;
    const isCancelled = () => buildRunRef.current !== currentRun;
    const snapshot = [...includedSequence];

    const timer = window.setTimeout(async () => {
      if (isCancelled()) return;
      setIsCalculating(true);
      try {
        const bytes = await buildPhotosPdfBytes(
          snapshot,
          {format, orientation, marginMm, compression},
          isCancelled,
        );
        if (!isCancelled() && bytes) {
          setLivePdf({bytes, size: bytes.length});
        }
      } catch {
        if (!isCancelled()) {
          setLivePdf(null);
        }
      } finally {
        if (!isCancelled()) {
          setIsCalculating(false);
        }
      }
    }, 220);

    return () => {
      window.clearTimeout(timer);
      buildRunRef.current++;
    };
  }, [sequenceSignature, format, orientation, marginMm, compression]);

  const movePhotoById = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    setPhotos((prev) => {
      const fromIdx = prev.findIndex((p) => p.id === fromId);
      const toIdx = prev.findIndex((p) => p.id === toId);
      if (fromIdx < 0 || toIdx < 0) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
    setActiveSort(null);
  };

  const stepPhoto = (id: string, delta: -1 | 1) => {
    setPhotos((prev) => {
      const idx = prev.findIndex((p) => p.id === id);
      const target = idx + delta;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
    setActiveSort(null);
  };

  const rotatePhoto = (id: string) => {
    setPhotos((prev) =>
      prev.map((p) =>
        p.id === id ? {...p, rotation: ((p.rotation + 90) % 360) as 0 | 90 | 180 | 270} : p,
      ),
    );
  };

  const toggleInclude = (id: string) => {
    setPhotos((prev) => prev.map((p) => (p.id === id ? {...p, included: !p.included} : p)));
  };

  const removePhoto = (id: string) => {
    setPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((p) => p.id !== id);
    });
  };

  const handleLoadSamples = async () => {
    const samples = await createSamplePhotos();
    await addPhotoFiles(samples);
    onNotify('Добавлены 3 тестовых фото');
  };

  const handleDownloadPdf = async () => {
    if (includedSequence.length === 0) {
      onNotify('Отметьте хотя бы одно фото для сборки PDF');
      return;
    }

    let bytes = livePdf?.bytes ?? null;
    if (!bytes || isCalculating) {
      setIsCalculating(true);
      try {
        bytes = await buildPhotosPdfBytes(
          includedSequence,
          {format, orientation, marginMm, compression},
          () => false,
        );
        if (bytes) setLivePdf({bytes, size: bytes.length});
      } catch {
        onNotify('Не удалось собрать PDF из выбранных изображений');
        return;
      } finally {
        setIsCalculating(false);
      }
    }

    if (!bytes) return;

    const blob = new Blob([bytes.slice().buffer], {type: 'application/pdf'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `verstak-photos-${includedSequence.length}.pdf`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);

    onNotify(`Готово: собран PDF из ${includedSequence.length} фото (${formatBytes(bytes.length)})`);
  };

  const deltaPct =
    livePdf && sourceTotalBytes > 0 ? calcSavingsPercent(sourceTotalBytes, livePdf.size) : 0;

  return (
    <div className="space-y-4">
      {/* Page Layout & Quality Controls */}
      <section
        aria-label="Параметры создания PDF из фото"
        className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] p-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4 items-end">
          {/* Page Format */}
          <div className="lg:col-span-3">
            <span className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
              Размер листа
            </span>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113]">
              {(
                [
                  {id: 'a4', label: 'A4'},
                  {id: 'fit', label: 'По фото'},
                  {id: 'letter', label: 'Letter'},
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFormat(f.id)}
                  className={`py-1.5 text-xs font-medium rounded-[4px] transition-colors whitespace-nowrap ${
                    format === f.id
                      ? 'bg-[#EA580C] text-white'
                      : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Orientation */}
          <div className="lg:col-span-3">
            <span className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
              Ориентация
            </span>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113]">
              {(
                [
                  {id: 'auto', label: 'Авто'},
                  {id: 'portrait', label: 'Книжн.'},
                  {id: 'landscape', label: 'Альбом.'},
                ] as const
              ).map((o) => (
                <button
                  key={o.id}
                  type="button"
                  disabled={format === 'fit'}
                  onClick={() => setOrientation(o.id)}
                  className={`py-1.5 text-xs font-medium rounded-[4px] transition-colors disabled:opacity-40 whitespace-nowrap ${
                    orientation === o.id
                      ? 'bg-[#EA580C] text-white'
                      : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {/* Margins */}
          <div className="lg:col-span-3">
            <span className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
              Поля страницы
            </span>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113]">
              {([0, 10, 20] as const).map((mm) => (
                <button
                  key={mm}
                  type="button"
                  onClick={() => setMarginMm(mm)}
                  className={`py-1.5 text-xs font-mono font-medium rounded-[4px] transition-colors ${
                    marginMm === mm
                      ? 'bg-[#EA580C] text-white'
                      : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                  }`}
                >
                  {mm === 0 ? '0 мм' : `${mm} мм`}
                </button>
              ))}
            </div>
          </div>

          {/* Photo Compression Level (0% = original, 100% = max compression) */}
          <div className="lg:col-span-3">
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="pdf-photo-compression"
                className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]"
              >
                Сжатие фото
              </label>
              <span className="font-mono text-xs font-semibold tabular-nums text-[#18181B] dark:text-[#F4F4F5]">
                {compression === 0 ? '0% (оригинал)' : `${compression}%`}
              </span>
            </div>
            <input
              id="pdf-photo-compression"
              type="range"
              min={0}
              max={100}
              value={compression}
              onChange={(e) => setCompression(Number(e.target.value))}
              className="w-full h-9 cursor-pointer"
            />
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
          void addPhotoFiles(Array.from(e.dataTransfer.files));
        }}
        className={`rounded-[10px] border border-dashed transition-colors ${
          isDraggingOver
            ? 'border-[#EA580C] bg-[#EA580C]/5'
            : 'border-[#D4D4D8] dark:border-[#3F3F46] bg-[#FFFFFF] dark:bg-[#18181B]'
        } ${photos.length > 0 ? 'p-4' : 'p-8 md:p-10'}`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp,image/avif"
          aria-label="Добавить фотографии для создания PDF"
          className="sr-only"
          onChange={(e) => {
            const list = e.target.files ? Array.from(e.target.files) : [];
            if (list.length) void addPhotoFiles(list);
            e.target.value = '';
          }}
        />
        <div
          className={`flex flex-col ${
            photos.length > 0
              ? 'sm:flex-row sm:items-center sm:justify-between gap-3'
              : 'items-center text-center gap-3'
          }`}
        >
          <div className={`flex items-center gap-3 ${photos.length > 0 ? '' : 'flex-col'}`}>
            <div className="w-10 h-10 rounded-[8px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] flex items-center justify-center shrink-0">
              <ImagePlus className="w-5 h-5 text-[#EA580C]" strokeWidth={1.5} />
            </div>
            <div>
              <p className="text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                Перетащите фотки сюда или вставьте из буфера (Ctrl+V)
              </p>
              <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                Настройте порядок карточками или фильтром последовательности — итоговый размер PDF виден сразу
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3.5 py-2 rounded-[6px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-xs font-medium active:scale-[0.99] transition-colors whitespace-nowrap"
            >
              Добавить фото
            </button>
            <button
              type="button"
              onClick={() => void handleLoadSamples()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors whitespace-nowrap"
            >
              <FileInput className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.5} />
              Тестовые фото
            </button>
          </div>
        </div>
      </div>

      {/* Live Source -> Final PDF Size Bar + Sequence Filter */}
      {photos.length > 0 && (
        <section
          aria-label="Фильтр последовательности и порядок страниц"
          className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden"
        >
          {/* Live Size Readout + Primary Download */}
          <div
            data-testid="photo-pdf-size-bar"
            className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
              <div>
                <span className="text-[#71717A] dark:text-[#A1A1AA]">Исходный размер: </span>
                <strong className="text-[#18181B] dark:text-[#F4F4F5]">
                  {formatBytes(sourceTotalBytes)}
                </strong>
              </div>
              <ArrowRight className="w-3.5 h-3.5 text-[#71717A]" strokeWidth={1.5} />
              <div>
                <span className="text-[#71717A] dark:text-[#A1A1AA]">Итоговый PDF: </span>
                <strong
                  data-testid="photo-pdf-final-size"
                  className={
                    isCalculating
                      ? 'text-[#71717A]'
                      : livePdf && deltaPct > 0
                        ? 'text-[#10B981]'
                        : 'text-[#18181B] dark:text-[#F4F4F5]'
                  }
                >
                  {isCalculating
                    ? 'расчёт…'
                    : livePdf
                      ? formatBytes(livePdf.size)
                      : '—'}
                </strong>
                {!isCalculating && livePdf && sourceTotalBytes > 0 && (
                  <span
                    className={`ml-1.5 ${
                      deltaPct >= 0 ? 'text-[#10B981]' : 'text-[#EA580C]'
                    }`}
                  >
                    ({deltaPct >= 0 ? `−${deltaPct}%` : `+${Math.abs(deltaPct)}%`})
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  photos.forEach((p) => URL.revokeObjectURL(p.url));
                  setPhotos([]);
                  setLivePdf(null);
                }}
                className="px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-xs text-[#71717A] hover:text-red-500 transition-colors"
              >
                Очистить
              </button>
              <button
                type="button"
                disabled={includedSequence.length === 0 || isCalculating}
                onClick={() => void handleDownloadPdf()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[6px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-xs font-medium disabled:opacity-40 active:scale-[0.99] transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                {isCalculating
                  ? 'Сборка PDF…'
                  : `Скачать PDF (${includedSequence.length} стр.)`}
              </button>
            </div>
          </div>

          {/* Sequence Filter Toolbar */}
          <div className="p-3.5 border-b border-[#E4E4E7] dark:border-[#27272A] space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mr-1">
                Последовательность:
              </span>
              <button
                type="button"
                onClick={() => applySort('name-asc')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border text-xs transition-colors ${
                  activeSort === 'name-asc'
                    ? 'border-[#EA580C] bg-[#EA580C] text-white'
                    : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C]'
                }`}
              >
                <ArrowDownAZ className="w-3.5 h-3.5" strokeWidth={1.5} />
                Имя А→Я
              </button>
              <button
                type="button"
                onClick={() => applySort('name-desc')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border text-xs transition-colors ${
                  activeSort === 'name-desc'
                    ? 'border-[#EA580C] bg-[#EA580C] text-white'
                    : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C]'
                }`}
              >
                <ArrowUpZA className="w-3.5 h-3.5" strokeWidth={1.5} />
                Имя Я→А
              </button>
              <button
                type="button"
                onClick={() => applySort('date-desc')}
                className={`px-2.5 py-1 rounded-[6px] border text-xs transition-colors ${
                  activeSort === 'date-desc'
                    ? 'border-[#EA580C] bg-[#EA580C] text-white'
                    : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C]'
                }`}
              >
                Сначала новые
              </button>
              <button
                type="button"
                onClick={() => applySort('size-desc')}
                className={`px-2.5 py-1 rounded-[6px] border text-xs transition-colors ${
                  activeSort === 'size-desc'
                    ? 'border-[#EA580C] bg-[#EA580C] text-white'
                    : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C]'
                }`}
              >
                По размеру
              </button>
              <button
                type="button"
                onClick={() => applySort('reverse')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors"
              >
                <ArrowUpDown className="w-3.5 h-3.5" strokeWidth={1.5} />
                Развернуть
              </button>
            </div>

            {/* Sub-filter row: orientation filter + filename filter */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E4E4E7]/70 dark:border-[#27272A]/70">
              <div className="inline-flex p-0.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113]">
                {(
                  [
                    {id: 'all', label: `Все (${photos.length})`},
                    {id: 'portrait', label: 'Книжные'},
                    {id: 'landscape', label: 'Альбомные'},
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setOrientFilter(f.id)}
                    className={`px-2 py-1 text-[11px] font-medium rounded-[4px] transition-colors ${
                      orientFilter === f.id
                        ? 'bg-[#EA580C] text-white'
                        : 'text-[#52525B] dark:text-[#A1A1AA]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="relative flex-1 min-w-[180px] max-w-xs">
                <Search
                  className="w-3.5 h-3.5 text-[#71717A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  strokeWidth={1.5}
                />
                <input
                  type="text"
                  value={nameFilter}
                  onChange={(e) => setNameFilter(e.target.value)}
                  placeholder="Фильтр по имени файла…"
                  aria-label="Фильтр фотографий по имени"
                  className="w-full h-7 pl-8 pr-2.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs font-mono text-[#18181B] dark:text-[#F4F4F5] focus:outline-none focus:border-[#EA580C]"
                />
              </div>

              <span className="text-[11px] font-mono tabular-nums text-[#71717A] dark:text-[#A1A1AA] ml-auto">
                В итоговый PDF войдёт: {includedSequence.length} из {photos.length}
              </span>
            </div>
          </div>

          {/* Draggable Photo Cards Grid */}
          {visiblePhotos.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#71717A] dark:text-[#A1A1AA]">
              По выбранному фильтру фотографий нет
            </div>
          ) : (
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {visiblePhotos.map((item) => {
                const pageOrder = includedSequence.findIndex((p) => p.id === item.id) + 1;
                const fullIdx = photos.findIndex((p) => p.id === item.id);
                return (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={() => setDragId(item.id)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragId && dragId !== item.id) {
                        movePhotoById(dragId, item.id);
                      }
                    }}
                    onDragEnd={() => setDragId(null)}
                    data-testid="photo-sequence-card"
                    className={`rounded-[8px] border p-2.5 flex flex-col gap-2 transition-colors cursor-grab active:cursor-grabbing ${
                      !item.included
                        ? 'opacity-50 border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0]/50 dark:bg-[#111113]/50'
                        : dragId === item.id
                          ? 'border-[#EA580C] bg-[#EA580C]/10'
                          : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <GripVertical className="w-3.5 h-3.5 text-[#71717A]" strokeWidth={1.5} />
                        <span className="font-mono text-xs font-semibold tabular-nums text-[#EA580C]">
                          {pageOrder > 0 ? `#${String(pageOrder).padStart(2, '0')}` : 'Пропуск'}
                        </span>
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-[#52525B] dark:text-[#A1A1AA] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={item.included}
                          onChange={() => toggleInclude(item.id)}
                          className="w-3.5 h-3.5 accent-[#EA580C]"
                        />
                        <span>В PDF</span>
                      </label>
                    </div>

                    <div className="relative h-36 rounded-[6px] overflow-hidden border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] flex items-center justify-center">
                      <img
                        src={item.url}
                        alt={item.name}
                        draggable={false}
                        style={{transform: `rotate(${item.rotation}deg)`}}
                        className="max-h-full max-w-full object-contain transition-transform"
                      />
                    </div>

                    <div className="min-w-0">
                      <div
                        title={item.name}
                        className="text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] truncate"
                      >
                        {item.name}
                      </div>
                      <div className="font-mono text-[11px] tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                        {item.width}×{item.height} · {formatBytes(item.size)}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-1 pt-1 border-t border-[#E4E4E7] dark:border-[#27272A]">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={fullIdx <= 0}
                          onClick={() => stepPhoto(item.id, -1)}
                          aria-label={`Переместить ${item.name} раньше`}
                          className="p-1 rounded-[4px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[#52525B] dark:text-[#A1A1AA] hover:border-[#EA580C] disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </button>
                        <button
                          type="button"
                          disabled={fullIdx >= photos.length - 1}
                          onClick={() => stepPhoto(item.id, 1)}
                          aria-label={`Переместить ${item.name} позже`}
                          className="p-1 rounded-[4px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[#52525B] dark:text-[#A1A1AA] hover:border-[#EA580C] disabled:opacity-30"
                        >
                          <ArrowDown className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </button>
                        <button
                          type="button"
                          onClick={() => rotatePhoto(item.id)}
                          aria-label={`Повернуть ${item.name} на 90 градусов`}
                          className="p-1 rounded-[4px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[#52525B] dark:text-[#A1A1AA] hover:border-[#EA580C]"
                        >
                          <RotateCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => removePhoto(item.id)}
                        aria-label={`Удалить ${item.name}`}
                        className="p-1 rounded-[4px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[#71717A] hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
