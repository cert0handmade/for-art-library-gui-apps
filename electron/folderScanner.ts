import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { nativeImage } from 'electron';
import type { ArtworkItem } from '../src/types/art';
import type { LibraryStore } from './libraryStore';
import { isPathWithinOrEqual, MAX_MAIN_DECODE_BYTES, MAX_MAIN_DECODE_PIXELS } from './security';

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif']);
const IGNORED_DIRS = new Set(['.git', 'node_modules', '.DS_Store', '@eaDir']);

export function toAtelierFileUrl(filePath: string): string {
  return `atelier-file://local/?path=${encodeURIComponent(filePath)}`;
}

export function artworkIdFromPath(filePath: string): string {
  const resolved = path.resolve(filePath);
  return crypto.createHash('sha1').update(resolved).digest('hex').slice(0, 16);
}

interface QuickPngProbe {
  width?: number;
  height?: number;
  text: Record<string, string>;
}

/**
 * Reads PNG IHDR dimensions and tEXt chunks without decoding full pixel buffers.
 */
function probePngHeaderAndText(filePath: string): QuickPngProbe {
  const text: Record<string, string> = {};
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const stat = fs.fstatSync(fd);
    const maxRead = Math.min(stat.size, 256 * 1024);
    const buf = Buffer.allocUnsafe(maxRead);
    const bytesRead = fs.readSync(fd, buf, 0, maxRead, 0);
    if (bytesRead < 33) return { text };

    if (
      buf[0] !== 0x89 ||
      buf[1] !== 0x50 ||
      buf[2] !== 0x4e ||
      buf[3] !== 0x47 ||
      buf[4] !== 0x0d ||
      buf[5] !== 0x0a ||
      buf[6] !== 0x1a ||
      buf[7] !== 0x0a
    ) {
      return { text };
    }

    let width: number | undefined;
    let height: number | undefined;
    let offset = 8;

    while (offset + 12 <= bytesRead) {
      const length = buf.readUInt32BE(offset);
      const tag = buf.toString('ascii', offset + 4, offset + 8);
      const dataStart = offset + 8;
      const dataEnd = dataStart + length;
      if (dataEnd + 4 > bytesRead) break;

      if (tag === 'IHDR' && length >= 8) {
        width = buf.readUInt32BE(dataStart);
        height = buf.readUInt32BE(dataStart + 4);
      } else if (tag === 'tEXt' && length > 0 && length < 4096) {
        const chunkData = buf.subarray(dataStart, dataEnd);
        const nul = chunkData.indexOf(0);
        if (nul > 0) {
          const key = chunkData.subarray(0, nul).toString('latin1');
          const val = chunkData.subarray(nul + 1).toString('latin1');
          text[key] = val;
        }
      } else if (tag === 'IDAT' || tag === 'IEND') {
        break;
      }
      offset = dataEnd + 4;
    }

    return { width, height, text };
  } catch {
    return { text };
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

function generateThumbnail(filePath: string, thumbPath: string): { width?: number; height?: number } {
  try {
    const img = nativeImage.createFromPath(filePath);
    if (img.isEmpty()) return {};
    const size = img.getSize();
    const maxEdge = 460;
    const resized =
      size.width > maxEdge || size.height > maxEdge
        ? size.width >= size.height
          ? img.resize({ width: maxEdge, quality: 'good' })
          : img.resize({ height: maxEdge, quality: 'good' })
        : img;
    fs.writeFileSync(thumbPath, resized.toJPEG(86));
    return { width: size.width, height: size.height };
  } catch {
    return {};
  }
}

export function buildArtworkEntry(
  filePath: string,
  folderPath: string,
  store: LibraryStore,
  existing?: ArtworkItem,
): ArtworkItem | null {
  const resolved = path.resolve(filePath);
  const ext = path.extname(resolved).toLowerCase();
  if (!IMAGE_EXTENSIONS.has(ext)) return null;

  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
    if (!stat.isFile()) return null;
  } catch {
    return null;
  }

  const id = existing?.id ?? artworkIdFromPath(resolved);
  const thumbFile = path.join(store.thumbnailsDir, `${id}.jpg`);
  const needsRefresh =
    !existing ||
    existing.mtimeMs !== stat.mtimeMs ||
    existing.fileSizeBytes !== stat.size ||
    !fs.existsSync(thumbFile);
  // Never hand attacker-sized images to the main-process decoder.
  const canDecode = stat.size <= MAX_MAIN_DECODE_BYTES;

  let width = existing?.width;
  let height = existing?.height;
  let pngText: Record<string, string> = {};

  if (ext === '.png' && needsRefresh && canDecode) {
    const probe = probePngHeaderAndText(resolved);
    if (probe.width) width = probe.width;
    if (probe.height) height = probe.height;
    pngText = probe.text;
  }

  const tooManyPixels =
    typeof width === 'number' &&
    typeof height === 'number' &&
    width * height > MAX_MAIN_DECODE_PIXELS;

  if (needsRefresh && canDecode && !tooManyPixels) {
    const dim = generateThumbnail(resolved, thumbFile);
    if (!width && dim.width) width = dim.width;
    if (!height && dim.height) height = dim.height;
  }

  const baseTitle = path.basename(resolved, ext);
  const hasChmHeader = pngText['CHM-Protocol'] === '1' || Boolean(pngText['CHM-Artwork-ID']);

  const chmSummary = needsRefresh
    ? hasChmHeader
      ? {
          signatureStatus: existing?.chmSummary?.signatureStatus ?? ('missing' as const),
          integrityStatus: existing?.chmSummary?.integrityStatus ?? ('not-checked' as const),
          identityStatus: existing?.chmSummary?.identityStatus ?? ('unknown' as const),
          qrFound: existing?.chmSummary?.qrFound ?? false,
          pngSoftware: pngText.Software,
          pngChmProtocol: pngText['CHM-Protocol'],
          pngArtworkId: pngText['CHM-Artwork-ID'],
          verifiedAt: existing?.chmSummary?.verifiedAt ?? '',
          ...existing?.chmSummary,
        }
      : undefined
    : existing?.chmSummary;

  return {
    id,
    filePath: resolved,
    fileName: path.basename(resolved),
    folderPath: path.resolve(folderPath),
    extension: ext.slice(1).toUpperCase(),
    fileSizeBytes: stat.size,
    mtimeMs: stat.mtimeMs,
    width,
    height,
    title: existing?.title || chmSummary?.artworkTitle || baseTitle,
    artist: existing?.artist || chmSummary?.authorName || '',
    favorite: existing?.favorite ?? false,
    rating: existing?.rating ?? 0,
    tags: existing?.tags ?? [],
    collectionIds: existing?.collectionIds ?? [],
    notes: existing?.notes ?? '',
    chmSummary,
    thumbnailDataUrl: fs.existsSync(thumbFile) ? toAtelierFileUrl(thumbFile) : undefined,
    addedAt: existing?.addedAt ?? new Date().toISOString(),
    lastViewedAt: existing?.lastViewedAt,
  };
}

function collectFilesRecursive(
  rootDir: string,
  out: string[],
  boundaryRootReal: string,
  visitedDirs = new Set<string>(),
): void {
  let real: string;
  try {
    real = fs.realpathSync(rootDir);
  } catch {
    return;
  }
  if (visitedDirs.has(real)) return;
  visitedDirs.add(real);

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') || IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      collectFilesRecursive(full, out, boundaryRootReal, visitedDirs);
    } else if (entry.isFile()) {
      if (IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        out.push(full);
      }
    } else if (entry.isSymbolicLink()) {
      try {
        // A symlink may only be indexed when it stays inside the watched root;
        // otherwise a link dropped into the folder would widen the library
        // boundary to arbitrary files on disk.
        const targetReal = fs.realpathSync(full);
        if (!isPathWithinOrEqual(boundaryRootReal, targetReal)) continue;
        const st = fs.statSync(full);
        if (st.isDirectory()) {
          collectFilesRecursive(full, out, boundaryRootReal, visitedDirs);
        } else if (st.isFile() && IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
          out.push(full);
        }
      } catch {
        // Ignore broken symlinks
      }
    }
  }
}

export function scanAllWatchedFolders(store: LibraryStore): { addedOrUpdated: number; removed: number } {
  const db = store.getSnapshot();
  const seenPaths = new Set<string>();
  const batch: ArtworkItem[] = [];

  for (const folder of db.watchedFolders) {
    if (!fs.existsSync(folder.path)) continue;
    let folderReal: string;
    try {
      folderReal = fs.realpathSync(folder.path);
    } catch {
      continue;
    }
    const files: string[] = [];
    collectFilesRecursive(folder.path, files, folderReal);

    for (const filePath of files) {
      const resolved = path.resolve(filePath);
      seenPaths.add(resolved);
      const id = artworkIdFromPath(resolved);
      const existing = db.artworks[id];
      const item = buildArtworkEntry(resolved, folder.path, store, existing);
      if (item) {
        if (
          !existing ||
          existing.mtimeMs !== item.mtimeMs ||
          existing.fileSizeBytes !== item.fileSizeBytes ||
          existing.thumbnailDataUrl !== item.thumbnailDataUrl
        ) {
          batch.push(item);
        }
      }
    }
    store.markFolderScanned(folder.path);
  }

  const watchedSet = new Set(db.watchedFolders.map((f) => path.resolve(f.path)));
  let removed = 0;
  for (const [id, art] of Object.entries(db.artworks)) {
    const inWatched = watchedSet.has(path.resolve(art.folderPath));
    if (inWatched && !seenPaths.has(path.resolve(art.filePath))) {
      store.deleteArtworkEntry(id);
      removed++;
    } else if (!inWatched && !fs.existsSync(art.filePath)) {
      store.deleteArtworkEntry(id);
      removed++;
    }
  }

  if (batch.length > 0) {
    store.upsertArtworksBatch(batch);
  }

  return { addedOrUpdated: batch.length, removed };
}

export class FolderWatchManager {
  private watchers = new Map<string, fs.FSWatcher>();
  private debounceTimer: NodeJS.Timeout | null = null;

  syncWatchers(store: LibraryStore, onChange: () => void): void {
    const db = store.getSnapshot();
    const desired = new Set(db.watchedFolders.map((f) => path.resolve(f.path)));

    for (const [dir, watcher] of this.watchers.entries()) {
      if (!desired.has(dir)) {
        watcher.close();
        this.watchers.delete(dir);
      }
    }

    for (const dir of desired) {
      if (this.watchers.has(dir) || !fs.existsSync(dir)) continue;
      try {
        const watcher = fs.watch(dir, { recursive: true }, () => {
          if (this.debounceTimer) clearTimeout(this.debounceTimer);
          this.debounceTimer = setTimeout(() => {
            const res = scanAllWatchedFolders(store);
            if (res.addedOrUpdated > 0 || res.removed > 0) {
              onChange();
            }
          }, 500);
        });
        watcher.on('error', () => {
          // Ignore transient watcher errors
        });
        this.watchers.set(dir, watcher);
      } catch {
        // Fallback if recursive watch isn't supported
      }
    }
  }

  closeAll(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    for (const watcher of this.watchers.values()) {
      watcher.close();
    }
    this.watchers.clear();
  }
}
