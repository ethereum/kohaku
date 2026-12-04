import { sha3_256 } from '@noble/hashes/sha3.js';

import { assertLength, concatBytes, utf8ToBytes } from './bytes.ts';
import { CT_LENGTH, DS_COMBINER, EK_LENGTH, POINT_LENGTH, SCALAR_LENGTH, SHARED_SECRET_LENGTH } from './constants.ts';

export type CombinerInput = {
  /** `ECDH(esk, viewing_pk_ec).x`, 32 bytes. */
  ssEc: Uint8Array;
  /** ML-KEM-768 shared secret, 32 bytes. */
  ssPq: Uint8Array;
  /** Ephemeral public key, 33 bytes compressed. */
  epk: Uint8Array;
  /** ML-KEM ciphertext as announced, 1088 bytes. */
  ct: Uint8Array;
  /** Recipient viewing public key, 33 bytes compressed. */
  viewingPublicKey: Uint8Array;
  /** Recipient encapsulation key as registered, 1184 bytes. */
  encapsulationKey: Uint8Array;
};

/**
 * ERC-8441 section 1.1:
 * `SHA3-256(DS || ss_ec || ss_pq || epk || ct || viewing_pk_ec || ek)`, `DS` first, no length
 * prefixes, full 32-byte output. Every field has a fixed length, which is checked here.
 */
export function hybridCombine(input: CombinerInput): Uint8Array {
  assertLength(input.ssEc, SCALAR_LENGTH, 'ss_ec');
  assertLength(input.ssPq, SHARED_SECRET_LENGTH, 'ss_pq');
  assertLength(input.epk, POINT_LENGTH, 'epk');
  assertLength(input.ct, CT_LENGTH, 'ct');
  assertLength(input.viewingPublicKey, POINT_LENGTH, 'viewing public key');
  assertLength(input.encapsulationKey, EK_LENGTH, 'encapsulation key');

  return sha3_256(
    concatBytes(
      utf8ToBytes(DS_COMBINER),
      input.ssEc,
      input.ssPq,
      input.epk,
      input.ct,
      input.viewingPublicKey,
      input.encapsulationKey,
    ),
  );
}
