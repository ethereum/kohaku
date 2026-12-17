---
"@kohaku-eth/privacy-pools": patch
---

A relayer's refusal of a quote whose fee exceeds the pool's `maxRelayFeeBPS` is now reported as `fee-too-high` with `requiredFeeBPS` instead of `quote-failed`. Relayers now refuse such quotes with HTTP 400 instead of returning them, and `RelayerError` carries the `requiredFeeBPS` the 0xBow relayer (`details.feeBPS`) or Cloaked Relay (`requiredRelayFeeBPS`) names. Failed relayer requests are also reported with the body's `message` before its `error`, which Cloaked Relay fills with only "Bad request".
