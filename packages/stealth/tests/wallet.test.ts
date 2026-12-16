import { describe, expect, it } from 'vitest';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { bytesToHex } from '@noble/hashes/utils.js';

import {
  ANNOUNCEMENT_TOPIC,
  ANNOUNCER,
  addressOfPrivateKey,
  encodeMetaAddress,
  matchAnnouncements,
  planWithdrawal,
  prepareStealthPayment,
  scanForPayments,
  sendToMetaAddress,
  stealthPrivateKeyFor,
  type Hex,
  type StealthLog,
} from '../src/index.ts';
import { bytes as abiBytes, encodeArguments } from '../src/pq/abi.ts';
import { fromHex, toHex } from '../src/pq/bytes.ts';
import { deriveKeys } from '../src/pq/derive.ts';

const w = (h: string): string => h.replace(/^0x/, '').toLowerCase().padStart(64, '0');
const priv = (b: number): Uint8Array => new Uint8Array(32).fill(b);
const pubHex = (k: Uint8Array): Hex => `0x${bytesToHex(secp256k1.getPublicKey(k, true))}`;

const spend1 = priv(0xa1);
const view1 = priv(0xb2);
const meta1 = encodeMetaAddress({ spendingPublicKey: pubHex(spend1), viewingPublicKey: pubHex(view1) });
const pq = deriveKeys(new Uint8Array(32).fill(7));
const pqUri = `st:eth:${toHex(pq.metaAddress)}`;
const CALLER = '0x000000000000000000000000000000000000ca11';

/** The log the canonical Announcer emits for an `announce` call, rebuilt from the prepared calldata. */
function logFor(p: ReturnType<typeof prepareStealthPayment>, blockNumber = 1n): StealthLog {
  return {
    topics: [ANNOUNCEMENT_TOPIC, `0x${w(String(p.schemeId))}`, `0x${w(p.stealthAddress)}`, `0x${w(CALLER)}`],
    data: toHex(encodeArguments([abiBytes(fromHex(p.ephemeralPublicKey)), abiBytes(fromHex(p.metadata))])),
    blockNumber,
    transactionHash: `0x${'ab'.repeat(32)}`,
  };
}

describe('send to a meta-address', () => {
  it('scheme 1: one-time address, metadata and two transactions', () => {
    const p = prepareStealthPayment(meta1, 10n ** 15n);

    expect(p.schemeId).toBe(1);
    expect(p.transfer).toEqual({ to: p.stealthAddress, data: '0x', value: 10n ** 15n });
    expect(p.announce.to).toBe(ANNOUNCER);
    expect(p.announce.value).toBe(0n);
    expect(p.announce.data.slice(0, 10)).toBe('0x4d1f9583');
    expect(fromHex(p.ephemeralPublicKey).length).toBe(33);
    expect(p.metadata.slice(0, 4)).toBe(`0x${p.viewTag.toString(16).padStart(2, '0')}`);
    expect(p.metadata.slice(4, 12)).toBe('eeeeeeee');
  });

  it('scheme 3: 1121-byte ephemeral key, announced under schemeId 3', () => {
    const p = prepareStealthPayment(pqUri, 1n);

    expect(p.schemeId).toBe(3);
    expect(fromHex(p.ephemeralPublicKey).length).toBe(1121);
    expect(p.announce.data.slice(10, 74)).toBe(w('3'));
  });

  it('a fresh address every time', () => {
    const a = new Set(Array.from({ length: 8 }, () => prepareStealthPayment(pqUri, 1n).stealthAddress));

    expect(a.size).toBe(8);
  });

  it('rejects zero amounts and malformed meta-addresses', () => {
    expect(() => prepareStealthPayment(meta1, 0n)).toThrow();
    expect(() => prepareStealthPayment('st:eth:0x1234', 1n)).toThrow();
  });

  it('sendToMetaAddress sends the transfer, waits, then announces', async () => {
    const sent: { to: string; value: bigint }[] = [];
    const waited: string[] = [];
    const signer = { async sendTransaction(tx: { to: string; data: string; value: bigint }) { sent.push(tx);

 return `0x${String(sent.length).padStart(64, '0')}`; } };
    const r = await sendToMetaAddress(signer, pqUri, 5n, { waitForTransaction: async (h) => { waited.push(h); } });

    expect(sent.map((t) => t.to)).toEqual([r.stealthAddress, ANNOUNCER]);
    expect(sent[0]!.value).toBe(5n);
    expect(waited).toEqual([r.transferHash, r.announceHash]);
  });
});

describe('scan and withdraw', () => {
  const keys = {
    scheme1: { viewingPrivateKey: view1, spendingPublicKey: pubHex(spend1) },
    scheme3: { trackingKey: pq.trackingKey, metaAddress: pq.metaAddress },
  };
  const spendKeys = { scheme1: { spendingPrivateKey: spend1, viewingPrivateKey: view1 }, scheme3: { masterKey: pq.masterKey } };

  it('finds both schemes among noise and derives keys that control the addresses', () => {
    const mine1 = prepareStealthPayment(meta1, 1n);
    const mine3 = prepareStealthPayment(pqUri, 2n);
    const other = deriveKeys(new Uint8Array(32).fill(9));
    const noise = [
      prepareStealthPayment(encodeMetaAddress({ spendingPublicKey: pubHex(priv(3)), viewingPublicKey: pubHex(priv(4)) }), 1n),
      prepareStealthPayment(other.metaAddress, 1n),
    ];
    const logs = [...noise, mine1, mine3, mine3].map((p) => logFor(p));
    const found = matchAnnouncements(logs, keys);

    expect(found.map((m) => [m.schemeId, m.stealthAddress])).toEqual([[1, mine1.stealthAddress], [3, mine3.stealthAddress]]);

    for (const m of found) {
      expect(addressOfPrivateKey(stealthPrivateKeyFor(m, spendKeys))).toBe(m.stealthAddress);
    }
  });

  it.each([['scheme 1', meta1], ['scheme 3', pqUri]])('%s: a copied announcement with other metadata is visible, not silent', (_name, meta) => {
    const p = prepareStealthPayment(meta, 10n ** 15n);
    const real = logFor(p, 2n);
    const from = (log: StealthLog, caller: string): StealthLog => ({ ...log, topics: [...log.topics.slice(0, 3), `0x${w(caller)}`] });
    const fakeMetadata: Hex = `0x${p.metadata.slice(2, -64)}${w((10n ** 24n).toString(16))}`;
    const fake = from(logFor({ ...p, metadata: fakeMetadata }, 1n), '0x00000000000000000000000000000000000000ff');
    const found = matchAnnouncements([fake, real, real], keys);

    expect(found).toHaveLength(1);
    expect(found[0]!.metadata).toBe(fakeMetadata);
    expect(found[0]!.metadataConflict).toBe(true);
    expect(found[0]!.announcements.map((a) => [a.metadata, a.caller.toLowerCase(), a.blockNumber])).toEqual([
      [fakeMetadata, '0x00000000000000000000000000000000000000ff', 1n],
      [p.metadata, CALLER, 2n],
    ]);
    expect(addressOfPrivateKey(stealthPrivateKeyFor(found[0]!, spendKeys))).toBe(p.stealthAddress);

    // An exact replay adds nothing. The same metadata from another caller is listed, without a conflict.
    const [replayed] = matchAnnouncements([real, real], keys);
    const [relayed] = matchAnnouncements([real, from(real, '0x00000000000000000000000000000000000000ff')], keys);

    expect([replayed!.announcements.length, replayed!.metadataConflict]).toEqual([1, false]);
    expect([relayed!.announcements.length, relayed!.metadataConflict]).toEqual([2, false]);
  });

  it('a view-only scan never matches a tampered announcement', () => {
    const p = prepareStealthPayment(pqUri, 1n);
    const log = logFor(p);
    const tampered = { ...log, topics: [log.topics[0]!, log.topics[1]!, `0x${w('0x00000000000000000000000000000000000000ff')}`, log.topics[3]!] };

    expect(matchAnnouncements([tampered], keys)).toEqual([]);
  });

  it('refuses a key for the wrong match', () => {
    const p = prepareStealthPayment(pqUri, 1n);
    const [m] = matchAnnouncements([logFor(p)], keys);
    const wrong = deriveKeys(new Uint8Array(32).fill(9));

    expect(() => stealthPrivateKeyFor(m!, { scheme3: { masterKey: wrong.masterKey } })).toThrow();
    expect(() => stealthPrivateKeyFor(m!, {})).toThrow();
  });

  it('scanForPayments queries the Announcer per scheme in block chunks', async () => {
    const p1 = prepareStealthPayment(meta1, 1n);
    const p3 = prepareStealthPayment(pqUri, 1n);
    const all = [logFor(p1, 5n), logFor(p3, 25n)];
    const queries: { fromBlock?: bigint; toBlock?: bigint; topics?: (Hex | null)[] }[] = [];
    const reader = {
      async call(): Promise<Hex> { return '0x'; },
      async getLogs(f: { address?: Hex; topics?: (Hex | null)[]; fromBlock?: bigint; toBlock?: bigint }): Promise<StealthLog[]> {
        queries.push(f);
        expect(f.address).toBe(ANNOUNCER);

        return all.filter((l) => l.topics[1] === f.topics![1] && l.blockNumber! >= f.fromBlock! && l.blockNumber! <= f.toBlock!);
      },
    };
    const found = await scanForPayments(reader, keys, { fromBlock: 0n, toBlock: 29n, chunkSize: 10n });

    expect(queries.length).toBe(6);
    expect(found.map((m) => m.stealthAddress)).toEqual([p1.stealthAddress, p3.stealthAddress]);
    expect(found[1]!.blockNumber).toBe(25n);
    await expect(scanForPayments(reader, keys, { fromBlock: 5n, toBlock: 1n })).rejects.toThrow();
  });

  it('planWithdrawal sends balance minus 21000 * gasPrice by default', async () => {
    const reader = { async getBalance(): Promise<bigint> { return 10n ** 15n; }, async getGasPrice(): Promise<bigint> { return 2n * 10n ** 9n; } };
    const from = addressOfPrivateKey(priv(0x11));
    const to = addressOfPrivateKey(priv(0x22));
    const plan = await planWithdrawal(reader, { stealthAddress: from, to });

    expect(plan.fee).toBe(21_000n * 2n * 10n ** 9n);
    expect(plan.tx).toEqual({ to, value: 10n ** 15n - plan.fee, data: '0x', gasLimit: 21_000n, gasPrice: 2n * 10n ** 9n, type: 0 });
    await expect(planWithdrawal(reader, { stealthAddress: from, to: from })).rejects.toThrow();
    await expect(planWithdrawal({ ...reader, async getBalance() { return 1n; } }, { stealthAddress: from, to })).rejects.toThrow(/does not cover/);
  });
});

describe('planWithdrawal gas', () => {
  it('uses estimateGas when the reader has it, and an explicit gasLimit over both', async () => {
    const calls: unknown[] = [];
    const reader = {
      async getBalance(): Promise<bigint> { return 10n ** 15n; },
      async getGasPrice(): Promise<bigint> { return 1000n; },
      async estimateGas(c: unknown): Promise<bigint> { calls.push(c);

 return 204_600n; },
    };
    const from = addressOfPrivateKey(priv(0x11));
    const to = addressOfPrivateKey(priv(0x22));
    const est = await planWithdrawal(reader, { stealthAddress: from, to });

    expect(est.gasLimit).toBe(204_600n);
    expect(est.tx.value).toBe(10n ** 15n - 204_600n * 1000n);
    expect(calls).toEqual([{ from, to, value: '0x1' }]);

    const fixed = await planWithdrawal(reader, { stealthAddress: from, to, gasLimit: 30_000n });

    expect(fixed.gasLimit).toBe(30_000n);
    expect(calls.length).toBe(1);
  });
});
