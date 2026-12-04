import { sha256 } from '@noble/hashes/sha2.js';
import { hkdf } from '@noble/hashes/hkdf.js';

import { assertLength, bigIntToBytes, concatBytes, utf8ToBytes } from './bytes.ts';
import { KEYGEN_SEED_LENGTH, SCALAR_LENGTH, SCHEME_ID } from './constants.ts';
import { StealthError } from './errors.ts';
import { generateKeys, type KeyGenOutput } from './keys.ts';

/** Not from ERC-8441. This is the keygen-seed derivation of the namnc reference and `kohaku-stealth`. */
const DS_KEYGEN = 'pq-stealth/keygen/v1';

/** `SchemeId3::NAME` in the Rust crates. It is bound into the derivation. */
export const SCHEME_NAME = 'schemeId 3 (direct KEM, hybrid)';
const MAX_ATTEMPTS = 1024;

/**
 * `HKDF-SHA256(ikm = master, salt = absent, info = DS || u64be(schemeId) || u64be(|name|) || name ||
 * u64be(j), L = length)`. Absent salt means HashLen zero bytes (RFC 5869). The result is a 128-byte
 * keygen seed for `length` 128. Wire-compatible with `pqsa_core::keygen_seed`, so a wallet that
 * derives with this function and one that uses `kohaku-stealth` get the same keys.
 */
export function deriveKeygenSeed(
  master: Uint8Array,
  schemeId: number,
  schemeName: string,
  index: number,
  length: number,
): Uint8Array {
  assertLength(master, SCALAR_LENGTH, 'keygen master');

  if (length < 1 || length > 255 * 32) {
    throw new StealthError('invalid-length', 'length must be 1 to 8160 bytes');
  }

  const name = utf8ToBytes(schemeName);
  const info = concatBytes(
    utf8ToBytes(DS_KEYGEN),
    bigIntToBytes(BigInt(schemeId), 8),
    bigIntToBytes(BigInt(name.length), 8),
    name,
    bigIntToBytes(BigInt(index), 8),
  );

  return hkdf(sha256, master, undefined, info, length);
}

/**
 * Derive schemeId 3 keys from a 32-byte master, starting at `startIndex`. A seed that keygen
 * rejects (probability about 2^-127) advances the index. Persist `keygenIndex` with the wallet.
 */
export function deriveKeys(master: Uint8Array, startIndex: number = 0): KeyGenOutput & { keygenIndex: number } {
  for (let keygenIndex = startIndex; keygenIndex < startIndex + MAX_ATTEMPTS; keygenIndex++) {
    const seed = deriveKeygenSeed(master, SCHEME_ID, SCHEME_NAME, keygenIndex, KEYGEN_SEED_LENGTH);

    try {
      return { ...generateKeys(seed), keygenIndex };
    } catch (error) {
      if (!(error instanceof StealthError)) {
        throw error;
      }
    }
  }

  throw new StealthError('invalid-key', 'no valid keygen seed in 1024 attempts');
}
