import { describe, expect, it } from 'vitest';
import {
  computeKeyFingerprint,
  decryptKeyBackup,
  encryptKeyBackup,
  exportPublicKeyBundle,
  generateEd25519KeyPair,
  parsePublicKeyInput,
} from '../chm/crypto';
import { bytesToBase64Url } from '../chm/encoding';
import { decodePngToRgba8, type Rgba8Raster } from '../chm/png';
import { certifyArtwork, verifyArtworkImageBytes, verifyProofAndOptionalRaster } from '../chm/protocol';
import type { LocalSigningKey, TrustedPublicKey } from '../types/art';

function makeSyntheticArtwork(width: number, height: number): Rgba8Raster {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      data[i] = (x * 3 + y) & 0xff;
      data[i + 1] = (y * 5 + 40) & 0xff;
      data[i + 2] = ((x ^ y) * 2 + 120) & 0xff;
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
}

describe('Certified Handmade CHM-Protocol v1 Compatibility', () => {
  it('encrypts and decrypts .chkey.json backup and exports public key bundle', async () => {
    const { seed32, publicKey32 } = generateEd25519KeyPair();
    const backup = await encryptKeyBackup({
      seed32,
      publicKey32,
      passphrase: 'super-secret-passphrase',
      label: 'YomiPlush Main Key',
      iterations: 100_000,
    });

    expect(backup.format).toBe('certified-handmade-key-backup');
    expect(backup.version).toBe(1);
    expect(backup.kdf).toBe('PBKDF2-SHA256');
    expect(backup.cipher).toBe('AES-256-GCM');

    const restored = await decryptKeyBackup(backup, 'super-secret-passphrase');
    expect(restored.label).toBe('YomiPlush Main Key');
    expect(Buffer.from(restored.seed32)).toEqual(Buffer.from(seed32));
    expect(Buffer.from(restored.publicKey32)).toEqual(Buffer.from(publicKey32));

    await expect(decryptKeyBackup(backup, 'wrong-passphrase')).rejects.toThrow();

    const fp = await computeKeyFingerprint(publicKey32);
    const pubBundle = exportPublicKeyBundle({
      publicKeyBase64Url: bytesToBase64Url(publicKey32),
      fingerprintHex: fp.fullHex,
      label: 'YomiPlush Main Key',
    });
    const parsed = parsePublicKeyInput(JSON.stringify(pubBundle));
    expect(Buffer.from(parsed.publicKey32)).toEqual(Buffer.from(publicKey32));
    expect(parsed.label).toBe('YomiPlush Main Key');
  });

  it('certifies an artwork, burns QR into PNG with CHM tEXt metadata, and verifies 4 dimensions', async () => {
    const { seed32, publicKey32 } = generateEd25519KeyPair();
    const fp = await computeKeyFingerprint(publicKey32);
    const backup = await encryptKeyBackup({
      seed32,
      publicKey32,
      passphrase: 'studio-signing-passphrase',
      label: 'Atelier Studio Key',
      iterations: 100_000,
    });

    const localKey: LocalSigningKey = {
      id: 'test-key-1',
      label: 'Atelier Studio Key',
      publicKeyBase64Url: bytesToBase64Url(publicKey32),
      fingerprintHex: fp.fullHex,
      fingerprintShort: fp.shortDisplay,
      encryptedBackup: backup,
      hasBackupDownloaded: true,
      createdAt: backup.createdAt,
    };

    const art = makeSyntheticArtwork(320, 240);
    const result = await certifyArtwork({
      artworkRaster: art,
      signingKey: localKey,
      passphrase: 'studio-signing-passphrase',
      authorName: 'YomiPlush',
      artworkTitle: 'Moonlight Sketch #04',
      license: {
        licenseId: 'CC-BY-NC-4.0',
        attributionName: 'YomiPlush',
        commercialUse: 'disallow',
        redistribution: 'allow',
        aiTraining: 'disallow',
      },
      burnOptions: {
        placement: 'bottom-right',
        theme: 'dark-slate',
        marginPx: 24,
        showLabel: false,
      },
    });

    expect(result.proofUrl.startsWith('https://certified-handmade.com/verify#proof=')).toBe(true);

    const decodedPng = decodePngToRgba8(result.pngBytes);
    expect(decodedPng.text['CHM-Protocol']).toBe('1');
    expect(decodedPng.text['CHM-Artwork-ID']).toBe(result.artworkIdHex);

    const trustedKey: TrustedPublicKey = {
      publicKeyBase64Url: localKey.publicKeyBase64Url,
      fingerprintHex: fp.fullHex,
      fingerprintShort: fp.shortDisplay,
      label: 'Trusted YomiPlush',
      addedAt: new Date().toISOString(),
    };

    const { summary } = await verifyArtworkImageBytes({
      imageBytes: result.pngBytes,
      trustedKeys: [trustedKey],
      localKeys: [],
    });

    expect(summary.qrFound).toBe(true);
    expect(summary.signatureStatus).toBe('valid');
    expect(summary.integrityStatus).toBe('matched');
    expect(summary.identityStatus).toBe('trusted');
    expect(summary.matchedTrustedLabel).toBe('Trusted YomiPlush');
    expect(summary.authorName).toBe('YomiPlush');
    expect(summary.artworkTitle).toBe('Moonlight Sketch #04');
    expect(summary.license?.aiTraining).toBe('disallow');

    // Verify tamper detection: alter one pixel inside artRegion
    const tampered = decodePngToRgba8(result.pngBytes).raster;
    const [ax, ay] = result.layout.artRegion;
    const pixelIdx = (ay * tampered.width + ax) * 4;
    tampered.data[pixelIdx] ^= 0xff;

    const tamperedSummary = await verifyProofAndOptionalRaster({
      proofInput: result.proofUrl,
      raster: tampered,
      trustedKeys: [],
      localKeys: [localKey],
    });
    expect(tamperedSummary.signatureStatus).toBe('valid');
    expect(tamperedSummary.integrityStatus).toBe('mismatched');
    expect(tamperedSummary.identityStatus).toBe('self-key');
  });
});
