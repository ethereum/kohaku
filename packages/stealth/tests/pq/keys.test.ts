import { describe, expect, it } from 'vitest';

import { concatBytes, toHex } from '../../src/pq/bytes.ts';
import { generateKeys, generateRandomKeys } from '../../src/pq/keys.ts';
import { decodeMetaAddress, encodeMetaAddress, metaAddressToUri, parseMetaAddressUri } from '../../src/pq/meta.ts';
import { b, section2 } from './vectors.ts';

const rows = section2.vectors;
const SEED = b(rows['V3-01'].given.seeds['128']);

describe('keys and seeds (V3-01, V3-02, V3-09, V3-10)', () => {
  it('V3-09: keygen is deterministic and matches the vector', () => {
    const expected = rows['V3-09'].expect;
    const first = generateKeys(SEED);
    const again = generateKeys(SEED);

    expect(first).toEqual(again);
    expect(toHex(first.metaAddress)).toBe(`0x${expected.meta_address}`);
    expect(first.metaAddress.length).toBe(expected.meta_address_bytes);
    expect(toHex(first.metaAddress.slice(0, 33))).toBe(`0x${expected.spending_pk}`);
    expect(toHex(first.metaAddress.slice(33, 66))).toBe(`0x${expected.viewing_pk_ec}`);
    expect(toHex(first.trackingKey)).toBe(`0x${expected.tracking}`);
    expect(first.trackingKey.length).toBe(expected.tracking_bytes);
    expect(toHex(first.masterKey)).toBe(`0x${expected.master}`);
  });

  it('V3-01: a seed of 96 or 127 bytes is an error, never padded or truncated', () => {
    expect(() => generateKeys(b(rows['V3-01'].given.seeds['96']))).toThrow(/128 bytes/);
    expect(() => generateKeys(b(rows['V3-01'].given.seeds['127']))).toThrow(/128 bytes/);
  });

  it('V3-02: spending_seed equal to viewing_ec_seed, d or z is an error', () => {
    const { spending_seed, delegated_objects_by_component: delegated } = rows['V3-02'].given;

    for (const component of [delegated.viewing_ec_seed, delegated.d, delegated.z]) {
      expect(() => generateKeys(b(spending_seed + component))).toThrow(/must differ/);
    }
  });

  it('V3-02a: with no equal component keygen succeeds', () => {
    const { spending_seed, delegated } = rows['V3-02a'].given;

    expect(generateKeys(b(spending_seed + delegated)).metaAddress.length).toBe(1250);
  });

  it('V3-10: spending seed 0 and n are errors, n - 1 is accepted, viewing seed 0 is an error', () => {
    const seeds = rows['V3-10'].given.seeds;

    expect(() => generateKeys(b(seeds.spending_seed_0))).toThrow(/valid scalar/);
    expect(() => generateKeys(b(seeds.spending_seed_n))).toThrow(/valid scalar/);
    expect(generateKeys(b(seeds.spending_seed_n_minus_1)).masterKey).toEqual(b(seeds.spending_seed_n_minus_1.slice(0, 64)));
    expect(() => generateKeys(b(seeds.viewing_ec_seed_0))).toThrow(/valid scalar/);
  });

  it('random keys come out valid and different each time', () => {
    const one = generateRandomKeys();
    const two = generateRandomKeys();

    expect(one.metaAddress).not.toEqual(two.metaAddress);
    expect(generateKeys(one.seed).metaAddress).toEqual(one.metaAddress);
  });
});

describe('meta-address (V3-03, V3-11, V3-12, V3-19)', () => {
  const valid = rows['V3-11'].given.meta_addresses['1250'];

  it('round-trips through bytes and the st: text form', () => {
    const meta = decodeMetaAddress(b(valid));

    expect(encodeMetaAddress(meta)).toEqual(b(valid));
    expect(metaAddressToUri(meta)).toBe(`st:eth:0x${valid}`);
    expect(parseMetaAddressUri(`st:eth:0x${valid}`)).toEqual(meta);
    expect(parseMetaAddressUri(valid)).toEqual(meta);
  });

  it('V3-11: lengths 1249 and 1251 are errors, 1250 is accepted', () => {
    const lengths = rows['V3-11'].given.meta_addresses;

    expect(() => decodeMetaAddress(b(lengths['1249']))).toThrow(/1250 bytes/);
    expect(() => decodeMetaAddress(b(lengths['1251']))).toThrow(/1250 bytes/);
    expect(decodeMetaAddress(b(lengths['1250'])).encapsulationKey.length).toBe(1184);
  });

  it('V3-03: a compact 0x05 tag on the viewing key is an error at decode', () => {
    expect(() => decodeMetaAddress(b(rows['V3-03'].given.meta_address))).toThrow(/compressed secp256k1 point/);
  });

  it('V3-12: a viewing key with x = 5 (not on the curve) is an error at decode', () => {
    const given = rows['V3-12'].given;

    expect(() => decodeMetaAddress(b(given.meta_address_nonpoint))).toThrow(/compressed secp256k1 point/);
    expect(decodeMetaAddress(b(given.meta_address_valid)).viewingPublicKey).toEqual(b(given.viewing_pk_ec_valid));
  });

  it('V3-19: an ek that fails the FIPS 203 check is an error, the valid one is accepted', () => {
    const given = rows['V3-19'].given;

    expect(() => decodeMetaAddress(b(given.meta_address_invalid_ek))).toThrow(/encapsulation key check/);
    expect(decodeMetaAddress(b(given.meta_address_valid_ek)).encapsulationKey.length).toBe(1184);
  });

  it('rejects a schemeId 1 meta-address (66 bytes) instead of reading it as two keys', () => {
    const scheme1 = concatBytes(b(rows['V3-09'].expect.spending_pk), b(rows['V3-09'].expect.viewing_pk_ec));

    expect(() => decodeMetaAddress(scheme1)).toThrow(/1250 bytes/);
    expect(() => parseMetaAddressUri(`st:eth:${toHex(scheme1)}`)).toThrow(/1250 bytes/);
  });
});
