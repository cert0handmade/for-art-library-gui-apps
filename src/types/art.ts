export type LicenseId =
  | 'ARR'
  | 'CC0-1.0'
  | 'CC-BY-4.0'
  | 'CC-BY-SA-4.0'
  | 'CC-BY-NC-4.0'
  | 'CC-BY-NC-SA-4.0'
  | 'CC-BY-ND-4.0'
  | 'CC-BY-NC-ND-4.0';

export type PolicySignal = 'unspecified' | 'allow' | 'disallow';

export type QrPlacement = 'bottom-right' | 'bottom-left' | 'bottom-center' | 'top-right';
export type QrTheme = 'dark-slate' | 'pure-white' | 'transparent-margin';

export interface ChmLicenseDeclaration {
  licenseId: LicenseId;
  attributionName?: string;
  commercialUse: PolicySignal;
  redistribution: PolicySignal;
  aiTraining: PolicySignal;
}

export interface ChmManifest {
  version: 1;
  artworkId: Uint8Array;
  artworkIdHex: string;
  publicKey: Uint8Array;
  sha256: Uint8Array;
  region: [number, number, number, number];
  issuedAt: number;
  license: ChmLicenseDeclaration;
  authorName?: string;
  artworkTitle?: string;
  signature?: Uint8Array;
}

export interface ChmKeyBackupJson {
  format: 'certified-handmade-key-backup';
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  cipher: 'AES-256-GCM';
  salt: string;
  iv: string;
  publicKey: string;
  fingerprint: string;
  label: string;
  createdAt: string;
  ciphertext: string;
}

export interface ChmPublicKeyBundleJson {
  format: 'certified-handmade-public-key';
  version: 1;
  algorithm: 'Ed25519';
  publicKey: string;
  fingerprint: string;
  label: string;
  exportedAt: string;
}

export interface LocalSigningKey {
  id: string;
  label: string;
  publicKeyBase64Url: string;
  fingerprintHex: string;
  fingerprintShort: string;
  encryptedBackup: ChmKeyBackupJson;
  hasBackupDownloaded: boolean;
  createdAt: string;
}

export interface TrustedPublicKey {
  publicKeyBase64Url: string;
  fingerprintHex: string;
  fingerprintShort: string;
  label: string;
  note?: string;
  addedAt: string;
}

export type SignatureStatus = 'valid' | 'invalid' | 'missing' | 'unsupported';
export type IntegrityStatus = 'matched' | 'mismatched' | 'not-checked';
export type IdentityStatus = 'trusted' | 'self-key' | 'unknown';

export interface VerificationSummary {
  signatureStatus: SignatureStatus;
  integrityStatus: IntegrityStatus;
  identityStatus: IdentityStatus;
  qrFound: boolean;
  proofUrl?: string;
  proofBase64Url?: string;
  artworkIdHex?: string;
  publicKeyBase64Url?: string;
  fingerprintHex?: string;
  fingerprintShort?: string;
  issuedAt?: number;
  authorName?: string;
  artworkTitle?: string;
  region?: [number, number, number, number];
  signedSha256Hex?: string;
  computedSha256Hex?: string;
  license?: ChmLicenseDeclaration;
  matchedTrustedLabel?: string;
  matchedLocalKeyLabel?: string;
  pngSoftware?: string;
  pngChmProtocol?: string;
  pngArtworkId?: string;
  verifiedAt: string;
  error?: string;
}

export interface ArtworkItem {
  id: string;
  filePath: string;
  fileName: string;
  folderPath: string;
  extension: string;
  fileSizeBytes: number;
  mtimeMs: number;
  width?: number;
  height?: number;
  title: string;
  artist: string;
  favorite: boolean;
  rating: number;
  tags: string[];
  collectionIds: string[];
  notes: string;
  chmSummary?: VerificationSummary;
  thumbnailDataUrl?: string;
  addedAt: string;
  lastViewedAt?: string;
}

export interface ArtCollection {
  id: string;
  name: string;
  description: string;
  accentColor: string;
  createdAt: string;
}

export interface WatchedFolder {
  path: string;
  label: string;
  addedAt: string;
  lastScannedAt?: string;
}

export interface LibraryDatabase {
  version: 1;
  watchedFolders: WatchedFolder[];
  collections: ArtCollection[];
  artworks: Record<string, ArtworkItem>;
  signingKeys: LocalSigningKey[];
  trustedKeys: TrustedPublicKey[];
  settings: {
    locale: 'ja' | 'en';
    verifyBaseUrl: string;
    cardAspect: 'portrait' | 'square' | 'contain';
    gridDensity: 'compact' | 'comfortable' | 'showcase';
  };
}
