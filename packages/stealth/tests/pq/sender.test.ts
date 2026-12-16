import { describe, expect, it } from 'vitest';

import { concatBytes, toHex } from '../../src/pq/bytes.ts';
import { checksumAddress } from '../../src/pq/curve.ts';
import { decodeMetaAddress, encodeMetaAddress } from '../../src/pq/meta.ts';
import { generateStealthAddress } from '../../src/pq/sender.ts';
import { deriveStealthAddress, deriveStealthKey } from '../../src/pq/stealth.ts';
import { acvp, b, section2 } from './vectors.ts';

const rows = section2.vectors;

/** V3-09's keys with the ek of ACVP encapsulation tcId 26: the recipient V3-06 to V3-08 use. */
function vectorRecipient(): Uint8Array {
  const keys = decodeMetaAddress(b(rows['V3-09'].expect.meta_address));
  const ek = b(acvp.encapsulation.find((row) => row.tcId === 26)!.ek);

  return encodeMetaAddress({ ...keys, encapsulationKey: ek });
}

describe('stealth key pair and address (V3-13, V3-16)', () => {
  const given = rows['V3-16'].given;
  const expected = rows['V3-16'].expect;

  it('V3-16: stealth_pk = spending_pk + H(ss)G gives the vector address', () => {
    expect(deriveStealthAddress(b(given.spending_pk), b(given.ss))).toBe(rows['V3-13'].expect.eip55);
    expect(deriveStealthAddress(b(given.spending_pk), b(given.ss))!.slice(2).toLowerCase()).toBe(expected.address);
  });

  it('V3-16: stealth_sk = (spending_sk + H(ss)) mod n', () => {
    expect(toHex(deriveStealthKey(b(given.spending_sk), b(given.ss))!)).toBe(`0x${expected.stealth_sk}`);
  });

  it('V3-16: the sum wraps mod n when spending_sk is near n', () => {
    const wrapped = deriveStealthKey(b(given.spending_sk_near_n), b(given.ss))!;

    expect(toHex(wrapped)).toBe(`0x${expected.near_n.stealth_sk}`);
  });

  it('V3-13: the address is keccak256 of the uncompressed key without its prefix, EIP-55 cased', () => {
    expect(checksumAddress(b(rows['V3-13'].expect.address))).toBe(rows['V3-13'].expect.eip55);
  });

  it('rejects an invalid spending key or a shared secret of the wrong length', () => {
    expect(() => deriveStealthKey(new Uint8Array(32), b(given.ss))).toThrow(/valid secp256k1 scalar/);
    expect(() => deriveStealthKey(b(given.spending_sk), new Uint8Array(31))).toThrow(/32 bytes/);
    expect(() => deriveStealthAddress(new Uint8Array(33), b(given.ss))).toThrow(/compressed secp256k1 point/);
  });
});

describe('sender (V3-08)', () => {
  const testing = {
    ephemeralSecretKey: b(rows['V3-04'].given.esk),
    encapsulationRandomness: b(acvp.encapsulation.find((row) => row.tcId === 26)!.m),
  };

  it('with the vector randomness gives the exact wire shape, view tag and address', () => {
    const generated = generateStealthAddress(vectorRecipient(), testing);
    const wire = rows['V3-08'];

    expect(toHex(generated.ephemeralPubKey)).toBe(`0x${wire.expect.ephemeralPubKey}`);
    expect(generated.ephemeralPubKey.length).toBe(wire.expect.ephemeralPubKey_bytes);
    expect(toHex(concatBytes(b(wire.given.epk), b(wire.given.ct)))).toBe(toHex(generated.ephemeralPubKey));
    expect(generated.viewTag).toBe(parseInt(wire.given.view_tag, 16));
    expect(generated.stealthAddress).toBe(rows['V3-13'].expect.eip55);
  });

  it('draws fresh randomness on every call', () => {
    const recipient = vectorRecipient();
    const first = generateStealthAddress(recipient);
    const second = generateStealthAddress(recipient);

    expect(first.ephemeralPubKey.length).toBe(1121);
    expect(first.ephemeralPubKey).not.toEqual(second.ephemeralPubKey);
    expect(first.stealthAddress).not.toBe(second.stealthAddress);
  });

  it('refuses a meta-address with an invalid encapsulation key', () => {
    expect(() => generateStealthAddress(b(rows['V3-19'].given.meta_address_invalid_ek))).toThrow(/encapsulation key check/);
  });

  it('rejects a bad ephemeral key or bad encapsulation randomness', () => {
    expect(() => generateStealthAddress(vectorRecipient(), { ...testing, ephemeralSecretKey: new Uint8Array(32) })).toThrow(/valid secp256k1 scalar/);
    expect(() => generateStealthAddress(vectorRecipient(), { ...testing, encapsulationRandomness: new Uint8Array(31) })).toThrow(/32 bytes/);
  });
});
