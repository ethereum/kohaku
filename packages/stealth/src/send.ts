/**
 * Send to a stealth meta-address: derive a fresh one-time address (scheme 1 or 3, picked from the
 * meta-address length) and build the ETH transfer plus the `announce` call on the canonical
 * Announcer. The host signs; `sendToMetaAddress` only uses the signer it is given.
 */
import { toHex } from './pq/bytes.ts';
import { encodeAnnounce as encodeAnnouncePq, nativeTransferMetadata as nativeMetadataPq } from './pq/contracts.ts';
import { generateStealthAddress as generatePq } from './pq/sender.ts';
import { schemeOfMetaAddress } from './registry.ts';
import { ANNOUNCER, checksumAddress, encodeAnnounce, generateStealthAddress, nativeTransferMetadata, type Hex } from './scheme1.ts';
import { asBytes, type TxRequest } from './util.ts';

export type PreparedPayment = {
  schemeId: 1 | 3;
  stealthAddress: Hex;
  /** Scheme 1: the 33-byte ephemeral key. Scheme 3: `epk || ct`, 1121 bytes. */
  ephemeralPublicKey: Hex;
  viewTag: number;
  metadata: Hex;
  /** Native ETH to the one-time address. */
  transfer: TxRequest;
  /** `announce` on the canonical Announcer, so the recipient finds the payment by scanning. */
  announce: TxRequest;
};

/**
 * Derive a fresh one-time address for a meta-address and build the two transactions of a native ETH
 * stealth payment. Keep the result until both are mined: if the announcement fails, send
 * `announce` again, the recipient cannot find the payment without it.
 */
export function prepareStealthPayment(metaAddress: string | Uint8Array, amountWei: bigint, announcer: Hex = ANNOUNCER): PreparedPayment {
  if (amountWei <= 0n) throw new Error('amount must be positive');

  const to = checksumAddress(announcer);

  if (schemeOfMetaAddress(metaAddress) === 1) {
    const g = generateStealthAddress(toHex(asBytes(metaAddress, 'meta-address')));
    const metadata = nativeTransferMetadata(g.viewTag, amountWei);

    return {
      schemeId: 1,
      stealthAddress: g.stealthAddress,
      ephemeralPublicKey: g.ephemeralPublicKey,
      viewTag: g.viewTag,
      metadata,
      transfer: { to: g.stealthAddress, data: '0x', value: amountWei },
      announce: { to, data: encodeAnnounce({ stealthAddress: g.stealthAddress, ephemeralPublicKey: g.ephemeralPublicKey, metadata, schemeId: 1 }), value: 0n },
    };
  }

  const g = generatePq(asBytes(metaAddress, 'meta-address'));
  const metadata = nativeMetadataPq(g.viewTag, amountWei);

  return {
    schemeId: 3,
    stealthAddress: g.stealthAddress,
    ephemeralPublicKey: toHex(g.ephemeralPubKey),
    viewTag: g.viewTag,
    metadata: toHex(metadata),
    transfer: { to: g.stealthAddress, data: '0x', value: amountWei },
    announce: { to, data: encodeAnnouncePq({ schemeId: 3, stealthAddress: g.stealthAddress, ephemeralPubKey: g.ephemeralPubKey, metadata }), value: 0n },
  };
}

/** The signing side the host passes in. `TxSigner` from `@kohaku-eth/provider` satisfies it. */
export type StealthSigner = { sendTransaction(tx: { to: string; data: string; value: bigint }): Promise<string> };

export type SentPayment = PreparedPayment & { transferHash: string; announceHash: string };

/**
 * Pay a meta-address: the ETH transfer first, then the announcement. Pass `waitForTransaction` (for
 * example the provider's) to wait for the transfer before announcing.
 */
export async function sendToMetaAddress(
  signer: StealthSigner,
  metaAddress: string | Uint8Array,
  amountWei: bigint,
  options: { announcer?: Hex; waitForTransaction?: (hash: string) => Promise<unknown> } = {},
): Promise<SentPayment> {
  const payment = prepareStealthPayment(metaAddress, amountWei, options.announcer);
  const transferHash = await signer.sendTransaction(payment.transfer);

  if (options.waitForTransaction) await options.waitForTransaction(transferHash);

  const announceHash = await signer.sendTransaction(payment.announce);

  if (options.waitForTransaction) await options.waitForTransaction(announceHash);

  return { ...payment, transferHash, announceHash };
}
