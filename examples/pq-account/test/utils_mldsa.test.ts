import assert from "node:assert/strict";
import { test } from "node:test";

import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import { keccak256 } from "ethers";

import { to_expanded_encoded_bytes } from "../src/utils/utils_mldsa.ts";

// Seed 0x000102...1f.
const SEED = Uint8Array.from({ length: 32 }, (_, i) => i);

// keccak256 of the expanded key from the ETHDILITHIUM Python reference
// (packages/pq-account/lib/ETHDILITHIUM at e30f315), which the verifier's tests use:
//   python pythonref/prepare_pk_for_deployment.py NIST 000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f
const PYTHON_EXPANDED_KEY_HASH =
  "0x9e05c0cf73e289715897418542ca3d2e1960216ff2f0c4d497356ae0bd44dcf0";

test("to_expanded_encoded_bytes matches the Python reference encoding", () => {
  const { publicKey } = ml_dsa44.keygen(SEED);

  assert.equal(
    keccak256(to_expanded_encoded_bytes(publicKey)),
    PYTHON_EXPANDED_KEY_HASH
  );
});
