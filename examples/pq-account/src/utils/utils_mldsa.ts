import { shake128, shake256 } from "@noble/hashes/sha3.js";
import { genCrystals } from "@noble/post-quantum/_crystals.js";
import { ethers } from "ethers";

const RejectionSamplePoly = (
  rho: Uint8Array,
  i: number,
  j: number,
  N = 256,
  q = 8380417
): Int32Array => {
  const seed = new Uint8Array(rho.length + 2);

  seed.set(rho, 0);
  seed[rho.length] = j;
  seed[rho.length + 1] = i;

  const xof = shake128.create();

  xof.update(seed);

  const r = new Int32Array(N);
  let j_idx = 0;

  while (j_idx < N) {
    const buf = new Uint8Array(3 * 64);

    xof.xofInto(buf);

    for (let k = 0; j_idx < N && k <= buf.length - 3; k += 3) {
      let t = buf[k] | (buf[k + 1] << 8) | (buf[k + 2] << 16);

      t &= 0x7fffff;

      if (t < q) r[j_idx++] = t;
    }
  }

  return r;
};

export const recoverAhat = (
  rho: Uint8Array,
  K: number,
  L: number
): Int32Array[][] => {
  const A_hat: Int32Array[][] = [];

  for (let i = 0; i < K; i++) {
    const row: Int32Array[] = [];

    for (let j = 0; j < L; j++) {
      row.push(RejectionSamplePoly(rho, i, j));
    }
    A_hat.push(row);
  }

  return A_hat;
};

const N = 256;
const newPoly = (): Int32Array => new Int32Array(N);

// ML-DSA (FIPS 204) parameters: modulus q, dropped bits d of t, 256^-1 mod q and the 512th root of unity.
const Q = 8380417;
const D = 13;
const N_INV_MOD_Q = 8347681;
const ROOT_OF_UNITY = 1753;

const { NTT } = genCrystals({
  N,
  Q,
  F: N_INV_MOD_Q,
  ROOT_OF_UNITY,
  newPoly: (n: number): Int32Array => new Int32Array(n),
  isKyber: false,
  brvBits: 8, // log2(N)
});

const polyShiftl = (poly: Int32Array): Int32Array => {
  for (let i = 0; i < N; i++) poly[i] <<= D;

  return poly;
};

const polyDecode10Bits = (bytes: Uint8Array): Int32Array => {
  const n = 256;
  const poly = newPoly();
  let r = 0n;

  for (let i = 0; i < bytes.length; i++) r |= BigInt(bytes[i]) << BigInt(8 * i);

  const mask = (1 << 10) - 1;

  for (let i = 0; i < n; i++) {
    poly[i] = Number((r >> BigInt(i * 10)) & BigInt(mask));
  }

  return poly;
};

export const decodePublicKey = (
  publicKey: Uint8Array
): {
  rho: Uint8Array;
  t1: Int32Array[];
  tr: Uint8Array;
} => {
  const RHO_BYTES = 32;
  const K = 4;
  const T1_POLY_BYTES = 320;

  if (publicKey.length !== RHO_BYTES + K * T1_POLY_BYTES)
    throw new Error("Invalid publicKey length");

  const rho = publicKey.slice(0, RHO_BYTES);

  const t1: Int32Array[] = [];

  for (let i = 0; i < K; i++) {
    const offset = RHO_BYTES + i * T1_POLY_BYTES;
    const polyBytes = publicKey.slice(offset, offset + T1_POLY_BYTES);

    t1.push(polyDecode10Bits(polyBytes));
  }

  const tr = shake256(new Uint8Array(publicKey), { dkLen: 64 });

  return { rho, t1, tr };
};

export const compact_module_256 = (
  data: Int32Array[][],
  m: number
): bigint[][][] => {
  const res: bigint[][][] = [];

  for (const row of data) {
    const res0: bigint[][] = [];

    for (const p of row) {
      res0.push(compact_poly_256(p, m));
    }
    res.push(res0);
  }

  return res;
};

export const compact_poly_256 = (coeffs: Int32Array, m: number): bigint[] => {
  if (m >= 256) throw new Error("m must be less than 256");

  if ((coeffs.length * m) % 256 !== 0)
    throw new Error("Total bits must be divisible by 256");

  const a = Array.from(coeffs, (x) => {
    if (typeof x === "bigint") return x;

    if (typeof x === "number") return BigInt(Math.floor(x));

    throw new Error(`Element ${x} cannot be converted to BigInt`);
  });

  for (const elt of a) {
    if (elt >= 1n << BigInt(m))
      throw new Error(`Element ${elt} too large for ${m} bits`);
  }

  const n = (a.length * m) / 256;
  const b = new Array(n).fill(0n);

  for (let i = 0; i < a.length; i++) {
    const idx = Math.floor((i * m) / 256);
    const shift = BigInt((i % (256 / m)) * m);

    b[idx] |= a[i] << shift;
  }

  return b;
};

export const to_expanded_encoded_bytes = (publicKey: Uint8Array): string => {
  const decoded = decodePublicKey(publicKey);
  const { rho, tr } = decoded;
  // The on-chain verifier expects t1 * 2^d in the NTT domain.
  const t1 = decoded.t1.map((poly) => NTT.encode(polyShiftl(poly)));

  const A_hat = recoverAhat(rho, 4, 4);
  const A_hat_compact = compact_module_256(A_hat, 32);
  const A_hat_stringified = A_hat_compact.map((row) =>
    row.map((col) => col.map((val) => val.toString()))
  );

  const [t1_compact] = compact_module_256([t1], 32);
  const t1_stringified = t1_compact.map((row) =>
    row.map((val) => val.toString())
  );

  const abiCoder = ethers.AbiCoder.defaultAbiCoder();
  const aHatEncoded = abiCoder.encode(["uint256[][][]"], [A_hat_stringified]);
  const t1Encoded = abiCoder.encode(["uint256[][]"], [t1_stringified]);

  return abiCoder.encode(
    ["bytes", "bytes", "bytes"],
    [aHatEncoded, tr, t1Encoded]
  );
};
