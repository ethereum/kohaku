/**
 * Withdraw from a one-time address: compute its private key from a scan match (checked against the
 * address), and plan a sweep. Signing stays with the host.
 */
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';

import { toHex } from './pq/bytes.ts';
import { spendKey } from './pq/methods.ts';
import type { StealthMatch } from './scan.ts';
import { checksumAddress, computeStealthKey, type Hex } from './scheme1.ts';

export type SpendKeys = {
  scheme1?: { spendingPrivateKey: Uint8Array; viewingPrivateKey: Uint8Array };
  /** Scheme 3: the 32-byte master spending key. */
  scheme3?: { masterKey: Uint8Array };
};

/** Ethereum address of a private key, EIP-55 checksummed. */
export function addressOfPrivateKey(privateKey: Uint8Array): Hex {
  return checksumAddress(toHex(keccak_256(secp256k1.getPublicKey(privateKey, false).slice(1)).slice(12)));
}

/**
 * The one-time private key for a match. Throws unless the key controls `match.stealthAddress`.
 * Hand it straight to a signer and drop it.
 */
export function stealthPrivateKeyFor(match: StealthMatch, keys: SpendKeys): Uint8Array {
  let key: Uint8Array;

  if (match.schemeId === 1) {
    if (!keys.scheme1) throw new Error('scheme 1 spending keys are required');

    key = computeStealthKey({ ...keys.scheme1, ephemeralPublicKey: match.ephemeralPublicKey });
  } else {
    if (!keys.scheme3 || !match.sharedSecret) throw new Error('scheme 3 needs the master key and a match from the scanner');

    key = spendKey(keys.scheme3.masterKey, { stealthAddress: match.stealthAddress, sharedSecret: match.sharedSecret });
  }

  if (addressOfPrivateKey(key).toLowerCase() !== match.stealthAddress.toLowerCase()) {
    throw new Error('the computed key does not control the stealth address');
  }

  return key;
}

export type FeeReader = {
  getBalance(address: string): Promise<bigint>;
  getGasPrice(): Promise<bigint>;
  /** Optional. When present and no `gasLimit` is given, the transfer is estimated instead of assuming 21000. */
  estimateGas?(call: { to: Hex; from?: Hex; value?: Hex }): Promise<bigint>;
};

export type WithdrawalPlan = {
  from: Hex;
  to: Hex;
  balance: bigint;
  gasLimit: bigint;
  gasPrice: bigint;
  fee: bigint;
  /** `{ to, value, data, gasLimit, gasPrice, type: 0 }`: sign it with the one-time key. */
  tx: { to: Hex; value: bigint; data: '0x'; gasLimit: bigint; gasPrice: bigint; type: 0 };
};

/**
 * Plan a sweep of a one-time address with a legacy (type 0) transfer of `balance - gasLimit * gasPrice`.
 * When the transfer uses all of `gasLimit` (21000 to an address that already exists) nothing is left
 * behind. Otherwise the unused gas, `(gasLimit - gasUsed) * gasPrice`, stays on the address as dust.
 *
 * Gas: pass `gasLimit`, or give a reader with `estimateGas` (the Kohaku `EthereumProvider` has it).
 * Otherwise 21000 is assumed, which is not enough on chains that charge state gas for a new account
 * (EIP-8037, already live on Sepolia, about 204600 gas) when `to` was never used.
 * Gas price: the default is the reader's current price. The base fee can rise before inclusion, so
 * pass a `gasPrice` with headroom when the chain is busy; a legacy transfer pays all of it.
 *
 * Privacy: withdrawing every payment to the same public address links them again. Prefer a fresh
 * address per withdrawal, or a privacy pool.
 */
export async function planWithdrawal(
  reader: FeeReader,
  args: { stealthAddress: string; to: string; gasLimit?: bigint; gasPrice?: bigint },
): Promise<WithdrawalPlan> {
  const from = checksumAddress(args.stealthAddress);
  const to = checksumAddress(args.to);

  if (from.toLowerCase() === to.toLowerCase()) throw new Error('withdraw to another address');

  const estimate = args.gasLimit === undefined && reader.estimateGas
    ? reader.estimateGas({ from, to, value: '0x1' })
    : Promise.resolve(args.gasLimit ?? 21_000n);
  const [balance, gasPrice, gasLimit] = await Promise.all([reader.getBalance(from), args.gasPrice ?? reader.getGasPrice(), estimate]);
  const fee = gasLimit * gasPrice;

  if (balance <= fee) throw new Error(`balance ${balance} wei does not cover the fee ${fee} wei`);

  return { from, to, balance, gasLimit, gasPrice, fee, tx: { to, value: balance - fee, data: '0x', gasLimit, gasPrice, type: 0 } };
}
