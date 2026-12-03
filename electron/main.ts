import path from 'path';
import { app, BrowserWindow, dialog, ipcMain, protocol, shell, type IpcMainInvokeEvent } from 'electron';
import { buildArtworkEntry, FolderWatchManager, scanAllWatchedFolders } from './folderScanner';
import { LibraryStore } from './libraryStore';
import {
  authorizeLocalFile,
  certifiedNameBase,
  isAllowedExternalUrl,
  isImageExtension,
  isTrustedFrameUrl,
  MAX_IMAGE_BYTES,
  MAX_JSON_BYTES,
  readFileBoundedSync,
  resolveAuthorizedProtocolPath,
  readFileNoFollow,
  sanitizeArtworkPatch,
  sanitizeCollectionInput,
  sanitizeCollectionPatch,
  sanitizeExportFileName,
  sanitizeSettingsPatch,
  sanitizeSigningKey,
  sanitizeTrustedKey,
  validateId,
  validatePngBytes,
  writeCertifiedPng,
  writeFileNoFollow,
} from './security';
import type { ArtworkItem } from '../src/types/art';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'atelier-file',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      // The renderer CSP already allows `atelier-file:` for img-src; the scheme
      // itself must not be allowed to bypass the document CSP.
      bypassCSP: false,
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

let mainWindow: BrowserWindow | null = null;
let store: LibraryStore;
let trustedDevOrigin: string | null = null;
const watchManager = new FolderWatchManager();

function appDistDir(): string {
  return path.join(app.getAppPath(), 'dist');
}

/**
 * Every IPC handler is gated on: (1) the message coming from our BrowserWindow,
 * (2) the top-level frame only, and (3) a document origin we loaded ourselves.
 */
function assertTrustedSender(event: IpcMainInvokeEvent): void {
  const win = mainWindow;
  if (!win || win.isDestroyed() || event.sender !== win.webContents) {
    throw new Error('IPC rejected: untrusted sender');
  }
  const frame = event.senderFrame;
  if (!frame || frame.parent !== null) {
    throw new Error('IPC rejected: untrusted frame');
  }
  if (!isTrustedFrameUrl(frame.url, { devOrigin: trustedDevOrigin, appDistDir: appDistDir() })) {
    throw new Error('IPC rejected: untrusted origin');
  }
}

function handleIpc<Args extends unknown[], Result>(
  channel: string,
  listener: (event: IpcMainInvokeEvent, ...args: Args) => Result | Promise<Result>,
): void {
  ipcMain.handle(channel, (event, ...args) => {
    assertTrustedSender(event);
    return listener(event, ...(args as Args));
  });
}

function broadcastLibrary(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('atelier:library-updated', store.getSnapshot());
  }
}

function createWindow(): void {
  const isDev = !app.isPackaged && Boolean(process.env.VITE_DEV_SERVER_URL || process.argv.includes('--dev'));
  const devUrl = process.env.VITE_DEV_SERVER_URL || (isDev ? 'http://localhost:5173' : null);
  if (devUrl) {
    try {
      trustedDevOrigin = new URL(devUrl).origin;
    } catch {
      trustedDevOrigin = null;
    }
  } else {
    trustedDevOrigin = null;
  }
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
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // The renderer is a single local document. Any attempt to navigate it (or to
  // spawn a new window that would inherit the preload bridge) is denied.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const blockUntrustedNavigation = (
    event: Electron.Event,
    targetUrl: string,
  ): void => {
    if (!isTrustedFrameUrl(targetUrl, { devOrigin: trustedDevOrigin, appDistDir: appDistDir() })) {
      event.preventDefault();
    }
  };
  mainWindow.webContents.on('will-navigate', blockUntrustedNavigation);
  mainWindow.webContents.on('will-redirect', blockUntrustedNavigation);
  mainWindow.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(app.getAppPath(), 'dist/index.html'));
  }
}

app.whenReady().then(() => {
  store = new LibraryStore(app.getPath('userData'), app.getLocale());

  protocol.handle('atelier-file', async (request) => {
    const targetPath = resolveAuthorizedProtocolPath(request.url, {
      isPathAllowed: (candidate) => store.isPathAllowed(candidate),
      maxBytes: MAX_IMAGE_BYTES,
      requireImageExtension: true,
    });
    if (!targetPath) {
      return new Response('Not found', { status: 404 });
    }
    try {
      const data = await readFileNoFollow(targetPath, MAX_IMAGE_BYTES);
      const ext = path.extname(targetPath).toLowerCase();
      return new Response(new Uint8Array(data), {
        status: 200,
        headers: {
          'Content-Type': MIME_BY_EXT[ext] || 'application/octet-stream',
          'Cache-Control': 'private, max-age=3600',
          'X-Content-Type-Options': 'nosniff',
          // Neutralise script execution if an allowed file is opened directly.
          'Content-Security-Policy': "default-src 'none'; sandbox",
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
  const authorize = (filePath: unknown): string =>
    authorizeLocalFile(filePath, {
      isPathAllowed: (candidate) => store.isPathAllowed(candidate),
      maxBytes: MAX_IMAGE_BYTES,
    });

  handleIpc('atelier:get-library', () => store.getSnapshot());

  handleIpc('atelier:add-watched-folder', async () => {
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

  handleIpc('atelier:remove-watched-folder', (_e, folderPath: unknown) => {
    if (typeof folderPath !== 'string' || !folderPath || folderPath.includes('\0')) {
      throw new Error('Invalid folder path');
    }
    store.removeWatchedFolder(folderPath);
    watchManager.syncWatchers(store, broadcastLibrary);
    return store.getSnapshot();
  });

  handleIpc('atelier:rescan-folders', () => {
    const stats = scanAllWatchedFolders(store);
    return { library: store.getSnapshot(), stats };
  });

  handleIpc('atelier:import-files', async () => {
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

  handleIpc('atelier:read-image-bytes', async (_e, filePath: unknown) => {
    const targetPath = authorize(filePath);
    if (!isImageExtension(targetPath)) {
      throw new Error('Access denied: unsupported file type');
    }
    return new Uint8Array(await readFileNoFollow(targetPath, MAX_IMAGE_BYTES));
  });

  handleIpc('atelier:save-signed-artwork', async (_e, rawParams: unknown) => {
    if (!rawParams || typeof rawParams !== 'object' || Array.isArray(rawParams)) {
      throw new Error('Invalid save request');
    }
    const params = rawParams as Record<string, unknown>;
    const pngBytes = validatePngBytes(params.pngBytes);
    const requestedMode =
      params.saveMode === 'alongside' || params.saveMode === 'choose' ? params.saveMode : null;
    if (!requestedMode) throw new Error('Invalid save mode');
    const nameBase = certifiedNameBase(params.suggestedName);
    if (!nameBase) throw new Error('Invalid suggested file name');

    let sourcePath: string | null = null;
    if (params.sourcePath !== undefined && params.sourcePath !== null) {
      sourcePath = authorize(params.sourcePath);
      if (!isImageExtension(sourcePath)) {
        throw new Error('Access denied: unsupported source file type');
      }
    }
    // Preserve the previous behaviour: "alongside" without a known source falls
    // back to the native save dialog instead of writing anywhere guessable.
    const saveMode = requestedMode === 'alongside' && !sourcePath ? 'choose' : requestedMode;

    let targetPath: string | null = null;
    if (saveMode === 'alongside') {
      targetPath = writeCertifiedPng(path.dirname(sourcePath as string), nameBase, pngBytes);
    } else {
      const defaultDir = sourcePath ? path.dirname(sourcePath) : app.getPath('pictures');
      const saveRes = await dialog.showSaveDialog(mainWindow!, {
        defaultPath: path.join(defaultDir, `${nameBase}.certified.png`),
        filters: [{ name: 'Certified Handmade PNG', extensions: ['png'] }],
      });
      if (saveRes.canceled || !saveRes.filePath) {
        return { savedPath: null, artwork: null, library: store.getSnapshot() };
      }
      targetPath = path.resolve(saveRes.filePath);
      if (path.extname(targetPath).toLowerCase() !== '.png') {
        targetPath = `${targetPath.replace(/\.[^./\\]*$/, '')}.png`;
      }
      writeFileNoFollow(targetPath, pngBytes);
    }

    const folder = path.dirname(targetPath);
    const item = buildArtworkEntry(targetPath, folder, store);
    if (item) store.upsertArtwork(item);
    return { savedPath: targetPath, artwork: item, library: store.getSnapshot() };
  });

  handleIpc('atelier:update-artwork', (_e, id: unknown, patch: unknown) => {
    store.updateArtwork(validateId(id), sanitizeArtworkPatch(patch));
    return store.getSnapshot();
  });

  handleIpc('atelier:create-collection', (_e, input: unknown) => {
    store.createCollection(sanitizeCollectionInput(input));
    return store.getSnapshot();
  });

  handleIpc('atelier:update-collection', (_e, id: unknown, patch: unknown) => {
    store.updateCollection(validateId(id), sanitizeCollectionPatch(patch));
    return store.getSnapshot();
  });

  handleIpc('atelier:delete-collection', (_e, id: unknown) => {
    store.deleteCollection(validateId(id));
    return store.getSnapshot();
  });

  handleIpc('atelier:save-signing-key', (_e, key: unknown) => {
    store.saveSigningKey(sanitizeSigningKey(key));
    return store.getSnapshot();
  });

  handleIpc('atelier:mark-key-backup-downloaded', (_e, id: unknown) => {
    store.markKeyBackupDownloaded(validateId(id));
    return store.getSnapshot();
  });

  handleIpc('atelier:delete-signing-key', (_e, id: unknown) => {
    store.deleteSigningKey(validateId(id));
    return store.getSnapshot();
  });

  handleIpc('atelier:save-trusted-key', (_e, key: unknown) => {
    store.saveTrustedKey(sanitizeTrustedKey(key));
    return store.getSnapshot();
  });

  handleIpc('atelier:delete-trusted-key', (_e, pubB64: unknown) => {
    store.deleteTrustedKey(validateId(pubB64));
    return store.getSnapshot();
  });

  handleIpc('atelier:export-json-file', async (_e, rawParams: unknown) => {
    if (!rawParams || typeof rawParams !== 'object' || Array.isArray(rawParams)) {
      throw new Error('Invalid export request');
    }
    const params = rawParams as Record<string, unknown>;
    const defaultName = sanitizeExportFileName(params.defaultName) ?? 'atelierdeck-export.json';
    const serialized = JSON.stringify(params.data ?? null, null, 2);
    if (Buffer.byteLength(serialized, 'utf-8') > MAX_JSON_BYTES) {
      throw new Error('Export payload exceeds size limit');
    }
    const res = await dialog.showSaveDialog(mainWindow!, {
      defaultPath: path.join(app.getPath('documents'), defaultName),
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return null;
    writeFileNoFollow(res.filePath, serialized);
    return res.filePath;
  });

  handleIpc('atelier:import-json-file', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openFile'],
      filters: [{ name: 'CHM Key JSON', extensions: ['json', 'chkey'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const filePath = res.filePaths[0];
    const content = readFileBoundedSync(filePath, MAX_JSON_BYTES).toString('utf-8');
    return { filePath, content };
  });

  handleIpc('atelier:open-external-editor', async (_e, filePath: unknown) => {
    const targetPath = authorize(filePath);
    if (!isImageExtension(targetPath)) {
      throw new Error('Access denied: unsupported file type');
    }
    await shell.openPath(targetPath);
  });

  handleIpc('atelier:show-in-folder', (_e, filePath: unknown) => {
    shell.showItemInFolder(authorize(filePath));
  });

  handleIpc('atelier:open-external-url', async (_e, url: unknown) => {
    if (!isAllowedExternalUrl(url)) return;
    await shell.openExternal(url as string);
  });

  handleIpc('atelier:update-settings', (_e, patch: unknown) => {
    store.updateSettings(sanitizeSettingsPatch(patch));
    return store.getSnapshot();
  });

  handleIpc('atelier:window-control', (_e, action: unknown) => {
    if (!mainWindow) return;
    if (action === 'minimize') mainWindow.minimize();
    else if (action === 'maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    } else if (action === 'close') {
      mainWindow.close();
    } else {
      throw new Error('Invalid window action');
    }
  });
}
