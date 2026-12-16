import { describe, expect, it } from 'vitest';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';

import {
  COMMITMENTS_SEPOLIA,
  COMMITTED_TOPIC,
  ENS_REGISTRY,
  REGISTRY,
  commitKeysTx,
  commitmentOfBytes,
  decodeCommitmentResult,
  decodeCommittedLog,
  encodeCommitHash,
  encodeCommitKeys,
  encodeCommitmentOf,
  encodeMetaAddress,
  lookupMetaAddress,
  namehash,
  normalizeEnsName,
  pickMetaAddress,
  registerKeysTx,
  resolveEnsName,
  schemeOfMetaAddress,
  verifyCommitment,
  type Hex,
  type StealthLog,
  type StealthReader,
} from '../src/index.ts';
import { generateKeys } from '../src/pq/keys.ts';
import { encodeArguments, bytes as abiBytes, uint256 } from '../src/pq/abi.ts';
import { toHex } from '../src/pq/bytes.ts';

const sel = (sig: string): string => bytesToHex(keccak_256(utf8ToBytes(sig)).slice(0, 4));
const w = (h: string): string => h.replace(/^0x/, '').toLowerCase().padStart(64, '0');
const abiBytesReturn = (value: Uint8Array): Hex => toHex(encodeArguments([abiBytes(value)]));

const seed = new Uint8Array(128).map((_, i) => (i * 7 + 1) % 251);
const pq = generateKeys(seed);
const pqUri = `st:eth:${toHex(pq.metaAddress)}`;
const pub = (b: number): string => bytesToHex(secp256k1.getPublicKey(new Uint8Array(32).fill(b), true));
const meta1 = encodeMetaAddress({ spendingPublicKey: `0x${pub(0xa1)}`, viewingPublicKey: `0x${pub(0xb2)}` });

const ALICE = '0x00000000000000000000000000000000000a11ce';
const RESOLVER = '0x0000000000000000000000000000000000005e50';

/** In-memory registry, commitments contract and ENS, answering eth_call by selector. */
function fakeChain(state: { scheme1?: Uint8Array; scheme3?: Uint8Array; commitment?: Uint8Array; logs?: StealthLog[]; ens?: Record<string, string> }): StealthReader & { calls: number } {
  const reader = {
    calls: 0,
    async call({ to, input }: { to: Hex; input?: Hex }): Promise<Hex> {
      reader.calls++;

      const data = (input ?? '0x').slice(2);
      const s = data.slice(0, 8);

      if (to.toLowerCase() === REGISTRY.toLowerCase() && s === sel('stealthMetaAddressOf(address,uint256)')) {
        const who = `0x${data.slice(32, 72)}`;
        const scheme = BigInt(`0x${data.slice(72, 136)}`);
        const value = who === ALICE ? (scheme === 1n ? state.scheme1 : scheme === 3n ? state.scheme3 : undefined) : undefined;

        return abiBytesReturn(value ?? new Uint8Array());
      }

      if (to.toLowerCase() === COMMITMENTS_SEPOLIA.toLowerCase() && s === sel('commitmentOf(address,uint256)')) {
        const who = `0x${data.slice(32, 72)}`;

        return toHex(who === ALICE && state.commitment ? state.commitment : new Uint8Array(32));
      }

      if (to.toLowerCase() === ENS_REGISTRY.toLowerCase() && s === sel('resolver(bytes32)')) {
        const node = `0x${data.slice(8, 72)}`;

        return `0x${w(state.ens?.[node] ? RESOLVER : '0')}`;
      }

      if (to.toLowerCase() === RESOLVER && s === sel('addr(bytes32)')) {
        const node = `0x${data.slice(8, 72)}`;

        return `0x${w(state.ens?.[node] ?? '0')}`;
      }

      return '0x';
    },
    async getLogs(filter: { address?: Hex; topics?: (Hex | null)[] }): Promise<StealthLog[]> {
      return (state.logs ?? []).filter((log) => (filter.topics ?? []).every((t, i) => t === null || log.topics[i]?.toLowerCase() === t.toLowerCase()));
    },
  };

  return reader;
}

function committedLog(registrant: string, value: Uint8Array, commitment: Hex = commitmentOfBytes(value)): StealthLog {
  return {
    topics: [COMMITTED_TOPIC, `0x${w(registrant)}`, `0x${w('3')}`, commitment],
    data: toHex(encodeArguments([abiBytes(value)])),
    blockNumber: 1n,
  };
}

describe('ERC-6538 register', () => {
  it('picks the scheme from the meta-address length', () => {
    expect(schemeOfMetaAddress(meta1)).toBe(1);
    expect(schemeOfMetaAddress(pqUri)).toBe(3);
    expect(schemeOfMetaAddress(pq.metaAddress)).toBe(3);
    expect(() => schemeOfMetaAddress('0x1234')).toThrow(/66 bytes/);
  });

  it('scheme 1 registerKeys calldata on the canonical registry', () => {
    const tx = registerKeysTx(meta1);

    expect(tx.to).toBe(REGISTRY);
    expect(tx.value).toBe(0n);
    expect(tx.data.slice(2, 10)).toBe(sel('registerKeys(uint256,bytes)'));
    expect(tx.data.slice(10, 74)).toBe(w('1'));
    expect(tx.data.slice(74, 138)).toBe(w('40'));
    expect(BigInt(`0x${tx.data.slice(138, 202)}`)).toBe(66n);
  });

  it('scheme 3 registerKeys calldata carries all 1250 bytes and validates them', () => {
    const tx = registerKeysTx(pqUri);

    expect(tx.data.slice(10, 74)).toBe(w('3'));
    expect(BigInt(`0x${tx.data.slice(138, 202)}`)).toBe(1250n);
    expect(tx.data.slice(202, 202 + 2500)).toBe(toHex(pq.metaAddress).slice(2));

    const broken = pq.metaAddress.slice();

    broken[0] = 0x05;
    expect(() => registerKeysTx(broken)).toThrow();
  });
});

describe('ERC-8441 section 4 commitment', () => {
  it('commitKeys stores keccak256 of the bytes and validates scheme 3 values', () => {
    const tx = commitKeysTx(pqUri);

    expect(tx.to).toBe(COMMITMENTS_SEPOLIA);
    expect(tx.data.slice(2, 10)).toBe(sel('commitKeys(uint256,bytes)'));
    expect(tx.data.slice(10, 74)).toBe(w('3'));
    expect(commitmentOfBytes(pq.metaAddress)).toBe(toHex(keccak_256(pq.metaAddress)));
    expect(() => encodeCommitKeys(new Uint8Array(1250))).toThrow();
    expect(() => encodeCommitKeys('0x')).toThrow(/encodeCommitHash/);
  });

  it('commitHash and commitmentOf calldata', () => {
    const c = commitmentOfBytes(pq.metaAddress);

    expect(encodeCommitHash(c)).toBe(`0x${sel('commitHash(uint256,bytes32)')}${w('3')}${c.slice(2)}`);
    expect(encodeCommitmentOf(ALICE)).toBe(`0x${sel('commitmentOf(address,uint256)')}${w(ALICE)}${w('3')}`);
    expect(() => encodeCommitHash('0x1234')).toThrow(/32 bytes/);
  });

  it('decodes commitmentOf results and verifies bytes against the commitment', () => {
    expect(decodeCommitmentResult(toHex(new Uint8Array(32)))).toBeNull();

    const c = commitmentOfBytes(pq.metaAddress);

    expect(decodeCommitmentResult(c)).toBe(c);
    expect(verifyCommitment(pq.metaAddress, c)).toBe(true);
    expect(verifyCommitment(pq.metaAddress.slice(1), c)).toBe(false);
    expect(() => decodeCommitmentResult('0x00')).toThrow();
  });

  it('decodes StealthMetaAddressCommitted logs', () => {
    const log = decodeCommittedLog(committedLog(ALICE, pq.metaAddress));

    expect(log?.registrant.toLowerCase()).toBe(ALICE);
    expect(log?.schemeId).toBe(3n);
    expect(toHex(log!.metaAddress)).toBe(toHex(pq.metaAddress));
    expect(decodeCommittedLog({ topics: [COMMITTED_TOPIC], data: '0x' })).toBeNull();
  });

  it('the topic is the event signature hash', () => {
    expect(COMMITTED_TOPIC).toBe('0xf53bd9aa4c2f4ea996626bd58e30095ed26efe2047393045148bc0009243c354');
  });
});

describe('ENS', () => {
  it('namehash matches EIP-137', () => {
    expect(namehash('')).toBe(`0x${'0'.repeat(64)}`);
    expect(namehash('eth')).toBe('0x93cdeb708b7545dc668eb9280176169d1c33cfd8ed6f04690a0bcc88a93fc4ae');
    expect(namehash('foo.eth')).toBe('0xde9b09fd7c5f901e23a3f19fecc54828e9c848539801e86591bd9801b019f84f');
  });

  it('accepts plain ASCII names only', () => {
    expect(normalizeEnsName(' Vitalik.ETH ')).toBe('vitalik.eth');
    expect(() => normalizeEnsName('nope')).toThrow();
    expect(() => normalizeEnsName('caf\u00e9.eth')).toThrow();
  });

  it('resolves through the registry and the resolver', async () => {
    const chain = fakeChain({ ens: { [namehash('alice.eth')]: ALICE } });

    expect((await resolveEnsName(chain, 'alice.eth'))?.toLowerCase()).toBe(ALICE);
    expect(await resolveEnsName(chain, 'bob.eth')).toBeNull();
  });
});

describe('lookupMetaAddress', () => {
  const m1 = new Uint8Array(Buffer.from(meta1.slice('st:eth:0x'.length), 'hex'));

  it('reads scheme 1 and scheme 3 for an address', async () => {
    const r = await lookupMetaAddress(fakeChain({ scheme1: m1, scheme3: pq.metaAddress }), ALICE);

    expect(r.scheme1).toEqual({ status: 'ok', schemeId: 1, metaAddress: meta1, source: 'registry' });
    expect(r.scheme3).toEqual({ status: 'ok', schemeId: 3, metaAddress: pqUri, source: 'registry' });
    expect(pickMetaAddress(r)).toBe(pqUri);
    expect(pickMetaAddress(r, 1)).toBe(meta1);
  });

  it('looks up by ENS name', async () => {
    const r = await lookupMetaAddress(fakeChain({ scheme1: m1, ens: { [namehash('alice.eth')]: ALICE } }), 'alice.eth');

    expect(r.ensName).toBe('alice.eth');
    expect(r.address.toLowerCase()).toBe(ALICE);
    expect(r.scheme1.status).toBe('ok');
    expect(r.scheme3.status).toBe('none');
    expect(pickMetaAddress(r)).toBe(meta1);
    await expect(lookupMetaAddress(fakeChain({}), 'nobody.eth')).rejects.toThrow(/does not resolve/);
  });

  it('flags invalid registry values instead of returning them', async () => {
    const r = await lookupMetaAddress(fakeChain({ scheme1: new Uint8Array(66), scheme3: new Uint8Array(32).fill(1) }), ALICE);

    expect(r.scheme1.status).toBe('invalid');
    expect(r.scheme3.status).toBe('invalid');
    expect(pickMetaAddress(r)).toBeNull();
  });

  it('refuses to fall back to scheme 1 when the published scheme 3 entry is invalid', async () => {
    const r = await lookupMetaAddress(fakeChain({ scheme1: m1, scheme3: pq.metaAddress.slice(0, 1249) }), ALICE);

    expect(r.scheme3.status).toBe('invalid');
    expect(() => pickMetaAddress(r)).toThrow(/refusing to fall back/);
    expect(pickMetaAddress(r, 3, { allowClassicalFallback: true })).toBe(meta1);
    expect(pickMetaAddress(r, 1)).toBe(meta1);
  });

  it('refuses to fall back to scheme 1 when a commitment has no verified bytes', async () => {
    const commitments = { registry: COMMITMENTS_SEPOLIA };
    const r = await lookupMetaAddress(fakeChain({ scheme1: m1, commitment: keccak_256(pq.metaAddress), logs: [] }), ALICE, { commitments });

    expect(r.scheme3.status).toBe('none');
    expect(() => pickMetaAddress(r)).toThrow(/refusing to fall back/);
    expect(pickMetaAddress(r, 3, { allowClassicalFallback: true })).toBe(meta1);

    const nothing = await lookupMetaAddress(fakeChain({ scheme1: m1 }), ALICE, { commitments });

    expect(nothing.commitment).toEqual({ value: null, verified: false });
    expect(pickMetaAddress(nothing)).toBe(meta1);
  });

  it('takes scheme 3 from a verified commitment log', async () => {
    const commitment = keccak_256(pq.metaAddress);
    const chain = fakeChain({ commitment, logs: [committedLog(ALICE, pq.metaAddress)] });
    const r = await lookupMetaAddress(chain, ALICE, { commitments: { registry: COMMITMENTS_SEPOLIA } });

    expect(r.commitment).toEqual({ value: toHex(commitment), verified: true });
    expect(r.scheme3).toEqual({ status: 'ok', schemeId: 3, metaAddress: pqUri, source: 'commitment' });
  });

  it('rejects committed bytes that do not hash to the commitment', async () => {
    const other = generateKeys(seed.map((b) => (b + 3) % 251)).metaAddress;
    const commitment = keccak_256(pq.metaAddress);
    const forged = committedLog(ALICE, other, toHex(commitment));
    const r = await lookupMetaAddress(fakeChain({ commitment, logs: [forged] }), ALICE, { commitments: { registry: COMMITMENTS_SEPOLIA } });

    expect(r.commitment).toEqual({ value: toHex(commitment), verified: false });
    expect(r.scheme3.status).toBe('none');
  });

  it('uses the 32-byte word encoding for uint256 values', () => {
    expect(toHex(encodeArguments([uint256(3n)]))).toBe(`0x${w('3')}`);
  });
});
