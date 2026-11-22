import {
  AlertTriangle,
  FolderPlus,
  ImagePlus,
  Maximize2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type { ArtworkItem, LibraryDatabase } from '../types/art';
import { artworkThumbOrFullUrl, formatBytes, isVerifiedValid } from '../utils/format';

interface LibraryGridProps {
  t: TranslationDict;
  artworks: ArtworkItem[];
  allArtworksCount: number;
  settings: LibraryDatabase['settings'];
  activeCollectionName?: string;
  activeFolderLabel?: string;
  batchVerifying: boolean;
  onSelectArtwork: (id: string) => void;
  onOpenGalleryAt: (id: string) => void;
  onVerifyOne: (art: ArtworkItem) => void;
  onVerifyAllUnchecked: () => void;
  onAddFolder: () => void;
  onImportFiles: () => void;
  onOpenStudio: () => void;
  onUpdateSettings: (patch: Partial<LibraryDatabase['settings']>) => void;
}

function ChmStatusBadge({ t, art }: { t: TranslationDict; art: ArtworkItem }) {
  const s = art.chmSummary;
  if (!s) return null;
  if (s.signatureStatus === 'valid' && s.integrityStatus === 'matched') {
    const isSelf = s.identityStatus === 'self-key';
    return (
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide shadow ${
          isSelf
            ? 'bg-sky-500/90 text-slate-950'
            : 'bg-emerald-400/95 text-slate-950'
        }`}
      >
        <ShieldCheck className="w-3 h-3" />
        {isSelf ? t.grid.badgeSelf : t.grid.badgeVerified}
      </span>
    );
  }
  if (s.signatureStatus === 'invalid' || s.integrityStatus === 'mismatched') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/90 text-white shadow">
        <AlertTriangle className="w-3 h-3" />
        {t.grid.badgeInvalid}
      </span>
    );
  }
  if (s.pngChmProtocol === '1') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/25 border border-cyan-400/50 text-cyan-200 backdrop-blur-sm">
        <ShieldAlert className="w-3 h-3" />
        {t.grid.badgeHeader}
      </span>
    );
  }
  return null;
}

export function LibraryGrid({
  t,
  artworks,
  allArtworksCount,
  settings,
  activeCollectionName,
  activeFolderLabel,
  batchVerifying,
  onSelectArtwork,
  onOpenGalleryAt,
  onVerifyOne,
  onVerifyAllUnchecked,
  onAddFolder,
  onImportFiles,
  onOpenStudio,
  onUpdateSettings,
}: LibraryGridProps) {
  if (allArtworksCount === 0) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 overflow-y-auto">
        <div className="max-w-2xl w-full rounded-2xl bg-gradient-to-br from-[#101e33]/95 to-[#0b1423]/95 border border-cyan-500/25 p-8 shadow-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 text-xs font-semibold mb-4">
            <Sparkles className="w-3.5 h-3.5" />
            Certified Handmade · CHM-Protocol v1 Ready
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight mb-3">{t.grid.welcomeTitle}</h1>
          <p className="text-sm text-slate-300 leading-relaxed mb-7">{t.grid.welcomeBody}</p>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onAddFolder}
              className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-gradient-to-r from-cyan-500 to-sky-500 hover:from-cyan-400 hover:to-sky-400 text-slate-950 font-bold text-sm shadow-lg shadow-cyan-500/20 transition cursor-pointer"
            >
              <FolderPlus className="w-4 h-4" />
              {t.nav.addFolder}
            </button>
            <button
              type="button"
              onClick={onImportFiles}
              className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-slate-100 font-semibold text-sm border border-slate-700 transition cursor-pointer"
            >
              <ImagePlus className="w-4 h-4 text-sky-400" />
              {t.nav.importFiles}
            </button>
            <button
              type="button"
              onClick={onOpenStudio}
              className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 font-semibold text-sm border border-emerald-500/35 transition cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              {t.nav.studio}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const spotlight = [...artworks]
    .sort((a, b) => {
      const aScore = (isVerifiedValid(a) ? 2 : 0) + (a.favorite ? 1 : 0);
      const bScore = (isVerifiedValid(b) ? 2 : 0) + (b.favorite ? 1 : 0);
      if (bScore !== aScore) return bScore - aScore;
      return b.addedAt.localeCompare(a.addedAt);
    })
    .slice(0, 8);

  const aspectClass =
    settings.cardAspect === 'portrait'
      ? 'aspect-[2/3]'
      : settings.cardAspect === 'square'
        ? 'aspect-square'
        : 'aspect-[4/3]';

  const gridColsClass =
    settings.gridDensity === 'compact'
      ? 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7'
      : settings.gridDensity === 'showcase'
        ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
        : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5';

  const heading = activeCollectionName || activeFolderLabel || t.grid.allTitle;

  return (
    <div className="flex-1 overflow-y-auto px-6 py-5 space-y-7">
      {/* Spotlight Horizontal Shelf */}
      {!activeCollectionName && !activeFolderLabel && spotlight.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-bold uppercase tracking-widest text-cyan-300/90 flex items-center gap-2">
              <span className="w-1.5 h-4 rounded-full bg-cyan-400" />
              {t.grid.spotlightTitle}
            </h2>
          </div>
          <div className="flex gap-4 overflow-x-auto pb-2">
            {spotlight.map((art) => (
              <div
                key={`spot-${art.id}`}
                onClick={() => onSelectArtwork(art.id)}
                className="art-card group shrink-0 w-44 rounded-xl overflow-hidden bg-[#111c2e] border border-slate-800 cursor-pointer"
              >
                <div className="relative aspect-[3/4] bg-[#070d16] overflow-hidden">
                  <img
                    src={artworkThumbOrFullUrl(art)}
                    alt={art.title}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#08101c] via-transparent to-transparent" />
                  <div className="absolute top-2 left-2">
                    <ChmStatusBadge t={t} art={art} />
                  </div>
                  <div className="absolute bottom-2 left-2.5 right-2.5">
                    <div className="text-xs font-bold text-white truncate">{art.title}</div>
                    <div className="text-[11px] text-slate-300/85 truncate">
                      {art.artist || art.extension}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Main Cover-Art Grid */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-2.5 border-b border-slate-800/80">
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-bold text-slate-100 tracking-wide">{heading}</h2>
            <span className="px-2 py-0.5 rounded-full bg-slate-800 text-[11px] font-mono text-slate-300">
              {artworks.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onVerifyAllUnchecked}
              disabled={batchVerifying}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-400/30 text-xs font-semibold transition cursor-pointer disabled:opacity-50"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {batchVerifying ? t.grid.verifyingBatch : t.grid.verifyVisibleBtn}
            </button>

            <div className="flex items-center rounded-md bg-[#09111e] border border-slate-800 p-0.5 text-[11px]">
              {(
                [
                  ['portrait', t.grid.aspectPortrait],
                  ['square', t.grid.aspectSquare],
                  ['contain', t.grid.aspectContain],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onUpdateSettings({ cardAspect: mode })}
                  className={`px-2 py-1 rounded transition cursor-pointer ${
                    settings.cardAspect === mode ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {artworks.length === 0 ? (
          <div className="py-16 text-center text-sm text-slate-400">{t.grid.emptyFilter}</div>
        ) : (
          <div className={`grid gap-4 ${gridColsClass}`}>
            {artworks.map((art) => (
              <div
                key={art.id}
                onClick={() => onSelectArtwork(art.id)}
                className="art-card group rounded-xl overflow-hidden bg-[#101b2d] border border-slate-800/90 cursor-pointer flex flex-col"
              >
                <div className={`relative ${aspectClass} bg-[#070d16] overflow-hidden`}>
                  <img
                    src={artworkThumbOrFullUrl(art)}
                    alt={art.title}
                    loading="lazy"
                    className={`w-full h-full ${
                      settings.cardAspect === 'contain' ? 'object-contain p-1.5' : 'object-cover'
                    }`}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#08101c]/90 via-transparent to-transparent opacity-80" />

                  <div className="absolute top-2 left-2 right-2 flex items-start justify-between gap-1">
                    <ChmStatusBadge t={t} art={art} />
                    {art.favorite && (
                      <span className="p-1 rounded-full bg-black/55 backdrop-blur-sm">
                        <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                      </span>
                    )}
                  </div>

                  {/* Quick Hover Action Overlay */}
                  <div className="absolute inset-x-2 bottom-2 flex items-center justify-between gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenGalleryAt(art.id);
                      }}
                      className="px-2 py-1 rounded bg-slate-900/90 hover:bg-cyan-500 hover:text-slate-950 text-[10px] font-semibold text-slate-100 border border-slate-700 flex items-center gap-1 cursor-pointer"
                    >
                      <Maximize2 className="w-3 h-3" />
                      View
                    </button>
                    {art.extension === 'PNG' && !isVerifiedValid(art) && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onVerifyOne(art);
                        }}
                        className="px-2 py-1 rounded bg-slate-900/90 hover:bg-emerald-500 hover:text-slate-950 text-[10px] font-semibold text-cyan-200 border border-cyan-500/40 cursor-pointer"
                      >
                        CHM Verify
                      </button>
                    )}
                  </div>
                </div>

                <div className="px-3 py-2.5 flex-1 flex flex-col justify-between bg-[#0e1828]">
                  <div className="text-xs font-semibold text-slate-100 truncate">{art.title}</div>
                  <div className="flex items-center justify-between text-[10px] text-slate-400 mt-1">
                    <span className="truncate">{art.artist || art.extension}</span>
                    <span className="font-mono shrink-0 ml-2">
                      {art.width && art.height ? `${art.width}×${art.height}` : formatBytes(art.fileSizeBytes)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
