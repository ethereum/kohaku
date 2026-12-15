---
"@kohaku-eth/provider": patch
---

The viem adapter's `getLogs` now sends the `topics` filter. It used to drop it and return every log of the address in the block range.
