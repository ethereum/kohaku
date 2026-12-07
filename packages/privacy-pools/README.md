# @kohaku-eth/privacy-pools

> [!IMPORTANT]
> THIS PACKAGE IS NOT READY FOR PRODUCTION USE AND CONTAINS UNAUDITED CODE. USE WITH CAUTION AND ENTIRELY AT YOUR OWN RISK. POSSIBILITY OF BREAKING CHANGES IN SUBSEQUENT VERSIONS.

Cross-platform Privacy Pools Typescript SDK with support for kohaku's standard interfaces.

## Installation

```sh
pnpm add @kohaku-eth/privacy-pools
```

## Several accounts

By default each plugin instance loads, syncs and saves its own copy of the chain state, although that state is the same for every account. Give every account the same `chainStorage` object to keep a single copy, in memory and in storage:

```ts
const chainStorage = createChainStorage(); // any Storage, created once

const first = createPPv1Plugin(hostA, { accountIndex: 0, entrypoint, broadcasterUrl, chainStorage });
const second = createPPv1Plugin(hostB, { accountIndex: 1, entrypoint, broadcasterUrl, chainStorage });
```

Sharing follows the object: accounts given different storage objects keep separate copies, even if they write to the same place. Whichever account syncs reads the chain through its own provider and every account relies on the result, so only share a chain storage between accounts that use the same provider.

Accounts keep their notes and secrets in memory only; they are derived again on every load.

## Storage keys

The plugin saves JSON under these keys, in `chainStorage` when it is set and otherwise in `host.storage`. Both hold public data, the same for every account. The values belong to the plugin: route the keys where you like, but do not parse or edit the values.

| Key | Builder | Holds |
|---|---|---|
| `privacy-pool-state-v2-<chainId>-<entrypoint>` | `getPPv1ChainStateKey` | Public chain state |
| `privacy-pool-timestamps-<chainId>-<entrypoint>` | `getPPv1TimestampsKey` | Block timestamps for `history()` |

Nothing is saved per account. States saved by earlier versions, under `privacy-pool-state-<chainId>-<entrypoint>`, and their history entries are no longer read: the chain is synced again, from the `initialState` snapshot if one is given. Snapshots and `dumpState()` keep the key without the version.

## Amount obfuscation

Fully spending several notes exposes their exact balances together, which can
make the withdrawal easier to correlate with deposits.

Set `obfuscateAmounts: true` on `prepareUnshield` in either relay mode to preserve
the requested total and retain at least 1% on every spent note. It defaults to false.
Non-final notes retain a cryptographically random 1–25%, constrained by the
remaining amount; the final note supplies the exact remainder and may retain
more. One partial note is used when sufficient. Multi-note withdrawals require
`{ mode: 'paymaster', batch: true }`.

With obfuscation enabled, the gross ceiling is 97% of the approved balance of the requested asset.
Reserves round up to base units, which can lower the ceiling for tiny notes and
make their allocation deterministic. Above the ceiling, `PPv1AmountObfuscationError`
includes `requestedAmount` and `maxObfuscatedAmount`. The SDK never changes the
requested total. When the option is omitted or false, full-note spends are allowed
and this ceiling does not apply.

For a pure check of a note snapshot, use
`analyzePPv1Withdrawal(notes, assetAddress, grossAmount, { batch: true })`.
It returns `needsObfuscation` for full-note spends without protection and
`maxObfuscatedAmount` for the protected gross ceiling, without sampling a split.

With `exact`, fees count toward the ceiling. Preparation samples once and reuses
the allocation through fee refinement. Change is available after normal sync.
Batch linkage, nearby deposit amounts, timing and later change withdrawals can
still identify a sender; this option only removes exact full-balance matches.

## Withdrawing to the depositor

A withdrawal to the address that made the deposit links both ends of the pool and removes most of its privacy.
`prepareUnshield` compares the recipient with the depositor of the spendable notes of the requested asset, using
the synced state only (no extra RPC calls).

```ts
// Default ('warn'): throws PPv1DepositorCheckError until the caller confirms.
await pp.prepareUnshield(assets, to, { depositorCheck: { confirmed: true } });

// 'block': always throws, `confirmed` is ignored.
await pp.prepareUnshield(assets, to, { depositorCheck: { mode: 'block' } });
```

The error carries `warning` (`code: 'recipient-is-depositor'`) and `mode`. Notes whose depositor is unknown skip the
check, and the operation then has `warnings: [{ code: 'depositor-unknown', ... }]`. For a pure check of a note
snapshot, use `checkDepositor(notes, assetAddress, recipient)`.

## External paymaster signing

Paymaster unshields accept `delegation: { mode: 'external', signer }`. The exported
`DelegatorAccount` type supplies a fixed EOA `address` and asynchronous
`signAuthorization` / `signTypedData` callbacks. These let the host request
delegation and UserOperation signatures from a compatible wallet or remote signer
without giving the SDK the delegator's private key.

This works with single-note, `batch`, tail-call and exact-output unshields.
Returned signatures are checked against the selected EOA; authorization is cached
during one preparation. External mode requires successful bundler estimation at
the final gas limits. Deterministic mode remains the recoverable default;
random mode has the execution-path guard described below.

## Gas estimation never exposes an executable operation

Bundler gas estimation receives only simulation payloads: a dummy account
signature and EIP-7702 authorization, and dummy proofs with random nullifier
and commitment hashes for the sponsoring note and any batched `withdraw`
calls. They cannot be
submitted. The SDK passes `eth_estimateUserOperationGas` state overrides that
move the pool's withdrawal verifier code to a shadow address and make the original
address run it and return `true`, so verification still costs real gas (about
3k more). Once the limits converge, the SDK proves each note and requests one
signature locally. The signed operation reaches the bundler only through
`broadcast`. The bundler still learns the recipient, fee, sender and gas limits
during estimation. The configured bundler must support state overrides.

## Execution-phase gas is always estimated

Tail calls and batched notes run after the sponsoring payout reaches the
sender, so an execution phase that runs out of gas leaves the funds there.
Withdrawals with an execution phase therefore require successful bundler
estimation with a positive `callGasLimit`, and a second estimate at the
refined limits; they never fall back to baseline gas. `tailCallsGasEstimate`
must be a positive bigint. Only a single-note withdrawal without `tailCalls`,
whose execution gas is zero, keeps the baseline when estimation is unavailable.

## Random paymaster delegation

`delegation: { mode: 'random' }` discards the sender's private key. A single-note withdrawal without `tailCalls` pays the recipient during validation and remains available without an extra flag. If the selected withdrawal spends multiple notes or supplies `tailCalls` (even an empty callback), the SDK rejects random delegation before generating a key or proof. Those paths pay the sender first; failed, empty, or incomplete execution can permanently strand the net payout. `delegation: { mode: 'random', allowUnsafeRandomExecution: true }` explicitly accepts this risk. Prefer the default recoverable deterministic delegation for execution paths.


## Execution accounts for sponsored withdrawals

The default remains a recoverable EIP-7702 sender delegated to Simple7702Account.
You can select another compatible implementation with `delegation.implementation`,
or use an external EOA owner of an eth-infinitism **SimpleAccount v0.8.0**:

```ts
import type { DelegationConfig } from '@kohaku-eth/privacy-pools';

const delegation: DelegationConfig = {
  mode: 'smart-account',
  signer: {
    address: ownerAddress,
    signTypedData: request => owner.signTypedData(request),
  },
  account: { kind: 'simple-account', address: smartAccountAddress },
  allowUsed: true, // required for an already deployed account
  // nonce: entryPointNonce, // optional assertion; otherwise read from EntryPoint
};
// Pass this delegation in the existing paymaster unshield options.
// Set the withdrawal's destination to smartAccountAddress to retain the batch there.
```

`nonce`, when supplied, is the expected full `EntryPoint.getNonce(account, key)`
value. It must match the chain; otherwise preparation stops. When omitted, the
SDK reads the current key-0 EntryPoint nonce. This is separate from the owner's
native transaction nonce. No owner private key,
`signAuthorization`, `signMessage`, or owner transaction is requested for this route.
Gas refinement does not prompt the owner; one typed-data signature is requested for the final operation.

For first-use deployment, include
`account.factory: { address: simpleAccountFactoryAddress, salt }` and use the
address returned by that factory's `getAddress(ownerAddress, salt)`. The SDK
encodes `createAccount(ownerAddress, salt)` in the UserOp's factory fields;
EntryPoint deploys the account before validation. Omit `factory` once the account
is deployed. Deployment gas is included in estimation and paid from the sponsoring
note. Factory and account addresses are supplied by the integrator; the SDK does
not deploy an implementation or vendor Solidity, bytecode, or a contract package.

For an alternative delegation implementation:

```ts
const delegation: DelegationConfig = {
  mode: 'external',
  signer: eoaSigner, // signAuthorization and signTypedData
  implementation: compatibleImplementationAddress,
  // nonce: entryPointNonce, // optional assertion of the current on-chain nonce
};
```

Both account families must support EntryPoint v0.8, raw ECDSA recovery of its
EIP-712 UserOp hash, `execute(address,uint256,bytes)` and
`executeBatch((address,uint256,bytes)[])` with ordered, revert-on-failure execution,
and receiving the withdrawn assets. Older SimpleAccount releases using personal
message signatures and arbitrary account ABIs are not supported. A custom 7702
target is an explicit integrator trust decision, not an SDK audit certification.
The new routes require successful bundler simulation and preserve the existing
paymaster proof formats, recipients, gas/fee bounds, and withdrawal call order.
Execution-phase withdrawals land in the UserOp sender; forwarding follows the
existing destination/tail-call rules. If destination equals sender, no redundant
self-transfer is added. Validation-phase payouts and postOp refunds can survive an
execution failure, so keep control of the execution account for recovery.

The reference account/factory are external upstream contracts:
[eth-infinitism v0.8.0](https://github.com/eth-infinitism/account-abstraction/tree/v0.8.0/contracts/accounts),
commit `4cbc06072cdc19fd60f285c5997f4f7f57a588de`.
The upstream repository includes audit reports; their scope applies to the
reviewed revisions, not to arbitrary implementations or this SDK integration.


Note-derived/random senders and smart accounts must appear untouched by default:
no code, native or key-0 EntryPoint nonce, or ETH balance. Set
`delegation.allowUsed: true` to reuse these accounts. External and wallet-path
EOAs allow prior transactions, ETH balances, and delegation to the selected
implementation by default; `allowUsed: false` requires fresh state instead.
Switching an existing delegation to another implementation requires `allowUsed: true`.
State read failures stop preparation before proving/signing. The SDK always reads
the current EntryPoint nonce and, for delegation, the sender's native authorization
nonce. With an existing smart account, factory fields are omitted automatically,
even when the caller keeps its factory configuration. This preflight checks current
state; it does not enumerate ERC20 balances or detect past activity that leaves
none of these signals. Smart accounts, custom implementations, external EOAs,
and explicit reuse opt-ins require successful bundler simulation.
