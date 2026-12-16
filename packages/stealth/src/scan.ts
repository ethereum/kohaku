/**
 * Scan the canonical Announcer for payments to this wallet, with view-only keys: the scheme 1
 * viewing key, and the scheme 3 tracking key bound to its registered meta-address.
 */
import { toHex } from './pq/bytes.ts';
import { decodeAnnouncementLog } from './pq/contracts.ts';
import { decodeMetaAddress } from './pq/meta.ts';
import { bindScanner, scanAnnouncement, type Scanner } from './pq/scanner.ts';
import { ANNOUNCEMENT_TOPIC, ANNOUNCER, checkStealthAddress, checksumAddress, decodeAnnouncement, type Hex } from './scheme1.ts';
import { asBytes, word, type StealthLog, type StealthReader } from './util.ts';

export type ScanKeys = {
  /** Scheme 1: viewing private key and spending public key (view only, cannot spend). */
  scheme1?: { viewingPrivateKey: Uint8Array; spendingPublicKey: Hex };
  /** Scheme 3: the 96-byte tracking key and the registered meta-address it must belong to. */
  scheme3?: { trackingKey: Uint8Array; metaAddress: string | Uint8Array };
};

/** One announcement seen for a matched address. */
export type ObservedAnnouncement = { metadata: Hex; caller: Hex; blockNumber?: bigint; transactionHash?: string };

export type StealthMatch = {
  schemeId: 1 | 3;
  stealthAddress: Hex;
  ephemeralPublicKey: Hex;
  /** From the first announcement seen. Unauthenticated: take the amount and token from the chain, not from here. */
  metadata: Hex;
  caller: Hex;
  blockNumber?: bigint;
  transactionHash?: string;
  /** Scheme 3 only: the hybrid payment secret. Never hand it out together with the one-time key. */
  sharedSecret?: Uint8Array;
  /**
   * Every distinct (metadata, caller) pair seen for this address, in log order, the first included.
   * Anyone can copy a pending announcement, change the metadata after the view tag and land first.
   */
  announcements: ObservedAnnouncement[];
  /** True when the announcements for this address carry different metadata. Show no amount from metadata then. */
  metadataConflict: boolean;
};

type SingleMatch = Omit<StealthMatch, 'announcements' | 'metadataConflict'>;

type PreparedKeys = { scheme1?: ScanKeys['scheme1']; scanner?: Scanner };

function prepareKeys(keys: ScanKeys): PreparedKeys {
  const out: PreparedKeys = {};

  if (keys.scheme1) out.scheme1 = keys.scheme1;

  if (keys.scheme3) out.scanner = bindScanner(keys.scheme3.trackingKey, decodeMetaAddress(asBytes(keys.scheme3.metaAddress, 'meta-address')));

  return out;
}

function matchOne(log: StealthLog, keys: PreparedKeys): SingleMatch | null {
  const where = {
    ...(log.blockNumber === undefined ? {} : { blockNumber: log.blockNumber }),
    ...(log.transactionHash === undefined ? {} : { transactionHash: log.transactionHash }),
  };

  if (log.topics.length !== 4) return null;

  const schemeId = BigInt(log.topics[1]!);

  if (schemeId === 1n && keys.scheme1) {
    const a = decodeAnnouncement({ topics: [...log.topics], data: log.data });

    if (a === null) return null;

    const found = checkStealthAddress({ ...keys.scheme1, ephemeralPublicKey: a.ephemeralPublicKey, viewTag: a.viewTag, stealthAddress: a.stealthAddress });

    return found === null
      ? null
      : { schemeId: 1, stealthAddress: found, ephemeralPublicKey: a.ephemeralPublicKey, metadata: a.metadata, caller: a.caller, ...where };
  }

  if (schemeId === 3n && keys.scanner) {
    const a = decodeAnnouncementLog(log);

    if (a === null) return null;

    const m = scanAnnouncement(keys.scanner, { schemeId: 3, stealthAddress: a.stealthAddress, ephemeralPubKey: a.ephemeralPubKey, metadata: a.metadata });

    return m === null
      ? null
      : {
        schemeId: 3,
        stealthAddress: m.stealthAddress,
        ephemeralPublicKey: toHex(a.ephemeralPubKey),
        metadata: toHex(a.metadata),
        caller: a.caller,
        sharedSecret: m.sharedSecret,
        ...where,
      };
  }

  return null;
}

/**
 * Match already fetched Announcer logs against the keys. Pure, one match per stealth address. A
 * repeat of an address is not dropped silently: its metadata and caller go to `announcements`, and
 * `metadataConflict` says whether the metadata differs.
 */
export function matchAnnouncements(logs: Iterable<StealthLog>, keys: ScanKeys): StealthMatch[] {
  const prepared = prepareKeys(keys);
  const seen = new Map<string, { match: StealthMatch; pairs: Set<string> }>();
  const out: StealthMatch[] = [];

  for (const log of logs) {
    if (log.topics[0]?.toLowerCase() !== ANNOUNCEMENT_TOPIC) continue;

    const m = matchOne(log, prepared);

    if (m === null) continue;

    // Scheme 1 metadata keeps the hex case of the log.
    const metadata = m.metadata.toLowerCase();
    const pair = `${metadata}:${m.caller}`;
    const observed: ObservedAnnouncement = {
      metadata: m.metadata,
      caller: m.caller,
      ...(m.blockNumber === undefined ? {} : { blockNumber: m.blockNumber }),
      ...(m.transactionHash === undefined ? {} : { transactionHash: m.transactionHash }),
    };
    const known = seen.get(m.stealthAddress);

    if (known === undefined) {
      const match: StealthMatch = { ...m, announcements: [observed], metadataConflict: false };

      seen.set(m.stealthAddress, { match, pairs: new Set([pair]) });
      out.push(match);
    } else if (!known.pairs.has(pair)) {
      known.pairs.add(pair);
      known.match.announcements.push(observed);
      known.match.metadataConflict ||= metadata !== known.match.metadata.toLowerCase();
    }
  }

  return out;
}

export type ScanOptions = { fromBlock: bigint; toBlock: bigint; announcer?: Hex; chunkSize?: bigint };

/**
 * Fetch Announcer logs for the schemes the keys cover, in block chunks, and match them. The RPC
 * sees the block range and the Announcer, not the keys; use a private RPC or a light client if the
 * timing of the scan matters.
 */
export async function scanForPayments(reader: StealthReader, keys: ScanKeys, options: ScanOptions): Promise<StealthMatch[]> {
  const announcer = checksumAddress(options.announcer ?? ANNOUNCER);
  const chunk = options.chunkSize ?? 10_000n;

  if (chunk <= 0n || options.toBlock < options.fromBlock) throw new Error('bad block range');

  const schemes = [...(keys.scheme1 ? ['1'] : []), ...(keys.scheme3 ? ['3'] : [])];
  const logs: StealthLog[] = [];

  for (let from = options.fromBlock; from <= options.toBlock; from += chunk) {
    const to = from + chunk - 1n > options.toBlock ? options.toBlock : from + chunk - 1n;

    for (const s of schemes) {
      logs.push(...(await reader.getLogs({ address: announcer, topics: [ANNOUNCEMENT_TOPIC, word(s)], fromBlock: from, toBlock: to })));
    }
  }

  return matchAnnouncements(logs, keys);
}
