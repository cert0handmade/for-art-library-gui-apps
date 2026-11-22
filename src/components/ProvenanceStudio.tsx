import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  FileImage,
  Save,
  SearchCheck,
  ShieldCheck,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { CHM_LICENSES, CHM_VERIFY_BASE_URL } from '../chm/constants';
import { decodeImageBytesToRgba8, type Rgba8Raster } from '../chm/png';
import { certifyArtwork, verifyArtworkImageBytes, verifyProofAndOptionalRaster, type CertifyArtworkResult } from '../chm/protocol';
import type { Locale, TranslationDict } from '../i18n/translations';
import type {
  ArtworkItem,
  LicenseId,
  LocalSigningKey,
  PolicySignal,
  QrPlacement,
  QrTheme,
  TrustedPublicKey,
  VerificationSummary,
} from '../types/art';
import { formatUnixDate } from '../utils/format';

interface ProvenanceStudioProps {
  t: TranslationDict;
  locale: Locale;
  artworks: ArtworkItem[];
  preselectedArtwork: ArtworkItem | null;
  signingKeys: LocalSigningKey[];
  trustedKeys: TrustedPublicKey[];
  onGoVault: () => void;
  onSaveSignedArtwork: (params: {
    sourcePath?: string;
    suggestedName: string;
    pngBytes: Uint8Array;
    saveMode: 'alongside' | 'choose';
    summary: VerificationSummary;
  }) => Promise<void>;
  onTrustPublicKey: (pubB64: string, label: string) => Promise<void>;
  onCopyText: (text: string) => void;
  onOpenExternalUrl: (url: string) => void;
  onToast: (tone: 'success' | 'error' | 'info', message: string) => void;
}

export function ProvenanceStudio({
  t,
  locale,
  artworks,
  preselectedArtwork,
  signingKeys,
  trustedKeys,
  onGoVault,
  onSaveSignedArtwork,
  onTrustPublicKey,
  onCopyText,
  onOpenExternalUrl,
  onToast,
}: ProvenanceStudioProps) {
  const [subTab, setSubTab] = useState<'certify' | 'verify'>('certify');

  // Certify state
  const [selectedArtId, setSelectedArtId] = useState<string>(preselectedArtwork?.id ?? '');
  const [sourceFileName, setSourceFileName] = useState<string>(preselectedArtwork?.fileName ?? '');
  const [sourcePath, setSourcePath] = useState<string | undefined>(preselectedArtwork?.filePath);
  const [sourcePreviewUrl, setSourcePreviewUrl] = useState<string | null>(null);
  const [raster, setRaster] = useState<Rgba8Raster | null>(null);

  const [keyId, setKeyId] = useState<string>(signingKeys[0]?.id ?? '');
  const [passphrase, setPassphrase] = useState('');
  const [authorName, setAuthorName] = useState('');
  const [artworkTitle, setArtworkTitle] = useState(preselectedArtwork?.title ?? '');
  const [licenseId, setLicenseId] = useState<LicenseId>('ARR');
  const [attributionName, setAttributionName] = useState('');
  const [commercialUse, setCommercialUse] = useState<PolicySignal>('unspecified');
  const [redistribution, setRedistribution] = useState<PolicySignal>('unspecified');
  const [aiTraining, setAiTraining] = useState<PolicySignal>('disallow');
  const [placement, setPlacement] = useState<QrPlacement>('bottom-right');
  const [theme, setTheme] = useState<QrTheme>('dark-slate');
  const [marginPx, setMarginPx] = useState(24);
  const [showLabel, setShowLabel] = useState(true);
  const [verifyBaseUrl, setVerifyBaseUrl] = useState(CHM_VERIFY_BASE_URL);

  const [certifying, setCertifying] = useState(false);
  const [certResult, setCertResult] = useState<CertifyArtworkResult | null>(null);
  const [signedPreviewUrl, setSignedPreviewUrl] = useState<string | null>(null);

  // Verify inspector state
  const [verifyProofText, setVerifyProofText] = useState('');
  const [verifyImageBytes, setVerifyImageBytes] = useState<Uint8Array | null>(null);
  const [verifyImageName, setVerifyImageName] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifySummary, setVerifySummary] = useState<VerificationSummary | null>(null);

  useEffect(() => {
    if (!keyId && signingKeys.length > 0) {
      setKeyId(signingKeys[0].id);
    }
  }, [keyId, signingKeys]);

  useEffect(() => {
    if (preselectedArtwork) {
      void loadLibraryArtwork(preselectedArtwork.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselectedArtwork?.id]);

  useEffect(() => {
    return () => {
      if (sourcePreviewUrl) URL.revokeObjectURL(sourcePreviewUrl);
    };
  }, [sourcePreviewUrl]);

  useEffect(() => {
    return () => {
      if (signedPreviewUrl) URL.revokeObjectURL(signedPreviewUrl);
    };
  }, [signedPreviewUrl]);

  async function loadLibraryArtwork(id: string) {
    setSelectedArtId(id);
    setCertResult(null);
    const art = artworks.find((a) => a.id === id);
    if (!art) return;
    try {
      const bytes = await window.atelier.readImageBytes(art.filePath);
      const decoded = await decodeImageBytesToRgba8(bytes);
      setRaster(decoded.raster);
      setSourcePath(art.filePath);
      setSourceFileName(art.fileName);
      setArtworkTitle(art.title);
      if (art.artist) setAuthorName(art.artist);

      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blobUrl = URL.createObjectURL(new Blob([copy.buffer]));
      setSourcePreviewUrl(blobUrl);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load artwork');
    }
  }

  async function handleFileInput(file: File | undefined) {
    if (!file) return;
    setCertResult(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const decoded = await decodeImageBytesToRgba8(bytes);
      setSelectedArtId('');
      setSourcePath(undefined);
      setSourceFileName(file.name);
      setArtworkTitle(file.name.replace(/\.[^.]+$/, ''));
      setRaster(decoded.raster);
      setSourcePreviewUrl(URL.createObjectURL(file));
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unsupported image');
    }
  }

  async function handleCertify(e: React.FormEvent) {
    e.preventDefault();
    if (!raster) {
      onToast('error', 'Select an artwork first');
      return;
    }
    const key = signingKeys.find((k) => k.id === keyId);
    if (!key) {
      onToast('error', t.studio.noKeysHint);
      return;
    }
    if (!passphrase) {
      onToast('error', 'Passphrase is required to unlock signing key');
      return;
    }

    setCertifying(true);
    try {
      const res = await certifyArtwork({
        artworkRaster: raster,
        signingKey: key,
        passphrase,
        authorName: authorName || undefined,
        artworkTitle: artworkTitle || undefined,
        license: {
          licenseId,
          attributionName: attributionName || undefined,
          commercialUse,
          redistribution,
          aiTraining,
        },
        burnOptions: {
          placement,
          theme,
          marginPx,
          showLabel,
        },
        verifyBaseUrl,
      });

      const copy = new Uint8Array(res.pngBytes.byteLength);
      copy.set(res.pngBytes);
      setSignedPreviewUrl(URL.createObjectURL(new Blob([copy.buffer], { type: 'image/png' })));
      setCertResult(res);
      onToast('success', `Certified Handmade PNG generated (${res.artworkIdHex.slice(0, 8)}...)`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Certification failed');
    } finally {
      setCertifying(false);
    }
  }

  async function handleSaveOutput(mode: 'alongside' | 'choose') {
    if (!certResult) return;
    const verified = await verifyArtworkImageBytes({
      imageBytes: certResult.pngBytes,
      trustedKeys,
      localKeys: signingKeys,
    });
    await onSaveSignedArtwork({
      sourcePath,
      suggestedName: sourceFileName || artworkTitle || 'artwork',
      pngBytes: certResult.pngBytes,
      saveMode: mode,
      summary: verified.summary,
    });
  }

  async function handleRunVerify() {
    setVerifying(true);
    try {
      if (verifyImageBytes) {
        const res = await verifyArtworkImageBytes({
          imageBytes: verifyImageBytes,
          trustedKeys,
          localKeys: signingKeys,
          externalProofInput: verifyProofText.trim() || undefined,
        });
        setVerifySummary(res.summary);
      } else if (verifyProofText.trim()) {
        const summary = await verifyProofAndOptionalRaster({
          proofInput: verifyProofText.trim(),
          trustedKeys,
          localKeys: signingKeys,
        });
        setVerifySummary(summary);
      } else {
        onToast('info', 'Select an image or paste a #proof= URL');
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Verification error');
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div className="flex-1 overflow-y-auto px-6 py-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800/90">
          <div>
            <h1 className="text-xl font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-cyan-400" />
              {t.studio.title}
            </h1>
            <p className="text-xs text-slate-400 mt-1">{t.studio.subtitle}</p>
          </div>

          <div className="flex items-center rounded-lg bg-[#09111e] border border-slate-800 p-1">
            <button
              type="button"
              onClick={() => setSubTab('certify')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                subTab === 'certify' ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40' : 'text-slate-400 hover:text-white'
              }`}
            >
              {t.studio.tabCertify}
            </button>
            <button
              type="button"
              onClick={() => setSubTab('verify')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                subTab === 'verify' ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40' : 'text-slate-400 hover:text-white'
              }`}
            >
              {t.studio.tabVerify}
            </button>
          </div>
        </div>

        {subTab === 'certify' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Form */}
            <form onSubmit={handleCertify} className="lg:col-span-7 space-y-5">
              {/* Step 1: Source Artwork */}
              <div className="rounded-xl bg-[#0e192a] border border-slate-800 p-4 space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-cyan-300">1. Artwork Source</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">{t.studio.selectFromLib}</label>
                    <select
                      value={selectedArtId}
                      onChange={(e) => void loadLibraryArtwork(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-[#08101c] border border-slate-700 text-xs text-slate-100"
                    >
                      <option value="">-- Choose from library --</option>
                      {artworks.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.title} ({a.extension})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">{t.studio.orPickFile}</label>
                    <label className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 cursor-pointer">
                      <FileImage className="w-4 h-4 text-cyan-400" />
                      <span className="truncate">{sourceFileName || 'PNG / JPEG / WebP'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        onChange={(e) => void handleFileInput(e.target.files?.[0])}
                      />
                    </label>
                  </div>
                </div>
                {raster && (
                  <div className="text-[11px] font-mono text-emerald-300">
                    Canonical RGBA8 Canvas Ready: {raster.width} × {raster.height} px
                  </div>
                )}
              </div>

              {/* Step 2: Signing Key */}
              <div className="rounded-xl bg-[#0e192a] border border-slate-800 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold uppercase tracking-wider text-cyan-300">2. {t.studio.signingKeyLabel}</div>
                  {signingKeys.length === 0 && (
                    <button
                      type="button"
                      onClick={onGoVault}
                      className="text-xs text-cyan-300 hover:underline cursor-pointer"
                    >
                      Open Key Vault →
                    </button>
                  )}
                </div>
                {signingKeys.length === 0 ? (
                  <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
                    {t.studio.noKeysHint}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <select
                        value={keyId}
                        onChange={(e) => setKeyId(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-[#08101c] border border-slate-700 text-xs text-slate-100"
                      >
                        {signingKeys.map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.label} ({k.fingerprintShort})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <input
                        type="password"
                        value={passphrase}
                        onChange={(e) => setPassphrase(e.target.value)}
                        placeholder={t.studio.passphraseLabel}
                        className="w-full px-3 py-2 rounded-lg bg-[#08101c] border border-slate-700 text-xs text-slate-100"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Step 3: Metadata & License */}
              <div className="rounded-xl bg-[#0e192a] border border-slate-800 p-4 space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-cyan-300">3. Provenance & License</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">{t.studio.authorLabel}</label>
                    <input
                      type="text"
                      value={authorName}
                      onChange={(e) => setAuthorName(e.target.value)}
                      placeholder="e.g. YomiPlush"
                      className="w-full px-3 py-2 rounded-lg bg-[#08101c] border border-slate-700 text-xs text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">{t.studio.artworkTitleLabel}</label>
                    <input
                      type="text"
                      value={artworkTitle}
                      onChange={(e) => setArtworkTitle(e.target.value)}
                      placeholder="e.g. Moonlight Sketch #04"
                      className="w-full px-3 py-2 rounded-lg bg-[#08101c] border border-slate-700 text-xs text-slate-100"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">{t.studio.licenseLabel}</label>
                    <select
                      value={licenseId}
                      onChange={(e) => setLicenseId(e.target.value as LicenseId)}
                      className="w-full px-3 py-2 rounded-lg bg-[#08101c] border border-slate-700 text-xs text-slate-100"
                    >
                      {CHM_LICENSES.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.id} — {l.shortLabel}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">{t.studio.attributionLabel}</label>
                    <input
                      type="text"
                      value={attributionName}
                      onChange={(e) => setAttributionName(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-[#08101c] border border-slate-700 text-xs text-slate-100"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">{t.studio.commercialLabel}</label>
                    <select
                      value={commercialUse}
                      onChange={(e) => setCommercialUse(e.target.value as PolicySignal)}
                      className="w-full px-2.5 py-1.5 rounded bg-[#08101c] border border-slate-700 text-xs text-slate-200"
                    >
                      <option value="unspecified">{t.common.unspecified}</option>
                      <option value="allow">{t.common.allow}</option>
                      <option value="disallow">{t.common.disallow}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">{t.studio.redistributionLabel}</label>
                    <select
                      value={redistribution}
                      onChange={(e) => setRedistribution(e.target.value as PolicySignal)}
                      className="w-full px-2.5 py-1.5 rounded bg-[#08101c] border border-slate-700 text-xs text-slate-200"
                    >
                      <option value="unspecified">{t.common.unspecified}</option>
                      <option value="allow">{t.common.allow}</option>
                      <option value="disallow">{t.common.disallow}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">{t.studio.aiTrainingLabel}</label>
                    <select
                      value={aiTraining}
                      onChange={(e) => setAiTraining(e.target.value as PolicySignal)}
                      className="w-full px-2.5 py-1.5 rounded bg-[#08101c] border border-slate-700 text-xs text-slate-200"
                    >
                      <option value="disallow">{t.common.disallow}</option>
                      <option value="allow">{t.common.allow}</option>
                      <option value="unspecified">{t.common.unspecified}</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Step 4: QR Frame Layout */}
              <div className="rounded-xl bg-[#0e192a] border border-slate-800 p-4 space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-cyan-300">4. QR Frame Options</div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">{t.studio.placementLabel}</label>
                    <select
                      value={placement}
                      onChange={(e) => setPlacement(e.target.value as QrPlacement)}
                      className="w-full px-2.5 py-1.5 rounded bg-[#08101c] border border-slate-700 text-xs text-slate-200"
                    >
                      <option value="bottom-right">Bottom Right</option>
                      <option value="bottom-left">Bottom Left</option>
                      <option value="bottom-center">Bottom Center</option>
                      <option value="top-right">Top Right</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">{t.studio.themeLabel}</label>
                    <select
                      value={theme}
                      onChange={(e) => setTheme(e.target.value as QrTheme)}
                      className="w-full px-2.5 py-1.5 rounded bg-[#08101c] border border-slate-700 text-xs text-slate-200"
                    >
                      <option value="dark-slate">Dark Slate (CHM)</option>
                      <option value="pure-white">Gallery White</option>
                      <option value="transparent-margin">Transparent Margin</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">{t.studio.marginLabel}</label>
                    <input
                      type="number"
                      min={8}
                      max={120}
                      value={marginPx}
                      onChange={(e) => setMarginPx(Number(e.target.value) || 24)}
                      className="w-full px-2.5 py-1.5 rounded bg-[#08101c] border border-slate-700 text-xs text-slate-200"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showLabel}
                      onChange={(e) => setShowLabel(e.target.checked)}
                      className="accent-cyan-400"
                    />
                    {t.studio.showLabelToggle}
                  </label>
                  <input
                    type="url"
                    value={verifyBaseUrl}
                    onChange={(e) => setVerifyBaseUrl(e.target.value)}
                    className="w-64 px-2.5 py-1 rounded bg-[#08101c] border border-slate-800 text-[11px] font-mono text-slate-400"
                    title="Verify Base URL"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={certifying || !raster || signingKeys.length === 0}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-slate-950 font-bold text-sm shadow-xl shadow-cyan-500/20 disabled:opacity-40 transition cursor-pointer flex items-center justify-center gap-2"
              >
                <Sparkles className="w-4 h-4" />
                {certifying ? 'Signing...' : t.studio.certifyRunBtn}
              </button>
            </form>

            {/* Right Preview & Output */}
            <div className="lg:col-span-5 space-y-4">
              <div className="rounded-xl bg-[#0e192a] border border-slate-800 p-4 space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  {signedPreviewUrl ? 'Certified Handmade Output Preview' : 'Original Artwork Preview'}
                </div>
                <div className="aspect-[4/3] rounded-lg bg-[#060c15] border border-slate-800 flex items-center justify-center overflow-hidden">
                  {signedPreviewUrl || sourcePreviewUrl ? (
                    <img
                      src={signedPreviewUrl || sourcePreviewUrl!}
                      alt="Preview"
                      className="max-w-full max-h-full object-contain p-2"
                    />
                  ) : (
                    <span className="text-xs text-slate-500">No artwork loaded</span>
                  )}
                </div>

                {certResult && (
                  <div className="space-y-3 pt-2">
                    <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/35 p-3 text-xs space-y-1">
                      <div className="font-bold text-emerald-300 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" />
                        CHM-Protocol v1 Signed ({certResult.raster.width}×{certResult.raster.height} PNG)
                      </div>
                      <div className="font-mono text-[11px] text-slate-300">
                        ID: {certResult.artworkIdHex} · QR v{certResult.qrVersion}
                      </div>
                    </div>

                    <div className="flex flex-col gap-2">
                      {sourcePath && (
                        <button
                          type="button"
                          onClick={() => void handleSaveOutput('alongside')}
                          className="w-full py-2 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Save className="w-4 h-4" />
                          {t.studio.saveAlongsideBtn}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleSaveOutput('choose')}
                        className="w-full py-2 px-3 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Save className="w-4 h-4" />
                        {t.studio.saveAsBtn}
                      </button>

                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => onCopyText(certResult.proofUrl)}
                          className="flex-1 py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          Copy #proof=
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenExternalUrl(certResult.proofUrl)}
                          className="flex-1 py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-200 text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Verify Web
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* Verify Inspector Tab */
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl bg-[#0e192a] border border-slate-800 p-5 space-y-4">
              <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <SearchCheck className="w-4 h-4 text-cyan-400" />
                {t.studio.verifyDropTitle}
              </h2>

              <label className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-700 hover:border-cyan-400/60 bg-[#08101c] p-6 cursor-pointer transition">
                <FileImage className="w-7 h-7 text-cyan-400" />
                <span className="text-xs font-medium text-slate-200">
                  {verifyImageName || 'Select PNG / JPEG / WebP image'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setVerifyImageName(f.name);
                    setVerifyImageBytes(new Uint8Array(await f.arrayBuffer()));
                  }}
                />
              </label>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Optional #proof= URL or Base64url Token
                </label>
                <textarea
                  rows={3}
                  value={verifyProofText}
                  onChange={(e) => setVerifyProofText(e.target.value)}
                  placeholder="https://certified-handmade.com/verify#proof=..."
                  className="w-full px-3 py-2 rounded-lg bg-[#08101c] border border-slate-700 text-xs font-mono text-slate-200"
                />
              </div>

              <button
                type="button"
                onClick={() => void handleRunVerify()}
                disabled={verifying}
                className="w-full py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                {verifying ? 'Verifying...' : t.studio.verifyRunBtn}
              </button>
            </div>

            <div className="rounded-xl bg-[#0e192a] border border-slate-800 p-5 space-y-4">
              <h2 className="text-sm font-bold text-slate-100">4-Dimension Verification Output</h2>
              {!verifySummary ? (
                <div className="text-xs text-slate-500 py-10 text-center">
                  Load an image or proof token and click Verify.
                </div>
              ) : (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="p-3 rounded-lg bg-[#08101c] border border-slate-800">
                      <div className="text-slate-400 text-[10px]">{t.detail.dimSig}</div>
                      <div className="font-bold text-slate-100 mt-1">{verifySummary.signatureStatus}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-[#08101c] border border-slate-800">
                      <div className="text-slate-400 text-[10px]">{t.detail.dimInt}</div>
                      <div className="font-bold text-slate-100 mt-1">{verifySummary.integrityStatus}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-[#08101c] border border-slate-800">
                      <div className="text-slate-400 text-[10px]">{t.detail.dimTrust}</div>
                      <div className="font-bold text-slate-100 mt-1">
                        {verifySummary.identityStatus}{' '}
                        {verifySummary.matchedTrustedLabel ? `(${verifySummary.matchedTrustedLabel})` : ''}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-[#08101c] border border-slate-800">
                      <div className="text-slate-400 text-[10px]">{t.detail.dimPolicy}</div>
                      <div className="font-bold text-slate-100 mt-1">
                        {verifySummary.license
                          ? `${verifySummary.license.licenseId} / AI: ${verifySummary.license.aiTraining}`
                          : '-'}
                      </div>
                    </div>
                  </div>

                  {verifySummary.publicKeyBase64Url && verifySummary.identityStatus === 'unknown' && (
                    <button
                      type="button"
                      onClick={() =>
                        void onTrustPublicKey(
                          verifySummary.publicKeyBase64Url!,
                          verifySummary.authorName || 'Verified Artist',
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs font-semibold cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      {t.detail.trustKeyBtn}
                    </button>
                  )}

                  <div className="rounded-lg bg-[#08101c] border border-slate-800 p-3 font-mono text-[11px] space-y-1">
                    {verifySummary.artworkTitle && <div>Title: {verifySummary.artworkTitle}</div>}
                    {verifySummary.authorName && <div>Author: {verifySummary.authorName}</div>}
                    {verifySummary.fingerprintShort && <div>Key: {verifySummary.fingerprintShort}</div>}
                    {verifySummary.issuedAt !== undefined && (
                      <div>Issued: {formatUnixDate(verifySummary.issuedAt, locale)}</div>
                    )}
                    {verifySummary.error && <div className="text-rose-400">Error: {verifySummary.error}</div>}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
