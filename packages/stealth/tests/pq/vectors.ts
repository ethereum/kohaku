import acvp from './vectors/ml-kem-768-acvp.json' with { type: 'json' };
import abiOracle from './vectors/abi-oracle.json' with { type: 'json' };
import rustPayment from './vectors/kohaku-rs-payment.json' with { type: 'json' };
import section1 from './vectors/section-1.json' with { type: 'json' };
import section2 from './vectors/section-2.json' with { type: 'json' };

import { fromHex } from '../../src/pq/bytes.ts';

export { abiOracle, acvp, rustPayment, section1, section2 };

/** Hex field of a vector row, as bytes. */
export function b(hex: string): Uint8Array {
  return fromHex(hex);
}
