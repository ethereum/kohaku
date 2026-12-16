import { secp256k1 } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha2.js';

import { assertLength, bytesToBigInt, concatBytes, utf8ToBytes } from './bytes.ts';
import { DS_OFFSET, DS_VIEW_TAG, SCALAR_LENGTH, SHARED_SECRET_LENGTH } from './constants.ts';
import { StealthError } from './errors.ts';

const N = secp256k1.Point.CURVE().n;

/**
 * ERC-8441 section 1: `H(ss)` from a 32-byte `base` digest. Returns `null` when `base` is not in
 * `1..n-1`. It never reduces mod n and never derives another candidate.
 */
export function offsetFromBase(base: Uint8Array): bigint | null {
  assertLength(base, SCALAR_LENGTH, 'base');

  const value = bytesToBigInt(base);

  return value > 0n && value < N ? value : null;
}

/** ERC-8441 section 1: `base = SHA256("pq-stealth/offset/v1" || ss)`. */
export function offsetBase(sharedSecret: Uint8Array): Uint8Array {
  assertLength(sharedSecret, SHARED_SECRET_LENGTH, 'shared secret');

  return sha256(concatBytes(utf8ToBytes(DS_OFFSET), sharedSecret));
}

/** `H(ss)`, or `null` when the range check fails (sender: draw again, scanner: skip). */
export function offsetFromSecret(sharedSecret: Uint8Array): bigint | null {
  return offsetFromBase(offsetBase(sharedSecret));
}

/** As {@link offsetFromSecret}, but throws. For callers that cannot redraw. */
export function requireOffset(sharedSecret: Uint8Array): bigint {
  const offset = offsetFromSecret(sharedSecret);

  if (offset === null) {
    throw new StealthError('no-valid-offset', 'H(ss) is outside 1..n-1');
  }

  return offset;
}

/** ERC-8441 section 1: `view_tag(ss) = SHA256("pq-stealth/view-tag/v1" || ss)[0]`, one byte. */
export function viewTag(sharedSecret: Uint8Array): number {
  assertLength(sharedSecret, SHARED_SECRET_LENGTH, 'shared secret');

  return sha256(concatBytes(utf8ToBytes(DS_VIEW_TAG), sharedSecret))[0]!;
}
