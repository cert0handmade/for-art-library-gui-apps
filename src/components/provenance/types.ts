import type { Locale, TranslationDict } from '../../i18n/translations';
import type {
  ArtworkItem,
  LocalSigningKey,
  TrustedPublicKey,
  VerificationSummary,
} from '../../types/art';

export type ProvenanceSubTab = 'certify' | 'verify';

export interface ProvenanceStudioProps {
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
