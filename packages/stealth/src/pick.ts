/** Choose which looked up meta-address to pay, without a silent downgrade from scheme 3 to scheme 1. */
import type { LookupResult } from './registry.ts';

export type PickOptions = {
  /** Pay the scheme 1 entry even though the recipient published a scheme 3 one that is not usable. Default false. */
  allowClassicalFallback?: boolean;
};

/**
 * The meta-address a sender should pay from a lookup: scheme 3 when the sender supports it and the
 * recipient published one, otherwise scheme 1. `null` when neither is usable.
 *
 * Never downgrades silently: when the recipient published scheme 3 but it is not usable (an invalid
 * registry value, or a commitment without verified bytes), falling back to scheme 1 would give up
 * the hybrid privacy the recipient asked for, so this throws unless `allowClassicalFallback` is set.
 * A recipient who published nothing for scheme 3 is paid under scheme 1 as before.
 */
export function pickMetaAddress(result: LookupResult, prefer: 1 | 3 = 3, options: PickOptions = {}): string | null {
  const { scheme1, scheme3, commitment } = result;

  if (prefer === 1 && scheme1.status === 'ok') return scheme1.metaAddress;

  if (scheme3.status === 'ok') return scheme3.metaAddress;

  if (scheme1.status !== 'ok') return null;

  const published = scheme3.status === 'invalid' || (commitment !== undefined && commitment.value !== null);

  if (published && options.allowClassicalFallback !== true) {
    throw new Error('the recipient published a scheme 3 meta-address that is not usable; refusing to fall back to scheme 1');
  }

  return scheme1.metaAddress;
}
