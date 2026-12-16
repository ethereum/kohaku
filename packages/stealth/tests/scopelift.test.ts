import { describe, expect, it } from 'vitest';
import { hexToBytes } from '@noble/hashes/utils.js';

import { addressOfPrivateKey, checkStealthAddress, computeStealthKey, generateStealthAddress, parseMetaAddress } from '../src/index.ts';
import scopelift from './vectors/scopelift-scheme1.json' with { type: 'json' };

const b = (h: string): Uint8Array => hexToBytes(h.slice(2));

describe('scheme 1 interop with the ScopeLift stealth-address-sdk', () => {
  it.each(scopelift.vectors.map((v, i) => [i, v] as const))('vector %i: same address, view tag and stealth key', (_, v) => {
    const g = generateStealthAddress(v.metaAddress, b(v.ephemeralPrivateKey));

    expect(g).toEqual({ stealthAddress: v.stealthAddress, ephemeralPublicKey: v.ephemeralPublicKey, viewTag: v.viewTag });

    const { spendingPublicKey } = parseMetaAddress(v.metaAddress);

    expect(checkStealthAddress({ viewingPrivateKey: b(v.viewingPrivateKey), spendingPublicKey, ...g })).toBe(v.stealthAddress);

    const key = computeStealthKey({ spendingPrivateKey: b(v.spendingPrivateKey), viewingPrivateKey: b(v.viewingPrivateKey), ephemeralPublicKey: v.ephemeralPublicKey });

    expect(`0x${Buffer.from(key).toString('hex')}`).toBe(v.stealthPrivateKey);
    expect(addressOfPrivateKey(key)).toBe(v.stealthAddress);
  });
});
