export interface PhotoCompressionParams {
  /** True when compression is 0% and original image bytes should be preserved if possible */
  preserveOriginal: boolean;
  /** Canvas JPEG/WebP quality in range [0.10, 1.0] */
  quality: number;
  /** Maximum pixel dimension for photo-to-PDF rendering */
  maxDim: number;
}

export function clampCompressionPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * Converts an intuitive compression level (0% = no compression / max quality,
 * 100% = maximum compression / smallest size) into a canvas encoder quality (0.10..1.0).
 */
export function compressionToQuality(
  compressionPercent: number,
  minQuality = 0.12,
  maxQuality = 0.96,
): number {
  const c = clampCompressionPercent(compressionPercent);
  if (c === 0) return 1;
  const t = c / 100;
  const q = maxQuality - t * (maxQuality - minQuality);
  return Math.round(Math.max(minQuality, Math.min(maxQuality, q)) * 1000) / 1000;
}

/**
 * Computes JPEG quality and max dimension for Photo-to-PDF based on intuitive
 * compression percent (0% = original, 100% = maximum compression).
 */
export function getPhotoCompressionParams(compressionPercent: number): PhotoCompressionParams {
  const c = clampCompressionPercent(compressionPercent);
  if (c === 0) {
    return {
      preserveOriginal: true,
      quality: 1,
      maxDim: 4096,
    };
  }

  const quality = compressionToQuality(c, 0.12, 0.96);
  // Keep full 2400px detail up to 40% compression, then smoothly scale down to 900px at 100%
  const maxDim =
    c <= 40 ? 2400 : Math.round(2400 - ((c - 40) / 60) * 1500);

  return {
    preserveOriginal: false,
    quality,
    maxDim,
  };
}
