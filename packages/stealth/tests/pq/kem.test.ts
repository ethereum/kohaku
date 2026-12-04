import { describe, expect, it } from 'vitest';

import { isValidEncapsulationKey, kemDecapsulate, kemEncapsulate, kemKeygen } from '../../src/pq/kem.ts';
import { acvp, b } from './vectors.ts';

describe('ML-KEM-768 wrapper against NIST ACVP (FIPS 203) cases', () => {
  it.each(acvp.keygen)('keyGen tcId $tcId: (d, z) gives the NIST ek', (row) => {
    expect(kemKeygen(b(row.d + row.z)).ek).toEqual(b(row.ek));
  });

  it.each(acvp.encapsulation)('encapsulation tcId $tcId: Encaps_internal(ek, m) gives c and k', (row) => {
    const { ct, ssPq } = kemEncapsulate(b(row.ek), b(row.m));

    expect(ct).toEqual(b(row.c));
    expect(ssPq).toEqual(b(row.k));
  });

  it.each(acvp.decapsulation)('decapsulation tcId $tcId ($reason): expanded dk gives k', (row) => {
    expect(kemDecapsulate(b(row.c), b(row.dk))).toEqual(b(row.k));
  });

  it.each(acvp.encapsulation_key_check)('encapsulationKeyCheck tcId $tcId ($reason)', (row) => {
    expect(isValidEncapsulationKey(b(row.ek))).toBe(row.testPassed);
  });

  it('refuses to encapsulate to a key that fails the check', () => {
    const bad = acvp.encapsulation_key_check.find((row) => !row.testPassed)!;

    expect(() => kemEncapsulate(b(bad.ek))).toThrow(/encapsulation key check/);
  });

  it('rejects keys and ciphertexts of the wrong length', () => {
    expect(isValidEncapsulationKey(new Uint8Array(1183))).toBe(false);
    expect(() => kemDecapsulate(new Uint8Array(1087), new Uint8Array(2400))).toThrow(/1088 bytes/);
    expect(() => kemKeygen(new Uint8Array(63))).toThrow(/64 bytes/);
  });
});
