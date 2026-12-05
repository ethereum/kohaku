import { sha3_256 } from '@noble/hashes/sha3.js';
import { describe, expect, it } from 'vitest';

import { concatBytes, toHex, utf8ToBytes } from '../../src/pq/bytes.ts';
import { hybridCombine, type CombinerInput } from '../../src/pq/combiner.ts';
import { ecdhX } from '../../src/pq/curve.ts';
import { b, section2 } from './vectors.ts';

const rows = section2.vectors;
const parts = rows['V3-06'].given.parts;
const base: CombinerInput = {
  ssEc: b(parts.ss_ec),
  ssPq: b(parts.ss_pq),
  epk: b(parts.epk),
  ct: b(parts.ct),
  viewingPublicKey: b(parts.viewing_pk_ec),
  encapsulationKey: b(parts.ek),
};

describe('hybrid combiner (V3-04 to V3-07)', () => {
  it('V3-04: ss_ec is the 32-byte x-coordinate alone', () => {
    const { esk, viewing_pk_ec } = rows['V3-04'].given;
    const ssEc = ecdhX(b(esk), b(viewing_pk_ec));

    expect(toHex(ssEc)).toBe(`0x${rows['V3-04'].expect.ss_ec}`);
    expect(ssEc.length).toBe(rows['V3-04'].expect.length);
  });

  it('V3-05: DS is the first input, neither appended nor length-prefixed', () => {
    const given = rows['V3-05'].given;
    const ss = sha3_256(concatBytes(utf8ToBytes(given.domain_separator), b(given.ikm)));

    expect(toHex(ss)).toBe(`0x${rows['V3-05'].expect.ss}`);
  });

  it('V3-06: the IKM is exactly ss_ec || ss_pq || epk || ct || viewing_pk_ec || ek', () => {
    const ikm = concatBytes(base.ssEc, base.ssPq, base.epk, base.ct, base.viewingPublicKey, base.encapsulationKey);

    expect(toHex(ikm)).toBe(`0x${rows['V3-05'].given.ikm}`);
    expect(toHex(hybridCombine(base))).toBe(`0x${rows['V3-06'].expect.ss}`);
  });

  it('V3-06a: ct is bound in', () => {
    const given = rows['V3-06a'].given;
    const ssB = hybridCombine({ ...base, ct: b(given.ct_b) });

    expect(toHex(hybridCombine({ ...base, ct: b(given.ct_a) }))).toBe(`0x${rows['V3-06a'].expect.ss_a}`);
    expect(toHex(ssB)).toBe(`0x${rows['V3-06a'].expect.ss_b}`);
  });

  it('V3-06b: viewing_pk_ec is bound in', () => {
    const given = rows['V3-06b'].given;
    const ssB = hybridCombine({ ...base, viewingPublicKey: b(given.viewing_pk_ec_b) });

    expect(toHex(ssB)).toBe(`0x${rows['V3-06b'].expect.ss_b}`);
  });

  it('V3-07: epk is bound in, including its parity byte', () => {
    const given = rows['V3-07'].given;
    const ssB = hybridCombine({ ...base, epk: b(given.epk_parity_flipped) });

    expect(toHex(hybridCombine({ ...base, epk: b(given.epk) }))).toBe(`0x${rows['V3-07'].expect.ss_a}`);
    expect(toHex(ssB)).toBe(`0x${rows['V3-07'].expect.ss_b}`);
  });

  it('rejects a field of the wrong length instead of concatenating it', () => {
    expect(() => hybridCombine({ ...base, ct: base.ct.slice(1) })).toThrow(/1088 bytes/);
    expect(() => hybridCombine({ ...base, epk: concatBytes(base.epk, new Uint8Array(1)) })).toThrow(/33 bytes/);
  });
});
