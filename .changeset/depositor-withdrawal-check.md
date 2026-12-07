---
"@kohaku-eth/privacy-pools": patch
---

`prepareUnshield` now checks whether the recipient is the address that deposited the spendable notes, which links both ends of the withdrawal. By default it throws `PPv1DepositorCheckError` until the caller passes `depositorCheck: { confirmed: true }`; `depositorCheck: { mode: 'block' }` always throws. Notes without a known depositor skip the check and add a `depositor-unknown` entry to `operation.warnings`.
