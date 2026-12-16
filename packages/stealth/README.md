# @kohaku-eth/stealth

ERC-5564 stealth addresses for Kohaku wallets:

- scheme 1 (secp256k1 with view tags), interoperable with the ScopeLift SDK
- [ERC-8441](https://eips.ethereum.org/EIPS/eip-8441) scheme 3, hybrid ML-KEM-768 and secp256k1, so the announcement layer stays private against a quantum adversary
- the [ERC-6538](https://eips.ethereum.org/EIPS/eip-6538) registry: register, and look up by address or ENS name
- the ERC-8441 section 4 registry commitment (`commitKeys`): keccak256 of the 1250-byte scheme 3 meta-address in one slot, the bytes in a log
- the wallet flow on top: send to a meta-address, scan, withdraw

A stealth address hides one thing: that the receiving address belongs to the recipient. The sender, the amount and the timing stay public. Spending stays on secp256k1, so scheme 3 protects discovery, not spending.

Not audited. Dependencies: `@noble/curves`, `@noble/hashes`, `@noble/post-quantum`. No key storage. Reads go through any provider with `call` and `getLogs` (the Kohaku `EthereumProvider` fits), and the host wallet signs.

## Wallet flow

```ts
import {
  commitKeysTx, lookupMetaAddress, pickMetaAddress, planWithdrawal, registerKeysTx,
  scanForPayments, sendToMetaAddress, stealthPrivateKeyFor, COMMITMENTS_SEPOLIA,
} from '@kohaku-eth/stealth';
import { deriveKeys } from '@kohaku-eth/stealth/pq';

// Recipient: scheme 3 keys from a 32-byte master (same derivation as kohaku-stealth in kohaku-rs).
const me = deriveKeys(master);
await signer.sendTransaction(registerKeysTx(me.metaAddress));  // registerKeys(3, 1250 bytes)
// or, much cheaper under EIP-8037 (about 160k gas instead of 4.56M):
await signer.sendTransaction(commitKeysTx(me.metaAddress, COMMITMENTS_SEPOLIA));

// Sender: look up by address or ENS name, then pay.
const found = await lookupMetaAddress(provider, 'alice.eth', { commitments: { registry: COMMITMENTS_SEPOLIA } });
const meta = pickMetaAddress(found);  // scheme 3 when published, else scheme 1; throws if the published scheme 3 entry is unusable
await sendToMetaAddress(signer, meta!, amountWei, { waitForTransaction: (h) => provider.waitForTransaction(h) });

// Recipient: scan with view-only keys, then sweep each one-time address.
const matches = await scanForPayments(provider, { scheme3: { trackingKey: me.trackingKey, metaAddress: me.metaAddress } }, { fromBlock, toBlock });
for (const m of matches) {
  const key = stealthPrivateKeyFor(m, { scheme3: { masterKey: me.masterKey } });  // checked against m.stealthAddress
  const plan = await planWithdrawal(provider, { stealthAddress: m.stealthAddress, to: freshAddress });
  // sign plan.tx with `key`
}
```

## API

| Function | Side | What it does |
| --- | --- | --- |
| `registerKeysTx(meta)` | recipient | `registerKeys(1, 66 bytes)` or `registerKeys(3, 1250 bytes)` on `0x6538E6bf4B0eBd30A8Ea093027Ac2422ce5d6538`, scheme read from the length, value validated first |
| `commitKeysTx`, `encodeCommitKeys`, `encodeCommitHash`, `encodeCommitmentOf` | recipient | ERC-8441 section 4 commitment calldata |
| `commitmentOfBytes`, `verifyCommitment`, `decodeCommitmentResult`, `decodeCommittedLog` | sender | section 4.2 checks |
| `resolveEnsName`, `namehash`, `normalizeEnsName` | sender | plain ASCII ENS names through the ENS registry and resolver |
| `lookupMetaAddress`, `pickMetaAddress` | sender | scheme 1 and scheme 3 for an address or ENS name, plus verified committed bytes. Invalid registry values are flagged, never returned. `pickMetaAddress` throws instead of falling back to scheme 1 when the recipient published a scheme 3 entry that is not usable, unless `allowClassicalFallback` is set |
| `prepareStealthPayment`, `sendToMetaAddress` | sender | one-time address, ETH transfer and `announce` on `0x55649E01B5Df198D18D95b5cc5051630cfD45564` |
| `scanForPayments`, `matchAnnouncements` | recipient | Announcer logs in block chunks, matched with view-only keys for both schemes, one match per address. `announcements` lists every distinct metadata and caller, and `metadataConflict` is true when the metadata differs |
| `stealthPrivateKeyFor`, `addressOfPrivateKey` | recipient | one-time key for a match, refused unless it controls the address |
| `planWithdrawal` | recipient | legacy sweep, exact for a 21000 gas transfer. Gas is estimated when the reader can (EIP-8037 state gas on Sepolia), and unused gas stays as dust |
| `generateStealthAddress`, `checkStealthAddress`, `computeStealthKey`, `parseMetaAddress`, `encodeMetaAddress`, `encodeAnnounce`, `decodeAnnouncement` | both | scheme 1 primitives |
| `@kohaku-eth/stealth/pq` | both | scheme 3 primitives: keys, meta-address validation (FIPS 203 `ek` check), sender, scanner, ERC-5564 methods, calldata |

## Notes

- Announcement metadata is unauthenticated: anyone can copy a pending announcement and change the amount. Take the amount and token from the chain, and show nothing from `metadata` when `metadataConflict` is true.
- Withdrawing every payment to the same public address links them again. Use a fresh address per withdrawal, or a privacy pool.
- The RPC sees which Announcer ranges you scan and which one-time addresses you sweep. Use a private RPC or a light client when that matters.
- `COMMITMENTS_SEPOLIA` (`0x0201A0e95407A48c76825Ec0DB7626037553F954`) is a verified but unaudited sketch of the section 4 interface. There is no mainnet deployment.
- Scanning one scheme 3 announcement costs one ECDH and one ML-KEM-768 decapsulation. The view tag is checked after that.

## Tests

```shell
pnpm --filter @kohaku-eth/stealth test
```

No network and no secrets.

| Source | Cases |
| --- | --- |
| ERC-8441 `section-1.json` and `section-2.json` | every row |
| NIST ACVP ML-KEM-768 | all vendored cases |
| Payment emitted by the Rust reference (`kohaku-rs` fixture) | meta-address, scan, spend key |
| ScopeLift `stealth-address-sdk` 1.0.0-beta.5 (`tests/vectors/scopelift-scheme1.json`) | scheme 1 address, view tag, stealth key |
| An independent encoder (viem, `tests/pq/vectors/abi-oracle.json`) | calldata and log encoding |
| In-memory registry, commitments contract, ENS and Announcer | register, lookup, send, scan, withdraw |

`section-*.json` come from `ethereum/ERCs` `assets/erc-8441/vectors` (CC0). `ml-kem-768-acvp.json` is the subset of NIST ACVP-Server data vendored by the Rust reference.
