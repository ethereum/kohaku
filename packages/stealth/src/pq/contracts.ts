import { keccak_256 } from '@noble/hashes/sha3.js';

import { address, addressBytes20, bytes, decodeBytesAt, encodeCall, uint256 } from './abi.ts';
import { bigIntToBytes, bytesToBigInt, concatBytes, fromHex, toHex, utf8ToBytes, type Hex } from './bytes.ts';
import { checksumAddress } from './curve.ts';
import { SCHEME_ID } from './constants.ts';
import { StealthError } from './errors.ts';
import { decodeMetaAddress, type MetaAddress } from './meta.ts';

/** `keccak256("Announcement(uint256,address,address,bytes,bytes)")` */
export const ANNOUNCEMENT_TOPIC: Hex = toHex(keccak_256(utf8ToBytes('Announcement(uint256,address,address,bytes,bytes)')));

/** ERC-5564's marker for a native-token transfer in metadata: `0xeeeeeeee` and the `0xEeee...` token. */
const NATIVE_SELECTOR = new Uint8Array(4).fill(0xee);
const NATIVE_TOKEN = new Uint8Array(20).fill(0xee);
const ERC20_TRANSFER_SELECTOR = Uint8Array.of(0xa9, 0x05, 0x9c, 0xbb);

export type AnnouncementCall = {
  schemeId?: number;
  stealthAddress: string | Uint8Array;
  ephemeralPubKey: Uint8Array;
  metadata: Uint8Array;
};

/** Calldata for `announce(uint256 schemeId, address stealthAddress, bytes ephemeralPubKey, bytes metadata)`. */
export function encodeAnnounce(call: AnnouncementCall): Hex {
  return toHex(
    encodeCall('announce(uint256,address,bytes,bytes)', [
      uint256(BigInt(call.schemeId ?? SCHEME_ID)),
      address(call.stealthAddress),
      bytes(call.ephemeralPubKey),
      bytes(call.metadata),
    ]),
  );
}

/**
 * Calldata for `registerKeys(uint256 schemeId, bytes stealthMetaAddress)`. A schemeId 3 value is
 * validated first. An empty value is allowed: it clears an entry, which ERC-8441 section 2.3
 * recommends for a schemeId 1 entry once a recipient moves to schemeId 3.
 */
export function encodeRegisterKeys(metaAddress: Uint8Array, schemeId: number = SCHEME_ID): Hex {
  if (schemeId === SCHEME_ID && metaAddress.length > 0) {
    decodeMetaAddress(metaAddress);
  }

  return toHex(encodeCall('registerKeys(uint256,bytes)', [uint256(BigInt(schemeId)), bytes(metaAddress)]));
}

/** Calldata for `stealthMetaAddressOf(address registrant, uint256 schemeId)`. */
export function encodeStealthMetaAddressOf(registrant: string | Uint8Array, schemeId: number = SCHEME_ID): Hex {
  return toHex(encodeCall('stealthMetaAddressOf(address,uint256)', [address(registrant), uint256(BigInt(schemeId))]));
}

/**
 * Decode the `eth_call` result of `stealthMetaAddressOf`. `null` for an empty entry, which a sender
 * MUST treat as unregistered. Anything else is validated as a schemeId 3 meta-address.
 */
export function decodeStealthMetaAddressResult(returnData: string | Uint8Array): MetaAddress | null {
  const data = typeof returnData === 'string' ? fromHex(returnData) : returnData;
  const value = decodeBytesAt(data, 0);

  return value.length === 0 ? null : decodeMetaAddress(value);
}

/** ERC-5564 metadata for a native ETH payment: view tag, `0xeeeeeeee`, `0xEeee...EEeE`, amount. */
export function nativeTransferMetadata(tag: number, amountWei: bigint): Uint8Array {
  return concatBytes(Uint8Array.of(tag), NATIVE_SELECTOR, NATIVE_TOKEN, bigIntToBytes(amountWei, 32));
}

/** ERC-5564 metadata for an ERC-20 payment: view tag, `transfer` selector, token, amount. */
export function erc20TransferMetadata(tag: number, token: string | Uint8Array, amount: bigint): Uint8Array {
  return concatBytes(Uint8Array.of(tag), ERC20_TRANSFER_SELECTOR, addressBytes20(token), bigIntToBytes(amount, 32));
}

export type AnnouncementLog = {
  schemeId: bigint;
  stealthAddress: Hex;
  caller: Hex;
  ephemeralPubKey: Uint8Array;
  metadata: Uint8Array;
};

function topicAddress(topic: string): Hex | null {
  const word = fromHex(topic);

  return word.length === 32 && word.slice(0, 12).every((byte) => byte === 0) ? checksumAddress(word.slice(12)) : null;
}

/**
 * Decode an `Announcement` log. `null` for any other event or a malformed log, so a log scan skips
 * it. This reads the log only: it does not check the scheme or the lengths (use `scanAnnouncement`).
 */
export function decodeAnnouncementLog(log: { topics: readonly string[]; data: string }): AnnouncementLog | null {
  try {
    if (log.topics.length !== 4 || log.topics[0]!.toLowerCase() !== ANNOUNCEMENT_TOPIC) {
      return null;
    }

    const data = fromHex(log.data);
    const stealthAddress = topicAddress(log.topics[2]!);
    const caller = topicAddress(log.topics[3]!);

    if (stealthAddress === null || caller === null) {
      return null;
    }

    return {
      schemeId: bytesToBigInt(fromHex(log.topics[1]!)),
      stealthAddress,
      caller,
      ephemeralPubKey: decodeBytesAt(data, 0),
      metadata: decodeBytesAt(data, 32),
    };
  } catch (error) {
    if (error instanceof StealthError) {
      return null;
    }

    throw error;
  }
}
