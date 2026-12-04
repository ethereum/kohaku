/** ENS forward resolution for plain ASCII names, enough to look up a recipient by name. */
import { keccak_256 } from '@noble/hashes/sha3.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';

import { encodeCall, uint256 } from './pq/abi.ts';
import { toHex } from './pq/bytes.ts';
import { checksumAddress, type Hex } from './scheme1.ts';
import { callOrEmpty, strip, type StealthReader } from './util.ts';

/** ENS registry, same address on Ethereum mainnet and Sepolia. */
export const ENS_REGISTRY: Hex = '0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e';

/** EIP-137 namehash. */
export function namehash(name: string): Hex {
  let node: Uint8Array = new Uint8Array(32);

  if (name) {
    const labels = name.split('.');

    for (let i = labels.length - 1; i >= 0; i--) {
      const buf = new Uint8Array(64);

      buf.set(node, 0);
      buf.set(keccak_256(utf8ToBytes(labels[i]!)), 32);
      node = keccak_256(buf);
    }
  }

  return toHex(node);
}

/**
 * Plain ASCII ENS names only (a to z, 0 to 9, hyphen, underscore), lowercased, which is already the
 * ENSIP-15 normal form for those characters. Other scripts and emoji throw instead of being
 * normalized wrongly: resolve those with a full ENS library and pass the address.
 */
export function normalizeEnsName(input: string): string {
  const name = input.trim().toLowerCase();

  if (name.length > 255 || !/^([a-z0-9_-]+\.)+[a-z0-9-]{2,}$/.test(name) || name.split('.').some((l) => l.length === 0 || l.length > 63)) {
    throw new Error('only plain ASCII ENS names like name.eth are supported, pass the 0x address for other names');
  }

  return name;
}

function addressFromWord(ret: string): Hex | null {
  const h = strip(ret);

  if (h.length < 64 || !/^0{24}[0-9a-fA-F]{40}/.test(h)) return null;

  const a = h.slice(24, 64);

  return /^0+$/.test(a) ? null : checksumAddress(a);
}

/**
 * Forward resolve an ENS name through the ENS registry and the name's resolver (`addr(bytes32)`).
 * Returns `null` when the name has no resolver or no address. Wildcard (ENSIP-10) and offchain
 * (CCIP-read) names are not resolved here.
 */
export async function resolveEnsName(reader: StealthReader, name: string, ensRegistry: Hex = ENS_REGISTRY): Promise<Hex | null> {
  const node = namehash(normalizeEnsName(name));
  const resolver = addressFromWord(await callOrEmpty(reader, ensRegistry, toHex(encodeCall('resolver(bytes32)', [uint256(BigInt(node))]))));

  if (resolver === null) return null;

  return addressFromWord(await callOrEmpty(reader, resolver, toHex(encodeCall('addr(bytes32)', [uint256(BigInt(node))]))));
}
