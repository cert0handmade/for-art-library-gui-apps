import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  ArtworkItem,
  LibraryDatabase,
  LocalSigningKey,
  TrustedPublicKey,
} from '../src/types/art';

/**
 * Small, dependency-free security helpers shared by the Electron main process
 * and the vitest regression suite. Nothing in this module may import 'electron'
 * so that the path / payload / URL rules stay unit-testable in plain Node.
 */

/** Maximum size we are willing to read for a single artwork file (8K RGBA PNGs can be large). */
export const MAX_IMAGE_BYTES = 128 * 1024 * 1024;
/** Maximum size of a renderer-supplied certified PNG before it is written to disk. */
export const MAX_SIGNED_PNG_BYTES = 128 * 1024 * 1024;
/** Maximum size of JSON documents exchanged with the renderer. */
export const MAX_JSON_BYTES = 8 * 1024 * 1024;
/** Maximum size of a source image the main process will decode for thumbnails. */
export const MAX_MAIN_DECODE_BYTES = 128 * 1024 * 1024;
/** Maximum pixel count the main process will decode (PNG dimensions are probed first). */
export const MAX_MAIN_DECODE_PIXELS = 40_000_000;

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif']);
const NO_FOLLOW = typeof fs.constants.O_NOFOLLOW === 'number' ? fs.constants.O_NOFOLLOW : 0;

export function isImageExtension(filePath: string): boolean {
  return IMAGE_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

/** True when `candidate` is a strict descendant of `root` (both resolved lexically). */
export function isPathInside(root: string, candidate: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(candidate));
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/** True when `candidate` is `root` itself or a descendant. */
export function isPathWithinOrEqual(root: string, candidate: string): boolean {
  const resolvedRoot = path.resolve(root);
  const resolvedCandidate = path.resolve(candidate);
  return resolvedRoot === resolvedCandidate || isPathInside(resolvedRoot, resolvedCandidate);
}

/**
 * Canonicalise a path by resolving symlinks. Missing paths fall back to a
 * lexical resolve so that not-yet-created write targets can still be compared.
 */
export function canonicalPath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  try {
    return fs.realpathSync.native(resolved);
  } catch {
    return resolved;
  }
}

/** Reject path separators, NUL/control characters, dot names and Windows device names. */
export function sanitizeSuggestedFileName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.normalize('NFC').trim();
  if (!trimmed) return null;
  if (/[/\\\0]/.test(trimmed)) return null;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  // Windows treats these as illegal / alternate-data-stream separators.
  if (process.platform === 'win32' && /[:*?"<>|]/.test(trimmed)) return null;
  if (trimmed === '.' || trimmed === '..' || trimmed.startsWith('.')) return null;
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(trimmed)) return null;
  const cleaned = trimmed.replace(/[. ]+$/g, '');
  if (!cleaned) return null;
  return cleaned.slice(0, 160).trim() || null;
}

/**
 * Convert a renderer-supplied suggested name into the base name used for the
 * `*.certified.png` output. Returns null when the name cannot be made safe.
 */
export function certifiedNameBase(raw: unknown): string | null {
  const safe = sanitizeSuggestedFileName(raw);
  if (!safe) return null;
  const base = safe.replace(/\.[^.]+$/, '') || safe;
  // `base` cannot contain separators (checked above); strip a trailing dot run again.
  const cleaned = base.replace(/[. ]+$/g, '');
  return cleaned || null;
}

function openExclusive(filePath: string): number {
  return fs.openSync(filePath, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
}

function writeAll(fd: number, data: Uint8Array): void {
  try {
    fs.writeFileSync(fd, data);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Write a certified PNG into `outputDir` without ever overwriting an existing
 * file. On collision a numbered suffix is appended (`name (2).certified.png`).
 * Uses O_CREAT|O_EXCL so a pre-planted symlink at the target is not followed.
 */
export function writeCertifiedPng(
  outputDir: string,
  baseName: string,
  bytes: Uint8Array,
): string {
  const dir = path.resolve(outputDir);
  if (sanitizeSuggestedFileName(baseName) !== baseName) {
    throw new Error('Invalid certified file name');
  }
  for (let index = 0; index < 100; index++) {
    const suffix = index === 0 ? '' : ` (${index + 1})`;
    const candidate = path.join(dir, `${baseName}${suffix}.certified.png`);
    try {
      const fd = openExclusive(candidate);
      writeAll(fd, bytes);
      return candidate;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') continue;
      throw err;
    }
  }
  throw new Error('Unable to allocate a unique certified file name');
}

/**
 * Overwrite a user-confirmed save target (the path comes from a native save
 * dialog). O_NOFOLLOW prevents writing through a symlink planted at the target.
 */
export function writeFileNoFollow(targetPath: string, data: Uint8Array | string): void {
  const flags =
    fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC | NO_FOLLOW;
  const fd = fs.openSync(targetPath, flags, 0o600);
  try {
    fs.writeFileSync(fd, data);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Read a regular file with O_NOFOLLOW and a hard size cap. Prevents symlink
 * substitution between the authorization check and the actual read.
 */
export async function readFileNoFollow(filePath: string, maxBytes: number): Promise<Buffer> {
  const handle = await fs.promises.open(filePath, fs.constants.O_RDONLY | NO_FOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error('Not a regular file');
    if (stat.size > maxBytes) throw new Error('File exceeds size limit');
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

/** Bounded read that follows symlinks (only for paths chosen through a native dialog). */
export function readFileBoundedSync(filePath: string, maxBytes: number): Buffer {
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) throw new Error('Not a regular file');
  if (stat.size > maxBytes) throw new Error('File exceeds size limit');
  return fs.readFileSync(filePath);
}

export function validatePngBytes(value: unknown, maxBytes = MAX_SIGNED_PNG_BYTES): Buffer {
  if (!(value instanceof Uint8Array)) throw new Error('Invalid PNG payload');
  if (value.byteLength > maxBytes) throw new Error('PNG payload exceeds size limit');
  const buffer = Buffer.isBuffer(value)
    ? value
    : Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buffer.length < signature.length || signature.some((byte, i) => buffer[i] !== byte)) {
    throw new Error('Invalid PNG payload');
  }
  return buffer;
}

/**
 * Parse the custom protocol URL. Only `atelier-file://local/?path=<absolute>`
 * is accepted: the host is matched case-insensitively, no legacy fallback
 * parsing is performed, and `.`/`..` segments are rejected outright.
 */
export function parseAtelierFileUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string' || !rawUrl || rawUrl.length > 8192) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'atelier-file:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.hostname.toLowerCase() !== 'local') return null;
  const rawPath = parsed.searchParams.get('path');
  if (!rawPath || rawPath.includes('\0') || rawPath.length > 4096) return null;
  if (!path.isAbsolute(rawPath)) return null;
  const segments = rawPath.split(/[\\/]+/);
  if (segments.includes('.') || segments.includes('..')) return null;
  return path.resolve(rawPath);
}

export interface PathAuthorizationDeps {
  isPathAllowed: (targetPath: string) => boolean;
  maxBytes?: number;
  /** When true, only known image extensions may be served. */
  requireImageExtension?: boolean;
}

/**
 * Authorize a file path for a privileged read. The canonical (symlink-resolved)
 * path is used both for the authorization decision and for the returned path.
 */
export function authorizeLocalFile(rawPath: unknown, deps: PathAuthorizationDeps): string {
  if (typeof rawPath !== 'string' || !rawPath || rawPath.includes('\0') || rawPath.length > 4096) {
    throw new Error('Invalid file path');
  }
  const canonical = canonicalPath(rawPath);
  if (!deps.isPathAllowed(canonical)) {
    throw new Error('Access denied: file is outside the registered library');
  }
  const stat = fs.statSync(canonical);
  if (!stat.isFile()) throw new Error('Access denied: not a regular file');
  if (stat.size > (deps.maxBytes ?? MAX_IMAGE_BYTES)) throw new Error('Access denied: file too large');
  return canonical;
}

/** Authorize and canonicalise an `atelier-file://` URL for serving. */
export function resolveAuthorizedProtocolPath(
  rawUrl: unknown,
  deps: PathAuthorizationDeps,
): string | null {
  const parsedPath = parseAtelierFileUrl(rawUrl);
  if (!parsedPath) return null;
  try {
    const authorized = authorizeLocalFile(parsedPath, deps);
    if (deps.requireImageExtension && !isImageExtension(authorized)) return null;
    return authorized;
  } catch {
    return null;
  }
}

export interface TrustedFrameOptions {
  devOrigin: string | null;
  appDistDir: string;
}

/**
 * A renderer frame is trusted when it is the packaged index.html under the app
 * bundle, or (in development) any document served from the Vite dev origin.
 */
export function isTrustedFrameUrl(frameUrl: unknown, opts: TrustedFrameOptions): boolean {
  if (typeof frameUrl !== 'string' || !frameUrl) return false;
  if (opts.devOrigin) {
    try {
      if (new URL(frameUrl).origin === opts.devOrigin) return true;
    } catch {
      // fall through to file checks
    }
  }
  if (!frameUrl.startsWith('file://')) return false;
  let filePath: string;
  try {
    filePath = fileURLToPath(new URL(frameUrl));
  } catch {
    return false;
  }
  if (!isPathWithinOrEqual(path.resolve(opts.appDistDir), filePath)) return false;
  return path.basename(filePath) === 'index.html';
}

export function isAllowedExternalUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl || rawUrl.length > 4096) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username || parsed.password) return false;
    if (parsed.protocol === 'https:') return true;
    return parsed.protocol === 'http:' && parsed.hostname === 'localhost';
  } catch {
    return false;
  }
}

export function validateId(rawId: unknown): string {
  if (typeof rawId !== 'string' || !rawId || rawId.length > 256 || rawId.includes('\0')) {
    throw new Error('Invalid identifier');
  }
  return rawId;
}

function validateString(value: unknown, field: string, maxLength: number, allowEmpty = true): string {
  if (typeof value !== 'string') throw new Error(`Invalid ${field}`);
  if (!allowEmpty && value.length === 0) throw new Error(`Invalid ${field}`);
  if (value.length > maxLength) throw new Error(`${field} is too long`);
  return value;
}

const MUTABLE_ARTWORK_FIELDS = new Set([
  'title',
  'artist',
  'favorite',
  'rating',
  'tags',
  'notes',
  'collectionIds',
  'chmSummary',
  'lastViewedAt',
]);

/**
 * Whitelist the renderer-mutable fields of an artwork record. In particular
 * `filePath`, `folderPath`, `fileName` and `id` are never accepted from IPC,
 * because those fields feed the renderer-visible authorization decisions.
 */
export function sanitizeArtworkPatch(rawPatch: unknown): Partial<ArtworkItem> {
  if (!rawPatch || typeof rawPatch !== 'object' || Array.isArray(rawPatch)) {
    throw new Error('Invalid artwork patch');
  }
  const patch = rawPatch as Record<string, unknown>;
  const result: Partial<ArtworkItem> = {};
  for (const key of Object.keys(patch)) {
    if (!MUTABLE_ARTWORK_FIELDS.has(key)) continue;
    const value = patch[key];
    switch (key) {
      case 'title':
        result.title = validateString(value, 'title', 300);
        break;
      case 'artist':
        result.artist = validateString(value, 'artist', 200);
        break;
      case 'notes':
        result.notes = validateString(value, 'notes', 20000);
        break;
      case 'lastViewedAt':
        result.lastViewedAt = validateString(value, 'lastViewedAt', 64);
        break;
      case 'favorite':
        if (typeof value !== 'boolean') throw new Error('Invalid favorite');
        result.favorite = value;
        break;
      case 'rating':
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 5) {
          throw new Error('Invalid rating');
        }
        result.rating = value;
        break;
      case 'tags':
        if (!Array.isArray(value) || value.length > 50) throw new Error('Invalid tags');
        result.tags = value.map((tag) => validateString(tag, 'tag', 64, false));
        break;
      case 'collectionIds':
        if (!Array.isArray(value) || value.length > 100) throw new Error('Invalid collectionIds');
        result.collectionIds = value.map((id) => validateString(id, 'collectionId', 128, false));
        break;
      case 'chmSummary':
        if (value === null) {
          result.chmSummary = undefined;
        } else {
          if (typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid chmSummary');
          if (JSON.stringify(value).length > 100_000) throw new Error('chmSummary is too large');
          result.chmSummary = value as ArtworkItem['chmSummary'];
        }
        break;
      default:
        break;
    }
  }
  return result;
}

const SETTINGS_KEYS = new Set(['locale', 'verifyBaseUrl', 'cardAspect', 'gridDensity']);

export function sanitizeSettingsPatch(
  rawPatch: unknown,
): Partial<LibraryDatabase['settings']> {
  if (!rawPatch || typeof rawPatch !== 'object' || Array.isArray(rawPatch)) {
    throw new Error('Invalid settings patch');
  }
  const patch = rawPatch as Record<string, unknown>;
  const result: Partial<LibraryDatabase['settings']> = {};
  for (const key of Object.keys(patch)) {
    if (!SETTINGS_KEYS.has(key)) continue;
    const value = patch[key];
    switch (key) {
      case 'locale':
        if (value !== 'ja' && value !== 'en') throw new Error('Invalid locale');
        result.locale = value;
        break;
      case 'verifyBaseUrl': {
        if (typeof value !== 'string' || value.length > 2048) throw new Error('Invalid verifyBaseUrl');
        const parsed = new URL(value);
        if (parsed.protocol !== 'https:') throw new Error('verifyBaseUrl must use https');
        result.verifyBaseUrl = value;
        break;
      }
      case 'cardAspect':
        if (value !== 'portrait' && value !== 'square' && value !== 'contain') {
          throw new Error('Invalid cardAspect');
        }
        result.cardAspect = value;
        break;
      case 'gridDensity':
        if (value !== 'compact' && value !== 'comfortable' && value !== 'showcase') {
          throw new Error('Invalid gridDensity');
        }
        result.gridDensity = value;
        break;
      default:
        break;
    }
  }
  return result;
}

export function sanitizeCollectionInput(rawInput: unknown): {
  name: string;
  description?: string;
  accentColor?: string;
} {
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    throw new Error('Invalid collection input');
  }
  const input = rawInput as Record<string, unknown>;
  const name = validateString(input.name, 'collection name', 64, false).trim();
  if (!name) throw new Error('Invalid collection name');
  const description =
    input.description === undefined ? undefined : validateString(input.description, 'description', 240);
  const accentColor =
    input.accentColor === undefined ? undefined : validateString(input.accentColor, 'accentColor', 32);
  return { name, description, accentColor };
}

export function sanitizeCollectionPatch(rawPatch: unknown): {
  name?: string;
  description?: string;
  accentColor?: string;
} {
  if (!rawPatch || typeof rawPatch !== 'object' || Array.isArray(rawPatch)) {
    throw new Error('Invalid collection patch');
  }
  const patch = rawPatch as Record<string, unknown>;
  const result: { name?: string; description?: string; accentColor?: string } = {};
  if (patch.name !== undefined) result.name = validateString(patch.name, 'collection name', 64, false);
  if (patch.description !== undefined) result.description = validateString(patch.description, 'description', 240);
  if (patch.accentColor !== undefined) result.accentColor = validateString(patch.accentColor, 'accentColor', 32);
  return result;
}

export function sanitizeExportFileName(rawName: unknown): string | null {
  const safe = sanitizeSuggestedFileName(rawName);
  if (!safe) return null;
  return safe.toLowerCase().endsWith('.json') ? safe : `${safe}.json`;
}

function asRecord(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Invalid ${field}`);
  return value as Record<string, unknown>;
}

export function sanitizeSigningKey(rawKey: unknown): LocalSigningKey {
  const key = asRecord(rawKey, 'signing key');
  const backup = asRecord(key.encryptedBackup, 'encrypted key backup');
  if (backup.format !== 'certified-handmade-key-backup' || backup.version !== 1) {
    throw new Error('Invalid encrypted key backup');
  }
  return {
    id: validateString(key.id, 'key id', 256, false),
    label: validateString(key.label, 'key label', 200),
    publicKeyBase64Url: validateString(key.publicKeyBase64Url, 'public key', 256, false),
    fingerprintHex: validateString(key.fingerprintHex, 'fingerprint', 256),
    fingerprintShort: validateString(key.fingerprintShort, 'short fingerprint', 64),
    encryptedBackup: {
      ...(backup as unknown as LocalSigningKey['encryptedBackup']),
      salt: validateString(backup.salt, 'salt', 256),
      iv: validateString(backup.iv, 'iv', 256),
      ciphertext: validateString(backup.ciphertext, 'ciphertext', 64 * 1024),
    },
    hasBackupDownloaded: key.hasBackupDownloaded === true,
    createdAt: validateString(key.createdAt, 'createdAt', 64),
  };
}

export function sanitizeTrustedKey(rawKey: unknown): TrustedPublicKey {
  const key = asRecord(rawKey, 'trusted key');
  return {
    publicKeyBase64Url: validateString(key.publicKeyBase64Url, 'public key', 256, false),
    fingerprintHex: validateString(key.fingerprintHex, 'fingerprint', 256),
    fingerprintShort: validateString(key.fingerprintShort, 'short fingerprint', 64),
    label: validateString(key.label, 'label', 200),
    note: key.note === undefined ? undefined : validateString(key.note, 'note', 2000),
    addedAt: validateString(key.addedAt, 'addedAt', 64),
  };
}
