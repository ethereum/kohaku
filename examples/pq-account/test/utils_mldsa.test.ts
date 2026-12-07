import assert from "node:assert/strict";
import { test } from "node:test";

import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import { getBytes, keccak256 } from "ethers";

import { to_expanded_encoded_bytes } from "../src/utils/utils_mldsa.ts";

// keccak256 of the expanded key from the ETHDILITHIUM Python reference
// (packages/pq-account/lib/ETHDILITHIUM at e30f315), which the verifier's tests use:
//   python pythonref/prepare_pk_for_deployment.py NIST <seed>
const PYTHON_EXPANDED_KEY_HASHES = {
  "0x000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f":
    "0x9e05c0cf73e289715897418542ca3d2e1960216ff2f0c4d497356ae0bd44dcf0",
  "0x0000000000000000000000000000000000000000000000000000000000000000":
    "0xcba418dcfebcbab33e5b1befc4d25b2e44d7384e92011275e6e5d51653068f5d",
  "0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff":
    "0x75e9ecd24f7366f8fa77ec2df7800ceb3919b10934b105afebe741c25ad3bb3a",
  "0x7a3c91e5d2b84f06a1c3e5d7f9b1d3f5071b2d4f6a8c0e1325476981a3c5e7f9":
    "0xc20b5e3d557434436321718af634f632148e12ba15e6cc2eb82fd01b13cedf8b",
};

for (const [seed, expectedHash] of Object.entries(PYTHON_EXPANDED_KEY_HASHES)) {
  test(`to_expanded_encoded_bytes matches the Python reference for seed ${seed}`, () => {
    const { publicKey } = ml_dsa44.keygen(getBytes(seed));

    assert.equal(keccak256(to_expanded_encoded_bytes(publicKey)), expectedHash);
  });
}
