import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';

import { assertLength } from './bytes.ts';
import { CT_LENGTH, EK_LENGTH, KEM_SEED_LENGTH, SHARED_SECRET_LENGTH } from './constants.ts';
import { StealthError } from './errors.ts';

/** `q` of FIPS 203. */
const Q = 3329;
const POLY_BYTES = 384;
const POLY_COUNT = 3;

/**
 * FIPS 203 section 7.2 input check for an ML-KEM-768 encapsulation key: 1184 bytes, and every
 * 12-bit coefficient of the first 1152 bytes is below q (the `ByteEncode12(ByteDecode12(x)) = x`
 * round trip).
 */
export function isValidEncapsulationKey(ek: Uint8Array): boolean {
  if (!(ek instanceof Uint8Array) || ek.length !== EK_LENGTH) {
    return false;
  }

  for (let poly = 0; poly < POLY_COUNT; poly++) {
    const base = poly * POLY_BYTES;

    for (let i = 0; i < POLY_BYTES; i += 3) {
      const b0 = ek[base + i]!;
      const b1 = ek[base + i + 1]!;
      const b2 = ek[base + i + 2]!;

      if ((b0 | ((b1 & 0x0f) << 8)) >= Q || ((b1 >> 4) | (b2 << 4)) >= Q) {
        return false;
      }
    }
  }

  return true;
}

export function assertEncapsulationKey(ek: Uint8Array): void {
  if (!isValidEncapsulationKey(ek)) {
    throw new StealthError('invalid-encapsulation-key', 'ek fails the FIPS 203 encapsulation key check');
  }
}

/** `ML-KEM.KeyGen_internal(d, z)` from the 64-byte seed `d || z`. `dk` is the expanded key. */
export function kemKeygen(seed: Uint8Array): { ek: Uint8Array; dk: Uint8Array } {
  assertLength(seed, KEM_SEED_LENGTH, 'ML-KEM seed (d || z)');

  const { publicKey, secretKey } = ml_kem768.keygen(seed);

  return { ek: publicKey, dk: secretKey };
}

/**
 * `ML-KEM.Encaps(ek)`. Pass `m` only in tests: it selects `Encaps_internal(ek, m)`, which pins
 * `ct` and `ss_pq` for the conformance vectors.
 */
export function kemEncapsulate(ek: Uint8Array, m?: Uint8Array): { ct: Uint8Array; ssPq: Uint8Array } {
  assertEncapsulationKey(ek);

  const { cipherText, sharedSecret } = ml_kem768.encapsulate(ek, m);

  return { ct: cipherText, ssPq: sharedSecret };
}

/** `ML-KEM.Decaps(dk, ct)`. Never fails on a well-formed `ct`: ML-KEM rejects implicitly. */
export function kemDecapsulate(ct: Uint8Array, dk: Uint8Array): Uint8Array {
  assertLength(ct, CT_LENGTH, 'ML-KEM ciphertext');

  const ssPq = ml_kem768.decapsulate(ct, dk);

  assertLength(ssPq, SHARED_SECRET_LENGTH, 'ML-KEM shared secret');

  return ssPq;
}
