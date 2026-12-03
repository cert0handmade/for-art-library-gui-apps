import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { LibraryStore } from '../electron/libraryStore';
import {
  authorizeLocalFile,
  canonicalPath,
  certifiedNameBase,
  isAllowedExternalUrl,
  isPathInside,
  isTrustedFrameUrl,
  MAX_IMAGE_BYTES,
  parseAtelierFileUrl,
  readFileNoFollow,
  resolveAuthorizedProtocolPath,
  sanitizeArtworkPatch,
  sanitizeCollectionInput,
  sanitizeExportFileName,
  sanitizeSettingsPatch,
  sanitizeSigningKey,
  sanitizeSuggestedFileName,
  validatePngBytes,
  writeCertifiedPng,
  writeFileNoFollow,
} from '../electron/security';
import type { ArtworkItem, LocalSigningKey } from '../src/types/art';

const tempRoots: string[] = [];

function makeTempDir(prefix = 'atelier-security-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempRoots.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempRoots.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const pngBytes = Buffer.concat([PNG_SIGNATURE, Buffer.from('test-payload')]);

interface StoreFixture {
  store: LibraryStore;
  root: string;
  userData: string;
  libraryDir: string;
}

function makeStoreFixture(): StoreFixture {
  const root = makeTempDir('atelier-store-');
  const userData = path.join(root, 'userdata');
  const libraryDir = path.join(root, 'library');
  fs.mkdirSync(userData, { recursive: true });
  fs.mkdirSync(libraryDir, { recursive: true });
  const store = new LibraryStore(userData, 'en');
  store.addWatchedFolder(libraryDir);
  return { store, root, userData, libraryDir };
}

function makeArtwork(overrides: Partial<ArtworkItem> & Pick<ArtworkItem, 'id' | 'filePath'>): ArtworkItem {
  const filePath = path.resolve(overrides.filePath);
  return {
    id: overrides.id,
    filePath,
    fileName: path.basename(filePath),
    folderPath: path.dirname(filePath),
    extension: 'PNG',
    fileSizeBytes: 10,
    mtimeMs: 1,
    title: 'Untitled',
    artist: '',
    favorite: false,
    rating: 0,
    tags: [],
    collectionIds: [],
    notes: '',
    addedAt: new Date(0).toISOString(),
    ...overrides,
  };
}

describe('atelier-file:// URL authorization', () => {
  it('accepts only atelier-file://local/?path=<absolute path>', () => {
    const root = makeTempDir();
    const target = path.join(root, '作品 01.png');
    const url = `atelier-file://local/?path=${encodeURIComponent(target)}`;
    expect(parseAtelierFileUrl(url)).toBe(path.resolve(target));
  });

  it('matches the local host case-insensitively', () => {
    const root = makeTempDir();
    const target = path.join(root, 'art.png');
    const url = `atelier-file://LOCAL/?path=${encodeURIComponent(target)}`;
    expect(parseAtelierFileUrl(url)).toBe(path.resolve(target));
  });

  it('rejects foreign hosts, legacy fallback URLs and relative paths', () => {
    const root = makeTempDir();
    const target = path.join(root, 'art.png');
    expect(parseAtelierFileUrl(`atelier-file://evil/?path=${encodeURIComponent(target)}`)).toBeNull();
    expect(parseAtelierFileUrl(`atelier-file://user@local/?path=${encodeURIComponent(target)}`)).toBeNull();
    expect(parseAtelierFileUrl('atelier-file:///etc/passwd')).toBeNull();
    expect(parseAtelierFileUrl(`atelier-file://local${target}`)).toBeNull();
    expect(parseAtelierFileUrl('atelier-file://local/?path=relative.png')).toBeNull();
  });

  it('rejects traversal segments and NUL bytes in the path parameter', () => {
    const root = makeTempDir();
    const traversal = `${root}/nested/../../etc/passwd`;
    expect(parseAtelierFileUrl(`atelier-file://local/?path=${encodeURIComponent(traversal)}`)).toBeNull();
    expect(
      parseAtelierFileUrl(`atelier-file://local/?path=${encodeURIComponent(`${root}/a.png`)}%00.png`),
    ).toBeNull();
  });

  it('resolves only files inside the authorized library and rejects traversal/symlink escapes', () => {
    const { store, root, libraryDir } = makeStoreFixture();
    const inside = path.join(libraryDir, 'inside.png');
    const outside = path.join(root, 'outside.png');
    fs.writeFileSync(inside, pngBytes);
    fs.writeFileSync(outside, pngBytes);
    const deps = {
      isPathAllowed: (candidate: string) => store.isPathAllowed(candidate),
      requireImageExtension: true,
    };

    expect(resolveAuthorizedProtocolPath(`atelier-file://local/?path=${encodeURIComponent(inside)}`, deps)).toBe(
      canonicalPath(inside),
    );
    expect(
      resolveAuthorizedProtocolPath(`atelier-file://local/?path=${encodeURIComponent(outside)}`, deps),
    ).toBeNull();

    const nonImage = path.join(libraryDir, 'notes.txt');
    fs.writeFileSync(nonImage, 'secret');
    expect(
      resolveAuthorizedProtocolPath(`atelier-file://local/?path=${encodeURIComponent(nonImage)}`, deps),
    ).toBeNull();

    const escapeLink = path.join(libraryDir, 'escape.png');
    fs.symlinkSync(outside, escapeLink);
    expect(
      resolveAuthorizedProtocolPath(`atelier-file://local/?path=${encodeURIComponent(escapeLink)}`, deps),
    ).toBeNull();

    const safeLink = path.join(libraryDir, 'safe.png');
    fs.symlinkSync(inside, safeLink);
    expect(resolveAuthorizedProtocolPath(`atelier-file://local/?path=${encodeURIComponent(safeLink)}`, deps)).toBe(
      canonicalPath(inside),
    );
  });

  it('rejects oversized files and directories', () => {
    const { store, libraryDir } = makeStoreFixture();
    const big = path.join(libraryDir, 'big.png');
    fs.writeFileSync(big, Buffer.alloc(2048));
    const deps = {
      isPathAllowed: (candidate: string) => store.isPathAllowed(candidate),
      maxBytes: 1024,
    };
    expect(resolveAuthorizedProtocolPath(`atelier-file://local/?path=${encodeURIComponent(big)}`, deps)).toBeNull();
    expect(
      resolveAuthorizedProtocolPath(`atelier-file://local/?path=${encodeURIComponent(libraryDir)}`, deps),
    ).toBeNull();
  });
});

describe('LibraryStore path authorization', () => {
  it('allows files inside watched folders and thumbnail files', () => {
    const { store, libraryDir } = makeStoreFixture();
    const inside = path.join(libraryDir, 'nested', 'inside.png');
    fs.mkdirSync(path.dirname(inside), { recursive: true });
    fs.writeFileSync(inside, pngBytes);
    const thumb = path.join(store.thumbnailsDir, 'abc.jpg');
    fs.writeFileSync(thumb, pngBytes);

    expect(store.isPathAllowed(inside)).toBe(true);
    expect(store.isPathAllowed(thumb)).toBe(true);
  });

  it('rejects sibling-prefix paths, traversal and paths outside the library', () => {
    const { store, root, libraryDir } = makeStoreFixture();
    const sibling = path.join(root, 'library-evil', 'art.png');
    fs.mkdirSync(path.dirname(sibling), { recursive: true });
    fs.writeFileSync(sibling, pngBytes);
    fs.writeFileSync(path.join(root, 'outside.png'), pngBytes);

    expect(store.isPathAllowed(path.join(libraryDir, '..', 'outside.png'))).toBe(false);
    expect(store.isPathAllowed(sibling)).toBe(false);
    expect(store.isPathAllowed(path.join(root, 'outside.png'))).toBe(false);
    expect(store.isPathAllowed(`${libraryDir}\0.png`)).toBe(false);
  });

  it('rejects symlinks that resolve outside the watched root', () => {
    const { store, root, libraryDir } = makeStoreFixture();
    const outside = path.join(root, 'secret.png');
    const link = path.join(libraryDir, 'linked.png');
    fs.writeFileSync(outside, pngBytes);
    fs.symlinkSync(outside, link);

    expect(store.isPathAllowed(link)).toBe(false);
  });

  it('allows a symlink between two watched folders but not out of them', () => {
    const { store, root, libraryDir } = makeStoreFixture();
    const second = path.join(root, 'second-library');
    fs.mkdirSync(second, { recursive: true });
    store.addWatchedFolder(second);
    const target = path.join(second, 'art.png');
    const link = path.join(libraryDir, 'cross.png');
    fs.writeFileSync(target, pngBytes);
    fs.symlinkSync(target, link);

    expect(store.isPathAllowed(link)).toBe(true);
    expect(store.isPathAllowed(target)).toBe(true);
  });

  it('rejects a thumbnail-directory symlink that points outside the cache', () => {
    const { store, root, libraryDir } = makeStoreFixture();
    const outside = path.join(root, 'outside.png');
    const link = path.join(store.thumbnailsDir, 'escape.jpg');
    fs.writeFileSync(outside, pngBytes);
    fs.symlinkSync(outside, link);
    expect(store.isPathAllowed(link)).toBe(false);
    expect(store.isPathAllowed(libraryDir)).toBe(true);
  });

  it('allows explicitly imported artworks outside watched folders by exact path only', () => {
    const { store, root } = makeStoreFixture();
    const imported = path.join(root, 'imports', 'chosen.png');
    fs.mkdirSync(path.dirname(imported), { recursive: true });
    fs.writeFileSync(imported, pngBytes);
    store.upsertArtwork(makeArtwork({ id: 'imported-1', filePath: imported }));

    expect(store.isPathAllowed(imported)).toBe(true);
    expect(store.isPathAllowed(path.join(root, 'imports', 'other.png'))).toBe(false);
  });

  it('does not widen the boundary for scanned symlink records pointing outside', () => {
    const { store, root, libraryDir } = makeStoreFixture();
    const outside = path.join(root, 'external.png');
    const link = path.join(libraryDir, 'scanned-link.png');
    fs.writeFileSync(outside, pngBytes);
    fs.symlinkSync(outside, link);
    // Simulates a DB entry produced by the old scanner (filePath = symlink path).
    store.upsertArtwork(makeArtwork({ id: 'scanned-link', filePath: link, folderPath: libraryDir }));

    expect(store.isPathAllowed(link)).toBe(false);
    expect(store.isPathAllowed(outside)).toBe(false);
  });

  it('ignores protected fields injected through updateArtwork', () => {
    const { store, root, libraryDir } = makeStoreFixture();
    const inside = path.join(libraryDir, 'art.png');
    fs.writeFileSync(inside, pngBytes);
    store.upsertArtwork(makeArtwork({ id: 'art-1', filePath: inside }));

    const updated = store.updateArtwork('art-1', {
      title: 'Renamed',
      filePath: path.join(root, 'outside.png'),
      folderPath: root,
      fileName: 'outside.png',
    } as Partial<ArtworkItem>);

    expect(updated?.title).toBe('Renamed');
    expect(updated?.filePath).toBe(path.resolve(inside));
    expect(updated?.fileName).toBe('art.png');
  });
});

describe('unsafe filename rejection and silent-overwrite prevention', () => {
  it('rejects traversal, separators, dot names, control bytes and device names', () => {
    for (const unsafe of [
      '../escape',
      '..\\escape',
      '/etc/passwd',
      'nested/art',
      'nested\\art',
      '..',
      '.hidden',
      'art\0.png',
      'art\n.png',
      'CON',
      'lpt1.png',
      '',
      '   ',
      null,
      undefined,
      42,
    ]) {
      expect(sanitizeSuggestedFileName(unsafe)).toBeNull();
    }
  });

  it('keeps legitimate unicode names and strips the source extension for the output base', () => {
    expect(sanitizeSuggestedFileName('作品 01 (final).png')).toBe('作品 01 (final).png');
    expect(certifiedNameBase('作品 01 (final).png')).toBe('作品 01 (final)');
    expect(certifiedNameBase('my.art.v2.png')).toBe('my.art.v2');
    expect(certifiedNameBase('../evil.png')).toBeNull();
    expect(certifiedNameBase('sub/evil.png')).toBeNull();
  });

  it('writes a certified PNG and never silently overwrites an existing file', () => {
    const dir = makeTempDir();
    const first = writeCertifiedPng(dir, 'art', pngBytes);
    expect(path.basename(first)).toBe('art.certified.png');
    expect(fs.readFileSync(first)).toEqual(pngBytes);

    const secondBytes = Buffer.concat([PNG_SIGNATURE, Buffer.from('second')]);
    const second = writeCertifiedPng(dir, 'art', secondBytes);
    expect(second).not.toBe(first);
    expect(path.basename(second)).toBe('art (2).certified.png');
    expect(fs.readFileSync(first)).toEqual(pngBytes);
    expect(fs.readFileSync(second)).toEqual(secondBytes);
  });

  it('rejects an unsafe base name at the writer boundary', () => {
    const dir = makeTempDir();
    expect(() => writeCertifiedPng(dir, '../escape', pngBytes)).toThrow();
    expect(() => writeCertifiedPng(dir, 'sub/escape', pngBytes)).toThrow();
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('does not follow a symlink planted at the intended output path', () => {
    const dir = makeTempDir();
    const victim = path.join(dir, 'victim.bin');
    fs.writeFileSync(victim, 'do-not-touch');
    fs.symlinkSync(victim, path.join(dir, 'art.certified.png'));

    const written = writeCertifiedPng(dir, 'art', pngBytes);
    expect(path.basename(written)).toBe('art (2).certified.png');
    expect(fs.readFileSync(victim, 'utf-8')).toBe('do-not-touch');
  });

  it('refuses to overwrite through a symlink for dialog-confirmed save targets', () => {
    const dir = makeTempDir();
    const victim = path.join(dir, 'victim.png');
    fs.writeFileSync(victim, 'original');
    const link = path.join(dir, 'chosen.png');
    fs.symlinkSync(victim, link);

    expect(() => writeFileNoFollow(link, pngBytes)).toThrow();
    expect(fs.readFileSync(victim, 'utf-8')).toBe('original');

    const regular = path.join(dir, 'regular.png');
    fs.writeFileSync(regular, 'old');
    writeFileNoFollow(regular, pngBytes);
    expect(fs.readFileSync(regular)).toEqual(pngBytes);
  });
});

describe('IPC payload validation', () => {
  it('accepts only well-formed PNG byte payloads within the size cap', () => {
    expect(validatePngBytes(Buffer.from(pngBytes))).toEqual(Buffer.from(pngBytes));
    expect(validatePngBytes(new Uint8Array(pngBytes))).toEqual(Buffer.from(pngBytes));
    expect(() => validatePngBytes(Buffer.from('not a png'))).toThrow();
    expect(() => validatePngBytes('not bytes')).toThrow();
    expect(() => validatePngBytes(Buffer.concat([pngBytes, Buffer.alloc(64)]), 16)).toThrow();
  });

  it('whitelists mutable artwork fields and rejects malformed patches', () => {
    const patch = sanitizeArtworkPatch({
      title: 'Title',
      artist: 'Artist',
      favorite: true,
      rating: 4,
      tags: ['tag'],
      notes: 'note',
      collectionIds: ['col-1'],
      filePath: '/etc/passwd',
      folderPath: '/etc',
      fileName: 'passwd',
      id: 'other',
    });
    expect(patch).toEqual({
      title: 'Title',
      artist: 'Artist',
      favorite: true,
      rating: 4,
      tags: ['tag'],
      notes: 'note',
      collectionIds: ['col-1'],
    });

    expect(() => sanitizeArtworkPatch(null)).toThrow();
    expect(() => sanitizeArtworkPatch([])).toThrow();
    expect(() => sanitizeArtworkPatch({ rating: 9 })).toThrow();
    expect(() => sanitizeArtworkPatch({ tags: 'nope' })).toThrow();
    expect(() => sanitizeArtworkPatch({ title: 5 })).toThrow();
  });

  it('validates settings, collections and export file names', () => {
    expect(sanitizeSettingsPatch({ locale: 'ja', cardAspect: 'square', ignored: 'x' })).toEqual({
      locale: 'ja',
      cardAspect: 'square',
    });
    expect(() => sanitizeSettingsPatch({ locale: 'fr' })).toThrow();
    expect(() => sanitizeSettingsPatch({ verifyBaseUrl: 'http://evil.example' })).toThrow();
    expect(() => sanitizeSettingsPatch({ gridDensity: 'dense' })).toThrow();

    expect(sanitizeCollectionInput({ name: ' Favorites ', description: 'd' })).toEqual({
      name: 'Favorites',
      description: 'd',
      accentColor: undefined,
    });
    expect(() => sanitizeCollectionInput({ name: '' })).toThrow();
    expect(() => sanitizeCollectionInput({ name: 1 })).toThrow();

    expect(sanitizeExportFileName('backup.chkey.json')).toBe('backup.chkey.json');
    expect(sanitizeExportFileName('backup')).toBe('backup.json');
    expect(sanitizeExportFileName('../escape.json')).toBeNull();
  });

  it('rejects malformed signing keys before they reach the store', () => {
    const valid: LocalSigningKey = {
      id: 'key-1',
      label: 'Key',
      publicKeyBase64Url: 'abc',
      fingerprintHex: 'def',
      fingerprintShort: 'def',
      encryptedBackup: {
        format: 'certified-handmade-key-backup',
        version: 1,
        kdf: 'PBKDF2-SHA256',
        iterations: 600000,
        salt: 'salt',
        iv: 'iv',
        publicKey: 'abc',
        fingerprint: 'def',
        label: 'Key',
        createdAt: new Date(0).toISOString(),
        ciphertext: 'cipher',
      },
      hasBackupDownloaded: false,
      createdAt: new Date(0).toISOString(),
    };
    expect(sanitizeSigningKey(valid).id).toBe('key-1');
    expect(() => sanitizeSigningKey({ ...valid, encryptedBackup: { format: 'wrong' } })).toThrow();
    expect(() => sanitizeSigningKey({ ...valid, publicKeyBase64Url: 7 })).toThrow();
    expect(() => sanitizeSigningKey(null)).toThrow();
  });

  it('reads files with O_NOFOLLOW and a size cap', async () => {
    const dir = makeTempDir();
    const regular = path.join(dir, 'regular.png');
    fs.writeFileSync(regular, pngBytes);
    await expect(readFileNoFollow(regular, MAX_IMAGE_BYTES)).resolves.toEqual(pngBytes);

    const victim = path.join(dir, 'victim.png');
    const link = path.join(dir, 'link.png');
    fs.writeFileSync(victim, pngBytes);
    fs.symlinkSync(victim, link);
    await expect(readFileNoFollow(link, MAX_IMAGE_BYTES)).rejects.toThrow();

    await expect(readFileNoFollow(regular, 4)).rejects.toThrow();
  });

  it('authorizeLocalFile enforces the boundary and file type', () => {
    const { store, root, libraryDir } = makeStoreFixture();
    const inside = path.join(libraryDir, 'art.png');
    fs.writeFileSync(inside, pngBytes);
    const deps = { isPathAllowed: (candidate: string) => store.isPathAllowed(candidate) };

    expect(authorizeLocalFile(inside, deps)).toBe(canonicalPath(inside));
    expect(() => authorizeLocalFile(path.join(root, 'outside.png'), deps)).toThrow(/outside/);
    expect(() => authorizeLocalFile(libraryDir, deps)).toThrow();
    expect(() => authorizeLocalFile(null, deps)).toThrow();
  });
});

describe('renderer origin and external URL rules', () => {
  const appDistDir = path.join(path.sep, 'opt', 'atelier', 'dist');

  it('trusts only the packaged index.html and the configured dev origin', () => {
    expect(
      isTrustedFrameUrl(`file://${appDistDir}/index.html`, { devOrigin: null, appDistDir }),
    ).toBe(true);
    expect(
      isTrustedFrameUrl(`file://${appDistDir}/index.html?x=1#y`, { devOrigin: null, appDistDir }),
    ).toBe(true);
    expect(
      isTrustedFrameUrl('file:///opt/atelier/dist/other.html', { devOrigin: null, appDistDir }),
    ).toBe(false);
    expect(
      isTrustedFrameUrl('file:///opt/atelier-evil/dist/index.html', { devOrigin: null, appDistDir }),
    ).toBe(false);
    expect(
      isTrustedFrameUrl('file:///opt/atelier/dist/../../etc/index.html', { devOrigin: null, appDistDir }),
    ).toBe(false);
    expect(
      isTrustedFrameUrl('http://localhost:5173/index.html', {
        devOrigin: 'http://localhost:5173',
        appDistDir,
      }),
    ).toBe(true);
    expect(
      isTrustedFrameUrl('https://evil.example/index.html', {
        devOrigin: 'http://localhost:5173',
        appDistDir,
      }),
    ).toBe(false);
    expect(isTrustedFrameUrl(null, { devOrigin: null, appDistDir })).toBe(false);
  });

  it('opens only https or localhost http external URLs', () => {
    expect(isAllowedExternalUrl('https://certified-handmade.com/verify')).toBe(true);
    expect(isAllowedExternalUrl('http://localhost:5173/')).toBe(true);
    expect(isAllowedExternalUrl('http://evil.example/')).toBe(false);
    expect(isAllowedExternalUrl('file:///etc/passwd')).toBe(false);
    expect(isAllowedExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedExternalUrl('https://user:pass@evil.example/')).toBe(false);
    expect(isAllowedExternalUrl(null)).toBe(false);
  });
});

describe('path prefix boundary', () => {
  it('does not treat sibling prefixes as descendants', () => {
    const root = makeTempDir();
    const sibling = `${root}-evil`;
    expect(isPathInside(root, path.join(root, 'a', 'b'))).toBe(true);
    expect(isPathInside(root, sibling)).toBe(false);
    expect(isPathInside(root, root)).toBe(false);
  });
});
