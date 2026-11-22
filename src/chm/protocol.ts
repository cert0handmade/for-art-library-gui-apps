import type {
  ChmLicenseDeclaration,
  ChmManifest,
  LocalSigningKey,
  TrustedPublicKey,
  VerificationSummary,
} from '../types/art';
import {
  buildProofUrl,
  buildSigningMessage,
  decodeProofEnvelope,
  encodeManifest,
  encodeProofEnvelope,
  parseProofInput,
  UnsupportedProtocolVersionError,
} from './cbor';
import { CHM_VERIFY_BASE_URL } from './constants';
import { computeKeyFingerprint, decryptKeyBackup, signEd25519, verifyEd25519 } from './crypto';
import { bytesToBase64Url, bytesToHex, formatUuid, generateUuidV4Bytes } from './encoding';
import {
  computeRasterSha256,
  computeRegionSha256Hex,
  decodeImageBytesToRgba8,
  encodeRgba8ToPng,
  validateArtworkRasterDimensions,
  type Rgba8Raster,
} from './png';
import { burnQrOntoRaster, generateQrMatrix, scanQrFromRgba, type QrBurnLayout, type QrBurnOptions } from './qr';

export interface CertifyArtworkResult {
  pngBytes: Uint8Array;
  raster: Rgba8Raster;
  layout: QrBurnLayout;
  manifest: ChmManifest;
  proofBytes: Uint8Array;
  proofUrl: string;
  qrVersion: number;
  qrModules: number;
  artworkIdHex: string;
}

export async function certifyArtwork(params: {
  artworkRaster: Rgba8Raster;
  signingKey: LocalSigningKey;
  passphrase: string;
  authorName?: string;
  artworkTitle?: string;
  license: ChmLicenseDeclaration;
  burnOptions: QrBurnOptions;
  verifyBaseUrl?: string;
  issuedAt?: number;
}): Promise<CertifyArtworkResult> {
  const {
    artworkRaster,
    signingKey,
    passphrase,
    authorName,
    artworkTitle,
    license,
    burnOptions,
    verifyBaseUrl = CHM_VERIFY_BASE_URL,
    issuedAt = Math.floor(Date.now() / 1000),
  } = params;

  validateArtworkRasterDimensions(artworkRaster);

  // Unlock seed32 from encrypted backup (and wipe in finally)
  const decrypted = await decryptKeyBackup(signingKey.encryptedBackup, passphrase);
  try {
    const sha = await computeRasterSha256(artworkRaster);
    const artworkId = generateUuidV4Bytes();
    const artworkIdHex = formatUuid(artworkId);
    const dummySig = new Uint8Array(64);
    let region: [number, number, number, number] = [
      burnOptions.marginPx,
      burnOptions.marginPx,
      artworkRaster.width,
      artworkRaster.height,
    ];
    let lastQrSize = 45;

    // Converge QR layout dimensions because region coordinates are part of the signed CBOR payload
    for (let i = 0; i < 3; i++) {
      const probePayload = encodeManifest({
        version: 1,
        artworkId,
        publicKey: decrypted.publicKey32,
        sha256: sha,
        region,
        issuedAt,
        license,
        authorName,
        artworkTitle,
      });
      const probeUrl = buildProofUrl(encodeProofEnvelope(probePayload, dummySig), verifyBaseUrl);
      const qr = generateQrMatrix(probeUrl, 'M');
      const layout = burnQrOntoRaster(artworkRaster, qr, burnOptions).layout;
      const converged =
        layout.artRegion[0] === region[0] &&
        layout.artRegion[1] === region[1] &&
        layout.artRegion[2] === region[2] &&
        layout.artRegion[3] === region[3];
      lastQrSize = qr.size;
      region = layout.artRegion;
      if (converged && i > 0) break;
    }

    const unsignedManifest: Omit<ChmManifest, 'artworkIdHex' | 'signature'> = {
      version: 1,
      artworkId,
      publicKey: decrypted.publicKey32,
      sha256: sha,
      region,
      issuedAt,
      license,
      authorName,
      artworkTitle,
    };

    const payloadBytes = encodeManifest(unsignedManifest);
    const signature = signEd25519(decrypted.seed32, buildSigningMessage(payloadBytes));
    const proofBytes = encodeProofEnvelope(payloadBytes, signature);
    const proofUrl = buildProofUrl(proofBytes, verifyBaseUrl);
    const qr = generateQrMatrix(proofUrl, 'M');

    const checkLayout = burnQrOntoRaster(artworkRaster, qr, burnOptions).layout;
    let finalManifest = unsignedManifest;
    let finalSig = signature;
    let finalProofBytes = proofBytes;
    let finalProofUrl = proofUrl;
    let finalQr = qr;

    if (
      checkLayout.artRegion[0] !== region[0] ||
      checkLayout.artRegion[1] !== region[1] ||
      qr.size !== lastQrSize
    ) {
      finalManifest = { ...unsignedManifest, region: checkLayout.artRegion };
      const rePayload = encodeManifest(finalManifest);
      finalSig = signEd25519(decrypted.seed32, buildSigningMessage(rePayload));
      finalProofBytes = encodeProofEnvelope(rePayload, finalSig);
      finalProofUrl = buildProofUrl(finalProofBytes, verifyBaseUrl);
      finalQr = generateQrMatrix(finalProofUrl, 'M');
    }

    const fp = await computeKeyFingerprint(decrypted.publicKey32);
    const titleLine = finalManifest.artworkTitle
      ? finalManifest.artworkTitle
      : finalManifest.authorName
        ? `By ${finalManifest.authorName}`
        : `Artwork ${artworkIdHex.slice(0, 8).toUpperCase()}`;

    const labelLines = burnOptions.labelLines ?? [
      'CERTIFIED HANDMADE · PROVENANCE',
      titleLine,
      `KEY ${fp.shortDisplay}`,
      `LIC ${finalManifest.license.licenseId} · ID ${artworkIdHex.slice(0, 13)}`,
    ];

    const { raster, layout } = burnQrOntoRaster(artworkRaster, finalQr, {
      ...burnOptions,
      labelLines,
    });

    const pngBytes = encodeRgba8ToPng(raster, {
      Software: 'Certified Handmade v1',
      'CHM-Protocol': '1',
      'CHM-Artwork-ID': artworkIdHex,
    });

    return {
      pngBytes,
      raster,
      layout,
      manifest: {
        ...finalManifest,
        artworkIdHex,
        signature: finalSig,
      },
      proofBytes: finalProofBytes,
      proofUrl: finalProofUrl,
      qrVersion: finalQr.version,
      qrModules: finalQr.size,
      artworkIdHex,
    };
  } finally {
    decrypted.seed32.fill(0);
  }
}

export async function verifyProofAndOptionalRaster(params: {
  proofInput: string;
  raster?: Rgba8Raster;
  pngText?: Record<string, string>;
  qrFound?: boolean;
  trustedKeys: TrustedPublicKey[];
  localKeys: LocalSigningKey[];
}): Promise<VerificationSummary> {
  const { proofInput, raster, pngText = {}, qrFound = false, trustedKeys, localKeys } = params;
  const now = new Date().toISOString();

  let proofBytes: Uint8Array;
  let proofBase64Url: string;
  try {
    const parsed = parseProofInput(proofInput);
    proofBytes = parsed.proofBytes;
    proofBase64Url = parsed.proofBase64Url;
  } catch (err) {
    return {
      signatureStatus: 'missing',
      integrityStatus: 'not-checked',
      identityStatus: 'unknown',
      qrFound,
      pngSoftware: pngText.Software,
      pngChmProtocol: pngText['CHM-Protocol'],
      pngArtworkId: pngText['CHM-Artwork-ID'],
      verifiedAt: now,
      error: err instanceof Error ? err.message : 'Invalid proof input',
    };
  }

  try {
    const decoded = decodeProofEnvelope(proofBytes);
    const { manifest, payloadBytes, signature } = decoded;
    const sigValid = await verifyEd25519(manifest.publicKey, buildSigningMessage(payloadBytes), signature);

    const pubB64 = bytesToBase64Url(manifest.publicKey);
    const fp = await computeKeyFingerprint(manifest.publicKey);
    const signedShaHex = bytesToHex(manifest.sha256);

    let integrityStatus: VerificationSummary['integrityStatus'] = 'not-checked';
    let computedSha256Hex: string | undefined;
    if (raster) {
      try {
        const res = await computeRegionSha256Hex(raster, manifest.region);
        computedSha256Hex = res.hex;
        integrityStatus = res.hex === signedShaHex ? 'matched' : 'mismatched';
      } catch (err) {
        integrityStatus = 'mismatched';
        computedSha256Hex = err instanceof Error ? err.message : 'Region error';
      }
    }

    const trustedMatch = trustedKeys.find((k) => k.publicKeyBase64Url === pubB64);
    const localMatch = localKeys.find((k) => k.publicKeyBase64Url === pubB64);

    let identityStatus: VerificationSummary['identityStatus'] = 'unknown';
    if (trustedMatch) identityStatus = 'trusted';
    else if (localMatch) identityStatus = 'self-key';

    return {
      signatureStatus: sigValid ? 'valid' : 'invalid',
      integrityStatus,
      identityStatus,
      qrFound,
      proofUrl: buildProofUrl(proofBytes),
      proofBase64Url,
      artworkIdHex: manifest.artworkIdHex,
      publicKeyBase64Url: pubB64,
      fingerprintHex: fp.fullHex,
      fingerprintShort: fp.shortDisplay,
      issuedAt: manifest.issuedAt,
      authorName: manifest.authorName,
      artworkTitle: manifest.artworkTitle,
      region: manifest.region,
      signedSha256Hex: signedShaHex,
      computedSha256Hex,
      license: manifest.license,
      matchedTrustedLabel: trustedMatch?.label,
      matchedLocalKeyLabel: localMatch?.label,
      pngSoftware: pngText.Software,
      pngChmProtocol: pngText['CHM-Protocol'],
      pngArtworkId: pngText['CHM-Artwork-ID'],
      verifiedAt: now,
    };
  } catch (err) {
    const isUnsupported = err instanceof UnsupportedProtocolVersionError;
    return {
      signatureStatus: isUnsupported ? 'unsupported' : 'invalid',
      integrityStatus: 'not-checked',
      identityStatus: 'unknown',
      qrFound,
      proofBase64Url,
      pngSoftware: pngText.Software,
      pngChmProtocol: pngText['CHM-Protocol'],
      pngArtworkId: pngText['CHM-Artwork-ID'],
      verifiedAt: now,
      error: err instanceof Error ? err.message : 'Verification failed',
    };
  }
}

export async function verifyArtworkImageBytes(params: {
  imageBytes: Uint8Array;
  trustedKeys: TrustedPublicKey[];
  localKeys: LocalSigningKey[];
  externalProofInput?: string;
}): Promise<{ summary: VerificationSummary; raster: Rgba8Raster }> {
  const { imageBytes, trustedKeys, localKeys, externalProofInput } = params;
  const { raster, text } = await decodeImageBytesToRgba8(imageBytes);

  const qrText = externalProofInput?.trim() ? externalProofInput.trim() : scanQrFromRgba(raster);
  if (!qrText) {
    return {
      raster,
      summary: {
        signatureStatus: 'missing',
        integrityStatus: 'not-checked',
        identityStatus: 'unknown',
        qrFound: false,
        pngSoftware: text.Software,
        pngChmProtocol: text['CHM-Protocol'],
        pngArtworkId: text['CHM-Artwork-ID'],
        verifiedAt: new Date().toISOString(),
      },
    };
  }

  const summary = await verifyProofAndOptionalRaster({
    proofInput: qrText,
    raster,
    pngText: text,
    qrFound: !externalProofInput?.trim(),
    trustedKeys,
    localKeys,
  });

  return { summary, raster };
}
