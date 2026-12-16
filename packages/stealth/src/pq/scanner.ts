import { assertLength, bytesEqual, fromHex, type Hex } from './bytes.ts';
import { hybridCombine } from './combiner.ts';
import { CT_LENGTH, EPHEMERAL_PUBKEY_LENGTH, POINT_LENGTH, SCALAR_LENGTH, TRACKING_KEY_LENGTH } from './constants.ts';
import { assertScalar, ecdhX, parseCompressedPoint, publicKeyOf, requireCompressedPoint } from './curve.ts';
import { StealthError } from './errors.ts';
import { kemDecapsulate, kemKeygen } from './kem.ts';
import type { MetaAddress } from './meta.ts';
import { viewTag } from './offset.ts';
import { deriveStealthAddress } from './stealth.ts';

/** Keys a scanner recomputes once from the tracking key and then reuses (ERC-8441 section 2.8). */
export type Scanner = {
  /** `viewing_ec`, 32 bytes. */
  viewingKey: Uint8Array;
  viewingPublicKey: Uint8Array;
  spendingPublicKey: Uint8Array;
  encapsulationKey: Uint8Array;
  /** `dk` expanded from `(d, z)`, 2400 bytes. */
  decapsulationKey: Uint8Array;
};

export type AnnouncementFields = {
  /** Only checked when present: anything other than 3 is not processed under this scheme. */
  schemeId?: number;
  stealthAddress: string | Uint8Array;
  /** `epk || ct`, 1121 bytes. */
  ephemeralPubKey: Uint8Array;
  /** The view tag first, then optional ERC-5564 token metadata. */
  metadata: Uint8Array;
};

export type Match = {
  stealthAddress: Hex;
  /** The hybrid payment secret. Never hand it out together with the one-time key (section 2.6). */
  sharedSecret: Uint8Array;
};

/**
 * Build a scanner from the 96-byte tracking key `viewing_ec || d || z` and `spending_pk`. Throws on
 * a key of the wrong length, an invalid `viewing_ec`, or an invalid `spending_pk`, rather than
 * returning a scanner that silently finds nothing.
 */
export function createScanner(trackingKey: Uint8Array, spendingPublicKey: Uint8Array): Scanner {
  assertLength(trackingKey, TRACKING_KEY_LENGTH, 'viewing key');
  assertScalar(trackingKey.slice(0, SCALAR_LENGTH), 'viewing_ec');
  requireCompressedPoint(spendingPublicKey, 'spending public key');

  const viewingKey = trackingKey.slice(0, SCALAR_LENGTH);
  const { ek, dk } = kemKeygen(trackingKey.slice(SCALAR_LENGTH));

  return {
    viewingKey,
    viewingPublicKey: publicKeyOf(viewingKey),
    spendingPublicKey: spendingPublicKey.slice(),
    encapsulationKey: ek,
    decapsulationKey: dk,
  };
}

/**
 * As {@link createScanner}, and also compares the keys recomputed from the tracking key with the
 * registered meta-address (section 2.5). A corrupted tracking key fails here, not silently later.
 */
export function bindScanner(trackingKey: Uint8Array, metaAddress: MetaAddress): Scanner {
  const scanner = createScanner(trackingKey, metaAddress.spendingPublicKey);

  if (
    !bytesEqual(scanner.viewingPublicKey, metaAddress.viewingPublicKey) ||
    !bytesEqual(scanner.encapsulationKey, metaAddress.encapsulationKey)
  ) {
    throw new StealthError('key-mismatch', 'the tracking key does not belong to this meta-address');
  }

  return scanner;
}

export function addressBytes(address: string | Uint8Array): Uint8Array | null {
  try {
    const bytes = typeof address === 'string' ? fromHex(address) : address;

    return bytes.length === 20 ? bytes : null;
  } catch {
    return null;
  }
}

/** Steps 1 to 3 of section 2.5. `null` for any announcement that must be skipped. */
export function sharedSecretOf(scanner: Scanner, ephemeralPubKey: Uint8Array): Uint8Array | null {
  if (ephemeralPubKey.length !== EPHEMERAL_PUBKEY_LENGTH) {
    return null;
  }

  const epk = ephemeralPubKey.slice(0, POINT_LENGTH);
  const ct = ephemeralPubKey.slice(POINT_LENGTH, POINT_LENGTH + CT_LENGTH);

  if (parseCompressedPoint(epk) === null) {
    return null;
  }

  return hybridCombine({
    ssEc: ecdhX(scanner.viewingKey, epk),
    ssPq: kemDecapsulate(ct, scanner.decapsulationKey),
    epk,
    ct,
    viewingPublicKey: scanner.viewingPublicKey,
    encapsulationKey: scanner.encapsulationKey,
  });
}

/**
 * ERC-8441 section 2.5 for one announcement. Returns the match, or `null` for every skip in
 * section 2.7: wrong scheme, wrong lengths, invalid `epk`, empty metadata, view tag mismatch,
 * failed range check, or an announced address that differs from the derived one.
 * It reads only `metadata[0]`; later metadata bytes never cause a skip.
 */
export function scanAnnouncement(scanner: Scanner, announcement: AnnouncementFields): Match | null {
  const announced = addressBytes(announcement.stealthAddress);

  if ((announcement.schemeId !== undefined && announcement.schemeId !== 3) || announced === null) {
    return null;
  }

  if (announcement.metadata.length === 0) {
    return null;
  }

  const sharedSecret = sharedSecretOf(scanner, announcement.ephemeralPubKey);

  if (sharedSecret === null || viewTag(sharedSecret) !== announcement.metadata[0]) {
    return null;
  }

  const derived = deriveStealthAddress(scanner.spendingPublicKey, sharedSecret);

  if (derived === null || !bytesEqual(fromHex(derived), announced)) {
    return null;
  }

  return { stealthAddress: derived, sharedSecret };
}

/** Scan many announcements, deduplicating matches by stealth address (replays are permissionless). */
export function scanAnnouncements(scanner: Scanner, announcements: Iterable<AnnouncementFields>): Match[] {
  const seen = new Set<string>();
  const matches: Match[] = [];

  for (const announcement of announcements) {
    const match = scanAnnouncement(scanner, announcement);

    if (match !== null && !seen.has(match.stealthAddress)) {
      seen.add(match.stealthAddress);
      matches.push(match);
    }
  }

  return matches;
}
