---
"@kohaku-eth/stealth": patch
---

Add ERC-8441 scheme 3 (ML-KEM-768 + secp256k1) under `@kohaku-eth/stealth/pq`, ERC-6538 register and lookup by address or ENS for scheme 1 and scheme 3, the ERC-8441 section 4 registry commitment (`commitKeys`), and the wallet flow: send to a meta-address, scan the Announcer, and plan a withdrawal that sweeps the one-time address.
