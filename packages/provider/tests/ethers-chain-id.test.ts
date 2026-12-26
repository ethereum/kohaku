import { describe, expect, it, vi } from 'vitest';
import type { JsonRpcProvider } from 'ethers';
import { ethers } from '../src/ethers';

describe('ethers adapter getChainId', () => {
    it('resolves chainId via getNetwork() even before _network is initialized', async () => {
        const getNetwork = vi.fn().mockResolvedValue({ chainId: 1n });
        const provider = ethers({
            _network: null,
            getNetwork,
            send: vi.fn(),
        } as unknown as JsonRpcProvider);

        expect(await provider.getChainId()).toBe(1n);
        expect(getNetwork).toHaveBeenCalledTimes(1);
    });
});
