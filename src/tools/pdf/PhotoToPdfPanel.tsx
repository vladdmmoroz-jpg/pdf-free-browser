import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {PDFDocument, StandardFonts, rgb} from 'pdf-lib';
import {
  ArrowDown,
  ArrowDownAZ,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  ArrowUpZA,
  ChevronDown,
  ChevronUp,
  Download,
  FileInput,
  GripVertical,
  ImagePlus,
  RotateCw,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {calcSavingsPercent, formatBytes} from '../../utils/format';
import {
  PDF_CREATE_PRESETS,
  PDF_PAGE_FORMAT_SPECS,
  computeEffectiveGridLayout,
  computeGridPageSlots,
  computeSlotImagePlacement,
  computeTotalPdfPages,
  getPdfCreatePreset,
  getPdfPageFormatSpec,
  resolveFixedPageSize,
  sortSequenceItems,
  type NormalizedCropRect,
  type PdfCreatePresetId,
  type PdfFitMode,
  type PdfGridLayout,
  type PdfMarginMm,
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

interface BuildPdfOptions {
  format: PdfPageFormat;
  orientation: PdfOrientation;
  marginMm: PdfMarginMm;
  fitMode: PdfFitMode;
  gridLayout: PdfGridLayout;
  compression: number;
  pageNumbers: boolean;
}

function getEffectivePhotoDims(item: PhotoItem): {width: number; height: number} {
  const swap = item.rotation === 90 || item.rotation === 270;
  return {
    width: swap ? item.height : item.width,
    height: swap ? item.width : item.height,
  };
}

function isFullCrop(crop: NormalizedCropRect): boolean {
  return crop.sx === 0 && crop.sy === 0 && crop.sw === 1 && crop.sh === 1;
}

function triggerPdfDownload(bytes: Uint8Array, filename: string) {
  const blob = new Blob([bytes.slice().buffer], {type: 'application/pdf'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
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
  crop: NormalizedCropRect = {sx: 0, sy: 0, sw: 1, sh: 1},
): Promise<{bytes: Uint8Array; kind: 'jpg' | 'png'; width: number; height: number}> {
  const params = getPhotoCompressionParams(compression);
  const needsCrop = !isFullCrop(crop);

  // At 0% compression with no rotation/crop, embed original JPEG/PNG bytes directly without re-encoding
  if (
    params.preserveOriginal &&
    item.rotation === 0 &&
    !needsCrop &&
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
  const rotW = swap ? img.naturalHeight : img.naturalWidth;
  const rotH = swap ? img.naturalWidth : img.naturalHeight;

  // First orient into intermediate canvas only if rotation + crop both apply, otherwise direct draw
  const cropW = Math.max(1, Math.round(rotW * crop.sw));
  const cropH = Math.max(1, Math.round(rotH * crop.sh));
  const scale = Math.min(1, params.maxDim / Math.max(cropW, cropH));
  const outW = Math.max(1, Math.round(cropW * scale));
  const outH = Math.max(1, Math.round(cropH * scale));

  const outCanvas = document.createElement('canvas');
  let rotCanvas: HTMLCanvasElement | null = null;

  try {
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext('2d', {alpha: false});
    if (!outCtx) throw new Error('Canvas 2D недоступен');

    outCtx.fillStyle = '#FFFFFF';
    outCtx.fillRect(0, 0, outW, outH);
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';

    if (item.rotation === 0) {
      outCtx.drawImage(
        img,
        crop.sx * img.naturalWidth,
        crop.sy * img.naturalHeight,
        crop.sw * img.naturalWidth,
        crop.sh * img.naturalHeight,
        0,
        0,
        outW,
        outH,
      );
    } else if (!needsCrop) {
      outCtx.save();
      outCtx.translate(outW / 2, outH / 2);
      outCtx.rotate((item.rotation * Math.PI) / 180);
      const drawW = swap ? outH : outW;
      const drawH = swap ? outW : outH;
      outCtx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      outCtx.restore();
    } else {
      // Rotate first at capped resolution, then crop cleanly into outCanvas
      const rotScale = Math.min(1, params.maxDim / Math.max(rotW, rotH));
      const tmpW = Math.max(1, Math.round(rotW * rotScale));
      const tmpH = Math.max(1, Math.round(rotH * rotScale));
      rotCanvas = document.createElement('canvas');
      rotCanvas.width = tmpW;
      rotCanvas.height = tmpH;
      const rCtx = rotCanvas.getContext('2d', {alpha: false});
      if (!rCtx) throw new Error('Canvas 2D недоступен');
      rCtx.fillStyle = '#FFFFFF';
      rCtx.fillRect(0, 0, tmpW, tmpH);
      rCtx.translate(tmpW / 2, tmpH / 2);
      rCtx.rotate((item.rotation * Math.PI) / 180);
      const drawW = swap ? tmpH : tmpW;
      const drawH = swap ? tmpW : tmpH;
      rCtx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);

      outCtx.drawImage(
        rotCanvas,
        crop.sx * tmpW,
        crop.sy * tmpH,
        crop.sw * tmpW,
        crop.sh * tmpH,
        0,
        0,
        outW,
        outH,
      );
    }

    const useLosslessPng = params.preserveOriginal && item.file.type === 'image/png';
    const mime = useLosslessPng ? 'image/png' : 'image/jpeg';

    const blob = await new Promise<Blob>((resolve, reject) => {
      outCanvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Не удалось закодировать фото'))),
        mime,
        useLosslessPng ? undefined : params.quality,
      );
    });

    const encodedBytes = new Uint8Array(await blob.arrayBuffer());

    // Never bloat an unrotated, uncropped JPEG when compressing lightly
    if (
      !useLosslessPng &&
      item.rotation === 0 &&
      !needsCrop &&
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
  } finally {
    // Explicit bitmap release for iOS Safari stability
    outCanvas.width = 0;
    outCanvas.height = 0;
    if (rotCanvas) {
      rotCanvas.width = 0;
      rotCanvas.height = 0;
    }
  }
}

async function buildPhotosPdfBytes(
  items: PhotoItem[],
  options: BuildPdfOptions,
  isCancelled: () => boolean,
): Promise<Uint8Array | null> {
  const doc = await PDFDocument.create();
  const marginPt = (options.marginMm / 25.4) * 72;
  const effectiveLayout = computeEffectiveGridLayout(options.format, options.gridLayout);
  const footerReservePt = options.pageNumbers ? 18 : 0;
  const font = options.pageNumbers ? await doc.embedFont(StandardFonts.Helvetica) : null;

  if (options.format === 'fit') {
    const totalPages = items.length;
    for (let idx = 0; idx < items.length; idx++) {
      if (isCancelled()) return null;
      const item = items[idx];
      const rendered = await renderPhotoForPdf(item, options.compression);
      if (isCancelled()) return null;

      const embedded =
        rendered.kind === 'png'
          ? await doc.embedPng(rendered.bytes)
          : await doc.embedJpg(rendered.bytes);

      const drawW = rendered.width * 0.75;
      const drawH = rendered.height * 0.75;
      const pageW = drawW + marginPt * 2;
      const pageH = drawH + marginPt * 2 + footerReservePt;

      const page = doc.addPage([pageW, pageH]);
      page.drawImage(embedded, {
        x: marginPt,
        y: marginPt + footerReservePt,
        width: drawW,
        height: drawH,
      });

      if (font) {
        const label = `${idx + 1} / ${totalPages}`;
        const textWidth = font.widthOfTextAtSize(label, 9);
        page.drawText(label, {
          x: Math.max(8, pageW - Math.max(12, marginPt) - textWidth),
          y: Math.max(6, marginPt * 0.4),
          size: 9,
          font,
          color: rgb(0.45, 0.45, 0.48),
        });
      }
    }
  } else {
    const chunks: PhotoItem[][] = [];
    for (let i = 0; i < items.length; i += effectiveLayout) {
      chunks.push(items.slice(i, i + effectiveLayout));
    }
    const totalPages = chunks.length;

    for (let pageIdx = 0; pageIdx < chunks.length; pageIdx++) {
      if (isCancelled()) return null;
      const chunk = chunks[pageIdx];
      const firstDims = getEffectivePhotoDims(chunk[0]);
      const refLandscape =
        effectiveLayout === 1 ? firstDims.width > firstDims.height : false;
      const {pageWidth, pageHeight} = resolveFixedPageSize(
        options.format,
        options.orientation,
        refLandscape,
      );
      const slots = computeGridPageSlots(
        pageWidth,
        pageHeight,
        marginPt,
        effectiveLayout,
        12,
        footerReservePt,
      );

      const page = doc.addPage([pageWidth, pageHeight]);

      for (let slotIdx = 0; slotIdx < chunk.length; slotIdx++) {
        if (isCancelled()) return null;
        const item = chunk[slotIdx];
        const slot = slots[slotIdx];
        const effDims = getEffectivePhotoDims(item);
        const placement = computeSlotImagePlacement(
          effDims.width,
          effDims.height,
          slot,
          options.fitMode,
        );

        const rendered = await renderPhotoForPdf(item, options.compression, placement.crop);
        if (isCancelled()) return null;

        const embedded =
          rendered.kind === 'png'
            ? await doc.embedPng(rendered.bytes)
            : await doc.embedJpg(rendered.bytes);

        page.drawImage(embedded, {
          x: placement.drawX,
          y: placement.drawY,
          width: placement.drawWidth,
          height: placement.drawHeight,
        });
      }

      if (font) {
        const label = `${pageIdx + 1} / ${totalPages}`;
        const textWidth = font.widthOfTextAtSize(label, 9);
        page.drawText(label, {
          x: Math.max(8, pageWidth - Math.max(14, marginPt) - textWidth),
          y: Math.max(8, marginPt * 0.45),
          size: 9,
          font,
          color: rgb(0.45, 0.45, 0.48),
        });
      }
    }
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
    try {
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
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
  return files;
}

export function PhotoToPdfPanel({onNotify}: PhotoToPdfPanelProps) {
  const defaultPreset = getPdfCreatePreset('document-a4');

  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [activePresetId, setActivePresetId] = useState<PdfCreatePresetId | null>(defaultPreset.id);
  const [format, setFormat] = useState<PdfPageFormat>(defaultPreset.format);
  const [orientation, setOrientation] = useState<PdfOrientation>(defaultPreset.orientation);
  const [marginMm, setMarginMm] = useState<PdfMarginMm>(defaultPreset.marginMm);
  const [fitMode, setFitMode] = useState<PdfFitMode>(defaultPreset.fitMode);
  const [gridLayout, setGridLayout] = useState<PdfGridLayout>(defaultPreset.gridLayout);
  const [compression, setCompression] = useState<number>(defaultPreset.compression);
  const [pageNumbers, setPageNumbers] = useState<boolean>(defaultPreset.pageNumbers);
  const [showCustomFormat, setShowCustomFormat] = useState<boolean>(true);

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

  const applyPreset = (id: PdfCreatePresetId) => {
    const preset = getPdfCreatePreset(id);
    setActivePresetId(id);
    setFormat(preset.format);
    setOrientation(preset.orientation);
    setMarginMm(preset.marginMm);
    setFitMode(preset.fitMode);
    setGridLayout(preset.gridLayout);
    setCompression(preset.compression);
    setPageNumbers(preset.pageNumbers);
  };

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
      const {width: effectiveW, height: effectiveH} = getEffectivePhotoDims(p);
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

  const effectiveGrid = computeEffectiveGridLayout(format, gridLayout);
  const totalPdfPages = computeTotalPdfPages(includedSequence.length, format, gridLayout);
  const currentFormatSpec = getPdfPageFormatSpec(format);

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
          {format, orientation, marginMm, fitMode, gridLayout, compression, pageNumbers},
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
  }, [sequenceSignature, format, orientation, marginMm, fitMode, gridLayout, compression, pageNumbers]);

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
          {format, orientation, marginMm, fitMode, gridLayout, compression, pageNumbers},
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

    const suffix = format === 'fit' ? 'photos' : format;
    triggerPdfDownload(bytes, `verstak-${suffix}-${totalPdfPages}p.pdf`);
    onNotify(`Готово: собран PDF (${totalPdfPages} стр., ${formatBytes(bytes.length)})`);
  };

  const deltaPct =
    livePdf && sourceTotalBytes > 0 ? calcSavingsPercent(sourceTotalBytes, livePdf.size) : 0;

  return (
    <div className="space-y-4">
      {/* Step 1: Dropzone / Mobile Photo Picker */}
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
        } ${photos.length > 0 ? 'p-4' : 'p-6 sm:p-8'}`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*"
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
              ? 'md:flex-row md:items-center md:justify-between gap-4'
              : 'items-center text-center gap-4'
          }`}
        >
          <div className={`flex items-center gap-3.5 ${photos.length > 0 ? '' : 'flex-col'}`}>
            <div className="w-11 h-11 rounded-[8px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] flex items-center justify-center shrink-0">
              <ImagePlus className="w-5 h-5 text-[#EA580C]" strokeWidth={1.5} />
            </div>
            <div>
              <p className="text-sm sm:text-[15px] font-medium text-[#18181B] dark:text-[#F4F4F5] tracking-tight">
                {photos.length > 0
                  ? `Загружено фото: ${photos.length} · ${totalPdfPages} стр. (${currentFormatSpec.label})`
                  : 'Перетащите фотографии сюда, выберите с телефона или вставьте (Ctrl+V)'}
              </p>
              <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                Выберите готовый формат документа ниже — итоговый вес PDF рассчитывается мгновенно
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full md:w-auto shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              data-testid="photo-pdf-pick-btn"
              className="inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3 rounded-[8px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-sm font-medium active:scale-[0.99] transition-colors whitespace-nowrap"
            >
              <ImagePlus className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              {photos.length > 0 ? 'Добавить ещё фото' : 'Выбрать фото'}
            </button>
            <button
              type="button"
              onClick={() => void handleLoadSamples()}
              data-testid="photo-pdf-sample-btn"
              className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 py-3 rounded-[8px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs sm:text-sm font-medium text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors whitespace-nowrap"
            >
              <FileInput className="w-4 h-4 text-[#EA580C] shrink-0" strokeWidth={1.5} />
              Тестовые фото (3 шт.)
            </button>
          </div>
        </div>
      </div>

      {/* Step 2: 4 Clickable Document Format Scenario Cards */}
      <section aria-label="Формат создаваемого PDF" className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-medium uppercase tracking-wider text-[#71717A] dark:text-[#A1A1AA]">
            Формат документа
          </h2>
          <span className="font-mono text-[11px] tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
            {currentFormatSpec.label} ({currentFormatSpec.dimensionsLabel}) · {effectiveGrid} на лист
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {PDF_CREATE_PRESETS.map((preset) => {
            const isSelected = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isSelected}
                data-testid={`pdf-create-preset-${preset.id}`}
                onClick={() => applyPreset(preset.id)}
                className={`rounded-[10px] border p-3.5 text-left transition-colors active:scale-[0.99] flex flex-col justify-between gap-2.5 ${
                  isSelected
                    ? 'border-[#EA580C] bg-[#EA580C]/[0.07] dark:bg-[#EA580C]/[0.11]'
                    : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] hover:border-[#EA580C]/60'
                }`}
              >
                <div className="space-y-1.5">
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
                        {preset.title}
                      </span>
                    </div>
                    {preset.isDefault && (
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-[4px] border border-[#EA580C]/40 bg-[#EA580C]/10 text-[#EA580C] shrink-0">
                        Стандарт
                      </span>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                    {preset.description}
                  </p>
                </div>

                <div className="pt-2 border-t border-[#E4E4E7]/70 dark:border-[#27272A]/80 font-mono text-[11px] tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                  {preset.specLabel}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Step 3: Fine-Grained Format, Grid, Fit & Quality Controls */}
      <section
        aria-label="Параметры формата и макета PDF"
        className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden"
      >
        <button
          type="button"
          onClick={() => setShowCustomFormat((v) => !v)}
          aria-expanded={showCustomFormat}
          className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-[#F5F4F0]/60 dark:hover:bg-[#111113]/60 transition-colors"
        >
          <span className="flex items-center gap-2 text-xs font-medium text-[#18181B] dark:text-[#F4F4F5]">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#EA580C]" strokeWidth={1.75} />
            Тонкая настройка формата и сетки
            {activePresetId === null && (
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-[4px] border border-[#EA580C]/40 bg-[#EA580C]/10 text-[#EA580C]">
                Свой формат
              </span>
            )}
          </span>
          {showCustomFormat ? (
            <ChevronUp className="w-4 h-4 text-[#71717A]" strokeWidth={1.5} />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#71717A]" strokeWidth={1.5} />
          )}
        </button>

        {showCustomFormat && (
          <div className="p-4 pt-3 border-t border-[#E4E4E7] dark:border-[#27272A] space-y-4">
            {/* Row 1: Page Size Selector (7 ISO & Screen Formats) */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                  Размер листа
                </span>
                <span className="font-mono text-[11px] tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                  {currentFormatSpec.dimensionsLabel}
                </span>
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-7 gap-1 p-1 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113]">
                {PDF_PAGE_FORMAT_SPECS.map((spec) => (
                  <button
                    key={spec.id}
                    type="button"
                    data-testid={`pdf-format-${spec.id}`}
                    onClick={() => {
                      setFormat(spec.id);
                      setActivePresetId(null);
                    }}
                    className={`py-2 sm:py-1.5 px-1 text-xs font-medium rounded-[4px] transition-colors whitespace-nowrap ${
                      spec.id === 'fit' ? 'col-span-2 sm:col-span-1' : ''
                    } ${
                      format === spec.id
                        ? 'bg-[#EA580C] text-white'
                        : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                    }`}
                  >
                    {spec.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Row 2: Layout, Fit, Orientation, Margins */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4 items-end">
              {/* Photos per Page (1 / 2 / 4) */}
              <div className="lg:col-span-3">
                <span className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
                  Фото на лист
                </span>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113]">
                  {([1, 2, 4] as const).map((n) => (
                    <button
                      key={n}
                      type="button"
                      disabled={format === 'fit'}
                      data-testid={`pdf-grid-${n}`}
                      onClick={() => {
                        setGridLayout(n);
                        setActivePresetId(null);
                      }}
                      className={`py-1.5 text-xs font-mono font-medium rounded-[4px] transition-colors disabled:opacity-40 whitespace-nowrap ${
                        effectiveGrid === n
                          ? 'bg-[#EA580C] text-white'
                          : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                      }`}
                    >
                      {n === 1 ? '1 шт.' : n === 2 ? '2 шт.' : '4 (2×2)'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Fit Mode (Contain vs Cover) */}
              <div className="lg:col-span-3">
                <span className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
                  Размещение фото
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113]">
                  {(
                    [
                      {id: 'contain', label: 'Вписать'},
                      {id: 'cover', label: 'Заполнить'},
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      disabled={format === 'fit'}
                      data-testid={`pdf-fit-${mode.id}`}
                      onClick={() => {
                        setFitMode(mode.id);
                        setActivePresetId(null);
                      }}
                      className={`py-1.5 text-xs font-medium rounded-[4px] transition-colors disabled:opacity-40 whitespace-nowrap ${
                        fitMode === mode.id
                          ? 'bg-[#EA580C] text-white'
                          : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                      }`}
                    >
                      {mode.label}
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
                      disabled={!currentFormatSpec.supportsOrientation}
                      onClick={() => {
                        setOrientation(o.id);
                        setActivePresetId(null);
                      }}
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
                <div className="grid grid-cols-4 gap-1 p-1 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113]">
                  {([0, 5, 10, 20] as const).map((mm) => (
                    <button
                      key={mm}
                      type="button"
                      onClick={() => {
                        setMarginMm(mm);
                        setActivePresetId(null);
                      }}
                      className={`py-1.5 text-xs font-mono font-medium rounded-[4px] transition-colors ${
                        marginMm === mm
                          ? 'bg-[#EA580C] text-white'
                          : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                      }`}
                    >
                      {mm}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Row 3: Compression Slider + Page Numbers Toggle */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center pt-2 border-t border-[#E4E4E7]/70 dark:border-[#27272A]/70">
              <div className="md:col-span-7">
                <div className="flex items-center justify-between mb-1">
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
                  onChange={(e) => {
                    setCompression(Number(e.target.value));
                    setActivePresetId(null);
                  }}
                  className="w-full h-9 cursor-pointer"
                />
              </div>

              <div className="md:col-span-5 flex items-center md:justify-end">
                <label className="inline-flex items-center gap-2.5 min-h-[40px] cursor-pointer select-none text-xs text-[#18181B] dark:text-[#F4F4F5]">
                  <input
                    type="checkbox"
                    checked={pageNumbers}
                    onChange={(e) => {
                      setPageNumbers(e.target.checked);
                      setActivePresetId(null);
                    }}
                    className="w-4 h-4 accent-[#EA580C]"
                  />
                  <span>Нумерация страниц (1 / N) внизу листа</span>
                </label>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Step 4: Sticky Mobile Size & Download Bar + Sequence Filter + Photo Grid */}
      {photos.length > 0 && (
        <>
          <section
            aria-label="Итоговый размер и сохранение PDF"
            data-testid="photo-pdf-size-bar"
            className="sticky bottom-[calc(58px+env(safe-area-inset-bottom)+8px)] md:static z-30 rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-xs tabular-nums">
              <div>
                <span className="text-[#71717A] dark:text-[#A1A1AA]">Исходный: </span>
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
                    className={`ml-1.5 px-1.5 py-0.5 rounded-[4px] font-semibold ${
                      deltaPct >= 0
                        ? 'bg-[#10B981]/15 text-[#10B981]'
                        : 'bg-[#EA580C]/15 text-[#EA580C]'
                    }`}
                  >
                    {deltaPct >= 0 ? `−${deltaPct}%` : `+${Math.abs(deltaPct)}%`}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => {
                  photos.forEach((p) => URL.revokeObjectURL(p.url));
                  setPhotos([]);
                  setLivePdf(null);
                }}
                className="min-h-[48px] sm:min-h-[40px] px-3 py-2 rounded-[8px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs text-[#71717A] hover:text-red-500 transition-colors shrink-0"
              >
                Очистить
              </button>
              <button
                type="button"
                disabled={includedSequence.length === 0 || isCalculating}
                onClick={() => void handleDownloadPdf()}
                data-testid="photo-pdf-download-btn"
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 min-h-[48px] sm:min-h-[40px] px-5 py-2.5 rounded-[8px] bg-[#EA580C] hover:bg-[#D44D08] text-white text-sm sm:text-xs font-semibold disabled:opacity-40 active:scale-[0.99] transition-colors whitespace-nowrap"
              >
                <Download className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                {isCalculating
                  ? 'Сборка PDF…'
                  : `Скачать PDF (${totalPdfPages} стр.)`}
              </button>
            </div>
          </section>

          <section
            aria-label="Фильтр последовательности и порядок страниц"
            className="rounded-[10px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] overflow-hidden"
          >
            {/* Sequence Filter Toolbar */}
            <div className="p-3.5 border-b border-[#E4E4E7] dark:border-[#27272A] space-y-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mr-1">
                  Последовательность:
                </span>
                <button
                  type="button"
                  onClick={() => applySort('name-asc')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] border text-xs transition-colors ${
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
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] border text-xs transition-colors ${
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
                  className={`px-2.5 py-1.5 rounded-[6px] border text-xs transition-colors ${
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
                  className={`px-2.5 py-1.5 rounded-[6px] border text-xs transition-colors ${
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
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs text-[#18181B] dark:text-[#F4F4F5] hover:border-[#EA580C] active:scale-[0.99] transition-colors"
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
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-[4px] transition-colors ${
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
                    className="w-full h-8 pl-8 pr-2.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#F5F4F0] dark:bg-[#111113] text-xs font-mono text-[#18181B] dark:text-[#F4F4F5] focus:outline-none focus:border-[#EA580C]"
                  />
                </div>

                <span className="text-[11px] font-mono tabular-nums text-[#71717A] dark:text-[#A1A1AA] ml-auto">
                  Фото: {includedSequence.length} из {photos.length} · Листов PDF: {totalPdfPages}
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
                  const sheetNumber =
                    pageOrder > 0 ? Math.ceil(pageOrder / effectiveGrid) : 0;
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
                          {sheetNumber > 0 && effectiveGrid > 1 && (
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-[4px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[#71717A] dark:text-[#A1A1AA]">
                              Лист {sheetNumber}
                            </span>
                          )}
                        </div>
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-[#52525B] dark:text-[#A1A1AA] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={item.included}
                            onChange={() => toggleInclude(item.id)}
                            className="w-4 h-4 accent-[#EA580C]"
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
                          className={`max-h-full max-w-full transition-transform ${
                            fitMode === 'cover' && format !== 'fit'
                              ? 'w-full h-full object-cover'
                              : 'object-contain'
                          }`}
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
                            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[#52525B] dark:text-[#A1A1AA] hover:border-[#EA580C] disabled:opacity-30"
                          >
                            <ArrowUp className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </button>
                          <button
                            type="button"
                            disabled={fullIdx >= photos.length - 1}
                            onClick={() => stepPhoto(item.id, 1)}
                            aria-label={`Переместить ${item.name} позже`}
                            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[#52525B] dark:text-[#A1A1AA] hover:border-[#EA580C] disabled:opacity-30"
                          >
                            <ArrowDown className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </button>
                          <button
                            type="button"
                            onClick={() => rotatePhoto(item.id)}
                            aria-label={`Повернуть ${item.name} на 90 градусов`}
                            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[#52525B] dark:text-[#A1A1AA] hover:border-[#EA580C]"
                          >
                            <RotateCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => removePhoto(item.id)}
                          aria-label={`Удалить ${item.name}`}
                          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-[6px] border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[#71717A] hover:text-red-500"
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
        </>
      )}
    </div>
  );
}
