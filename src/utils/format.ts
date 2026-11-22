import type { ArtworkItem } from '../types/art';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatUnixDate(unixSec: number, locale: 'ja' | 'en'): string {
  const date = new Date(unixSec * 1000);
  return date.toLocaleString(locale === 'ja' ? 'ja-JP' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function atelierFileUrl(filePath: string): string {
  return `atelier-file://local/?path=${encodeURIComponent(filePath)}`;
}

export function artworkThumbOrFullUrl(art: ArtworkItem): string {
  return art.thumbnailDataUrl || atelierFileUrl(art.filePath);
}

export function isVerifiedValid(art: ArtworkItem): boolean {
  return (
    art.chmSummary?.signatureStatus === 'valid' &&
    art.chmSummary?.integrityStatus === 'matched'
  );
}
