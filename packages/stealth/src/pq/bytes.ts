import { bytesToHex as nobleBytesToHex, concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';

import { StealthError } from './errors.ts';

export type Hex = `0x${string}`;

export { concatBytes, utf8ToBytes };

export function toHex(bytes: Uint8Array): Hex {
  return `0x${nobleBytesToHex(bytes)}`;
}

/** Strict hex decoding: optional `0x`, even length, hex digits only. */
export function fromHex(value: string): Uint8Array {
  const body = value.startsWith('0x') || value.startsWith('0X') ? value.slice(2) : value;

  if (body.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(body)) {
    throw new StealthError('invalid-hex', 'expected an even number of hex digits');
  }

  const out = new Uint8Array(body.length / 2);

  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(body.slice(i * 2, i * 2 + 2), 16);
  }

  return out;
}

export function bytesToBigInt(bytes: Uint8Array): bigint {
  return bytes.length === 0 ? 0n : BigInt(toHex(bytes));
}

export function bigIntToBytes(value: bigint, length: number): Uint8Array {
  const hex = value.toString(16).padStart(length * 2, '0');

  if (hex.length !== length * 2) {
    throw new StealthError('invalid-length', `value does not fit in ${length} bytes`);
  }

  return fromHex(hex);
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }

  let diff = 0;

  for (let i = 0; i < a.length; i++) {
    diff |= a[i]! ^ b[i]!;
  }

  return diff === 0;
}

export function assertLength(bytes: Uint8Array, length: number, label: string): void {
  if (!(bytes instanceof Uint8Array) || bytes.length !== length) {
    throw new StealthError('invalid-length', `${label} must be ${length} bytes`);
  }
}
