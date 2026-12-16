import { randomBytes } from '@noble/hashes/utils.js';

import { assertLength, bytesEqual, concatBytes } from './bytes.ts';
import { KEYGEN_SEED_LENGTH, SCALAR_LENGTH } from './constants.ts';
import { isValidScalar, publicKeyOf } from './curve.ts';
import { StealthError } from './errors.ts';
import { kemKeygen } from './kem.ts';
import { encodeMetaAddress } from './meta.ts';

export type KeyGenOutput = {
  /** `spending_pk || viewing_pk_ec || ek`, 1250 bytes. Published through ERC-6538. */
  metaAddress: Uint8Array;
  /** `spending_sk`, 32 bytes. Never leaves the owner. */
  masterKey: Uint8Array;
  /** `viewing_ec || d || z`, 96 bytes. May be delegated to a scanning service. */
  trackingKey: Uint8Array;
};

/**
 * ERC-8441 section 2.1 key generation from a 128-byte seed
 * `spending_seed(32) || viewing_ec_seed(32) || d(32) || z(32)`. Deterministic. Throws on a seed of
 * another length, an invalid spending or viewing scalar, or a spending seed equal to the viewing
 * seed, `d` or `z`.
 */
export function generateKeys(seed: Uint8Array): KeyGenOutput {
  assertLength(seed, KEYGEN_SEED_LENGTH, 'keygen seed');

  const spendingSeed = seed.slice(0, SCALAR_LENGTH);
  const viewingSeed = seed.slice(SCALAR_LENGTH, 2 * SCALAR_LENGTH);
  const kemSeed = seed.slice(2 * SCALAR_LENGTH);

  if (!isValidScalar(spendingSeed) || !isValidScalar(viewingSeed)) {
    throw new StealthError('invalid-scalar', 'spending_seed and viewing_ec_seed must be valid scalars');
  }

  const d = kemSeed.slice(0, SCALAR_LENGTH);
  const z = kemSeed.slice(SCALAR_LENGTH);

  if ([viewingSeed, d, z].some((other) => bytesEqual(spendingSeed, other))) {
    throw new StealthError('invalid-key', 'spending_seed must differ from viewing_ec_seed, d and z');
  }

  const { ek } = kemKeygen(kemSeed);

  return {
    metaAddress: encodeMetaAddress({
      spendingPublicKey: publicKeyOf(spendingSeed),
      viewingPublicKey: publicKeyOf(viewingSeed),
      encapsulationKey: ek,
    }),
    masterKey: spendingSeed,
    trackingKey: concatBytes(viewingSeed, kemSeed),
  };
}

/** Fresh keys from the platform CSPRNG. */
export function generateRandomKeys(): { seed: Uint8Array } & KeyGenOutput {
  for (;;) {
    const seed = randomBytes(KEYGEN_SEED_LENGTH);

    try {
      return { seed, ...generateKeys(seed) };
    } catch (error) {
      // A random seed fails with probability about 2^-127. Draw again rather than surface it.
      if (!(error instanceof StealthError)) {
        throw error;
      }
    }
  }
}
