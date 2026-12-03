import fs from 'fs';
import path from 'path';
import { canonicalPath, isPathInside, sanitizeArtworkPatch } from './security';
import type {
  ArtCollection,
  ArtworkItem,
  LibraryDatabase,
  LocalSigningKey,
  TrustedPublicKey,
  WatchedFolder,
} from '../src/types/art';

const DEFAULT_DB = (locale: 'ja' | 'en'): LibraryDatabase => ({
  version: 1,
  watchedFolders: [],
  collections: [
    {
      id: 'col-showcase',
      name: locale === 'ja' ? 'ショーケース作品' : 'Showcase Works',
      description:
        locale === 'ja'
          ? 'ポートフォリオやギャラリー展示向けの代表イラスト'
          : 'Featured illustrations curated for portfolio and exhibition',
      accentColor: '#38bdf8',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'col-wip',
      name: locale === 'ja' ? 'ラフ・制作中 (WIP)' : 'Sketches & WIP',
      description:
        locale === 'ja'
          ? '清書や署名前の下描き・習作コレクション'
          : 'Drafts, studies, and works in progress before final certification',
      accentColor: '#f59e0b',
      createdAt: new Date().toISOString(),
    },
  ],
  artworks: {},
  signingKeys: [],
  trustedKeys: [],
  settings: {
    locale,
    verifyBaseUrl: 'https://certified-handmade.com/verify',
    cardAspect: 'portrait',
    gridDensity: 'comfortable',
  },
});

export class LibraryStore {
  readonly dbPath: string;
  readonly thumbnailsDir: string;
  private db: LibraryDatabase;

  constructor(userDataDir: string, systemLocale: string) {
    this.dbPath = path.join(userDataDir, 'atelierdeck-library.json');
    this.thumbnailsDir = path.join(userDataDir, 'thumbnails');
    fs.mkdirSync(this.thumbnailsDir, { recursive: true });
    const defaultLang: 'ja' | 'en' = systemLocale.toLowerCase().startsWith('ja') ? 'ja' : 'en';
    this.db = this.load(defaultLang);
  }

  private load(defaultLang: 'ja' | 'en'): LibraryDatabase {
    try {
      if (fs.existsSync(this.dbPath)) {
        const raw = fs.readFileSync(this.dbPath, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<LibraryDatabase>;
        if (parsed && parsed.version === 1) {
          const fallback = DEFAULT_DB(defaultLang);
          const artworks = parsed.artworks && typeof parsed.artworks === 'object' ? parsed.artworks : {};
          let migrated = false;
          for (const art of Object.values(artworks)) {
            if (art.thumbnailDataUrl && !art.thumbnailDataUrl.startsWith('atelier-file://local/')) {
              const thumbFile = path.join(this.thumbnailsDir, `${art.id}.jpg`);
              art.thumbnailDataUrl = fs.existsSync(thumbFile)
                ? `atelier-file://local/?path=${encodeURIComponent(thumbFile)}`
                : undefined;
              migrated = true;
            }
          }
          const loaded: LibraryDatabase = {
            version: 1,
            watchedFolders: Array.isArray(parsed.watchedFolders) ? parsed.watchedFolders : [],
            collections: Array.isArray(parsed.collections) ? parsed.collections : fallback.collections,
            artworks,
            signingKeys: Array.isArray(parsed.signingKeys) ? parsed.signingKeys : [],
            trustedKeys: Array.isArray(parsed.trustedKeys) ? parsed.trustedKeys : [],
            settings: {
              ...fallback.settings,
              ...(parsed.settings ?? {}),
            },
          };
          if (migrated) this.persist(loaded);
          return loaded;
        }
      }
    } catch (err) {
      console.error('Failed to load library DB, initializing fresh store:', err);
    }
    const fresh = DEFAULT_DB(defaultLang);
    this.persist(fresh);
    return fresh;
  }

  private persist(data: LibraryDatabase = this.db): void {
    const dir = path.dirname(this.dbPath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${this.dbPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmp, this.dbPath);
  }

  getSnapshot(): LibraryDatabase {
    return this.db;
  }

  /**
   * Authorization boundary for every privileged filesystem access.
   *
   * The candidate is canonicalised (symlinks resolved) before it is compared
   * with the canonical roots, so a symlink inside a watched folder cannot be
   * used to read a file outside of it. Vendored artworks that were imported
   * through a native dialog (folder is not watched) are allowed by exact
   * canonical path match; scanned artworks whose folder is watched must still
   * resolve inside that folder.
   */
  isPathAllowed(targetPath: string): boolean {
    if (typeof targetPath !== 'string' || !targetPath || targetPath.includes('\0')) return false;
    const resolved = path.resolve(targetPath);
    const canonical = canonicalPath(resolved);

    // Thumbnails: the canonical path must stay inside the canonical cache dir.
    const thumbnailsRootReal = canonicalPath(this.thumbnailsDir);
    if (canonical === thumbnailsRootReal || isPathInside(thumbnailsRootReal, canonical)) {
      return true;
    }

    // Watched folders cover the common case and there are only ever a handful.
    for (const folder of this.db.watchedFolders) {
      const rootReal = canonicalPath(folder.path);
      if (canonical === rootReal || isPathInside(rootReal, canonical)) return true;
    }

    // Artworks imported through a native dialog live outside watched folders and
    // are allowed by exact path only.
    for (const art of Object.values(this.db.artworks)) {
      if (path.resolve(art.filePath) !== resolved) continue;
      const artworkRoot = canonicalPath(art.folderPath);
      const watched = this.db.watchedFolders.some((folder) => path.resolve(folder.path) === path.resolve(art.folderPath));
      if (!watched) return true;
      return canonical === artworkRoot || isPathInside(artworkRoot, canonical);
    }

    // Canonical fallback: callers may hand us a symlink path instead of its target.
    for (const art of Object.values(this.db.artworks)) {
      if (canonicalPath(art.filePath) !== canonical) continue;
      const artworkRoot = canonicalPath(art.folderPath);
      const watched = this.db.watchedFolders.some((folder) => canonicalPath(folder.path) === artworkRoot);
      if (!watched) return true;
      return canonical === artworkRoot || isPathInside(artworkRoot, canonical);
    }
    return false;
  }

  addWatchedFolder(folderPath: string, label?: string): WatchedFolder {
    const resolved = path.resolve(folderPath);
    const existing = this.db.watchedFolders.find((f) => path.resolve(f.path) === resolved);
    if (existing) return existing;
    const entry: WatchedFolder = {
      path: resolved,
      label: label?.trim() || path.basename(resolved) || resolved,
      addedAt: new Date().toISOString(),
    };
    this.db.watchedFolders.push(entry);
    this.persist();
    return entry;
  }

  removeWatchedFolder(folderPath: string): void {
    const resolved = path.resolve(folderPath);
    this.db.watchedFolders = this.db.watchedFolders.filter((f) => path.resolve(f.path) !== resolved);
    for (const [id, art] of Object.entries(this.db.artworks)) {
      if (path.resolve(art.folderPath) === resolved || path.resolve(art.filePath).startsWith(resolved + path.sep)) {
        delete this.db.artworks[id];
      }
    }
    this.persist();
  }

  markFolderScanned(folderPath: string): void {
    const resolved = path.resolve(folderPath);
    const folder = this.db.watchedFolders.find((f) => path.resolve(f.path) === resolved);
    if (folder) {
      folder.lastScannedAt = new Date().toISOString();
      this.persist();
    }
  }

  upsertArtwork(item: ArtworkItem): void {
    this.db.artworks[item.id] = item;
    this.persist();
  }

  upsertArtworksBatch(items: ArtworkItem[]): void {
    for (const item of items) {
      this.db.artworks[item.id] = item;
    }
    this.persist();
  }

  removeArtworkByPath(filePath: string): void {
    const resolved = path.resolve(filePath);
    for (const [id, art] of Object.entries(this.db.artworks)) {
      if (path.resolve(art.filePath) === resolved) {
        delete this.db.artworks[id];
      }
    }
    this.persist();
  }

  updateArtwork(id: string, patch: Partial<ArtworkItem>): ArtworkItem | null {
    const current = this.db.artworks[id];
    if (!current) return null;
    const sanitized = sanitizeArtworkPatch(patch);
    const updated: ArtworkItem = { ...current, ...sanitized, id: current.id };
    this.db.artworks[id] = updated;
    this.persist();
    return updated;
  }

  deleteArtworkEntry(id: string): void {
    delete this.db.artworks[id];
    this.persist();
  }

  createCollection(input: { name: string; description?: string; accentColor?: string }): ArtCollection {
    const col: ArtCollection = {
      id: `col-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: input.name.trim().slice(0, 64) || 'Untitled Collection',
      description: (input.description ?? '').trim().slice(0, 240),
      accentColor: input.accentColor || '#38bdf8',
      createdAt: new Date().toISOString(),
    };
    this.db.collections.push(col);
    this.persist();
    return col;
  }

  updateCollection(id: string, patch: Partial<ArtCollection>): ArtCollection | null {
    const idx = this.db.collections.findIndex((c) => c.id === id);
    if (idx === -1) return null;
    this.db.collections[idx] = { ...this.db.collections[idx], ...patch, id };
    this.persist();
    return this.db.collections[idx];
  }

  deleteCollection(id: string): void {
    this.db.collections = this.db.collections.filter((c) => c.id !== id);
    for (const art of Object.values(this.db.artworks)) {
      if (art.collectionIds.includes(id)) {
        art.collectionIds = art.collectionIds.filter((cid) => cid !== id);
      }
    }
    this.persist();
  }

  saveSigningKey(key: LocalSigningKey): void {
    const idx = this.db.signingKeys.findIndex((k) => k.id === key.id || k.publicKeyBase64Url === key.publicKeyBase64Url);
    if (idx >= 0) {
      this.db.signingKeys[idx] = key;
    } else {
      this.db.signingKeys.unshift(key);
    }
    this.persist();
  }

  markKeyBackupDownloaded(id: string): void {
    const key = this.db.signingKeys.find((k) => k.id === id);
    if (key) {
      key.hasBackupDownloaded = true;
      this.persist();
    }
  }

  deleteSigningKey(id: string): void {
    this.db.signingKeys = this.db.signingKeys.filter((k) => k.id !== id);
    this.persist();
  }

  saveTrustedKey(key: TrustedPublicKey): void {
    const idx = this.db.trustedKeys.findIndex((k) => k.publicKeyBase64Url === key.publicKeyBase64Url);
    if (idx >= 0) {
      this.db.trustedKeys[idx] = key;
    } else {
      this.db.trustedKeys.unshift(key);
    }
    this.persist();
  }

  deleteTrustedKey(publicKeyBase64Url: string): void {
    this.db.trustedKeys = this.db.trustedKeys.filter((k) => k.publicKeyBase64Url !== publicKeyBase64Url);
    this.persist();
  }

  updateSettings(patch: Partial<LibraryDatabase['settings']>): LibraryDatabase['settings'] {
    this.db.settings = { ...this.db.settings, ...patch };
    this.persist();
    return this.db.settings;
  }
}
