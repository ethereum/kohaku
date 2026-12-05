import { describe, expect, it } from 'vitest';

import { toHex } from '../../src/pq/bytes.ts';
import { deriveKeygenSeed, deriveKeys, SCHEME_NAME } from '../../src/pq/derive.ts';
import { generateKeys } from '../../src/pq/keys.ts';

const MASTER = new Uint8Array(32).fill(0xa5);

/**
 * Golden values from `keygen_seed_golden` in namnc/pq-stealth-scheme3-public (crates/core/src/lib.rs),
 * the derivation `kohaku-stealth` uses. Not ERC vectors.
 */
describe('keygen seed derivation, compatible with the Rust crates', () => {
  it('matches the reference for schemeId 3, index 0, 128 bytes', () => {
    expect(toHex(deriveKeygenSeed(MASTER, 3, SCHEME_NAME, 0, 128))).toBe(
      '0x' +
        '42bd3c7fd29ccc42e9f8a655995fbfd4699b7f53daf62c9142f591908ccbb03d' +
        'a9c53cfc18d95955ed3222013bce036a8e6d2fe790d614f3ab86b8cb187c4b89' +
        '447412f0c3d2978d6b1c1b1830907c82c214f889af40478f2b84efe79e9d15e1' +
        'a4cb056acf428e47138a6520c4494ec7b3c244082e7d31f44ad1f24327a2fd6c',
    );
  });

  it('matches the reference fixture scheme (id 42, 96 bytes) and binds the scheme name', () => {
    expect(toHex(deriveKeygenSeed(MASTER, 42, 'test fixture alpha', 0, 96))).toBe(
      '0x' +
        '1941630080a71bb7c09dfe4650744dae8559f0575157b231f299447b5c6b5a0e' +
        'b97aa68ce3627fa5a37d558589bb5bce06b2a19fe50406a0e2ac900221769c23' +
        '66d5d279a64c4c7a0ab0b2f5d6eb1fc63c7b5d33bdba8d4fdc21607eec2c3100',
    );
    expect(toHex(deriveKeygenSeed(MASTER, 42, 'test fixture', 0, 96))).toBe(
      '0x' +
        '15a110fc06e7df246fef74d361b7418e43bd358edbfd29d38538756b5f070749' +
        '9a9b2812dac3a86a42a289ebc1df9ac9d632842ce3e5e8edd20870d5a81c37c6' +
        'beb2ad3423d5b4912a332a4128677ff9ce118ca7594af5c721a469dd8fc77684',
    );
  });

  it('deriveKeys is generateKeys on that seed, and the index moves the keys', () => {
    const seed = deriveKeygenSeed(MASTER, 3, SCHEME_NAME, 0, 128);
    const first = deriveKeys(MASTER);

    expect(first.keygenIndex).toBe(0);
    expect(first.metaAddress).toEqual(generateKeys(seed).metaAddress);
    expect(deriveKeys(MASTER, 1).metaAddress).not.toEqual(first.metaAddress);
    expect(deriveKeys(MASTER, 1).keygenIndex).toBe(1);
  });

  it('rejects a master that is not 32 bytes and an impossible length', () => {
    expect(() => deriveKeygenSeed(new Uint8Array(31), 3, SCHEME_NAME, 0, 128)).toThrow(/32 bytes/);
    expect(() => deriveKeygenSeed(MASTER, 3, SCHEME_NAME, 0, 0)).toThrow(/length/);
  });
});
