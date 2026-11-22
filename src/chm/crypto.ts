import * as ed25519 from '@noble/ed25519';
import { sha256 as nobleSha256 } from '@noble/hashes/sha256';
import { sha512 as nobleSha512 } from '@noble/hashes/sha512';
import type { ChmKeyBackupJson, ChmPublicKeyBundleJson } from '../types/art';
import {
  CHM_DEFAULT_PBKDF2_ITERATIONS,
  CHM_KEY_BACKUP_FORMAT,
  CHM_KEY_BACKUP_MAGIC,
  CHM_MAX_PBKDF2_ITERATIONS,
  CHM_MIN_PBKDF2_ITERATIONS,
  CHM_PUBLIC_KEY_FORMAT,
} from './constants';
import { base64UrlToBytes, bytesToBase64Url, bytesToHex, constantTimeEqual } from './encoding';

ed25519.etc.sha512Sync = (...messages: Uint8Array[]) => {
  return nobleSha512(ed25519.etc.concatBytes(...messages));
};

export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  if (globalThis.crypto?.subtle) {
    try {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
      return new Uint8Array(digest);
    } catch {
      // fallback below
    }
  }
  return nobleSha256(bytes);
}

export async function computeKeyFingerprint(publicKey32: Uint8Array): Promise<{
  fullHex: string;
  shortDisplay: string;
}> {
  if (publicKey32.length !== 32) {
    throw new Error('Ed25519 public key must be 32 bytes');
  }
  const fullHex = bytesToHex(await sha256(publicKey32));
  const groups = fullHex.slice(0, 32).toUpperCase().match(/.{1,4}/g) ?? [];
  return {
    fullHex,
    shortDisplay: `CHM-${groups.slice(0, 4).join('-')}`,
  };
}

export function deriveEd25519PublicKey(seed32: Uint8Array): Uint8Array {
  if (seed32.length !== 32) {
    throw new Error('Ed25519 seed must be 32 bytes');
  }
  return ed25519.getPublicKey(seed32);
}

export function generateEd25519KeyPair(): { seed32: Uint8Array; publicKey32: Uint8Array } {
  const seed32 = new Uint8Array(32);
  globalThis.crypto.getRandomValues(seed32);
  const publicKey32 = deriveEd25519PublicKey(seed32);
  return { seed32, publicKey32 };
}

export function signEd25519(seed32: Uint8Array, message: Uint8Array): Uint8Array {
  if (seed32.length !== 32) {
    throw new Error('Ed25519 seed must be 32 bytes');
  }
  return ed25519.sign(message, seed32);
}

export async function verifyEd25519(
  publicKey32: Uint8Array,
  message: Uint8Array,
  signature64: Uint8Array,
): Promise<boolean> {
  if (publicKey32.length !== 32 || signature64.length !== 64) {
    return false;
  }
  try {
    return ed25519.verify(signature64, message, publicKey32);
  } catch {
    return false;
  }
}

function keyBackupAad(publicKeyBase64Url: string): Uint8Array {
  return new TextEncoder().encode(`CHM-KEY-BACKUP-v1:${publicKeyBase64Url}`);
}

async function deriveBackupAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  const rawPassphrase = new TextEncoder().encode(passphrase);
  const baseKey = await globalThis.crypto.subtle.importKey('raw', rawPassphrase, { name: 'PBKDF2' }, false, [
    'deriveKey',
  ]);
  const saltCopy = new Uint8Array(salt.byteLength);
  saltCopy.set(salt);
  return globalThis.crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltCopy.buffer, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

export async function encryptKeyBackup(params: {
  seed32: Uint8Array;
  publicKey32: Uint8Array;
  passphrase: string;
  label: string;
  createdAt?: string;
  iterations?: number;
}): Promise<ChmKeyBackupJson> {
  const {
    seed32,
    publicKey32,
    passphrase,
    label,
    createdAt = new Date().toISOString(),
    iterations = CHM_DEFAULT_PBKDF2_ITERATIONS,
  } = params;

  if (seed32.length !== 32) throw new Error('Ed25519 seed must be 32 bytes');
  if (publicKey32.length !== 32) throw new Error('Ed25519 public key must be 32 bytes');
  if (passphrase.length < 8) throw new Error('Backup passphrase must be at least 8 characters');
  if (iterations < CHM_MIN_PBKDF2_ITERATIONS || iterations > CHM_MAX_PBKDF2_ITERATIONS) {
    throw new Error('Invalid PBKDF2 iteration count');
  }
  if (!constantTimeEqual(deriveEd25519PublicKey(seed32), publicKey32)) {
    throw new Error('Private seed does not match public key');
  }

  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const pubB64 = bytesToBase64Url(publicKey32);
  const aad = keyBackupAad(pubB64);
  const aesKey = await deriveBackupAesKey(passphrase, salt, iterations, ['encrypt']);

  const plaintext = new Uint8Array(CHM_KEY_BACKUP_MAGIC.length + 32);
  plaintext.set(CHM_KEY_BACKUP_MAGIC, 0);
  plaintext.set(seed32, CHM_KEY_BACKUP_MAGIC.length);

  try {
    const aadBuf = new Uint8Array(aad.byteLength);
    aadBuf.set(aad);
    const ivBuf = new Uint8Array(iv.byteLength);
    ivBuf.set(iv);
    const ptBuf = new Uint8Array(plaintext.byteLength);
    ptBuf.set(plaintext);

    const encrypted = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: ivBuf.buffer, additionalData: aadBuf.buffer, tagLength: 128 },
      aesKey,
      ptBuf.buffer,
    );
    const fp = await computeKeyFingerprint(publicKey32);
    return {
      format: CHM_KEY_BACKUP_FORMAT,
      version: 1,
      kdf: 'PBKDF2-SHA256',
      iterations,
      cipher: 'AES-256-GCM',
      salt: bytesToBase64Url(salt),
      iv: bytesToBase64Url(iv),
      publicKey: pubB64,
      fingerprint: fp.fullHex,
      label: label.trim().slice(0, 64) || 'Artist Key',
      createdAt,
      ciphertext: bytesToBase64Url(new Uint8Array(encrypted)),
    };
  } finally {
    plaintext.fill(0);
  }
}

export async function decryptKeyBackup(
  backup: ChmKeyBackupJson,
  passphrase: string,
): Promise<{
  seed32: Uint8Array;
  publicKey32: Uint8Array;
  label: string;
  createdAt: string;
}> {
  if (!backup || typeof backup !== 'object') {
    throw new Error('Invalid key backup JSON');
  }
  if (backup.format !== CHM_KEY_BACKUP_FORMAT || backup.version !== 1) {
    throw new Error('Unsupported key backup format or version');
  }
  if (backup.kdf !== 'PBKDF2-SHA256' || backup.cipher !== 'AES-256-GCM') {
    throw new Error('Unsupported backup KDF or cipher');
  }
  if (
    typeof backup.iterations !== 'number' ||
    !Number.isInteger(backup.iterations) ||
    backup.iterations < CHM_MIN_PBKDF2_ITERATIONS ||
    backup.iterations > CHM_MAX_PBKDF2_ITERATIONS
  ) {
    throw new Error('Invalid backup PBKDF2 iterations');
  }

  const salt = base64UrlToBytes(backup.salt);
  const iv = base64UrlToBytes(backup.iv);
  const publicKey32 = base64UrlToBytes(backup.publicKey);
  const ciphertext = base64UrlToBytes(backup.ciphertext);

  if (salt.length !== 16) throw new Error('Invalid backup salt length');
  if (iv.length !== 12) throw new Error('Invalid backup IV length');
  if (publicKey32.length !== 32) throw new Error('Invalid backup public key length');

  const aesKey = await deriveBackupAesKey(passphrase, salt, backup.iterations, ['decrypt']);
  const aad = keyBackupAad(backup.publicKey);

  const aadBuf = new Uint8Array(aad.byteLength);
  aadBuf.set(aad);
  const ivBuf = new Uint8Array(iv.byteLength);
  ivBuf.set(iv);
  const ctBuf = new Uint8Array(ciphertext.byteLength);
  ctBuf.set(ciphertext);

  let decrypted: ArrayBuffer;
  try {
    decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivBuf.buffer, additionalData: aadBuf.buffer, tagLength: 128 },
      aesKey,
      ctBuf.buffer,
    );
  } catch {
    throw new Error('Incorrect passphrase or corrupted key backup');
  }

  const plain = new Uint8Array(decrypted);
  try {
    if (plain.length !== CHM_KEY_BACKUP_MAGIC.length + 32) {
      throw new Error('Corrupted key backup plaintext length');
    }
    if (!constantTimeEqual(plain.subarray(0, CHM_KEY_BACKUP_MAGIC.length), CHM_KEY_BACKUP_MAGIC)) {
      throw new Error('Invalid key backup magic header');
    }
    const seed32 = new Uint8Array(plain.subarray(CHM_KEY_BACKUP_MAGIC.length));
    if (!constantTimeEqual(deriveEd25519PublicKey(seed32), publicKey32)) {
      throw new Error('Decrypted key does not match backup public key');
    }
    return {
      seed32,
      publicKey32,
      label: typeof backup.label === 'string' && backup.label.trim() ? backup.label.trim().slice(0, 64) : 'Restored Key',
      createdAt: typeof backup.createdAt === 'string' ? backup.createdAt : new Date().toISOString(),
    };
  } finally {
    plain.fill(0);
  }
}

export function exportPublicKeyBundle(params: {
  publicKeyBase64Url: string;
  fingerprintHex: string;
  label: string;
}): ChmPublicKeyBundleJson {
  return {
    format: CHM_PUBLIC_KEY_FORMAT,
    version: 1,
    algorithm: 'Ed25519',
    publicKey: params.publicKeyBase64Url,
    fingerprint: params.fingerprintHex,
    label: params.label,
    exportedAt: new Date().toISOString(),
  };
}

export function parsePublicKeyInput(input: string): { publicKey32: Uint8Array; label?: string } {
  const trimmed = input.trim();
  if (!trimmed) throw new Error('Public key input is empty');
  let publicKey32: Uint8Array;
  let label: string | undefined;

  if (trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as Partial<ChmPublicKeyBundleJson>;
    if (parsed.format !== CHM_PUBLIC_KEY_FORMAT || typeof parsed.publicKey !== 'string') {
      throw new Error('Invalid Certified Handmade public key bundle JSON');
    }
    publicKey32 = base64UrlToBytes(parsed.publicKey);
    if (typeof parsed.label === 'string' && parsed.label.trim()) {
      label = parsed.label.trim();
    }
  } else {
    publicKey32 = base64UrlToBytes(trimmed);
  }

  if (publicKey32.length !== 32) {
    throw new Error('Ed25519 public key must decode to exactly 32 bytes');
  }
  return { publicKey32, label };
}
