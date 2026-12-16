/** Shared types and small helpers. Not part of the public API except the types. */
import { fromHex } from './pq/bytes.ts';
import type { Hex } from './scheme1.ts';

/** A transaction request any signer can send. Same shape as `TxData` in `@kohaku-eth/provider`. */
export type TxRequest = { to: Hex; data: Hex; value: bigint };

/** The read side of a provider. `EthereumProvider` from `@kohaku-eth/provider` satisfies it. */
export type StealthReader = {
  call(call: { to: Hex; input?: Hex }): Promise<Hex | string | undefined>;
  getLogs(filter: { address?: Hex; topics?: (Hex | null)[]; fromBlock?: bigint; toBlock?: bigint }): Promise<StealthLog[]>;
};

export type StealthLog = {
  topics: readonly string[];
  data: string;
  blockNumber?: bigint;
  transactionHash?: string;
  logIndex?: number;
};

export const strip = (h: string): string => h.replace(/^0x/i, '');
export const word = (h: string): Hex => `0x${strip(h).toLowerCase().padStart(64, '0')}`;

/** Bytes from a `Uint8Array`, bare hex, or an `st:<chain>:0x...` URI. */
export function asBytes(value: string | Uint8Array, label: string): Uint8Array {
  if (value instanceof Uint8Array) return value;

  try {
    return fromHex(value.trim().replace(/^st:[a-z0-9-]+:/i, ''));
  } catch {
    throw new Error(`${label} is not valid hex`);
  }
}

/** `eth_call`, with an empty answer as `0x`. */
export async function callOrEmpty(reader: StealthReader, to: Hex, input: Hex): Promise<string> {
  const ret = await reader.call({ to, input });

  return ret === undefined || ret === null ? '0x' : String(ret);
}
