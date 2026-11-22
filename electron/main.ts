import fs from 'fs';
import path from 'path';
import { app, BrowserWindow, dialog, ipcMain, protocol, shell } from 'electron';
import { buildArtworkEntry, FolderWatchManager, scanAllWatchedFolders } from './folderScanner';
import { LibraryStore } from './libraryStore';
import type {
  ArtCollection,
  ArtworkItem,
  LibraryDatabase,
  LocalSigningKey,
  TrustedPublicKey,
} from '../src/types/art';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'atelier-file',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      bypassCSP: true,
    },
  },
]);

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
};

function resolveAtelierRequestPath(requestUrl: string): string | null {
  try {
    const parsed = new URL(requestUrl);
    if (parsed.hostname === 'local') {
      const paramPath = parsed.searchParams.get('path');
      if (paramPath) return path.resolve(paramPath);
    }
    const raw = requestUrl.replace(/^atelier-file:\/\/\/?/, '');
    const decoded = decodeURIComponent(raw);
    return path.resolve(path.isAbsolute(decoded) ? decoded : `/${decoded}`);
  } catch {
    return null;
  }
}

let mainWindow: BrowserWindow | null = null;
let store: LibraryStore;
const watchManager = new FolderWatchManager();

function broadcastLibrary(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('atelier:library-updated', store.getSnapshot());
  }
}

function createWindow(): void {
  const isDev = !app.isPackaged && Boolean(process.env.VITE_DEV_SERVER_URL || process.argv.includes('--dev'));
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 1020,
    minHeight: 680,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#0b1320',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  if (isDev || process.env.VITE_DEV_SERVER_URL) {
    const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(app.getAppPath(), 'dist/index.html'));
  }
}

app.whenReady().then(() => {
  store = new LibraryStore(app.getPath('userData'), app.getLocale());

  protocol.handle('atelier-file', async (request) => {
    const targetPath = resolveAtelierRequestPath(request.url);
    if (!targetPath || !store.isPathAllowed(targetPath)) {
      return new Response('Not found', { status: 404 });
    }
    try {
      const data = await fs.promises.readFile(targetPath);
      const ext = path.extname(targetPath).toLowerCase();
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': MIME_BY_EXT[ext] || 'application/octet-stream',
          'Cache-Control': 'private, max-age=3600',
        },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });

  scanAllWatchedFolders(store);
  watchManager.syncWatchers(store, broadcastLibrary);
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  watchManager.closeAll();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

function registerIpcHandlers(): void {
  ipcMain.handle('atelier:get-library', () => store.getSnapshot());

  ipcMain.handle('atelier:add-watched-folder', async () => {
    const win = mainWindow ?? undefined;
    const res = await dialog.showOpenDialog(win!, {
      properties: ['openDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { folder: null, library: store.getSnapshot() };
    }
    const folder = store.addWatchedFolder(res.filePaths[0]);
    scanAllWatchedFolders(store);
    watchManager.syncWatchers(store, broadcastLibrary);
    return { folder, library: store.getSnapshot() };
  });

  ipcMain.handle('atelier:remove-watched-folder', (_e, folderPath: string) => {
    store.removeWatchedFolder(folderPath);
    watchManager.syncWatchers(store, broadcastLibrary);
    return store.getSnapshot();
  });

  ipcMain.handle('atelier:rescan-folders', () => {
    const stats = scanAllWatchedFolders(store);
    return { library: store.getSnapshot(), stats };
  });

  ipcMain.handle('atelier:import-files', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Artworks', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'] }],
    });
    if (!res.canceled && res.filePaths.length > 0) {
      const batch: ArtworkItem[] = [];
      for (const filePath of res.filePaths) {
        const folder = path.dirname(filePath);
        const item = buildArtworkEntry(filePath, folder, store);
        if (item) batch.push(item);
      }
      if (batch.length > 0) store.upsertArtworksBatch(batch);
    }
    return store.getSnapshot();
  });

  ipcMain.handle('atelier:read-image-bytes', (_e, filePath: string) => {
    const resolved = path.resolve(filePath);
    if (!store.isPathAllowed(resolved)) {
      throw new Error('Access denied: file is outside registered library');
    }
    return new Uint8Array(fs.readFileSync(resolved));
  });

  ipcMain.handle(
    'atelier:save-signed-artwork',
    async (
      _e,
      params: {
        sourcePath?: string;
        suggestedName: string;
        pngBytes: Uint8Array;
        saveMode: 'alongside' | 'choose';
      },
    ) => {
      let targetPath: string | null = null;
      const cleanName = params.suggestedName.replace(/\.[^.]+$/, '') + '.certified.png';

      if (params.saveMode === 'alongside' && params.sourcePath) {
        const dir = path.dirname(path.resolve(params.sourcePath));
        targetPath = path.join(dir, cleanName);
      } else {
        const defaultDir = params.sourcePath ? path.dirname(path.resolve(params.sourcePath)) : app.getPath('pictures');
        const saveRes = await dialog.showSaveDialog(mainWindow!, {
          defaultPath: path.join(defaultDir, cleanName),
          filters: [{ name: 'Certified Handmade PNG', extensions: ['png'] }],
        });
        if (!saveRes.canceled && saveRes.filePath) {
          targetPath = saveRes.filePath;
        }
      }

      if (!targetPath) {
        return { savedPath: null, artwork: null, library: store.getSnapshot() };
      }

      fs.writeFileSync(targetPath, Buffer.from(params.pngBytes));
      const folder = path.dirname(targetPath);
      const item = buildArtworkEntry(targetPath, folder, store);
      if (item) {
        store.upsertArtwork(item);
      }
      return { savedPath: targetPath, artwork: item, library: store.getSnapshot() };
    },
  );

  ipcMain.handle('atelier:update-artwork', (_e, id: string, patch: Partial<ArtworkItem>) => {
    store.updateArtwork(id, patch);
    return store.getSnapshot();
  });

  ipcMain.handle(
    'atelier:create-collection',
    (_e, input: { name: string; description?: string; accentColor?: string }) => {
      store.createCollection(input);
      return store.getSnapshot();
    },
  );

  ipcMain.handle('atelier:update-collection', (_e, id: string, patch: Partial<ArtCollection>) => {
    store.updateCollection(id, patch);
    return store.getSnapshot();
  });

  ipcMain.handle('atelier:delete-collection', (_e, id: string) => {
    store.deleteCollection(id);
    return store.getSnapshot();
  });

  ipcMain.handle('atelier:save-signing-key', (_e, key: LocalSigningKey) => {
    store.saveSigningKey(key);
    return store.getSnapshot();
  });

  ipcMain.handle('atelier:mark-key-backup-downloaded', (_e, id: string) => {
    store.markKeyBackupDownloaded(id);
    return store.getSnapshot();
  });

  ipcMain.handle('atelier:delete-signing-key', (_e, id: string) => {
    store.deleteSigningKey(id);
    return store.getSnapshot();
  });

  ipcMain.handle('atelier:save-trusted-key', (_e, key: TrustedPublicKey) => {
    store.saveTrustedKey(key);
    return store.getSnapshot();
  });

  ipcMain.handle('atelier:delete-trusted-key', (_e, pubB64: string) => {
    store.deleteTrustedKey(pubB64);
    return store.getSnapshot();
  });

  ipcMain.handle('atelier:export-json-file', async (_e, params: { defaultName: string; data: unknown }) => {
    const res = await dialog.showSaveDialog(mainWindow!, {
      defaultPath: path.join(app.getPath('documents'), params.defaultName),
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return null;
    fs.writeFileSync(res.filePath, JSON.stringify(params.data, null, 2), 'utf-8');
    return res.filePath;
  });

  ipcMain.handle('atelier:import-json-file', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openFile'],
      filters: [{ name: 'CHM Key JSON', extensions: ['json', 'chkey'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const filePath = res.filePaths[0];
    const content = fs.readFileSync(filePath, 'utf-8');
    return { filePath, content };
  });

  ipcMain.handle('atelier:open-external-editor', async (_e, filePath: string) => {
    const resolved = path.resolve(filePath);
    if (!store.isPathAllowed(resolved)) return;
    await shell.openPath(resolved);
  });

  ipcMain.handle('atelier:show-in-folder', (_e, filePath: string) => {
    const resolved = path.resolve(filePath);
    if (!store.isPathAllowed(resolved)) return;
    shell.showItemInFolder(resolved);
  });

  ipcMain.handle('atelier:open-external-url', async (_e, url: string) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && parsed.hostname === 'localhost')) {
        await shell.openExternal(url);
      }
    } catch {
      // Ignore malformed URLs
    }
  });

  ipcMain.handle('atelier:update-settings', (_e, patch: Partial<LibraryDatabase['settings']>) => {
    store.updateSettings(patch);
    return store.getSnapshot();
  });

  ipcMain.handle('atelier:window-control', (_e, action: 'minimize' | 'maximize' | 'close') => {
    if (!mainWindow) return;
    if (action === 'minimize') mainWindow.minimize();
    else if (action === 'maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    } else if (action === 'close') {
      mainWindow.close();
    }
  });
}
