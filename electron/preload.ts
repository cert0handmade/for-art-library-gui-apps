import { contextBridge, ipcRenderer } from 'electron';
import type {
  ArtCollection,
  ArtworkItem,
  LibraryDatabase,
  LocalSigningKey,
  TrustedPublicKey,
  WatchedFolder,
} from '../src/types/art';

export interface AtelierBridge {
  getLibrary: () => Promise<LibraryDatabase>;
  addWatchedFolder: () => Promise<{ folder: WatchedFolder | null; library: LibraryDatabase }>;
  removeWatchedFolder: (folderPath: string) => Promise<LibraryDatabase>;
  rescanFolders: () => Promise<{ library: LibraryDatabase; stats: { addedOrUpdated: number; removed: number } }>;
  importFiles: () => Promise<LibraryDatabase>;
  readImageBytes: (filePath: string) => Promise<Uint8Array>;
  saveSignedArtwork: (params: {
    sourcePath?: string;
    suggestedName: string;
    pngBytes: Uint8Array;
    saveMode: 'alongside' | 'choose';
  }) => Promise<{ savedPath: string | null; artwork: ArtworkItem | null; library: LibraryDatabase }>;
  updateArtwork: (id: string, patch: Partial<ArtworkItem>) => Promise<LibraryDatabase>;
  createCollection: (input: { name: string; description?: string; accentColor?: string }) => Promise<LibraryDatabase>;
  updateCollection: (id: string, patch: Partial<ArtCollection>) => Promise<LibraryDatabase>;
  deleteCollection: (id: string) => Promise<LibraryDatabase>;
  saveSigningKey: (key: LocalSigningKey) => Promise<LibraryDatabase>;
  markKeyBackupDownloaded: (id: string) => Promise<LibraryDatabase>;
  deleteSigningKey: (id: string) => Promise<LibraryDatabase>;
  saveTrustedKey: (key: TrustedPublicKey) => Promise<LibraryDatabase>;
  deleteTrustedKey: (publicKeyBase64Url: string) => Promise<LibraryDatabase>;
  exportJsonFile: (params: { defaultName: string; data: unknown }) => Promise<string | null>;
  importJsonFile: () => Promise<{ filePath: string; content: string } | null>;
  openInExternalEditor: (filePath: string) => Promise<void>;
  showInFolder: (filePath: string) => Promise<void>;
  openExternalUrl: (url: string) => Promise<void>;
  updateSettings: (patch: Partial<LibraryDatabase['settings']>) => Promise<LibraryDatabase>;
  windowControl: (action: 'minimize' | 'maximize' | 'close') => Promise<void>;
  onLibraryUpdated: (callback: (library: LibraryDatabase) => void) => () => void;
}

const api: AtelierBridge = {
  getLibrary: () => ipcRenderer.invoke('atelier:get-library'),
  addWatchedFolder: () => ipcRenderer.invoke('atelier:add-watched-folder'),
  removeWatchedFolder: (folderPath) => ipcRenderer.invoke('atelier:remove-watched-folder', folderPath),
  rescanFolders: () => ipcRenderer.invoke('atelier:rescan-folders'),
  importFiles: () => ipcRenderer.invoke('atelier:import-files'),
  readImageBytes: (filePath) => ipcRenderer.invoke('atelier:read-image-bytes', filePath),
  saveSignedArtwork: (params) => ipcRenderer.invoke('atelier:save-signed-artwork', params),
  updateArtwork: (id, patch) => ipcRenderer.invoke('atelier:update-artwork', id, patch),
  createCollection: (input) => ipcRenderer.invoke('atelier:create-collection', input),
  updateCollection: (id, patch) => ipcRenderer.invoke('atelier:update-collection', id, patch),
  deleteCollection: (id) => ipcRenderer.invoke('atelier:delete-collection', id),
  saveSigningKey: (key) => ipcRenderer.invoke('atelier:save-signing-key', key),
  markKeyBackupDownloaded: (id) => ipcRenderer.invoke('atelier:mark-key-backup-downloaded', id),
  deleteSigningKey: (id) => ipcRenderer.invoke('atelier:delete-signing-key', id),
  saveTrustedKey: (key) => ipcRenderer.invoke('atelier:save-trusted-key', key),
  deleteTrustedKey: (publicKeyBase64Url) => ipcRenderer.invoke('atelier:delete-trusted-key', publicKeyBase64Url),
  exportJsonFile: (params) => ipcRenderer.invoke('atelier:export-json-file', params),
  importJsonFile: () => ipcRenderer.invoke('atelier:import-json-file'),
  openInExternalEditor: (filePath) => ipcRenderer.invoke('atelier:open-external-editor', filePath),
  showInFolder: (filePath) => ipcRenderer.invoke('atelier:show-in-folder', filePath),
  openExternalUrl: (url) => ipcRenderer.invoke('atelier:open-external-url', url),
  updateSettings: (patch) => ipcRenderer.invoke('atelier:update-settings', patch),
  windowControl: (action) => ipcRenderer.invoke('atelier:window-control', action),
  onLibraryUpdated: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, lib: LibraryDatabase) => callback(lib);
    ipcRenderer.on('atelier:library-updated', handler);
    return () => ipcRenderer.removeListener('atelier:library-updated', handler);
  },
};

contextBridge.exposeInMainWorld('atelier', api);
