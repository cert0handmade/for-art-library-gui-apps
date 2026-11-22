import { useState } from 'react';
import { Copy, Download, KeyRound, Plus, Shield, Trash2, Upload } from 'lucide-react';
import {
  computeKeyFingerprint,
  decryptKeyBackup,
  encryptKeyBackup,
  exportPublicKeyBundle,
  generateEd25519KeyPair,
  parsePublicKeyInput,
} from '../chm/crypto';
import { bytesToBase64Url } from '../chm/encoding';
import type { TranslationDict } from '../i18n/translations';
import type { ChmKeyBackupJson, LocalSigningKey, TrustedPublicKey } from '../types/art';

interface KeyVaultProps {
  t: TranslationDict;
  signingKeys: LocalSigningKey[];
  trustedKeys: TrustedPublicKey[];
  onSaveSigningKey: (key: LocalSigningKey) => Promise<void>;
  onMarkBackupDownloaded: (id: string) => Promise<void>;
  onDeleteSigningKey: (id: string) => Promise<void>;
  onSaveTrustedKey: (key: TrustedPublicKey) => Promise<void>;
  onDeleteTrustedKey: (pubB64: string) => Promise<void>;
  onCopyText: (text: string) => void;
  onToast: (tone: 'success' | 'error' | 'info', message: string) => void;
}

export function KeyVault({
  t,
  signingKeys,
  trustedKeys,
  onSaveSigningKey,
  onMarkBackupDownloaded,
  onDeleteSigningKey,
  onSaveTrustedKey,
  onDeleteTrustedKey,
  onCopyText,
  onToast,
}: KeyVaultProps) {
  const [label, setLabel] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [generating, setGenerating] = useState(false);

  const [importPassphrase, setImportPassphrase] = useState('');

  const [trustedInput, setTrustedInput] = useState('');
  const [trustedLabel, setTrustedLabel] = useState('');
  const [trustedNote, setTrustedNote] = useState('');

  async function handleGenerateKey(e: React.FormEvent) {
    e.preventDefault();
    if (passphrase.length < 8) {
      onToast('error', 'Passphrase must be at least 8 characters');
      return;
    }
    setGenerating(true);
    const { seed32, publicKey32 } = generateEd25519KeyPair();
    try {
      const fp = await computeKeyFingerprint(publicKey32);
      const cleanLabel = label.trim().slice(0, 64) || 'Atelier Key';
      const encryptedBackup = await encryptKeyBackup({
        seed32,
        publicKey32,
        passphrase,
        label: cleanLabel,
      });

      const idBytes = new Uint8Array(16);
      globalThis.crypto.getRandomValues(idBytes);

      const record: LocalSigningKey = {
        id: bytesToBase64Url(idBytes),
        label: cleanLabel,
        publicKeyBase64Url: bytesToBase64Url(publicKey32),
        fingerprintHex: fp.fullHex,
        fingerprintShort: fp.shortDisplay,
        encryptedBackup,
        hasBackupDownloaded: false,
        createdAt: encryptedBackup.createdAt,
      };
      await onSaveSigningKey(record);
      setLabel('');
      setPassphrase('');
      onToast('success', `Generated Ed25519 key: ${fp.shortDisplay}`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Key generation failed');
    } finally {
      seed32.fill(0);
      setGenerating(false);
    }
  }

  async function handleImportChkey() {
    if (!importPassphrase) {
      onToast('info', 'Enter the backup passphrase before selecting .chkey.json');
      return;
    }
    try {
      const file = await window.atelier.importJsonFile();
      if (!file) return;
      const parsed = JSON.parse(file.content) as ChmKeyBackupJson;
      const restored = await decryptKeyBackup(parsed, importPassphrase);
      try {
        const fp = await computeKeyFingerprint(restored.publicKey32);
        const reBackup = await encryptKeyBackup({
          seed32: restored.seed32,
          publicKey32: restored.publicKey32,
          passphrase: importPassphrase,
          label: restored.label,
          createdAt: restored.createdAt,
          iterations: parsed.iterations,
        });
        const idBytes = new Uint8Array(16);
        globalThis.crypto.getRandomValues(idBytes);
        await onSaveSigningKey({
          id: bytesToBase64Url(idBytes),
          label: restored.label,
          publicKeyBase64Url: bytesToBase64Url(restored.publicKey32),
          fingerprintHex: fp.fullHex,
          fingerprintShort: fp.shortDisplay,
          encryptedBackup: reBackup,
          hasBackupDownloaded: true,
          createdAt: restored.createdAt,
        });
        setImportPassphrase('');
        onToast('success', `Imported .chkey.json key (${fp.shortDisplay})`);
      } finally {
        restored.seed32.fill(0);
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to import .chkey.json');
    }
  }

  async function handleExportBackup(key: LocalSigningKey) {
    const out = await window.atelier.exportJsonFile({
      defaultName: `${key.label.replace(/[^a-zA-Z0-9_-]+/g, '_')}.chkey.json`,
      data: key.encryptedBackup,
    });
    if (out) {
      await onMarkBackupDownloaded(key.id);
      onToast('success', `Saved encrypted backup: ${out}`);
    }
  }

  async function handleExportPublic(key: LocalSigningKey) {
    const bundle = exportPublicKeyBundle({
      publicKeyBase64Url: key.publicKeyBase64Url,
      fingerprintHex: key.fingerprintHex,
      label: key.label,
    });
    const out = await window.atelier.exportJsonFile({
      defaultName: `${key.label.replace(/[^a-zA-Z0-9_-]+/g, '_')}.public-key.json`,
      data: bundle,
    });
    if (out) onToast('success', `Exported public key JSON: ${out}`);
  }

  async function handleAddTrusted(e: React.FormEvent) {
    e.preventDefault();
    try {
      const parsed = parsePublicKeyInput(trustedInput);
      const fp = await computeKeyFingerprint(parsed.publicKey32);
      const pubB64 = bytesToBase64Url(parsed.publicKey32);
      await onSaveTrustedKey({
        publicKeyBase64Url: pubB64,
        fingerprintHex: fp.fullHex,
        fingerprintShort: fp.shortDisplay,
        label: trustedLabel.trim().slice(0, 64) || parsed.label || 'Trusted Artist',
        note: trustedNote.trim().slice(0, 200) || undefined,
        addedAt: new Date().toISOString(),
      });
      setTrustedInput('');
      setTrustedLabel('');
      setTrustedNote('');
      onToast('success', `Trusted key added (${fp.shortDisplay})`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Invalid public key');
    }
  }

  return (
    <div className="flex-1 overflow-y-auto px-6 py-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="pb-4 border-b border-slate-800">
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-cyan-400" />
            {t.vault.title}
          </h1>
          <p className="text-xs text-slate-400 mt-1">{t.vault.subtitle}</p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Local Ed25519 Signing Keys */}
          <div className="space-y-4">
            <div className="rounded-xl bg-[#0e192a] border border-slate-800 p-5 space-y-4">
              <h2 className="text-sm font-bold text-slate-100">{t.vault.genKeyTitle}</h2>
              <form onSubmit={(e) => void handleGenerateKey(e)} className="space-y-3">
                <input
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={t.vault.keyLabelPlaceholder}
                  className="w-full px-3 py-2 rounded-lg bg-[#08101c] border border-slate-700 text-xs text-slate-100"
                />
                <input
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder={t.vault.passphrasePlaceholder}
                  className="w-full px-3 py-2 rounded-lg bg-[#08101c] border border-slate-700 text-xs text-slate-100"
                />
                <button
                  type="submit"
                  disabled={generating}
                  className="w-full py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  {t.vault.genKeyBtn}
                </button>
              </form>

              <div className="pt-3 border-t border-slate-800 space-y-2">
                <div className="text-[11px] font-semibold text-slate-400">
                  Import existing .chkey.json from certified-handmade.com
                </div>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={importPassphrase}
                    onChange={(e) => setImportPassphrase(e.target.value)}
                    placeholder="Backup passphrase"
                    className="flex-1 px-3 py-1.5 rounded-lg bg-[#08101c] border border-slate-700 text-xs text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => void handleImportChkey()}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-cyan-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {t.vault.importChkeyBtn}
                  </button>
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-[#0e192a] border border-slate-800 p-5 space-y-3">
              <h2 className="text-sm font-bold text-slate-100">
                {t.vault.myKeysTitle} ({signingKeys.length})
              </h2>
              {signingKeys.length === 0 ? (
                <div className="text-xs text-slate-500">No signing keys yet.</div>
              ) : (
                <div className="space-y-2.5">
                  {signingKeys.map((k) => (
                    <div key={k.id} className="rounded-lg bg-[#08101c] border border-slate-800 p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-xs font-bold text-white">{k.label}</div>
                          <div className="text-[11px] font-mono text-cyan-300">{k.fingerprintShort}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void onDeleteSigningKey(k.id)}
                          className="p-1.5 rounded text-slate-500 hover:text-rose-400 cursor-pointer"
                          title={t.common.delete}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleExportBackup(k)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-pointer"
                        >
                          <Download className="w-3 h-3 text-emerald-400" />
                          {t.vault.exportChkeyBtn}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleExportPublic(k)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-pointer"
                        >
                          <Download className="w-3 h-3 text-cyan-400" />
                          {t.vault.exportPubBtn}
                        </button>
                        <button
                          type="button"
                          onClick={() => onCopyText(k.publicKeyBase64Url)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          {t.vault.copyPubBtn}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Trusted Public Keys */}
          <div className="space-y-4">
            <div className="rounded-xl bg-[#0e192a] border border-slate-800 p-5 space-y-4">
              <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <Shield className="w-4 h-4 text-emerald-400" />
                {t.vault.trustedTitle}
              </h2>
              <form onSubmit={(e) => void handleAddTrusted(e)} className="space-y-3">
                <textarea
                  rows={3}
                  value={trustedInput}
                  onChange={(e) => setTrustedInput(e.target.value)}
                  placeholder={t.vault.trustedInputPlaceholder}
                  className="w-full px-3 py-2 rounded-lg bg-[#08101c] border border-slate-700 text-xs font-mono text-slate-100"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={trustedLabel}
                    onChange={(e) => setTrustedLabel(e.target.value)}
                    placeholder={t.vault.trustedLabelPlaceholder}
                    className="px-3 py-2 rounded-lg bg-[#08101c] border border-slate-700 text-xs text-slate-100"
                  />
                  <input
                    type="text"
                    value={trustedNote}
                    onChange={(e) => setTrustedNote(e.target.value)}
                    placeholder={t.vault.trustedNotePlaceholder}
                    className="px-3 py-2 rounded-lg bg-[#08101c] border border-slate-700 text-xs text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  {t.vault.addTrustedBtn}
                </button>
              </form>
            </div>

            <div className="rounded-xl bg-[#0e192a] border border-slate-800 p-5 space-y-2.5">
              {trustedKeys.length === 0 ? (
                <div className="text-xs text-slate-500">No trusted artist public keys registered yet.</div>
              ) : (
                trustedKeys.map((tk) => (
                  <div
                    key={tk.publicKeyBase64Url}
                    className="rounded-lg bg-[#08101c] border border-slate-800 p-3 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white">{tk.label}</div>
                      <div className="text-[11px] font-mono text-emerald-400">{tk.fingerprintShort}</div>
                      {tk.note && <div className="text-[11px] text-slate-400 mt-1">{tk.note}</div>}
                    </div>
                    <button
                      type="button"
                      onClick={() => void onDeleteTrustedKey(tk.publicKeyBase64Url)}
                      className="p-1.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
