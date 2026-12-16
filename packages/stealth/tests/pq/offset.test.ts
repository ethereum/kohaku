import { describe, expect, it } from 'vitest';

import { toHex } from '../../src/pq/bytes.ts';
import { offsetBase, offsetFromBase, offsetFromSecret, viewTag } from '../../src/pq/offset.ts';
import { b, section1 } from './vectors.ts';

const rows = section1.vectors;

describe('ERC-8441 section 1 vectors: offset and view tag', () => {
  it('V1-01: H(ss) is SHA256(DS || ss), range checked', () => {
    const ss = b(rows['V1-01'].given.ss);

    expect(toHex(offsetBase(ss))).toBe(`0x${rows['V1-01'].expect.base}`);
    expect(offsetFromSecret(ss)).toBe(BigInt(`0x${rows['V1-01'].expect.offset}`));
  });

  it('V1-02: every digest is big-endian', () => {
    const offset = offsetFromSecret(b(rows['V1-02'].given.ss));

    expect(offset).toBe(BigInt(`0x${rows['V1-02'].expect.offset_big_endian}`));
    expect(offset).not.toBe(BigInt(`0x${rows['V1-02'].wrong.offset_little_endian}`));
  });

  it('V1-03: base = 0 fails', () => {
    expect(offsetFromBase(b(rows['V1-03'].given.base))).toBeNull();
  });

  it('V1-04: base = n fails and is not reduced mod n', () => {
    expect(offsetFromBase(b(rows['V1-04'].given.base))).toBeNull();
  });

  it('V1-05: base = n - 1 is valid', () => {
    expect(offsetFromBase(b(rows['V1-05'].given.base))).toBe(
      BigInt(`0x${rows['V1-05'].expect.offset}`),
    );
  });

  it('V1-07: view tag is one byte of its own digest', () => {
    const ss = b(rows['V1-07'].given.ss);

    expect(viewTag(ss)).toBe(parseInt(rows['V1-07'].expect.view_tag, 16));
    expect(rows['V1-07'].expect.view_tag_bytes).toBe(1);
  });

  it('rejects inputs of the wrong length', () => {
    expect(() => offsetFromBase(new Uint8Array(31))).toThrow(/32 bytes/);
    expect(() => viewTag(new Uint8Array(33))).toThrow(/32 bytes/);
  });
});
