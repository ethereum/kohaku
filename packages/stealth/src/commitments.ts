/**
 * ERC-8441 section 4 registry commitment (`IERC6538Commitments`): `commitKeys` stores
 * keccak256 of the 1250-byte scheme 3 meta-address in one slot and emits the bytes in a log;
 * `commitHash` stores only the hash. Senders accept bytes from any source only if keccak256 matches
 * (section 4.2). Calldata builders and decoders, all pure.
 */
import { keccak_256 } from '@noble/hashes/sha3.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';

import { address as abiAddress, bytes as abiBytes, decodeBytesAt, encodeCall, uint256 } from './pq/abi.ts';
import { bytesEqual, fromHex, toHex } from './pq/bytes.ts';
import { SCHEME_ID as SCHEME_ID_PQ } from './pq/constants.ts';
import { decodeMetaAddress } from './pq/meta.ts';
import { checksumAddress, type Hex } from './scheme1.ts';
import { asBytes, type StealthLog, type TxRequest } from './util.ts';

/**
 * ERC-8441 section 4 commitments sketch on Sepolia (chain id 11155111), verified source.
 * Research code, not audited, and there is no mainnet deployment: pass your own `registry` elsewhere.
 */
export const COMMITMENTS_SEPOLIA: Hex = '0x0201A0e95407A48c76825Ec0DB7626037553F954';
/** Block the Sepolia commitments sketch was deployed in: a safe floor for log searches. */
export const COMMITMENTS_SEPOLIA_DEPLOY_BLOCK = 12_270_350n;
/** `keccak256("StealthMetaAddressCommitted(address,uint256,bytes32,bytes)")` */
export const COMMITTED_TOPIC: Hex = toHex(keccak_256(utf8ToBytes('StealthMetaAddressCommitted(address,uint256,bytes32,bytes)')));

/** `keccak256(bytes)`: the value `commitKeys` stores and `commitHash` expects. */
export function commitmentOfBytes(metaAddress: string | Uint8Array): Hex {
  return toHex(keccak_256(asBytes(metaAddress, 'meta-address')));
}

function schemeWord(schemeId: number): void {
  if (!Number.isSafeInteger(schemeId) || schemeId < 0) throw new Error('schemeId must be a non negative integer');
}

/** Calldata for `commitKeys(uint256 schemeId, bytes stealthMetaAddress)`. A scheme 3 value is validated first. */
export function encodeCommitKeys(metaAddress: string | Uint8Array, schemeId: number = SCHEME_ID_PQ): Hex {
  schemeWord(schemeId);

  const value = asBytes(metaAddress, 'meta-address');

  if (value.length === 0) throw new Error('empty meta-address: use encodeCommitHash to publish only the hash');

  if (schemeId === SCHEME_ID_PQ) decodeMetaAddress(value);

  return toHex(encodeCall('commitKeys(uint256,bytes)', [uint256(BigInt(schemeId)), abiBytes(value)]));
}

/** Calldata for `commitHash(uint256 schemeId, bytes32 commitment)`: stores only the hash. */
export function encodeCommitHash(commitment: string | Uint8Array, schemeId: number = SCHEME_ID_PQ): Hex {
  schemeWord(schemeId);

  const value = asBytes(commitment, 'commitment');

  if (value.length !== 32) throw new Error('a commitment is 32 bytes');

  // A bytes32 encodes exactly like a uint256 of the same big-endian value.
  return toHex(encodeCall('commitHash(uint256,bytes32)', [uint256(BigInt(schemeId)), uint256(BigInt(toHex(value)))]));
}

/** Calldata for `commitmentOf(address registrant, uint256 schemeId)`. */
export function encodeCommitmentOf(registrant: string, schemeId: number = SCHEME_ID_PQ): Hex {
  schemeWord(schemeId);

  return toHex(encodeCall('commitmentOf(address,uint256)', [abiAddress(registrant), uint256(BigInt(schemeId))]));
}

/** `commitKeys(3, metaAddress)` on a section 4 commitments contract. Defaults to the Sepolia sketch. */
export function commitKeysTx(metaAddress: string | Uint8Array, registry: Hex = COMMITMENTS_SEPOLIA): TxRequest {
  return { to: checksumAddress(registry), data: encodeCommitKeys(metaAddress, SCHEME_ID_PQ), value: 0n };
}

/** The `eth_call` result of `commitmentOf`, or `null` when nothing is committed (all zero). */
export function decodeCommitmentResult(returnData: string): Hex | null {
  const value = fromHex(returnData);

  if (value.length !== 32) throw new Error('commitmentOf returns 32 bytes');

  return value.every((b) => b === 0) ? null : toHex(value);
}

/** Section 4.2 step 1, constant time: does `keccak256(bytes)` equal `commitment`? */
export function verifyCommitment(metaAddress: string | Uint8Array, commitment: string | Uint8Array): boolean {
  const expected = asBytes(commitment, 'commitment');

  return expected.length === 32 && bytesEqual(keccak_256(asBytes(metaAddress, 'meta-address')), expected);
}

export type CommittedLog = { registrant: Hex; schemeId: bigint; commitment: Hex; metaAddress: Uint8Array };

/** Decode a `StealthMetaAddressCommitted` log. `null` for other events or malformed data. */
export function decodeCommittedLog(log: StealthLog): CommittedLog | null {
  try {
    if (log.topics.length !== 4 || log.topics[0]!.toLowerCase() !== COMMITTED_TOPIC) return null;

    const registrantWord = fromHex(log.topics[1]!);

    if (registrantWord.length !== 32 || !registrantWord.slice(0, 12).every((b) => b === 0)) return null;

    return {
      registrant: checksumAddress(toHex(registrantWord.slice(12))),
      schemeId: BigInt(log.topics[2]!),
      commitment: toHex(fromHex(log.topics[3]!)),
      metaAddress: decodeBytesAt(fromHex(log.data), 0),
    };
  } catch {
    return null;
  }
}
