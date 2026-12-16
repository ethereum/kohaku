import { keccak_256 } from '@noble/hashes/sha3.js';

import { bigIntToBytes, bytesToBigInt, concatBytes, fromHex, utf8ToBytes } from './bytes.ts';
import { StealthError } from './errors.ts';

export type AbiValue =
  | { type: 'uint256'; value: bigint }
  | { type: 'address'; value: Uint8Array }
  | { type: 'bytes'; value: Uint8Array };

export function selector(signature: string): Uint8Array {
  return keccak_256(utf8ToBytes(signature)).slice(0, 4);
}

export function uint256(value: bigint): AbiValue {
  return { type: 'uint256', value };
}

export function addressBytes20(value: string | Uint8Array): Uint8Array {
  const raw = typeof value === 'string' ? fromHex(value) : value;

  if (raw.length !== 20) {
    throw new StealthError('invalid-length', 'an address is 20 bytes');
  }

  return raw;
}

export function address(value: string | Uint8Array): AbiValue {
  return { type: 'address', value: addressBytes20(value) };
}

export function bytes(value: Uint8Array): AbiValue {
  return { type: 'bytes', value };
}

function padRight(value: Uint8Array): Uint8Array {
  const padded = new Uint8Array(Math.ceil(value.length / 32) * 32);

  padded.set(value);

  return padded;
}

/** Standard ABI encoding of a flat argument list that may contain `bytes`. */
export function encodeArguments(values: AbiValue[]): Uint8Array {
  const head: Uint8Array[] = [];
  const tail: Uint8Array[] = [];
  let tailOffset = values.length * 32;

  for (const item of values) {
    if (item.type === 'uint256') {
      head.push(bigIntToBytes(item.value, 32));
    } else if (item.type === 'address') {
      head.push(concatBytes(new Uint8Array(12), item.value));
    } else {
      const body = concatBytes(bigIntToBytes(BigInt(item.value.length), 32), padRight(item.value));

      head.push(bigIntToBytes(BigInt(tailOffset), 32));
      tail.push(body);
      tailOffset += body.length;
    }
  }

  return concatBytes(...head, ...tail);
}

export function encodeCall(signature: string, values: AbiValue[]): Uint8Array {
  return concatBytes(selector(signature), encodeArguments(values));
}

function readWord(data: Uint8Array, at: number): bigint {
  if (at < 0 || at + 32 > data.length) {
    throw new StealthError('invalid-abi', 'ABI data is too short');
  }

  return bytesToBigInt(data.slice(at, at + 32));
}

/** Decode one `bytes` argument whose head word is at `headAt`. Bounds-checked, no allocation by claimed length. */
export function decodeBytesAt(data: Uint8Array, headAt: number): Uint8Array {
  const offset = readWord(data, headAt);
  const length = offset > BigInt(data.length) ? -1n : readWord(data, Number(offset));

  if (length < 0n || length > BigInt(data.length)) {
    throw new StealthError('invalid-abi', 'bytes offset or length is out of range');
  }

  const start = Number(offset) + 32;
  const end = start + Number(length);

  if (end > data.length) {
    throw new StealthError('invalid-abi', 'bytes runs past the end of the data');
  }

  return data.slice(start, end);
}
