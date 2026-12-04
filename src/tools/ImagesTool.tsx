import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import JSZip from 'jszip';
import {
  Archive,
  Download,
  ImagePlus,
  Layers,
  Trash2,
  ZoomIn,
  ZoomOut,
  MoveHorizontal,
  FileInput,
} from 'lucide-react';
import {
  calcSavingsPercent,
  formatBytes,
  formatSavingsSummary,
  replaceFileExtension,
} from '../utils/format';
import {compressionToQuality} from '../utils/compression';

type OutputFormat = 'image/webp' | 'image/jpeg' | 'image/png';

interface ProcessedImage {
  id: string;
  name: string;
  originalFile: File;
  originalUrl: string;
  originalSize: number;
  originalWidth: number;
  originalHeight: number;
  compressedBlob: Blob | null;
  compressedUrl: string | null;
  compressedSize: number;
  compressedWidth: number;
  compressedHeight: number;
  outputName: string;
  status: 'processing' | 'done' | 'error';
  error?: string;
}

interface ImagesToolProps {
  onNotify: (msg: string) => void;
  sampleSignal?: number;
}

const FORMAT_LABELS: Record<OutputFormat, {label: string; ext: string}> = {
  'image/webp': {label: 'WebP', ext: 'webp'},
  'image/jpeg': {label: 'JPEG', ext: 'jpg'},
  'image/png': {label: 'PNG', ext: 'png'},
};

async function decodeImageDimensions(file: File): Promise<{img: HTMLImageElement; url: string}> {
  const url = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({img, url});
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Не удалось декодировать изображение'));
    };
    img.src = url;
  });
}

async function compressSingleImage(
  file: File,
  url: string,
  options: {
    format: OutputFormat;
    compression: number;
    maxWidth: number | null;
    stripExif: boolean;
  },
): Promise<{blob: Blob; width: number; height: number; outputName: string}> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Ошибка чтения изображения'));
    el.src = url;
  });

  const targetWidth =
    options.maxWidth && options.maxWidth > 0 && img.naturalWidth > options.maxWidth
      ? options.maxWidth
      : img.naturalWidth;
  const scale = targetWidth / img.naturalWidth;
  const targetHeight = Math.max(1, Math.round(img.naturalHeight * scale));
  const ext = FORMAT_LABELS[options.format].ext;
  const outputName = replaceFileExtension(file.name, ext);

  // At 0% compression with same format/size (and EXIF preserved or already stripped), keep original blob
  if (
    !options.stripExif &&
    file.type === options.format &&
    options.compression === 0 &&
    targetWidth === img.naturalWidth
  ) {
    return {
      blob: file,
      width: img.naturalWidth,
      height: img.naturalHeight,
      outputName,
    };
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D недоступен');

  if (options.format === 'image/jpeg') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const encoderQuality = compressionToQuality(options.compression, 0.1, 0.98);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Не удалось сжать изображение'));
      },
      options.format,
      options.format === 'image/png' ? undefined : encoderQuality,
    );
  });

  return {blob, width: targetWidth, height: targetHeight, outputName};
}

async function createDemoSampleFile(): Promise<File> {
  const w = 1200;
  const h = 800;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Warm architectural industrial calibration scene
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#18181B');
  bg.addColorStop(0.55, '#27272A');
  bg.addColorStop(1, '#111113');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Technical calibration grid
  ctx.strokeStyle = 'rgba(244, 244, 245, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= w; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Braun-style dial plate
  ctx.fillStyle = '#F5F4F0';
  ctx.beginPath();
  ctx.roundRect(120, 120, 460, 560, 16);
  ctx.fill();

  // Concentric calibration rings
  ctx.strokeStyle = '#18181B';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(350, 360, 150, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#EA580C';
  ctx.beginPath();
  ctx.arc(350, 360, 58, 0, Math.PI * 2);
  ctx.fill();

  // Tick marks around dial
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const r1 = i % 5 === 0 ? 124 : 136;
    const r2 = 148;
    ctx.strokeStyle = i % 15 === 0 ? '#EA580C' : '#18181B';
    ctx.lineWidth = i % 5 === 0 ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(350 + Math.cos(a) * r1, 360 + Math.sin(a) * r1);
    ctx.lineTo(350 + Math.cos(a) * r2, 360 + Math.sin(a) * r2);
    ctx.stroke();
  }

  // Right side color & luminance bars + fine noise texture for realistic compression delta
  const bars = ['#F4F4F5', '#D4D4D8', '#A1A1AA', '#52525B', '#EA580C', '#10B981'];
  bars.forEach((color, idx) => {
    ctx.fillStyle = color;
    ctx.fillRect(660 + idx * 72, 120, 60, 260);
  });

  // High-frequency film grain strip to showcase compression quality
  const imgData = ctx.getImageData(660, 420, 420, 260);
  let seed = 1337;
  for (let i = 0; i < imgData.data.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    const px = ((i / 4) % 420) / 420;
    const py = Math.floor(i / 4 / 420) / 260;
    const wave = Math.sin(px * 45) * Math.cos(py * 30) * 60 + 128;
    const noise = ((seed % 70) - 35);
    imgData.data[i] = Math.max(0, Math.min(255, wave + noise));
    imgData.data[i + 1] = Math.max(0, Math.min(255, wave * 0.85 + noise));
    imgData.data[i + 2] = Math.max(0, Math.min(255, wave * 0.7 + noise));
    imgData.data[i + 3] = 255;
  }
  ctx.putImageData(imgData, 660, 420);

  ctx.fillStyle = '#18181B';
  ctx.font = '600 26px sans-serif';
  ctx.fillText('КАЛИБРОВКА 1200×800', 160, 620);

  const blob = await new Promise<Blob>((resolve) =>
    canvas.toBlob((b) => resolve(b!), 'image/png'),
  );
  return new File([blob], 'calibration-sample.png', {type: 'image/png'});
}

export function ImagesTool({onNotify, sampleSignal}: ImagesToolProps) {
  const [items, setItems] = useState<ProcessedImage[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [format, setFormat] = useState<OutputFormat>('image/webp');
  const [compression, setCompression] = useState<number>(20);
  const [maxWidthInput, setMaxWidthInput] = useState<string>('');
  const [stripExif, setStripExif] = useState<boolean>(true);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  // Comparison curtain & zoom state
  const [splitPos, setSplitPos] = useState<number>(50);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{x: number; y: number}>({x: 0, y: 0});
  const [isPanning, setIsPanning] = useState(false);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const panStartRef = useRef<{x: number; y: number; px: number; py: number}>({x: 0, y: 0, px: 0, py: 0});
  const compareRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef<ProcessedImage[]>([]);
  itemsRef.current = items;

  const maxWidth = useMemo(() => {
    const n = Number.parseInt(maxWidthInput, 10);
    return Number.isFinite(n) && n >= 64 ? n : null;
  }, [maxWidthInput]);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      itemsRef.current.forEach((it) => {
        URL.revokeObjectURL(it.originalUrl);
        if (it.compressedUrl) URL.revokeObjectURL(it.compressedUrl);
      });
    };
  }, []);

  const addFiles = useCallback(
    async (fileList: File[]) => {
      const valid = fileList.filter((f) => f.type.startsWith('image/'));
      if (valid.length === 0) {
        onNotify('Поддерживаются только картинки: PNG, JPG, WebP, AVIF');
        return;
      }

      const newItems: ProcessedImage[] = [];
      for (const file of valid) {
        try {
          const {img, url} = await decodeImageDimensions(file);
          const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          newItems.push({
            id,
            name: file.name || `image-${id.slice(-4)}.png`,
            originalFile: file,
            originalUrl: url,
            originalSize: file.size,
            originalWidth: img.naturalWidth,
            originalHeight: img.naturalHeight,
            compressedBlob: null,
            compressedUrl: null,
            compressedSize: 0,
            compressedWidth: img.naturalWidth,
            compressedHeight: img.naturalHeight,
            outputName: replaceFileExtension(file.name || 'image.png', FORMAT_LABELS[format].ext),
            status: 'processing',
          });
        } catch {
          onNotify(`Не удалось открыть «${file.name}»`);
        }
      }

      if (newItems.length > 0) {
        setItems((prev) => [...prev, ...newItems]);
        setSelectedId((prev) => prev ?? newItems[0].id);
      }
    },
    [format, onNotify],
  );

  // Handle Ctrl+V paste anywhere when Images tool is mounted
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const clipboardItems = e.clipboardData?.items;
      if (!clipboardItems) return;
      const pastedFiles: File[] = [];
      for (let i = 0; i < clipboardItems.length; i++) {
        const item = clipboardItems[i];
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) {
            const ext = f.type.split('/')[1] || 'png';
            const named = new File([f], f.name || `clipboard-${Date.now()}.${ext}`, {
              type: f.type,
            });
            pastedFiles.push(named);
          }
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        void addFiles(pastedFiles);
        onNotify(`Вставлено из буфера: ${pastedFiles.length}`);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addFiles, onNotify]);

  // Load sample image if triggered from Command Palette
  const lastSampleSignal = useRef(0);
  useEffect(() => {
    if (sampleSignal && sampleSignal !== lastSampleSignal.current) {
      lastSampleSignal.current = sampleSignal;
      void createDemoSampleFile().then((f) => addFiles([f]));
    }
  }, [sampleSignal, addFiles]);

  // Recompress whenever settings or item list length/IDs change
  const itemIdsKey = useMemo(() => items.map((i) => i.id).join(','), [items]);
  useEffect(() => {
    if (itemsRef.current.length === 0) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const snapshot = itemsRef.current;
      for (const item of snapshot) {
        if (cancelled) return;
        try {
          const res = await compressSingleImage(item.originalFile, item.originalUrl, {
            format,
            compression,
            maxWidth,
            stripExif,
          });
          if (cancelled) return;
          if (!itemsRef.current.some((it) => it.id === item.id)) continue;
          const nextUrl = URL.createObjectURL(res.blob);
          setItems((prev) => {
            if (!prev.some((it) => it.id === item.id)) {
              window.setTimeout(() => URL.revokeObjectURL(nextUrl), 0);
              return prev;
            }
            return prev.map((it) => {
              if (it.id !== item.id) return it;
              const oldUrl = it.compressedUrl;
              if (oldUrl && oldUrl !== nextUrl) {
                window.setTimeout(() => URL.revokeObjectURL(oldUrl), 250);
              }
              return {
                ...it,
                compressedBlob: res.blob,
                compressedUrl: nextUrl,
                compressedSize: res.blob.size,
                compressedWidth: res.width,
                compressedHeight: res.height,
                outputName: res.outputName,
                status: 'done',
                error: undefined,
              };
            });
          });
        } catch (err) {
          if (cancelled) return;
          setItems((prev) =>
            prev.map((it) =>
              it.id === item.id
                ? {
                    ...it,
                    status: 'error',
                    error: err instanceof Error ? err.message : 'Ошибка обработки',
                  }
                : it,
            ),
          );
        }
      }
    }, 90);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [itemIdsKey, format, compression, maxWidth, stripExif]);

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedId) ?? items[0] ?? null,
    [items, selectedId],
  );

  const totals = useMemo(() => {
    const done = items.filter((i) => i.status === 'done');
    const orig = done.reduce((acc, i) => acc + i.originalSize, 0);
    const comp = done.reduce((acc, i) => acc + i.compressedSize, 0);
    return {count: done.length, orig, comp};
  }, [items]);

  const handleLoadSample = async () => {
    const sample = await createDemoSampleFile();
    await addFiles([sample]);
  };

  const handleRemove = (id: string) => {
    setItems((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) {
        URL.revokeObjectURL(target.originalUrl);
        if (target.compressedUrl) URL.revokeObjectURL(target.compressedUrl);
      }
      const next = prev.filter((i) => i.id !== id);
      if (selectedId === id) {
        setSelectedId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const handleClearAll = () => {
    items.forEach((it) => {
      URL.revokeObjectURL(it.originalUrl);
      if (it.compressedUrl) URL.revokeObjectURL(it.compressedUrl);
    });
    setItems([]);
    setSelectedId(null);
    setZoom(1);
    setPan({x: 0, y: 0});
  };

  const handleDownloadOne = (item: ProcessedImage) => {
    if (!item.compressedBlob) return;
    const url = URL.createObjectURL(item.compressedBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = item.outputName;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify(`Скачан файл ${item.outputName}`);
  };

  const handleDownloadZip = async () => {
    const ready = items.filter((i) => i.status === 'done' && i.compressedBlob);
    if (ready.length === 0) return;
    const zip = new JSZip();
    const usedNames = new Map<string, number>();
    for (const item of ready) {
      let name = item.outputName;
      const count = usedNames.get(name) ?? 0;
      if (count > 0) {
        const dot = name.lastIndexOf('.');
        name = dot > 0 ? `${name.slice(0, dot)}-${count}${name.slice(dot)}` : `${name}-${count}`;
      }
      usedNames.set(item.outputName, count + 1);
      zip.file(name, item.compressedBlob!);
    }
    const blob = await zip.generateAsync({type: 'blob'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `verstak-images-${ready.length}.zip`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    onNotify(`Архив ZIP готов (${ready.length} файл.)`);
  };

  const updateSplitFromClientX = (clientX: number) => {
    const rect = compareRef.current?.getBoundingClientRect();
    if (!rect) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPos(Math.max(2, Math.min(98, pct)));
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (isDraggingSplit) {
      updateSplitFromClientX(e.clientX);
    } else if (isPanning && zoom > 1) {
      setPan({
        x: panStartRef.current.px + (e.clientX - panStartRef.current.x),
        y: panStartRef.current.py + (e.clientY - panStartRef.current.y),
      });
    }
  };

  const handlePointerUp = () => {
    setIsDraggingSplit(false);
    setIsPanning(false);
  };

  return (
    <div className="space-y-4">
      {/* Control Strip */}
      <section
        aria-label="Параметры сжатия"
        className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] p-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4 items-end">
          {/* Format */}
          <div className="lg:col-span-3">
            <span className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
              Формат вывода
            </span>
            <div
              role="group"
              aria-label="Формат вывода"
              className="grid grid-cols-3 gap-1 p-1 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113]"
            >
              {(Object.keys(FORMAT_LABELS) as OutputFormat[]).map((fmt) => {
                const active = format === fmt;
                return (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setFormat(fmt)}
                    aria-pressed={active}
                    className={`py-1.5 text-xs font-mono font-medium rounded-[4px] transition-colors active:scale-[0.99] ${
                      active
                        ? 'bg-[#EA580C] text-white'
                        : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                    }`}
                  >
                    {FORMAT_LABELS[fmt].label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Compression Strength (0% = original, 100% = max compression) */}
          <div className="lg:col-span-4">
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="img-compression"
                className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]"
              >
                Сила сжатия
              </label>
              <span className="font-mono text-xs font-semibold tabular-nums text-[#18181B] dark:text-[#F4F4F5]">
                {format === 'image/png'
                  ? 'Без потерь'
                  : compression === 0
                    ? '0% (оригинал)'
                    : `${compression}%`}
              </span>
            </div>
            <input
              id="img-compression"
              type="range"
              min={0}
              max={100}
              step={1}
              value={compression}
              disabled={format === 'image/png'}
              onChange={(e) => setCompression(Number(e.target.value))}
              className="w-full h-9 cursor-pointer disabled:opacity-40"
            />
          </div>

          {/* Max Width */}
          <div className="lg:col-span-2">
            <label
              htmlFor="img-max-width"
              className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1.5"
            >
              Макс. ширина (px)
            </label>
            <input
              id="img-max-width"
              type="number"
              min={64}
              max={8000}
              step={10}
              placeholder="Авто"
              value={maxWidthInput}
              onChange={(e) => setMaxWidthInput(e.target.value)}
              className="w-full h-9 px-2.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] font-mono text-xs text-[#18181B] dark:text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#EA580C]"
            />
          </div>

          {/* Strip EXIF */}
          <div className="lg:col-span-3 flex items-center h-9">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none text-xs text-[#18181B] dark:text-[#F4F4F5]">
              <input
                type="checkbox"
                checked={stripExif}
                onChange={(e) => setStripExif(e.target.checked)}
                className="w-4 h-4 rounded-[4px] accent-[#EA580C]"
              />
              <span>Очистить метаданные (EXIF)</span>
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
          const files = Array.from(e.dataTransfer.files);
          void addFiles(files);
        }}
        className={`rounded-[10px] border border-dashed transition-colors ${
          isDraggingOver
            ? 'border-[#EA580C] bg-[#EA580C]/5'
            : 'border-[#D4D4D8] dark:border-[#3F3F46] bg-[#FFFFFF] dark:bg-[#18181B]'
        } ${items.length > 0 ? 'p-3.5' : 'p-8 md:p-10'}`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp,image/avif"
          aria-label="Выбрать изображения"
          className="sr-only"
          onChange={(e) => {
            const files = e.target.files ? Array.from(e.target.files) : [];
            if (files.length) void addFiles(files);
            e.target.value = '';
          }}
        />
        <div
          className={`flex flex-col ${
            items.length > 0 ? 'sm:flex-row sm:items-center sm:justify-between gap-3' : 'items-center text-center gap-3'
          }`}
        >
          <div className={`flex items-center gap-3 ${items.length > 0 ? '' : 'flex-col'}`}>
            <div className="w-10 h-10 rounded-[8px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] flex items-center justify-center shrink-0">
              <ImagePlus className="w-5 h-5 text-[#EA580C]" strokeWidth={1.5} />
            </div>
            <div>
              <p className="text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                Перетащите картинки сюда или вставьте из буфера (Ctrl+V)
              </p>
              <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5 font-mono">
                PNG · JPG · WebP · AVIF — пакетная обработка локально
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3.5 py-2 rounded-[6px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-xs font-medium active:scale-[0.99] transition-colors whitespace-nowrap"
            >
              Выбрать файлы
            </button>
            <button
              type="button"
              onClick={() => void handleLoadSample()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors whitespace-nowrap"
            >
              <FileInput className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.5} />
              Загрузить пример
            </button>
          </div>
        </div>
      </div>

      {/* Workspace Grid when images are loaded */}
      {items.length > 0 && selectedItem && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left: Interactive Comparison Curtain */}
          <section
            aria-label="Сравнение оригинала и результата"
            className="lg:col-span-7 rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden"
          >
            <div className="px-4 py-2.5 border-b border-[#E4E4E7] dark:border-[#27272A] flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex items-center gap-2 text-xs">
                <span className="font-medium text-[#18181B] dark:text-[#F4F4F5] truncate max-w-[200px]">
                  {selectedItem.name}
                </span>
                <span className="font-mono text-[#71717A] dark:text-[#A1A1AA] tabular-nums">
                  {selectedItem.compressedWidth}×{selectedItem.compressedHeight}
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const next = Math.max(1, zoom - 1);
                    setZoom(next);
                    if (next === 1) setPan({x: 0, y: 0});
                  }}
                  disabled={zoom <= 1}
                  aria-label="Уменьшить масштаб"
                  className="p-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] disabled:opacity-40"
                >
                  <ZoomOut className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
                {[1, 2, 4].map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => {
                      setZoom(level);
                      if (level === 1) setPan({x: 0, y: 0});
                    }}
                    className={`px-2 py-1 rounded-[6px] font-mono text-[11px] border transition-colors ${
                      zoom === level
                        ? 'border-[#EA580C] bg-[#EA580C] text-white'
                        : 'border-[#E4E4E7] dark:border-[#27272A] text-[#52525B] dark:text-[#A1A1AA]'
                    }`}
                  >
                    {level}×
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(4, z + 1))}
                  disabled={zoom >= 4}
                  aria-label="Увеличить масштаб"
                  className="p-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] disabled:opacity-40"
                >
                  <ZoomIn className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              </div>
            </div>

            {/* Interactive Split Viewport */}
            <div
              ref={compareRef}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              onPointerDown={(e) => {
                if (zoom > 1 && !isDraggingSplit) {
                  setIsPanning(true);
                  panStartRef.current = {x: e.clientX, y: e.clientY, px: pan.x, py: pan.y};
                }
              }}
              className={`relative h-[320px] sm:h-[390px] w-full overflow-hidden select-none checkerboard-bg ${
                zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''
              }`}
            >
              {/* Result Layer (Right / Base) */}
              <img
                src={selectedItem.compressedUrl ?? selectedItem.originalUrl}
                alt="Сжатый результат"
                draggable={false}
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                }}
                className="absolute inset-0 w-full h-full object-contain pointer-events-none"
              />

              {/* Original Layer (Left clipped) */}
              <div
                style={{clipPath: `inset(0 ${100 - splitPos}% 0 0)`}}
                className="absolute inset-0 pointer-events-none"
              >
                <img
                  src={selectedItem.originalUrl}
                  alt="Оригинальное изображение"
                  draggable={false}
                  style={{
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                  }}
                  className="w-full h-full object-contain"
                />
              </div>

              {/* Labels */}
              <div className="absolute top-3 left-3 px-2 py-1 rounded-[4px] bg-[#111113]/85 border border-[#27272A] text-[11px] font-mono text-[#F4F4F5] pointer-events-none">
                Оригинал · {formatBytes(selectedItem.originalSize)}
              </div>
              <div className="absolute top-3 right-3 px-2 py-1 rounded-[4px] bg-[#111113]/85 border border-[#27272A] text-[11px] font-mono text-[#F4F4F5] pointer-events-none">
                Результат ·{' '}
                {selectedItem.status === 'done'
                  ? formatBytes(selectedItem.compressedSize)
                  : '…'}
              </div>

              {/* Divider Line & Draggable Handle */}
              <div
                style={{left: `${splitPos}%`}}
                className="absolute top-0 bottom-0 w-[2px] bg-[#EA580C] -translate-x-1/2 z-10"
              >
                <button
                  type="button"
                  aria-label="Передвинуть шторку сравнения"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setIsDraggingSplit(true);
                  }}
                  className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-[6px] bg-[#EA580C] text-white flex items-center justify-center cursor-ew-resize border border-white/20"
                >
                  <MoveHorizontal className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            {/* Keyboard-accessible split position slider */}
            <div className="px-4 py-2.5 border-t border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] flex items-center justify-between gap-3">
              <span className="text-[11px] font-mono text-[#71717A] dark:text-[#A1A1AA] whitespace-nowrap">
                Шторка: {Math.round(splitPos)}%
              </span>
              <input
                type="range"
                min={2}
                max={98}
                value={Math.round(splitPos)}
                aria-label="Положение шторки сравнения в процентах"
                onChange={(e) => setSplitPos(Number(e.target.value))}
                className="flex-1 max-w-xs cursor-pointer"
              />
              {zoom > 1 ? (
                <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] whitespace-nowrap">
                  Тяните фото для сдвига
                </span>
              ) : (
                <span className="text-[11px] font-mono text-[#71717A] dark:text-[#A1A1AA] whitespace-nowrap">
                  {stripExif ? 'EXIF очищен' : 'Без очистки EXIF'}
                </span>
              )}
            </div>
          </section>

          {/* Right: Batch List & Summary */}
          <section
            aria-label="Очередь изображений"
            className="lg:col-span-5 rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden"
          >
            {/* Totals Header */}
            <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#27272A] flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#18181B] dark:text-[#F4F4F5]">
                  <Layers className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.5} />
                  <span>Файлы ({items.length})</span>
                </div>
                {totals.count > 0 && (
                  <div className="mt-0.5 space-y-0.5 font-mono text-xs tabular-nums">
                    <div className="text-[#52525B] dark:text-[#A1A1AA]">
                      Исходный: <strong className="text-[#18181B] dark:text-[#F4F4F5]">{formatBytes(totals.orig)}</strong> → Итоговый:{' '}
                      <strong className="text-[#18181B] dark:text-[#F4F4F5]">{formatBytes(totals.comp)}</strong>
                    </div>
                    <p
                      className={
                        totals.orig >= totals.comp
                          ? 'text-[#10B981]'
                          : 'text-[#EA580C]'
                      }
                    >
                      {formatSavingsSummary(totals.orig, totals.comp)}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleDownloadZip()}
                  disabled={totals.count === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-xs font-medium active:scale-[0.99] transition-colors disabled:opacity-40 whitespace-nowrap"
                >
                  <Archive className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Скачать ZIP
                </button>
                <button
                  type="button"
                  onClick={handleClearAll}
                  aria-label="Очистить список изображений"
                  className="p-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] text-[#71717A] hover:text-red-500 hover:border-red-500/40 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              </div>
            </div>

            {/* File Rows */}
            <ul className="divide-y divide-[#E4E4E7] dark:divide-[#27272A] max-h-[385px] overflow-y-auto">
              {items.map((item) => {
                const isSelected = selectedItem.id === item.id;
                const savings =
                  item.status === 'done'
                    ? calcSavingsPercent(item.originalSize, item.compressedSize)
                    : 0;
                return (
                  <li
                    key={item.id}
                    className={`flex items-center gap-3 px-3.5 py-2.5 transition-colors ${
                      isSelected
                        ? 'bg-[#F5F4F0] dark:bg-[#111113]'
                        : 'hover:bg-[#F5F4F0]/60 dark:hover:bg-[#111113]/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className="flex-1 min-w-0 flex items-center gap-3 text-left"
                    >
                      <img
                        src={item.originalUrl}
                        alt=""
                        className="w-10 h-10 rounded-[6px] object-cover border border-[#E4E4E7] dark:border-[#27272A] shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] truncate">
                          {item.outputName}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                          <span>{formatBytes(item.originalSize)}</span>
                          <span>→</span>
                          <span className="text-[#18181B] dark:text-[#F4F4F5]">
                            {item.status === 'done' ? formatBytes(item.compressedSize) : 'сжатие…'}
                          </span>
                          {item.status === 'done' && (
                            <span
                              className={
                                savings >= 0 ? 'text-[#10B981] font-medium' : 'text-[#EA580C]'
                              }
                            >
                              {savings >= 0 ? `−${savings}%` : `+${Math.abs(savings)}%`}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleDownloadOne(item)}
                        disabled={item.status !== 'done'}
                        aria-label={`Скачать ${item.outputName}`}
                        className="p-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] text-[#52525B] dark:text-[#A1A1AA] hover:border-[#EA580C] hover:text-[#EA580C] disabled:opacity-40 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemove(item.id)}
                        aria-label={`Удалить ${item.name}`}
                        className="p-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] text-[#71717A] hover:text-red-500 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
