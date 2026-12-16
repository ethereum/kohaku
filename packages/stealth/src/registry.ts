/**
 * ERC-6538 registry: register and look up stealth meta-addresses, by address or ENS name, for
 * scheme 1 and ERC-8441 scheme 3. Lookups can also read the ERC-8441 section 4 commitment.
 *
 * Calldata builders are pure. The lookups only read, through any provider with `call` and
 * `getLogs` (the Kohaku `EthereumProvider` fits). Nothing here signs or sends.
 */
import { fromHex, toHex } from './pq/bytes.ts';
import { META_ADDRESS_LENGTH, SCHEME_ID as SCHEME_ID_PQ } from './pq/constants.ts';
import { encodeRegisterKeys as encodeRegisterKeysPq } from './pq/contracts.ts';
import { decodeBytesAt } from './pq/abi.ts';
import { decodeMetaAddress, metaAddressToUri } from './pq/meta.ts';
import { COMMITTED_TOPIC, decodeCommitmentResult, decodeCommittedLog, encodeCommitmentOf, verifyCommitment } from './commitments.ts';
import { normalizeEnsName, resolveEnsName } from './ens.ts';
import {
  REGISTRY,
  SCHEME_ID as SCHEME_ID_1,
  checksumAddress,
  encodeMetaAddress,
  encodeRegisterKeys,
  encodeStealthMetaAddressOf,
  parseMetaAddress,
  type Hex,
} from './scheme1.ts';
import { asBytes, callOrEmpty, word, type StealthReader, type TxRequest } from './util.ts';

/** Which scheme a meta-address belongs to, from its length: 66 bytes is scheme 1, 1250 bytes is scheme 3. */
export function schemeOfMetaAddress(metaAddress: string | Uint8Array): 1 | 3 {
  const len = asBytes(metaAddress, 'meta-address').length;

  if (len === 66) return SCHEME_ID_1 as 1;

  if (len === META_ADDRESS_LENGTH) return SCHEME_ID_PQ as 3;

  throw new Error(`a stealth meta-address is 66 bytes (scheme 1) or ${META_ADDRESS_LENGTH} bytes (scheme 3), got ${len}`);
}

// ------------------------------------------------------------------ register

/**
 * `registerKeys(schemeId, metaAddress)` on the canonical ERC-6538 registry. The scheme is read from
 * the length and the value is validated first (points, and the ML-KEM key for scheme 3).
 * A first scheme 3 registration writes 1250 bytes to state; `commitKeysTx` is the cheap alternative.
 */
export function registerKeysTx(metaAddress: string | Uint8Array, registry: Hex = REGISTRY): TxRequest {
  const scheme = schemeOfMetaAddress(metaAddress);
  const data = scheme === 1
    ? encodeRegisterKeys(toHex(asBytes(metaAddress, 'meta-address')), 1)
    : encodeRegisterKeysPq(asBytes(metaAddress, 'meta-address'), 3);

  return { to: checksumAddress(registry), data, value: 0n };
}

// ------------------------------------------------------------------ lookup

export type RegistryEntry =
  | { status: 'none' }
  | { status: 'invalid'; reason: string }
  | { status: 'ok'; schemeId: 1 | 3; metaAddress: string; source: 'registry' | 'commitment' };

export type LookupResult = {
  query: string;
  address: Hex;
  ensName?: string;
  scheme1: RegistryEntry;
  scheme3: RegistryEntry;
  /** Present when a commitments contract was given: the stored hash, and whether matching bytes were found. */
  commitment?: { value: Hex | null; verified: boolean };
};

export type LookupOptions = {
  registry?: Hex;
  ensRegistry?: Hex;
  /** Chain short name for the returned `st:` URIs. Default `eth`. */
  chain?: string;
  /** Also read the ERC-8441 section 4 commitment, and take the verified bytes from its log. */
  commitments?: { registry: Hex; fromBlock?: bigint; toBlock?: bigint };
};

function bytesReturn(ret: string): Uint8Array {
  const data = fromHex(ret);

  return data.length === 0 ? data : decodeBytesAt(data, 0);
}

function scheme1Entry(ret: string, chain: string): RegistryEntry {
  try {
    const value = bytesReturn(ret);

    if (value.length === 0) return { status: 'none' };

    return { status: 'ok', schemeId: 1, metaAddress: encodeMetaAddress(parseMetaAddress(toHex(value)), chain), source: 'registry' };
  } catch (error) {
    return { status: 'invalid', reason: (error as Error).message };
  }
}

function scheme3Entry(ret: string, chain: string): RegistryEntry {
  try {
    const value = bytesReturn(ret);

    if (value.length === 0) return { status: 'none' };

    return { status: 'ok', schemeId: 3, metaAddress: metaAddressToUri(decodeMetaAddress(value), chain), source: 'registry' };
  } catch (error) {
    return { status: 'invalid', reason: (error as Error).message };
  }
}

/**
 * Look up what an address or a plain ASCII ENS name has published: scheme 1 and scheme 3 in the
 * canonical registry, and optionally the scheme 3 commitment. Committed bytes are accepted only if
 * keccak256 matches the stored commitment and they pass the section 2.2 checks (section 4.2).
 * Throws when an ENS name does not resolve.
 */
export async function lookupMetaAddress(reader: StealthReader, query: string, options: LookupOptions = {}): Promise<LookupResult> {
  const registry = options.registry ?? REGISTRY;
  const chain = options.chain ?? 'eth';
  const q = query.trim();
  let address: Hex;
  let ensName: string | undefined;

  if (/^0x/i.test(q)) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(q)) throw new Error('an address is 0x followed by 40 hex digits');

    address = checksumAddress(q);
  } else {
    ensName = normalizeEnsName(q);

    const resolved = await resolveEnsName(reader, ensName, options.ensRegistry);

    if (resolved === null) throw new Error(`${ensName} does not resolve to an address`);

    address = resolved;
  }

  const [ret1, ret3] = await Promise.all([
    callOrEmpty(reader, registry, encodeStealthMetaAddressOf(address, 1)),
    callOrEmpty(reader, registry, encodeStealthMetaAddressOf(address, 3)),
  ]);
  const result: LookupResult = { query: q, address, scheme1: scheme1Entry(ret1, chain), scheme3: scheme3Entry(ret3, chain) };

  if (ensName !== undefined) result.ensName = ensName;

  if (options.commitments) {
    const c = options.commitments;
    const value = decodeCommitmentResult(await callOrEmpty(reader, c.registry, encodeCommitmentOf(address, SCHEME_ID_PQ)));

    result.commitment = { value, verified: false };

    if (value !== null) {
      const logs = await reader.getLogs({
        address: checksumAddress(c.registry),
        topics: [COMMITTED_TOPIC, word(address), word('3'), value],
        fromBlock: c.fromBlock ?? 0n,
        ...(c.toBlock === undefined ? {} : { toBlock: c.toBlock }),
      });

      for (const log of [...logs].reverse()) {
        const decoded = decodeCommittedLog(log);

        if (decoded === null || decoded.metaAddress.length === 0 || !verifyCommitment(decoded.metaAddress, value)) continue;

        try {
          const uri = metaAddressToUri(decodeMetaAddress(decoded.metaAddress), chain);

          result.commitment.verified = true;

          if (result.scheme3.status !== 'ok') result.scheme3 = { status: 'ok', schemeId: 3, metaAddress: uri, source: 'commitment' };

          break;
        } catch {
          // Bytes that hash right but fail the section 2.2 checks are never used.
        }
      }
    }
  }

  return result;
}

export type PickOptions = {
  /** Pay the scheme 1 entry even though the recipient published a scheme 3 one that is not usable. Default false. */
  allowClassicalFallback?: boolean;
};

/**
 * The meta-address a sender should pay from a lookup: scheme 3 when the sender supports it and the
 * recipient published one, otherwise scheme 1. `null` when neither is usable.
 *
 * Never downgrades silently: when the recipient published scheme 3 but it is not usable (an invalid
 * registry value, or a commitment without verified bytes), falling back to scheme 1 would give up
 * the hybrid privacy the recipient asked for, so this throws unless `allowClassicalFallback` is set.
 * A recipient who published nothing for scheme 3 is paid under scheme 1 as before.
 */
export function pickMetaAddress(result: LookupResult, prefer: 1 | 3 = 3, options: PickOptions = {}): string | null {
  const { scheme1, scheme3, commitment } = result;

  if (prefer === 1 && scheme1.status === 'ok') return scheme1.metaAddress;

  if (scheme3.status === 'ok') return scheme3.metaAddress;

  if (scheme1.status !== 'ok') return null;

  const published = scheme3.status === 'invalid' || (commitment !== undefined && commitment.value !== null);

  if (published && options.allowClassicalFallback !== true) {
    throw new Error('the recipient published a scheme 3 meta-address that is not usable; refusing to fall back to scheme 1');
  }

  return scheme1.metaAddress;
}
