import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';

import { assertLength, bytesToBigInt, toHex, type Hex } from './bytes.ts';
import { POINT_LENGTH, SCALAR_LENGTH } from './constants.ts';
import { StealthError } from './errors.ts';

export type Point = InstanceType<typeof secp256k1.Point>;

export const CURVE_ORDER: bigint = secp256k1.Point.CURVE().n;

/** A valid scalar is `0 < k < n`, encoded as 32 big-endian bytes. */
export function isValidScalar(bytes: Uint8Array): boolean {
  if (!(bytes instanceof Uint8Array) || bytes.length !== SCALAR_LENGTH) {
    return false;
  }

  const value = bytesToBigInt(bytes);

  return value > 0n && value < CURVE_ORDER;
}

export function assertScalar(bytes: Uint8Array, label: string): void {
  assertLength(bytes, SCALAR_LENGTH, label);

  if (!isValidScalar(bytes)) {
    throw new StealthError('invalid-scalar', `${label} is not a valid secp256k1 scalar`);
  }
}

/**
 * Decode a 33-byte SEC1 compressed point. Returns `null` for any other length, tag, or an x that
 * is not on the curve. Uncompressed and hybrid forms are rejected on purpose.
 */
export function parseCompressedPoint(bytes: Uint8Array): Point | null {
  if (!(bytes instanceof Uint8Array) || bytes.length !== POINT_LENGTH) {
    return null;
  }

  if (bytes[0] !== 0x02 && bytes[0] !== 0x03) {
    return null;
  }

  try {
    return secp256k1.Point.fromBytes(bytes);
  } catch {
    return null;
  }
}

export function requireCompressedPoint(bytes: Uint8Array, label: string): Point {
  const point = parseCompressedPoint(bytes);

  if (point === null) {
    throw new StealthError('invalid-point', `${label} is not a compressed secp256k1 point`);
  }

  return point;
}

export function publicKeyOf(secretKey: Uint8Array): Uint8Array {
  return secp256k1.getPublicKey(secretKey, true);
}

/** `ECDH(k, P).x`: the 32-byte big-endian x-coordinate of `k*P`. */
export function ecdhX(secretKey: Uint8Array, publicKey: Uint8Array): Uint8Array {
  return secp256k1.getSharedSecret(secretKey, publicKey, true).slice(1);
}

/** `keccak256(uncompressed(P)[1..65])[12..32]`, as an EIP-55 checksummed address. */
export function addressOfPoint(point: Point): Hex {
  const raw = keccak_256(point.toBytes(false).slice(1)).slice(12);

  return checksumAddress(raw);
}

export function checksumAddress(address: Uint8Array | string): Hex {
  const lower = (typeof address === 'string' ? address.replace(/^0x/i, '') : toHex(address).slice(2)).toLowerCase();

  if (!/^[0-9a-f]{40}$/.test(lower)) {
    throw new StealthError('invalid-hex', 'an address is 20 bytes');
  }

  const hash = toHex(keccak_256(new TextEncoder().encode(lower))).slice(2);
  let out = '0x';

  for (let i = 0; i < 40; i++) {
    out += parseInt(hash[i]!, 16) >= 8 ? lower[i]!.toUpperCase() : lower[i]!;
  }

  return out as Hex;
}
