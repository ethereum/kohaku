import { bytesEqual, fromHex } from './bytes.ts';
import { addressOfPoint, assertScalar, publicKeyOf, requireCompressedPoint } from './curve.ts';
import { StealthError } from './errors.ts';
import { addressBytes, createScanner, sharedSecretOf, type Match } from './scanner.ts';
import { deriveStealthAddress, deriveStealthKey } from './stealth.ts';

/**
 * ERC-5564 `checkStealthAddress` for schemeId 3. Derives the payment secret and compares the
 * derived address. `false` for a malformed `ephemeralPubKey`, an invalid offset or an address
 * mismatch. It has no `metadata`, so the view tag is not checked here. Throws for malformed
 * caller keys, because `false` would turn a broken key into a scan that finds nothing.
 */
export function checkStealthAddress(
  stealthAddress: string | Uint8Array,
  ephemeralPubKey: Uint8Array,
  viewingKey: Uint8Array,
  spendingPublicKey: Uint8Array,
): boolean {
  const scanner = createScanner(viewingKey, spendingPublicKey);
  const announced = addressBytes(stealthAddress);
  const sharedSecret = sharedSecretOf(scanner, ephemeralPubKey);

  if (announced === null || sharedSecret === null) {
    return false;
  }

  const derived = deriveStealthAddress(spendingPublicKey, sharedSecret);

  return derived !== null && bytesEqual(fromHex(derived), announced);
}

/**
 * The one-time private key `(spending_sk + H(ss)) mod n` for a payment secret. Throws, never
 * returns a key, unless `address(stealth_sk*G)` equals `stealthAddress`. Hand the key to a signer
 * and drop `sharedSecret`: both together reveal the master spending key (section 2.6).
 */
export function stealthKeyFor(spendingKey: Uint8Array, stealthAddress: string | Uint8Array, sharedSecret: Uint8Array): Uint8Array {
  const announced = addressBytes(stealthAddress);
  const key = deriveStealthKey(spendingKey, sharedSecret);

  if (key === null) {
    throw new StealthError('no-valid-offset', 'H(ss) is outside 1..n-1');
  }

  const derived = addressOfPoint(requireCompressedPoint(publicKeyOf(key), 'stealth public key'));

  if (announced === null || !bytesEqual(fromHex(derived), announced)) {
    throw new StealthError('key-mismatch', 'the key does not control the stealth address');
  }

  return key;
}

/** {@link stealthKeyFor} for a {@link Match} returned by the scanner. */
export function spendKey(masterKey: Uint8Array, match: Match): Uint8Array {
  return stealthKeyFor(masterKey, match.stealthAddress, match.sharedSecret);
}

/**
 * ERC-5564 `computeStealthKey` for schemeId 3. Throws when `ephemeralPubKey` is malformed or when
 * the key does not control `stealthAddress`.
 */
export function computeStealthKey(
  stealthAddress: string | Uint8Array,
  ephemeralPubKey: Uint8Array,
  viewingKey: Uint8Array,
  spendingKey: Uint8Array,
): Uint8Array {
  assertScalar(spendingKey, 'spending key');

  const scanner = createScanner(viewingKey, publicKeyOf(spendingKey));
  const sharedSecret = sharedSecretOf(scanner, ephemeralPubKey);

  if (sharedSecret === null) {
    throw new StealthError('invalid-key', 'malformed ephemeralPubKey');
  }

  return stealthKeyFor(spendingKey, stealthAddress, sharedSecret);
}
