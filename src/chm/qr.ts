import QRCode from 'qrcode';
import jsQR from 'jsqr';
import type { QrPlacement, QrTheme } from '../types/art';
import { CHM_MAX_SIGNED_DIM } from './constants';
import { extractRegion, type Rgba8Raster } from './png';

export interface QrMatrix {
  size: number;
  version: number;
  errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H';
  data: Uint8Array;
}

export interface QrBurnOptions {
  placement: QrPlacement;
  theme: QrTheme;
  marginPx: number;
  modulePx?: number;
  quietZoneModules?: number;
  showLabel: boolean;
  labelLines?: string[];
}

export interface QrBurnLayout {
  outWidth: number;
  outHeight: number;
  artRegion: [number, number, number, number];
  qrBox: { x: number; y: number; size: number; modulePx: number; quietZoneModules: number };
  footerBar: { x: number; y: number; width: number; height: number };
  labelArea: { x: number; y: number; width: number; height: number } | null;
}

export function generateQrMatrix(text: string, errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H' = 'M'): QrMatrix {
  if (!text) throw new Error('QR payload text must be non-empty');
  const qr = QRCode.create(text, { errorCorrectionLevel });
  return {
    size: qr.modules.size,
    version: qr.version,
    errorCorrectionLevel,
    data: new Uint8Array(qr.modules.data),
  };
}

function autoModuleSize(artW: number, artH: number, qrModules: number): number {
  const target = Math.max(140, Math.min(420, Math.round(Math.max(artW, artH) * 0.18)));
  const totalModules = qrModules + 8;
  return Math.max(2, Math.min(8, Math.round(target / totalModules)));
}

export function computeQrBurnLayout(
  artW: number,
  artH: number,
  qrModules: number,
  options: QrBurnOptions,
): QrBurnLayout {
  const margin = Math.max(8, Math.min(120, Math.round(options.marginPx)));
  const quietZoneModules = Math.max(4, options.quietZoneModules ?? 4);
  const modulePx =
    options.modulePx && options.modulePx >= 2
      ? Math.min(12, Math.round(options.modulePx))
      : autoModuleSize(artW, artH, qrModules);

  const qrSize = (qrModules + quietZoneModules * 2) * modulePx;
  const pad = Math.max(12, Math.round(margin * 0.6));
  const footerHeight = qrSize + pad * 2;
  const minFooterWidth = qrSize + pad * 2;
  const innerWidth = Math.max(artW, minFooterWidth);
  const outWidth = innerWidth + margin * 2;
  const outHeight = artH + margin * 2 + footerHeight;

  if (outWidth > CHM_MAX_SIGNED_DIM || outHeight > CHM_MAX_SIGNED_DIM) {
    throw new Error(`Signed output dimensions (${outWidth}x${outHeight}) exceed maximum (${CHM_MAX_SIGNED_DIM}px)`);
  }

  const isTop = options.placement === 'top-right';
  const artX = margin + Math.floor((innerWidth - artW) / 2);
  const artY = isTop ? margin + footerHeight : margin;

  const footerBar = {
    x: margin,
    y: isTop ? margin : margin + artH,
    width: innerWidth,
    height: footerHeight,
  };

  let qrX: number;
  if (options.placement === 'bottom-left') {
    qrX = footerBar.x + pad;
  } else if (options.placement === 'bottom-center') {
    qrX = footerBar.x + Math.floor((footerBar.width - qrSize) / 2);
  } else {
    qrX = footerBar.x + footerBar.width - pad - qrSize;
  }
  const qrY = footerBar.y + pad;

  let labelArea: { x: number; y: number; width: number; height: number } | null = null;
  if (options.showLabel && options.placement !== 'bottom-center') {
    if (options.placement === 'bottom-left') {
      const lx = qrX + qrSize + 16;
      const lw = footerBar.x + footerBar.width - pad - lx;
      if (lw >= 140) {
        labelArea = { x: lx, y: qrY, width: lw, height: qrSize };
      }
    } else {
      const lx = footerBar.x + pad;
      const lw = qrX - 16 - lx;
      if (lw >= 140) {
        labelArea = { x: lx, y: qrY, width: lw, height: qrSize };
      }
    }
  }

  return {
    outWidth,
    outHeight,
    artRegion: [artX, artY, artW, artH],
    qrBox: { x: qrX, y: qrY, size: qrSize, modulePx, quietZoneModules },
    footerBar,
    labelArea,
  };
}

function fillRect(
  buf: Uint8Array,
  strideW: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  r: number,
  g: number,
  b: number,
  a: number,
): void {
  const xEnd = rx + rw;
  const yEnd = ry + rh;
  for (let y = ry; y < yEnd; y++) {
    let idx = (y * strideW + rx) * 4;
    for (let x = rx; x < xEnd; x++) {
      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = a;
      idx += 4;
    }
  }
}

function renderLabelBitmap(
  width: number,
  height: number,
  lines: string[],
  theme: QrTheme,
): Uint8ClampedArray | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, width, height);

  const isLight = theme === 'pure-white';
  const primaryColor = isLight ? '#0f172a' : '#e2e8f0';
  const accentColor = isLight ? '#0369a1' : '#38bdf8';
  const mutedColor = isLight ? '#475569' : '#94a3b8';

  const fontSize = Math.max(12, Math.min(18, Math.floor(height / Math.max(5, lines.length + 2))));
  const lineHeight = Math.round(fontSize * 1.4);
  const blockHeight = lines.length * lineHeight;
  let y = Math.max(fontSize, Math.floor((height - blockHeight) / 2) + fontSize);
  ctx.textBaseline = 'alphabetic';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i === 0) {
      ctx.font = `700 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = accentColor;
    } else if (i === 1) {
      ctx.font = `600 ${Math.max(11, fontSize - 1)}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = primaryColor;
    } else {
      ctx.font = `500 ${Math.max(10, fontSize - 2)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.fillStyle = mutedColor;
    }
    ctx.fillText(line, 0, y, width);
    y += lineHeight;
  }

  return ctx.getImageData(0, 0, width, height).data;
}

function compositeRgba(
  dst: Uint8Array,
  dstW: number,
  dx: number,
  dy: number,
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
): void {
  for (let row = 0; row < srcH; row++) {
    for (let col = 0; col < srcW; col++) {
      const sIdx = (row * srcW + col) * 4;
      const sa = src[sIdx + 3];
      if (sa === 0) continue;
      const dIdx = ((dy + row) * dstW + (dx + col)) * 4;
      if (sa === 255) {
        dst[dIdx] = src[sIdx];
        dst[dIdx + 1] = src[sIdx + 1];
        dst[dIdx + 2] = src[sIdx + 2];
        dst[dIdx + 3] = 255;
      } else {
        const inv = 255 - sa;
        const da = dst[dIdx + 3];
        const outA = sa + Math.round((da * inv) / 255);
        if (outA > 0) {
          dst[dIdx] = Math.round((src[sIdx] * sa + dst[dIdx] * da * (inv / 255)) / outA);
          dst[dIdx + 1] = Math.round((src[sIdx + 1] * sa + dst[dIdx + 1] * da * (inv / 255)) / outA);
          dst[dIdx + 2] = Math.round((src[sIdx + 2] * sa + dst[dIdx + 2] * da * (inv / 255)) / outA);
          dst[dIdx + 3] = outA;
        }
      }
    }
  }
}

export function burnQrOntoRaster(
  artwork: Rgba8Raster,
  qr: QrMatrix,
  options: QrBurnOptions,
): { raster: Rgba8Raster; layout: QrBurnLayout } {
  const layout = computeQrBurnLayout(artwork.width, artwork.height, qr.size, options);
  const { outWidth, outHeight, artRegion, qrBox, footerBar, labelArea } = layout;
  const out = new Uint8Array(outWidth * outHeight * 4);

  if (options.theme === 'pure-white') {
    fillRect(out, outWidth, 0, 0, outWidth, outHeight, 248, 250, 252, 255);
    fillRect(out, outWidth, footerBar.x, footerBar.y, footerBar.width, footerBar.height, 241, 245, 249, 255);
  } else if (options.theme === 'transparent-margin') {
    fillRect(out, outWidth, 0, 0, outWidth, outHeight, 0, 0, 0, 0);
    fillRect(out, outWidth, footerBar.x, footerBar.y, footerBar.width, footerBar.height, 11, 22, 38, 235);
  } else {
    fillRect(out, outWidth, 0, 0, outWidth, outHeight, 6, 17, 30, 255);
    fillRect(out, outWidth, footerBar.x, footerBar.y, footerBar.width, footerBar.height, 11, 25, 44, 255);
  }

  const [ax, ay, aw, ah] = artRegion;
  const srcStride = aw * 4;
  const dstStride = outWidth * 4;
  for (let row = 0; row < ah; row++) {
    const srcOff = row * srcStride;
    const dstOff = (ay + row) * dstStride + ax * 4;
    out.set(artwork.data.subarray(srcOff, srcOff + srcStride), dstOff);
  }

  fillRect(out, outWidth, qrBox.x, qrBox.y, qrBox.size, qrBox.size, 255, 255, 255, 255);
  const modStartX = qrBox.x + qrBox.quietZoneModules * qrBox.modulePx;
  const modStartY = qrBox.y + qrBox.quietZoneModules * qrBox.modulePx;
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (qr.data[r * qr.size + c]) {
        fillRect(
          out,
          outWidth,
          modStartX + c * qrBox.modulePx,
          modStartY + r * qrBox.modulePx,
          qrBox.modulePx,
          qrBox.modulePx,
          0,
          0,
          0,
          255,
        );
      }
    }
  }

  if (labelArea && options.labelLines && options.labelLines.length > 0) {
    const labelPixels = renderLabelBitmap(labelArea.width, labelArea.height, options.labelLines, options.theme);
    if (labelPixels) {
      compositeRgba(out, outWidth, labelArea.x, labelArea.y, labelPixels, labelArea.width, labelArea.height);
    }
  }

  return { raster: { width: outWidth, height: outHeight, data: out }, layout };
}

function tryJsQr(raster: Rgba8Raster): string | null {
  const clamped = new Uint8ClampedArray(raster.data.buffer, raster.data.byteOffset, raster.data.byteLength);
  const res = jsQR(clamped, raster.width, raster.height, { inversionAttempts: 'attemptBoth' });
  return res?.data ?? null;
}

export function scanQrFromRgba(raster: Rgba8Raster): string | null {
  const { width, height } = raster;
  // 1) Try bottom footer band first (most CHM artworks place QR in bottom bar)
  const bandH = Math.min(height, Math.max(240, Math.round(height * 0.35)));
  if (bandH < height) {
    const bottom = extractRegion(raster, [0, height - bandH, width, bandH]);
    const hitBottom = tryJsQr(bottom);
    if (hitBottom) return hitBottom;

    // 2) Try top band (placement === 'top-right')
    const top = extractRegion(raster, [0, 0, width, bandH]);
    const hitTop = tryJsQr(top);
    if (hitTop) return hitTop;
  }

  // 3) Full raster scan
  return tryJsQr(raster);
}
