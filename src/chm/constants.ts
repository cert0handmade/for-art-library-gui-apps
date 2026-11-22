import type { LicenseId, PolicySignal } from '../types/art';

export const CHM_SIGNATURE_PREFIX = new Uint8Array([67, 72, 77, 49, 0]); // "CHM1\0"
export const CHM_VERIFY_BASE_URL = 'https://certified-handmade.com/verify';
export const CHM_MAX_PROOF_BYTES = 2048;
export const CHM_MAX_ARTWORK_DIM = 8192;
export const CHM_MAX_SIGNED_DIM = 10240;
export const CHM_MAX_FILE_BYTES = 52_428_800; // 50 MB
export const CHM_MAX_PIXELS = 33_554_432; // 32 MP

export const CHM_KEY_BACKUP_FORMAT = 'certified-handmade-key-backup' as const;
export const CHM_KEY_BACKUP_MAGIC = new Uint8Array([67, 72, 83, 75]); // "CHSK"
export const CHM_PUBLIC_KEY_FORMAT = 'certified-handmade-public-key' as const;
export const CHM_DEFAULT_PBKDF2_ITERATIONS = 600_000;
export const CHM_MIN_PBKDF2_ITERATIONS = 100_000;
export const CHM_MAX_PBKDF2_ITERATIONS = 5_000_000;

export interface LicenseSpec {
  code: number;
  id: LicenseId;
  shortLabel: string;
  isCreativeCommons: boolean;
  allowsCommercialDefault: PolicySignal;
  allowsRedistributionDefault: PolicySignal;
}

export const CHM_LICENSES: LicenseSpec[] = [
  {
    code: 0,
    id: 'ARR',
    shortLabel: 'All Rights Reserved',
    isCreativeCommons: false,
    allowsCommercialDefault: 'disallow',
    allowsRedistributionDefault: 'disallow',
  },
  {
    code: 1,
    id: 'CC0-1.0',
    shortLabel: 'CC0 1.0 Universal (Public Domain Dedication)',
    isCreativeCommons: true,
    allowsCommercialDefault: 'allow',
    allowsRedistributionDefault: 'allow',
  },
  {
    code: 2,
    id: 'CC-BY-4.0',
    shortLabel: 'CC BY 4.0 (Attribution)',
    isCreativeCommons: true,
    allowsCommercialDefault: 'allow',
    allowsRedistributionDefault: 'allow',
  },
  {
    code: 3,
    id: 'CC-BY-SA-4.0',
    shortLabel: 'CC BY-SA 4.0 (Attribution-ShareAlike)',
    isCreativeCommons: true,
    allowsCommercialDefault: 'allow',
    allowsRedistributionDefault: 'allow',
  },
  {
    code: 4,
    id: 'CC-BY-NC-4.0',
    shortLabel: 'CC BY-NC 4.0 (Attribution-NonCommercial)',
    isCreativeCommons: true,
    allowsCommercialDefault: 'disallow',
    allowsRedistributionDefault: 'allow',
  },
  {
    code: 5,
    id: 'CC-BY-NC-SA-4.0',
    shortLabel: 'CC BY-NC-SA 4.0 (Attribution-NonCommercial-ShareAlike)',
    isCreativeCommons: true,
    allowsCommercialDefault: 'disallow',
    allowsRedistributionDefault: 'allow',
  },
  {
    code: 6,
    id: 'CC-BY-ND-4.0',
    shortLabel: 'CC BY-ND 4.0 (Attribution-NoDerivatives)',
    isCreativeCommons: true,
    allowsCommercialDefault: 'allow',
    allowsRedistributionDefault: 'allow',
  },
  {
    code: 7,
    id: 'CC-BY-NC-ND-4.0',
    shortLabel: 'CC BY-NC-ND 4.0 (Attribution-NonCommercial-NoDerivatives)',
    isCreativeCommons: true,
    allowsCommercialDefault: 'disallow',
    allowsRedistributionDefault: 'allow',
  },
];

export const POLICY_TO_CODE: Record<PolicySignal, number> = {
  unspecified: 0,
  allow: 1,
  disallow: 2,
};

export const CODE_TO_POLICY: Record<number, PolicySignal> = {
  0: 'unspecified',
  1: 'allow',
  2: 'disallow',
};

export function licenseById(id: LicenseId): LicenseSpec {
  const found = CHM_LICENSES.find((l) => l.id === id);
  if (!found) throw new Error(`Unknown license id: ${id}`);
  return found;
}

export function licenseByCode(code: number): LicenseSpec | undefined {
  return CHM_LICENSES.find((l) => l.code === code);
}
