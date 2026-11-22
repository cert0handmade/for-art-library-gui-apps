import { useCallback, useEffect, useMemo, useState } from 'react';
import { computeKeyFingerprint } from './chm/crypto';
import { base64UrlToBytes } from './chm/encoding';
import { verifyArtworkImageBytes } from './chm/protocol';
import { ArtworkDetail } from './components/ArtworkDetail';
import { BigGalleryModal } from './components/BigGalleryModal';
import { CollectionModal } from './components/CollectionModal';
import { KeyVault } from './components/KeyVault';
import { LibraryGrid } from './components/LibraryGrid';
import { ProvenanceStudio } from './components/ProvenanceStudio';
import { Sidebar, type QuickFilter, type SortMode } from './components/Sidebar';
import { TitleBar, type ActiveTab } from './components/TitleBar';
import { ToastContainer, type ToastItem } from './components/ToastContainer';
import { translations } from './i18n/translations';
import type { ArtworkItem, LibraryDatabase, VerificationSummary } from './types/art';
import { isVerifiedValid } from './utils/format';

export function App() {
  const [db, setDb] = useState<LibraryDatabase | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('library');
  const [selectedArtworkId, setSelectedArtworkId] = useState<string | null>(null);
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);
  const [selectedFolderPath, setSelectedFolderPath] = useState<string | null>(null);
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [searchQuery, setSearchQuery] = useState('');

  const [studioTargetArtwork, setStudioTargetArtwork] = useState<ArtworkItem | null>(null);
  const [showCollectionModal, setShowCollectionModal] = useState(false);
  const [galleryTargetId, setGalleryTargetId] = useState<string | null | undefined>(undefined);
  const [rescanning, setRescanning] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [batchVerifying, setBatchVerifying] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((tone: ToastItem['tone'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== id));
    }, 4200);
  }, []);

  useEffect(() => {
    void window.atelier.getLibrary().then(setDb);
    const unsub = window.atelier.onLibraryUpdated((updated) => setDb(updated));
    return unsub;
  }, []);

  const locale = db?.settings.locale ?? 'ja';
  const t = translations[locale];

  const allArtworks = useMemo(() => {
    if (!db) return [];
    return Object.values(db.artworks);
  }, [db]);

  const filteredArtworks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = allArtworks.filter((art) => {
      if (selectedCollectionId && !art.collectionIds.includes(selectedCollectionId)) return false;
      if (selectedFolderPath && art.folderPath !== selectedFolderPath) return false;
      if (quickFilter === 'verified' && !isVerifiedValid(art)) return false;
      if (quickFilter === 'unsigned' && isVerifiedValid(art)) return false;
      if (quickFilter === 'favorites' && !art.favorite) return false;
      if (q) {
        const hay = [
          art.title,
          art.artist,
          art.fileName,
          ...art.tags,
          art.chmSummary?.artworkIdHex ?? '',
          art.chmSummary?.fingerprintShort ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortMode === 'title') return a.title.localeCompare(b.title);
      if (sortMode === 'modified') return b.mtimeMs - a.mtimeMs;
      if (sortMode === 'size') return b.fileSizeBytes - a.fileSizeBytes;
      return b.addedAt.localeCompare(a.addedAt);
    });
    return list;
  }, [allArtworks, selectedCollectionId, selectedFolderPath, quickFilter, searchQuery, sortMode]);

  const selectedArtwork = useMemo(
    () => (selectedArtworkId && db ? db.artworks[selectedArtworkId] ?? null : null),
    [db, selectedArtworkId],
  );

  const verifySingleArtwork = useCallback(
    async (art: ArtworkItem, silent = false): Promise<VerificationSummary | null> => {
      if (!db) return null;
      setVerifyingId(art.id);
      try {
        const bytes = await window.atelier.readImageBytes(art.filePath);
        const { summary } = await verifyArtworkImageBytes({
          imageBytes: bytes,
          trustedKeys: db.trustedKeys,
          localKeys: db.signingKeys,
        });
        const nextTitle = art.title === art.fileName.replace(/\.[^.]+$/, '') && summary.artworkTitle
          ? summary.artworkTitle
          : art.title;
        const nextArtist = !art.artist && summary.authorName ? summary.authorName : art.artist;

        const updatedDb = await window.atelier.updateArtwork(art.id, {
          chmSummary: summary,
          title: nextTitle,
          artist: nextArtist,
        });
        setDb(updatedDb);
        if (!silent) {
          if (summary.signatureStatus === 'valid' && summary.integrityStatus === 'matched') {
            pushToast('success', `${art.title}: Certified Handmade Verified`);
          } else if (summary.signatureStatus === 'missing') {
            pushToast('info', `${art.title}: No CHM QR found`);
          } else {
            pushToast('error', `${art.title}: Verification warning (${summary.signatureStatus}/${summary.integrityStatus})`);
          }
        }
        return summary;
      } catch (err) {
        if (!silent) pushToast('error', err instanceof Error ? err.message : 'Verification failed');
        return null;
      } finally {
        setVerifyingId(null);
      }
    },
    [db, pushToast],
  );

  const handleBatchVerify = useCallback(async () => {
    if (!db) return;
    const candidates = filteredArtworks.filter(
      (a) => a.extension === 'PNG' && !(a.chmSummary?.signatureStatus === 'valid' && a.chmSummary?.integrityStatus === 'matched'),
    );
    if (candidates.length === 0) {
      pushToast('info', 'No unchecked PNG artworks in current view');
      return;
    }
    setBatchVerifying(true);
    let verifiedCount = 0;
    for (const art of candidates) {
      const summary = await verifySingleArtwork(art, true);
      if (summary?.signatureStatus === 'valid' && summary?.integrityStatus === 'matched') {
        verifiedCount++;
      }
    }
    setBatchVerifying(false);
    pushToast('success', `Scanned ${candidates.length} PNGs (${verifiedCount} Certified Handmade valid)`);
  }, [db, filteredArtworks, pushToast, verifySingleArtwork]);

  const handleTrustPublicKey = useCallback(
    async (pubB64: string, label: string) => {
      try {
        const pubBytes = base64UrlToBytes(pubB64);
        const fp = await computeKeyFingerprint(pubBytes);
        const updatedDb = await window.atelier.saveTrustedKey({
          publicKeyBase64Url: pubB64,
          fingerprintHex: fp.fullHex,
          fingerprintShort: fp.shortDisplay,
          label: label || 'Verified Artist',
          addedAt: new Date().toISOString(),
        });
        setDb(updatedDb);
        pushToast('success', `Trusted key added (${fp.shortDisplay})`);
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Failed to add trusted key');
      }
    },
    [pushToast],
  );

  const handleCopyText = useCallback(
    (text: string) => {
      void navigator.clipboard.writeText(text);
      pushToast('info', t.common.copied);
    },
    [pushToast, t.common.copied],
  );

  if (!db) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[#0b1320] text-cyan-300 text-sm font-semibold">
        Loading AtelierDeck...
      </div>
    );
  }

  const activeCollection = db.collections.find((c) => c.id === selectedCollectionId);
  const activeFolder = db.watchedFolders.find((f) => f.path === selectedFolderPath);

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#0b1320] text-slate-100">
      <TitleBar
        t={t}
        locale={locale}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onAddFolder={async () => {
          const res = await window.atelier.addWatchedFolder();
          setDb(res.library);
          if (res.folder) pushToast('success', `Added folder: ${res.folder.label}`);
        }}
        onImportFiles={async () => {
          const updated = await window.atelier.importFiles();
          setDb(updated);
        }}
        onRescan={async () => {
          setRescanning(true);
          try {
            const res = await window.atelier.rescanFolders();
            setDb(res.library);
            pushToast('info', `Scan complete (+${res.stats.addedOrUpdated} updated, -${res.stats.removed} removed)`);
          } finally {
            setRescanning(false);
          }
        }}
        onOpenBigGallery={() => {
          if (filteredArtworks.length === 0) {
            pushToast('info', 'Add artworks to open Big Gallery');
            return;
          }
          setGalleryTargetId(selectedArtworkId ?? filteredArtworks[0]?.id ?? null);
        }}
        onToggleLocale={async () => {
          const updated = await window.atelier.updateSettings({ locale: locale === 'ja' ? 'en' : 'ja' });
          setDb(updated);
        }}
        onOpenChmWeb={() => void window.atelier.openExternalUrl('https://certified-handmade.com/')}
        rescanning={rescanning}
      />

      <main className="flex-1 flex overflow-hidden">
        {activeTab === 'library' && (
          <>
            <Sidebar
              t={t}
              artworks={allArtworks}
              filteredArtworks={filteredArtworks}
              collections={db.collections}
              watchedFolders={db.watchedFolders}
              selectedArtworkId={selectedArtworkId}
              selectedCollectionId={selectedCollectionId}
              selectedFolderPath={selectedFolderPath}
              quickFilter={quickFilter}
              sortMode={sortMode}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              onQuickFilterChange={setQuickFilter}
              onSortModeChange={setSortMode}
              onSelectCollection={setSelectedCollectionId}
              onSelectFolder={setSelectedFolderPath}
              onSelectArtwork={setSelectedArtworkId}
              onCreateCollectionClick={() => setShowCollectionModal(true)}
              onDeleteCollection={async (id) => {
                const updated = await window.atelier.deleteCollection(id);
                setDb(updated);
                if (selectedCollectionId === id) setSelectedCollectionId(null);
              }}
              onAddFolder={async () => {
                const res = await window.atelier.addWatchedFolder();
                setDb(res.library);
              }}
              onRemoveFolder={async (folderPath) => {
                const updated = await window.atelier.removeWatchedFolder(folderPath);
                setDb(updated);
                if (selectedFolderPath === folderPath) setSelectedFolderPath(null);
              }}
            />

            {selectedArtwork ? (
              <ArtworkDetail
                t={t}
                locale={locale}
                artwork={selectedArtwork}
                collections={db.collections}
                verifying={verifyingId === selectedArtwork.id}
                onBack={() => setSelectedArtworkId(null)}
                onOpenGallery={() => setGalleryTargetId(selectedArtwork.id)}
                onCertifyThis={() => {
                  setStudioTargetArtwork(selectedArtwork);
                  setActiveTab('studio');
                }}
                onReverify={() => void verifySingleArtwork(selectedArtwork)}
                onOpenExternalEditor={() => void window.atelier.openInExternalEditor(selectedArtwork.filePath)}
                onShowInFolder={() => void window.atelier.showInFolder(selectedArtwork.filePath)}
                onUpdateArtwork={async (patch) => {
                  const updated = await window.atelier.updateArtwork(selectedArtwork.id, patch);
                  setDb(updated);
                }}
                onCopyText={handleCopyText}
                onOpenExternalUrl={(url) => void window.atelier.openExternalUrl(url)}
                onTrustSignerKey={async () => {
                  if (selectedArtwork.chmSummary?.publicKeyBase64Url) {
                    await handleTrustPublicKey(
                      selectedArtwork.chmSummary.publicKeyBase64Url,
                      selectedArtwork.chmSummary.authorName || selectedArtwork.artist || 'Verified Artist',
                    );
                    await verifySingleArtwork(selectedArtwork, true);
                  }
                }}
              />
            ) : (
              <LibraryGrid
                t={t}
                artworks={filteredArtworks}
                allArtworksCount={allArtworks.length}
                settings={db.settings}
                activeCollectionName={activeCollection?.name}
                activeFolderLabel={activeFolder?.label}
                batchVerifying={batchVerifying}
                onSelectArtwork={setSelectedArtworkId}
                onOpenGalleryAt={(id) => setGalleryTargetId(id)}
                onVerifyOne={(art) => void verifySingleArtwork(art)}
                onVerifyAllUnchecked={() => void handleBatchVerify()}
                onAddFolder={async () => {
                  const res = await window.atelier.addWatchedFolder();
                  setDb(res.library);
                }}
                onImportFiles={async () => {
                  const updated = await window.atelier.importFiles();
                  setDb(updated);
                }}
                onOpenStudio={() => setActiveTab('studio')}
                onUpdateSettings={async (patch) => {
                  const updated = await window.atelier.updateSettings(patch);
                  setDb(updated);
                }}
              />
            )}
          </>
        )}

        {activeTab === 'studio' && (
          <ProvenanceStudio
            t={t}
            locale={locale}
            artworks={allArtworks}
            preselectedArtwork={studioTargetArtwork}
            signingKeys={db.signingKeys}
            trustedKeys={db.trustedKeys}
            onGoVault={() => setActiveTab('vault')}
            onSaveSignedArtwork={async ({ sourcePath, suggestedName, pngBytes, saveMode, summary }) => {
              const res = await window.atelier.saveSignedArtwork({
                sourcePath,
                suggestedName,
                pngBytes,
                saveMode,
              });
              let latestDb = res.library;
              if (res.artwork) {
                latestDb = await window.atelier.updateArtwork(res.artwork.id, {
                  chmSummary: summary,
                  title: summary.artworkTitle || res.artwork.title,
                  artist: summary.authorName || res.artwork.artist,
                });
                setSelectedArtworkId(res.artwork.id);
                setActiveTab('library');
                pushToast('success', `Saved to library: ${res.artwork.fileName}`);
              }
              setDb(latestDb);
            }}
            onTrustPublicKey={handleTrustPublicKey}
            onCopyText={handleCopyText}
            onOpenExternalUrl={(url) => void window.atelier.openExternalUrl(url)}
            onToast={pushToast}
          />
        )}

        {activeTab === 'vault' && (
          <KeyVault
            t={t}
            signingKeys={db.signingKeys}
            trustedKeys={db.trustedKeys}
            onSaveSigningKey={async (key) => {
              const updated = await window.atelier.saveSigningKey(key);
              setDb(updated);
            }}
            onMarkBackupDownloaded={async (id) => {
              const updated = await window.atelier.markKeyBackupDownloaded(id);
              setDb(updated);
            }}
            onDeleteSigningKey={async (id) => {
              const updated = await window.atelier.deleteSigningKey(id);
              setDb(updated);
            }}
            onSaveTrustedKey={async (key) => {
              const updated = await window.atelier.saveTrustedKey(key);
              setDb(updated);
            }}
            onDeleteTrustedKey={async (pubB64) => {
              const updated = await window.atelier.deleteTrustedKey(pubB64);
              setDb(updated);
            }}
            onCopyText={handleCopyText}
            onToast={pushToast}
          />
        )}
      </main>

      {showCollectionModal && (
        <CollectionModal
          t={t}
          onClose={() => setShowCollectionModal(false)}
          onCreate={async (input) => {
            const updated = await window.atelier.createCollection(input);
            setDb(updated);
            pushToast('success', `Collection created: ${input.name}`);
          }}
        />
      )}

      {galleryTargetId !== undefined && (
        <BigGalleryModal
          artworks={filteredArtworks}
          initialId={galleryTargetId}
          onClose={() => setGalleryTargetId(undefined)}
        />
      )}

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((x) => x.id !== id))}
      />
    </div>
  );
}
