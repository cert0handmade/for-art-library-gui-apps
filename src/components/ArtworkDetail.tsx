import { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  ExternalLink,
  FolderOpen,
  Maximize2,
  Paintbrush,
  ShieldAlert,
  ShieldCheck,
  Star,
  Tag,
  UserPlus,
  X,
} from 'lucide-react';
import type { Locale, TranslationDict } from '../i18n/translations';
import type { ArtCollection, ArtworkItem } from '../types/art';
import { atelierFileUrl, formatBytes, formatUnixDate, isVerifiedValid } from '../utils/format';

interface ArtworkDetailProps {
  t: TranslationDict;
  locale: Locale;
  artwork: ArtworkItem;
  collections: ArtCollection[];
  verifying: boolean;
  onBack: () => void;
  onOpenGallery: () => void;
  onCertifyThis: () => void;
  onReverify: () => void;
  onOpenExternalEditor: () => void;
  onShowInFolder: () => void;
  onUpdateArtwork: (patch: Partial<ArtworkItem>) => void;
  onCopyText: (text: string) => void;
  onOpenExternalUrl: (url: string) => void;
  onTrustSignerKey: () => void;
}

export function ArtworkDetail({
  t,
  locale,
  artwork,
  collections,
  verifying,
  onBack,
  onOpenGallery,
  onCertifyThis,
  onReverify,
  onOpenExternalEditor,
  onShowInFolder,
  onUpdateArtwork,
  onCopyText,
  onOpenExternalUrl,
  onTrustSignerKey,
}: ArtworkDetailProps) {
  const [tagInput, setTagInput] = useState('');
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(artwork.title);
  const [artistDraft, setArtistDraft] = useState(artwork.artist);

  const summary = artwork.chmSummary;
  const verified = isVerifiedValid(artwork);

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = tagInput.trim();
    if (!cleaned) return;
    if (!artwork.tags.includes(cleaned)) {
      onUpdateArtwork({ tags: [...artwork.tags, cleaned] });
    }
    setTagInput('');
  };

  const toggleCollection = (colId: string) => {
    const exists = artwork.collectionIds.includes(colId);
    onUpdateArtwork({
      collectionIds: exists
        ? artwork.collectionIds.filter((c) => c !== colId)
        : [...artwork.collectionIds, colId],
    });
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#0a121f]">
      {/* Steam-inspired Atmospheric Hero Banner */}
      <div className="relative min-h-[300px] border-b border-slate-800/90 overflow-hidden">
        <img
          src={atelierFileUrl(artwork.filePath)}
          alt=""
          className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-30 pointer-events-none"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0b1525]/60 via-[#0a1322]/80 to-[#0a121f]" />

        <div className="relative z-10 max-w-6xl mx-auto px-6 pt-4 pb-6">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-cyan-300 mb-4 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {t.detail.backToGrid}
          </button>

          <div className="flex flex-col md:flex-row gap-6 items-start md:items-end">
            {/* Framed Hero Preview */}
            <div
              onClick={onOpenGallery}
              className="group relative w-52 h-64 rounded-xl overflow-hidden bg-[#070d16] border border-slate-700/80 shadow-2xl shrink-0 cursor-pointer"
            >
              <img
                src={atelierFileUrl(artwork.filePath)}
                alt={artwork.title}
                className="w-full h-full object-contain p-1.5"
              />
              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                <span className="px-3 py-1.5 rounded-lg bg-slate-900/90 text-xs font-semibold text-white flex items-center gap-1.5 border border-slate-600">
                  <Maximize2 className="w-3.5 h-3.5 text-cyan-400" />
                  {t.detail.openGallery}
                </span>
              </div>
            </div>

            {/* Hero Metadata & CHM Badge */}
            <div className="flex-1 min-w-0 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {verified ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-xs font-bold">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    {t.grid.badgeVerified}
                  </span>
                ) : summary?.pngChmProtocol === '1' ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-xs font-bold">
                    <ShieldAlert className="w-4 h-4 text-cyan-300" />
                    {t.grid.badgeHeader}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-800 border border-slate-700 text-slate-300 text-xs font-medium">
                    Unsigned Artwork
                  </span>
                )}
                <span className="px-2.5 py-1 rounded bg-slate-900/80 border border-slate-700 text-[11px] font-mono text-slate-300">
                  {artwork.extension}
                  {artwork.width && artwork.height ? ` · ${artwork.width}×${artwork.height}` : ''} ·{' '}
                  {formatBytes(artwork.fileSizeBytes)}
                </span>
              </div>

              {editingTitle ? (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    className="px-3 py-1.5 rounded bg-[#070d16] border border-cyan-500 text-lg font-bold text-white"
                  />
                  <input
                    value={artistDraft}
                    onChange={(e) => setArtistDraft(e.target.value)}
                    placeholder="Artist name"
                    className="px-3 py-1.5 rounded bg-[#070d16] border border-slate-700 text-sm text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateArtwork({
                        title: titleDraft.trim() || artwork.title,
                        artist: artistDraft.trim(),
                      });
                      setEditingTitle(false);
                    }}
                    className="px-3 py-1.5 rounded bg-cyan-500 text-slate-950 text-xs font-bold cursor-pointer"
                  >
                    {t.common.save}
                  </button>
                </div>
              ) : (
                <div
                  onClick={() => {
                    setTitleDraft(artwork.title);
                    setArtistDraft(artwork.artist);
                    setEditingTitle(true);
                  }}
                  className="cursor-pointer group"
                  title="Click to rename title / artist"
                >
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight group-hover:text-cyan-200 transition">
                    {artwork.title}
                  </h1>
                  <p className="text-sm text-slate-300 mt-0.5">
                    {artwork.artist || summary?.authorName || 'Local Artist'}
                  </p>
                </div>
              )}

              {/* Rating Stars */}
              <div className="flex items-center gap-1 pt-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => onUpdateArtwork({ rating: artwork.rating === n ? 0 : n })}
                    className="p-0.5 cursor-pointer"
                  >
                    <Star
                      className={`w-4 h-4 ${
                        n <= artwork.rating ? 'text-amber-400 fill-amber-400' : 'text-slate-600 hover:text-slate-400'
                      }`}
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Steam-style Prominent Action Bar */}
      <div className="bg-[#0f1a2b]/95 border-b border-slate-800/90 sticky top-0 z-20 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenGallery}
              className="flex items-center gap-2 px-5 py-2 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-bold text-xs shadow-lg shadow-emerald-500/20 transition cursor-pointer"
            >
              <Maximize2 className="w-4 h-4" />
              {t.detail.openGallery}
            </button>

            <button
              type="button"
              onClick={onCertifyThis}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-cyan-500/25 to-sky-500/25 hover:from-cyan-500/35 hover:to-sky-500/35 text-cyan-200 border border-cyan-400/40 font-semibold text-xs transition cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-cyan-300" />
              {t.detail.certifyBtn}
            </button>

            <button
              type="button"
              onClick={onReverify}
              disabled={verifying}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium transition cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              {verifying ? '...' : t.detail.reverifyBtn}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenExternalEditor}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 text-xs cursor-pointer"
            >
              <Paintbrush className="w-3.5 h-3.5 text-sky-400" />
              {t.detail.openExternal}
            </button>
            <button
              type="button"
              onClick={onShowInFolder}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 text-xs cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
              {t.detail.showInFolder}
            </button>
            <button
              type="button"
              onClick={() => onUpdateArtwork({ favorite: !artwork.favorite })}
              className={`p-2 rounded-lg border transition cursor-pointer ${
                artwork.favorite
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-amber-300'
              }`}
              title="Favorite"
            >
              <Star className={`w-4 h-4 ${artwork.favorite ? 'fill-amber-400' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* Main Two-Column Detail Content */}
      <div className="max-w-6xl mx-auto px-6 py-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 cols: CHM Provenance + Notes */}
        <div className="lg:col-span-2 space-y-6">
          <section className="rounded-xl bg-[#0e192a] border border-slate-800/90 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-cyan-400" />
                {t.detail.provenanceTitle}
              </h2>
              {summary?.proofUrl && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onCopyText(summary.proofUrl!)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-cyan-200 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    {t.detail.copyProofUrl}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenExternalUrl(summary.proofUrl!)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/35 text-[11px] text-cyan-200 cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3" />
                    {t.detail.openOnWeb}
                  </button>
                </div>
              )}
            </div>

            {!summary || (!summary.qrFound && summary.signatureStatus === 'missing') ? (
              <div className="rounded-lg bg-[#09121e] border border-slate-800 p-4 text-xs text-slate-300 leading-relaxed">
                {t.detail.unsignedNotice}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* A. Signature */}
                  <div className="rounded-lg bg-[#09121e] border border-slate-800 p-3">
                    <div className="text-[11px] text-slate-400 mb-1">{t.detail.dimSig}</div>
                    <div
                      className={`text-xs font-bold ${
                        summary.signatureStatus === 'valid'
                          ? 'text-emerald-400'
                          : summary.signatureStatus === 'invalid'
                            ? 'text-rose-400'
                            : 'text-amber-300'
                      }`}
                    >
                      {t.detail.status[summary.signatureStatus]}
                    </div>
                  </div>

                  {/* B. Integrity */}
                  <div className="rounded-lg bg-[#09121e] border border-slate-800 p-3">
                    <div className="text-[11px] text-slate-400 mb-1">{t.detail.dimInt}</div>
                    <div
                      className={`text-xs font-bold ${
                        summary.integrityStatus === 'matched'
                          ? 'text-emerald-400'
                          : summary.integrityStatus === 'mismatched'
                            ? 'text-rose-400'
                            : 'text-slate-300'
                      }`}
                    >
                      {summary.integrityStatus === 'matched'
                        ? t.detail.status.matched
                        : summary.integrityStatus === 'mismatched'
                          ? t.detail.status.mismatched
                          : t.detail.status.notChecked}
                    </div>
                  </div>

                  {/* C. Trust */}
                  <div className="rounded-lg bg-[#09121e] border border-slate-800 p-3">
                    <div className="text-[11px] text-slate-400 mb-1">{t.detail.dimTrust}</div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs font-bold ${
                          summary.identityStatus === 'trusted'
                            ? 'text-emerald-400'
                            : summary.identityStatus === 'self-key'
                              ? 'text-sky-300'
                              : 'text-amber-300'
                        }`}
                      >
                        {summary.identityStatus === 'trusted'
                          ? `${t.detail.status.trusted} (${summary.matchedTrustedLabel})`
                          : summary.identityStatus === 'self-key'
                            ? `${t.detail.status.selfKey} (${summary.matchedLocalKeyLabel})`
                            : t.detail.status.unknown}
                      </span>
                      {summary.identityStatus === 'unknown' && summary.publicKeyBase64Url && (
                        <button
                          type="button"
                          onClick={onTrustSignerKey}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-200 text-[10px] font-semibold cursor-pointer"
                        >
                          <UserPlus className="w-3 h-3" />
                          Trust
                        </button>
                      )}
                    </div>
                  </div>

                  {/* D. License & AI Signal */}
                  <div className="rounded-lg bg-[#09121e] border border-slate-800 p-3">
                    <div className="text-[11px] text-slate-400 mb-1">{t.detail.dimPolicy}</div>
                    {summary.license ? (
                      <div className="text-xs text-slate-200 font-semibold">
                        {summary.license.licenseId} · AI: {summary.license.aiTraining}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-500">-</div>
                    )}
                  </div>
                </div>

                {/* Detailed CHM Manifest Table */}
                <div className="rounded-lg bg-[#08101c] border border-slate-800/90 p-3.5 text-xs space-y-2 font-mono">
                  {summary.artworkIdHex && (
                    <div className="flex justify-between gap-4">
                      <span className="text-slate-500">CHM-Artwork-ID</span>
                      <span className="text-slate-200 truncate">{summary.artworkIdHex}</span>
                    </div>
                  )}
                  {summary.fingerprintShort && (
                    <div className="flex justify-between gap-4">
                      <span className="text-slate-500">Key Fingerprint</span>
                      <span className="text-cyan-300">{summary.fingerprintShort}</span>
                    </div>
                  )}
                  {summary.issuedAt !== undefined && (
                    <div className="flex justify-between gap-4">
                      <span className="text-slate-500">Issued At</span>
                      <span className="text-slate-200">{formatUnixDate(summary.issuedAt, locale)}</span>
                    </div>
                  )}
                  {summary.region && (
                    <div className="flex justify-between gap-4">
                      <span className="text-slate-500">Art Region [x,y,w,h]</span>
                      <span className="text-slate-200">[{summary.region.join(', ')}]</span>
                    </div>
                  )}
                  {summary.signedSha256Hex && (
                    <div className="flex justify-between gap-4">
                      <span className="text-slate-500">RGBA8 SHA-256</span>
                      <span className="text-slate-300 truncate max-w-xs">{summary.signedSha256Hex}</span>
                    </div>
                  )}
                  {summary.error && (
                    <div className="text-rose-400 pt-1">Error: {summary.error}</div>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Artist Notes */}
          <section className="rounded-xl bg-[#0e192a] border border-slate-800/90 p-5">
            <h2 className="text-sm font-bold text-slate-100 mb-3">{t.detail.notesTitle}</h2>
            <textarea
              value={artwork.notes}
              onChange={(e) => onUpdateArtwork({ notes: e.target.value })}
              placeholder={t.detail.notesPlaceholder}
              rows={4}
              className="w-full rounded-lg bg-[#08101c] border border-slate-800 px-3.5 py-2.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/60"
            />
          </section>
        </div>

        {/* Right Sidebar: Technical Specs, Collections, Tags */}
        <div className="space-y-6">
          {/* Collections */}
          <section className="rounded-xl bg-[#0e192a] border border-slate-800/90 p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">{t.detail.collectionsTitle}</h3>
            <div className="space-y-1.5">
              {collections.map((col) => {
                const active = artwork.collectionIds.includes(col.id);
                return (
                  <label
                    key={col.id}
                    className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-md bg-[#09121e] hover:bg-slate-800/70 border border-slate-800 cursor-pointer text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => toggleCollection(col.id)}
                      className="accent-cyan-400"
                    />
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: col.accentColor }} />
                    <span className="text-slate-200 truncate">{col.name}</span>
                  </label>
                );
              })}
            </div>
          </section>

          {/* Tags */}
          <section className="rounded-xl bg-[#0e192a] border border-slate-800/90 p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-cyan-400" />
              {t.detail.tagsTitle}
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {artwork.tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-[11px] text-cyan-200"
                >
                  #{tag}
                  <button
                    type="button"
                    onClick={() => onUpdateArtwork({ tags: artwork.tags.filter((x) => x !== tag) })}
                    className="hover:text-white cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
            <form onSubmit={handleAddTag}>
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                placeholder={t.detail.addTagPlaceholder}
                className="w-full px-2.5 py-1.5 rounded bg-[#08101c] border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60"
              />
            </form>
          </section>

          {/* File Specs */}
          <section className="rounded-xl bg-[#0e192a] border border-slate-800/90 p-4 space-y-2.5 text-xs">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">{t.detail.specsTitle}</h3>
            <div className="space-y-1.5 text-[11px]">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">File</span>
                <span className="text-slate-200 truncate">{artwork.fileName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Dimensions</span>
                <span className="text-slate-200 font-mono">
                  {artwork.width && artwork.height ? `${artwork.width} × ${artwork.height} px` : '-'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Size</span>
                <span className="text-slate-200 font-mono">{formatBytes(artwork.fileSizeBytes)}</span>
              </div>
              <div className="pt-1 text-[10px] text-slate-500 break-all font-mono">{artwork.filePath}</div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
