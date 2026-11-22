import { decode as decodePng, encode as encodePng } from 'fast-png';
import { CHM_MAX_ARTWORK_DIM, CHM_MAX_FILE_BYTES, CHM_MAX_PIXELS, CHM_MAX_SIGNED_DIM } from './constants';
import { sha256 } from './crypto';
import { bytesToHex } from './encoding';

export interface Rgba8Raster {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface DecodedPngResult {
  raster: Rgba8Raster;
  text: Record<string, string>;
}

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function isPngBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_MAGIC[i]) return false;
  }
  return true;
}

function normalizeSample(val: number, depth: number): number {
  if (depth === 8) return val & 0xff;
  if (depth === 16) return (val >> 8) & 0xff;
  const maxVal = (1 << depth) - 1;
  return Math.round((val / maxVal) * 255);
}

export function inspectPngIhdr(bytes: Uint8Array): {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
} {
  if (bytes.length < 33 || !isPngBytes(bytes)) {
    throw new Error('Not a valid PNG file');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ihdrLen = view.getUint32(8, false);
  const ihdrTag = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  if (ihdrTag !== 'IHDR' || ihdrLen !== 13) {
    throw new Error('Malformed PNG: missing or invalid IHDR chunk');
  }
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  const bitDepth = bytes[24];
  const colorType = bytes[25];
  if (width < 1 || height < 1) {
    throw new Error('PNG dimensions must be positive');
  }
  if (width > CHM_MAX_SIGNED_DIM || height > CHM_MAX_SIGNED_DIM) {
    throw new Error(`PNG dimensions (${width}x${height}) exceed safety limit (${CHM_MAX_SIGNED_DIM}px)`);
  }
  if (width * height > CHM_MAX_PIXELS) {
    throw new Error(`PNG pixel count (${width * height}) exceeds safety limit (${CHM_MAX_PIXELS})`);
  }
  return { width, height, bitDepth, colorType };
}

export function decodePngToRgba8(bytes: Uint8Array): DecodedPngResult {
  if (bytes.byteLength > CHM_MAX_FILE_BYTES) {
    throw new Error(`File size exceeds maximum allowed ${CHM_MAX_FILE_BYTES} bytes`);
  }
  inspectPngIhdr(bytes);
  const decoded = decodePng(bytes, { checkCrc: true });
  const { width, height, data, depth, channels, palette, transparency, text = {} } = decoded;

  if (width < 1 || height < 1 || width > CHM_MAX_SIGNED_DIM || height > CHM_MAX_SIGNED_DIM) {
    throw new Error('Decoded PNG dimensions out of allowed bounds');
  }

  const pixelCount = width * height;
  const rgba = new Uint8Array(pixelCount * 4);

  if (palette && palette.length > 0) {
    for (let i = 0; i < pixelCount; i++) {
      const idx = data[i];
      const entry = palette[idx];
      const out = i * 4;
      if (entry) {
        rgba[out] = entry[0] ?? 0;
        rgba[out + 1] = entry[1] ?? 0;
        rgba[out + 2] = entry[2] ?? 0;
        if (entry.length >= 4) {
          rgba[out + 3] = entry[3];
        } else if (transparency && idx < transparency.length) {
          rgba[out + 3] = transparency[idx] & 0xff;
        } else {
          rgba[out + 3] = 255;
        }
      } else {
        rgba[out] = 0;
        rgba[out + 1] = 0;
        rgba[out + 2] = 0;
        rgba[out + 3] = 255;
      }
    }
    return { raster: { width, height, data: rgba }, text };
  }

  if (channels === 4 && depth === 8 && data instanceof Uint8Array) {
    rgba.set(data);
    return { raster: { width, height, data: rgba }, text };
  }

  if (channels === 4) {
    for (let i = 0; i < pixelCount; i++) {
      const base = i * 4;
      rgba[base] = normalizeSample(data[base], depth);
      rgba[base + 1] = normalizeSample(data[base + 1], depth);
      rgba[base + 2] = normalizeSample(data[base + 2], depth);
      rgba[base + 3] = normalizeSample(data[base + 3], depth);
    }
    return { raster: { width, height, data: rgba }, text };
  }

  if (channels === 3) {
    const tr = transparency && transparency.length >= 3 ? transparency[0] : -1;
    const tg = transparency && transparency.length >= 3 ? transparency[1] : -1;
    const tb = transparency && transparency.length >= 3 ? transparency[2] : -1;
    for (let i = 0; i < pixelCount; i++) {
      const src = i * 3;
      const dst = i * 4;
      const r = data[src];
      const g = data[src + 1];
      const b = data[src + 2];
      rgba[dst] = normalizeSample(r, depth);
      rgba[dst + 1] = normalizeSample(g, depth);
      rgba[dst + 2] = normalizeSample(b, depth);
      rgba[dst + 3] = r === tr && g === tg && b === tb ? 0 : 255;
    }
    return { raster: { width, height, data: rgba }, text };
  }

  if (channels === 2) {
    for (let i = 0; i < pixelCount; i++) {
      const src = i * 2;
      const dst = i * 4;
      const gray = normalizeSample(data[src], depth);
      rgba[dst] = gray;
      rgba[dst + 1] = gray;
      rgba[dst + 2] = gray;
      rgba[dst + 3] = normalizeSample(data[src + 1], depth);
    }
    return { raster: { width, height, data: rgba }, text };
  }

  if (channels === 1) {
    const tg = transparency && transparency.length >= 1 ? transparency[0] : -1;
    for (let i = 0; i < pixelCount; i++) {
      const grayRaw = data[i];
      const gray = normalizeSample(grayRaw, depth);
      const dst = i * 4;
      rgba[dst] = gray;
      rgba[dst + 1] = gray;
      rgba[dst + 2] = gray;
      rgba[dst + 3] = grayRaw === tg ? 0 : 255;
    }
    return { raster: { width, height, data: rgba }, text };
  }

  throw new Error(`Unsupported PNG channel count: ${channels}`);
}

export function encodeRgba8ToPng(raster: Rgba8Raster, text?: Record<string, string>): Uint8Array {
  if (raster.data.length !== raster.width * raster.height * 4) {
    throw new Error('RGBA8 buffer length does not match dimensions');
  }
  return encodePng({
    width: raster.width,
    height: raster.height,
    data: raster.data,
    depth: 8,
    channels: 4,
    text,
  });
}

export function extractRegion(raster: Rgba8Raster, region: [number, number, number, number]): Rgba8Raster {
  const [x, y, w, h] = region;
  if (x < 0 || y < 0 || w < 1 || h < 1) {
    throw new Error('Invalid region dimensions');
  }
  if (x + w > raster.width || y + h > raster.height) {
    throw new Error(`Region [${x}, ${y}, ${w}, ${h}] exceeds image bounds (${raster.width}x${raster.height})`);
  }
  if (x === 0 && y === 0 && w === raster.width && h === raster.height) {
    return { width: w, height: h, data: new Uint8Array(raster.data) };
  }
  const out = new Uint8Array(w * h * 4);
  const srcStride = raster.width * 4;
  const dstStride = w * 4;
  for (let row = 0; row < h; row++) {
    const srcOffset = (y + row) * srcStride + x * 4;
    out.set(raster.data.subarray(srcOffset, srcOffset + dstStride), row * dstStride);
  }
  return { width: w, height: h, data: out };
}

export function validateArtworkRasterDimensions(raster: Rgba8Raster): void {
  if (raster.width < 1 || raster.height < 1 || raster.width > CHM_MAX_ARTWORK_DIM || raster.height > CHM_MAX_ARTWORK_DIM) {
    throw new Error(`Artwork dimensions must be between 1 and ${CHM_MAX_ARTWORK_DIM}px`);
  }
  if (raster.width * raster.height > CHM_MAX_PIXELS) {
    throw new Error('Artwork pixel count exceeds maximum allowed');
  }
}

export async function computeRasterSha256(raster: Rgba8Raster): Promise<Uint8Array> {
  if (raster.data.length !== raster.width * raster.height * 4) {
    throw new Error('Canonical RGBA8 raster buffer length mismatch');
  }
  return sha256(raster.data);
}

export async function computeRegionSha256Hex(
  raster: Rgba8Raster,
  region: [number, number, number, number],
): Promise<{ digest: Uint8Array; hex: string }> {
  const sub = extractRegion(raster, region);
  const digest = await computeRasterSha256(sub);
  return { digest, hex: bytesToHex(digest) };
}

export async function decodeImageBytesToRgba8(bytes: Uint8Array): Promise<{
  raster: Rgba8Raster;
  sourceFormat: 'png' | 'browser-raster';
  text: Record<string, string>;
}> {
  if (bytes.byteLength === 0) throw new Error('Empty image file');
  if (bytes.byteLength > CHM_MAX_FILE_BYTES) {
    throw new Error(`File exceeds ${Math.round(CHM_MAX_FILE_BYTES / 1048576)} MB safety limit`);
  }
  if (isPngBytes(bytes)) {
    const { raster, text } = decodePngToRgba8(bytes);
    return { raster, sourceFormat: 'png', text };
  }

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer]);
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob, {
      imageOrientation: 'from-image',
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    });
    try {
      const w = bitmap.width;
      const h = bitmap.height;
      if (w < 1 || h < 1 || w > CHM_MAX_ARTWORK_DIM || h > CHM_MAX_ARTWORK_DIM || w * h > CHM_MAX_PIXELS) {
        throw new Error(`Image dimensions (${w}x${h}) exceed safety limits`);
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Failed to create 2D canvas context');
      ctx.drawImage(bitmap, 0, 0);
      const img = ctx.getImageData(0, 0, w, h);
      return {
        raster: { width: w, height: h, data: new Uint8Array(img.data) },
        sourceFormat: 'browser-raster',
        text: {},
      };
    } finally {
      bitmap.close();
    }
  }

  throw new Error('Non-PNG image decoding requires browser Canvas / createImageBitmap');
}
