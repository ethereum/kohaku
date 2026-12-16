import { secp256k1 } from '@noble/curves/secp256k1.js';

import { assertLength, concatBytes, type Hex } from './bytes.ts';
import { hybridCombine } from './combiner.ts';
import { SHARED_SECRET_LENGTH } from './constants.ts';
import { assertScalar, ecdhX, publicKeyOf } from './curve.ts';
import { StealthError } from './errors.ts';
import { kemEncapsulate } from './kem.ts';
import { decodeMetaAddress } from './meta.ts';
import { viewTag } from './offset.ts';
import { deriveStealthAddress } from './stealth.ts';

export type GeneratedStealthAddress = {
  /** `address(stealth_pk)`, EIP-55 checksummed. Pass it to `announce` and pay it. */
  stealthAddress: Hex;
  /** `epk || ct`, 1121 bytes. */
  ephemeralPubKey: Uint8Array;
  /** `view_tag(ss)`, 0 to 255. Goes first in `metadata`. */
  viewTag: number;
};

/** Fixed randomness for tests. Production callers never pass it. */
export type TestRandomness = {
  /** Ephemeral secret key `esk`, a valid scalar. */
  ephemeralSecretKey: Uint8Array;
  /** `m` for `ML-KEM.Encaps_internal(ek, m)`, 32 bytes. */
  encapsulationRandomness: Uint8Array;
};

const MAX_DRAWS = 8;

function announceOnce(
  meta: ReturnType<typeof decodeMetaAddress>,
  esk: Uint8Array,
  m: Uint8Array | undefined,
): GeneratedStealthAddress | null {
  const epk = publicKeyOf(esk);
  const { ct, ssPq } = kemEncapsulate(meta.encapsulationKey, m);
  const ss = hybridCombine({
    ssEc: ecdhX(esk, meta.viewingPublicKey),
    ssPq,
    epk,
    ct,
    viewingPublicKey: meta.viewingPublicKey,
    encapsulationKey: meta.encapsulationKey,
  });
  const stealthAddress = deriveStealthAddress(meta.spendingPublicKey, ss);

  if (stealthAddress === null) {
    return null;
  }

  return { stealthAddress, ephemeralPubKey: concatBytes(epk, ct), viewTag: viewTag(ss) };
}

/**
 * ERC-8441 section 2.4 / ERC-5564 `generateStealthAddress` for a 1250-byte meta-address. Fresh
 * `esk` and fresh encapsulation randomness come from the platform CSPRNG for every call. If
 * `H(ss)` fails its range check (probability below 2^-127) both are drawn again.
 */
export function generateStealthAddress(metaAddress: Uint8Array, testing?: TestRandomness): GeneratedStealthAddress {
  const meta = decodeMetaAddress(metaAddress);

  if (testing !== undefined) {
    assertScalar(testing.ephemeralSecretKey, 'ephemeral secret key');
    assertLength(testing.encapsulationRandomness, SHARED_SECRET_LENGTH, 'encapsulation randomness');

    const fixed = announceOnce(meta, testing.ephemeralSecretKey, testing.encapsulationRandomness);

    if (fixed === null) {
      throw new StealthError('no-valid-offset', 'H(ss) failed its range check for the supplied randomness');
    }

    return fixed;
  }

  for (let draw = 0; draw < MAX_DRAWS; draw++) {
    const generated = announceOnce(meta, secp256k1.utils.randomSecretKey(), undefined);

    if (generated !== null) {
      return generated;
    }
  }

  throw new StealthError('no-valid-offset', 'no usable randomness after repeated draws');
}
