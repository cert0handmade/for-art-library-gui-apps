import { decode as cborDecode, encode as cborEncode } from 'cborg';
import type { ChmLicenseDeclaration, ChmManifest } from '../types/art';
import {
  CHM_LICENSES,
  CHM_MAX_PROOF_BYTES,
  CHM_MAX_SIGNED_DIM,
  CHM_SIGNATURE_PREFIX,
  CHM_VERIFY_BASE_URL,
  CODE_TO_POLICY,
  POLICY_TO_CODE,
  licenseByCode,
  licenseById,
} from './constants';
import { base64UrlToBytes, bytesToBase64Url, constantTimeEqual, formatUuid, sanitizeAndValidateUtf8 } from './encoding';

const CBOR_DECODE_OPTIONS = {
  allowIndefinite: false,
  allowUndefined: false,
  coerceUndefinedToNull: false,
  allowInfinity: false,
  allowNaN: false,
  allowBigInt: false,
  strict: true,
  useMaps: true,
  rejectDuplicateMapKeys: true,
  rejectInvalidUtf8: true,
} as const;

export function validateRegion(region: [number, number, number, number]): void {
  const [x, y, w, h] = region;
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || !Number.isSafeInteger(w) || !Number.isSafeInteger(h)) {
    throw new Error('Artwork region coordinates must be integers');
  }
  if (x < 0 || y < 0 || w < 1 || h < 1) {
    throw new Error('Artwork region coordinates must be non-negative with positive dimensions');
  }
  if (x + w > CHM_MAX_SIGNED_DIM || y + h > CHM_MAX_SIGNED_DIM) {
    throw new Error('Artwork region exceeds maximum allowed dimensions');
  }
}

function encodeLicenseTuple(license: ChmLicenseDeclaration): (number | string)[] {
  const spec = licenseById(license.licenseId);
  const attribution = sanitizeAndValidateUtf8(license.attributionName, 48, 'attributionName');
  const tuple: (number | string)[] = [
    spec.code,
    POLICY_TO_CODE[license.commercialUse],
    POLICY_TO_CODE[license.redistribution],
    POLICY_TO_CODE[license.aiTraining],
  ];
  if (attribution !== undefined) {
    tuple.push(attribution);
  }
  return tuple;
}

export function encodeManifest(manifest: Omit<ChmManifest, 'artworkIdHex' | 'signature'>): Uint8Array {
  if (manifest.version !== 1) throw new Error(`Unsupported protocol version: ${manifest.version}`);
  if (manifest.artworkId.length !== 16) throw new Error('artworkId must be 16 bytes');
  if (manifest.publicKey.length !== 32) throw new Error('publicKey must be 32 bytes');
  if (manifest.sha256.length !== 32) throw new Error('sha256 must be 32 bytes');
  validateRegion(manifest.region);
  if (!Number.isSafeInteger(manifest.issuedAt) || manifest.issuedAt < 0) {
    throw new Error('issuedAt must be a non-negative integer Unix timestamp');
  }

  const authorName = sanitizeAndValidateUtf8(manifest.authorName, 48, 'authorName');
  const artworkTitle = sanitizeAndValidateUtf8(manifest.artworkTitle, 64, 'artworkTitle');

  const map = new Map<number, unknown>();
  map.set(1, new Uint8Array(manifest.artworkId));
  map.set(2, new Uint8Array(manifest.publicKey));
  map.set(3, new Uint8Array(manifest.sha256));
  map.set(4, [manifest.region[0], manifest.region[1], manifest.region[2], manifest.region[3]]);
  map.set(5, manifest.issuedAt);
  map.set(6, encodeLicenseTuple(manifest.license));
  if (authorName !== undefined) map.set(7, authorName);
  if (artworkTitle !== undefined) map.set(8, artworkTitle);

  return cborEncode(map);
}

export function buildSigningMessage(payloadBytes: Uint8Array): Uint8Array {
  const msg = new Uint8Array(CHM_SIGNATURE_PREFIX.length + payloadBytes.length);
  msg.set(CHM_SIGNATURE_PREFIX, 0);
  msg.set(payloadBytes, CHM_SIGNATURE_PREFIX.length);
  return msg;
}

export function encodeProofEnvelope(payloadBytes: Uint8Array, signature64: Uint8Array): Uint8Array {
  if (signature64.length !== 64) {
    throw new Error('Ed25519 signature must be 64 bytes');
  }
  const encoded = cborEncode([1, payloadBytes, signature64]);
  if (encoded.length > CHM_MAX_PROOF_BYTES) {
    throw new Error(`Encoded proof (${encoded.length} bytes) exceeds maximum (${CHM_MAX_PROOF_BYTES} bytes)`);
  }
  return encoded;
}

export class UnsupportedProtocolVersionError extends Error {
  version: number;
  constructor(version: number) {
    super(`Unsupported protocol version: ${version}`);
    this.name = 'UnsupportedProtocolVersionError';
    this.version = version;
  }
}

function assertBytes(val: unknown, expectedLen: number, label: string): Uint8Array {
  if (!(val instanceof Uint8Array) || val.length !== expectedLen) {
    throw new Error(`${label} must be a ${expectedLen}-byte byte string`);
  }
  return val;
}

export function decodeProofEnvelope(proofBytes: Uint8Array): {
  version: 1;
  payloadBytes: Uint8Array;
  signature: Uint8Array;
  manifest: ChmManifest;
} {
  if (!(proofBytes instanceof Uint8Array) || proofBytes.length === 0) {
    throw new Error('Proof bytes must be non-empty');
  }
  if (proofBytes.length > CHM_MAX_PROOF_BYTES) {
    throw new Error(`Proof payload exceeds maximum size (${CHM_MAX_PROOF_BYTES} bytes)`);
  }

  const envelope = cborDecode(proofBytes, CBOR_DECODE_OPTIONS) as unknown;
  if (!Array.isArray(envelope) || envelope.length !== 3) {
    throw new Error('Proof envelope must be a 3-element CBOR array');
  }

  const [version, payloadBytes, signature] = envelope;
  if (typeof version !== 'number' || !Number.isSafeInteger(version)) {
    throw new Error('Proof version must be an integer');
  }
  if (version !== 1) {
    throw new UnsupportedProtocolVersionError(version);
  }
  if (!(payloadBytes instanceof Uint8Array) || payloadBytes.length === 0) {
    throw new Error('Proof payload must be a non-empty byte string');
  }
  if (!(signature instanceof Uint8Array) || signature.length !== 64) {
    throw new Error('Proof signature must be a 64-byte byte string');
  }
  if (!constantTimeEqual(cborEncode([version, payloadBytes, signature]), proofBytes)) {
    throw new Error('Proof envelope is not canonically CBOR-encoded');
  }

  const map = cborDecode(payloadBytes, CBOR_DECODE_OPTIONS) as unknown;
  if (!(map instanceof Map)) {
    throw new Error('Manifest payload must be a CBOR map');
  }
  const allowedKeys = new Set([1, 2, 3, 4, 5, 6, 7, 8]);
  for (const k of map.keys()) {
    if (typeof k !== 'number' || !allowedKeys.has(k)) {
      throw new Error(`Unknown or invalid manifest key: ${String(k)}`);
    }
  }

  const artworkId = assertBytes(map.get(1), 16, 'artworkId');
  const publicKey = assertBytes(map.get(2), 32, 'publicKey');
  const sha256 = assertBytes(map.get(3), 32, 'sha256');

  const rawRegion = map.get(4) as unknown;
  if (!Array.isArray(rawRegion) || rawRegion.length !== 4) {
    throw new Error('region must be a 4-element array');
  }
  const region: [number, number, number, number] = [rawRegion[0], rawRegion[1], rawRegion[2], rawRegion[3]];
  validateRegion(region);

  const issuedAt = map.get(5) as unknown;
  if (typeof issuedAt !== 'number' || !Number.isSafeInteger(issuedAt) || issuedAt < 0) {
    throw new Error('issuedAt must be a non-negative integer');
  }

  const rawLicense = map.get(6) as unknown;
  if (!Array.isArray(rawLicense) || (rawLicense.length !== 4 && rawLicense.length !== 5)) {
    throw new Error('license must be a 4 or 5-element array');
  }
  const [licCode, commCode, redistCode, aiCode, rawAttrib] = rawLicense;
  const spec = typeof licCode === 'number' ? licenseByCode(licCode) : undefined;
  if (!spec || !CHM_LICENSES.some((l) => l.code === licCode)) {
    throw new Error('Unknown license code');
  }
  const commercialUse = CODE_TO_POLICY[commCode as number];
  const redistribution = CODE_TO_POLICY[redistCode as number];
  const aiTraining = CODE_TO_POLICY[aiCode as number];
  if (!commercialUse || !redistribution || !aiTraining) {
    throw new Error('Invalid policy signal code');
  }

  let attributionName: string | undefined;
  if (rawLicense.length === 5) {
    if (typeof rawAttrib !== 'string') throw new Error('attributionName must be a string');
    attributionName = sanitizeAndValidateUtf8(rawAttrib, 48, 'attributionName');
    if (attributionName === undefined) throw new Error('attributionName cannot be empty when present');
  }

  let authorName: string | undefined;
  if (map.has(7)) {
    const rawAuthor = map.get(7);
    if (typeof rawAuthor !== 'string') throw new Error('authorName must be a string');
    authorName = sanitizeAndValidateUtf8(rawAuthor, 48, 'authorName');
    if (authorName === undefined) throw new Error('authorName cannot be empty when present');
  }

  let artworkTitle: string | undefined;
  if (map.has(8)) {
    const rawTitle = map.get(8);
    if (typeof rawTitle !== 'string') throw new Error('artworkTitle must be a string');
    artworkTitle = sanitizeAndValidateUtf8(rawTitle, 64, 'artworkTitle');
    if (artworkTitle === undefined) throw new Error('artworkTitle cannot be empty when present');
  }

  const manifest: ChmManifest = {
    version: 1,
    artworkId,
    artworkIdHex: formatUuid(artworkId),
    publicKey,
    sha256,
    region,
    issuedAt,
    license: {
      licenseId: spec.id,
      attributionName,
      commercialUse,
      redistribution,
      aiTraining,
    },
    authorName,
    artworkTitle,
    signature,
  };

  if (!constantTimeEqual(encodeManifest(manifest), payloadBytes)) {
    throw new Error('Manifest payload is not canonically CBOR-encoded');
  }

  return { version: 1, payloadBytes, signature, manifest };
}

export function normalizeVerifyBaseUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return CHM_VERIFY_BASE_URL;
  if (trimmed.startsWith('/')) {
    return trimmed.split('#')[0].split('?')[0];
  }
  const url = new URL(trimmed);
  const isLocalHttp = url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  if (url.protocol !== 'https:' && !isLocalHttp) {
    throw new Error('Verification base URL must use https:// (or localhost http://)');
  }
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

export function buildProofUrl(proofBytes: Uint8Array, baseUrl = CHM_VERIFY_BASE_URL): string {
  return `${normalizeVerifyBaseUrl(baseUrl)}#proof=${bytesToBase64Url(proofBytes)}`;
}

const MAX_PROOF_TOKEN_CHARS = Math.ceil((CHM_MAX_PROOF_BYTES * 4) / 3) + 16;

export function parseProofInput(input: string): { proofBytes: Uint8Array; proofBase64Url: string } {
  const trimmed = input.trim();
  if (!trimmed) throw new Error('Proof input is empty');
  let token: string | null = null;
  if (trimmed.includes('#')) {
    const fragment = trimmed.slice(trimmed.indexOf('#') + 1);
    token = new URLSearchParams(fragment).get('proof');
    if (!token) throw new Error('URL fragment does not contain a "proof" parameter');
  } else if (trimmed.startsWith('proof=')) {
    token = new URLSearchParams(trimmed).get('proof');
  } else if (/^[A-Za-z0-9_-]+$/.test(trimmed)) {
    token = trimmed;
  } else {
    throw new Error('Input is neither a Certified Handmade verification URL nor a proof token');
  }
  if (!token || token.length > MAX_PROOF_TOKEN_CHARS) {
    throw new Error('Proof token is empty or exceeds maximum length');
  }
  if (!/^[A-Za-z0-9_-]+$/.test(token)) {
    throw new Error('Proof token contains disallowed characters');
  }
  return { proofBytes: base64UrlToBytes(token), proofBase64Url: token };
}
