import { describe, expect, it, vi } from 'vitest';
import type { Provider } from 'ox/Provider';
import type { PublicClient } from 'viem';
import type { JsonRpcProvider } from 'ethers';
import { raw } from '../src/raw';
import { viem } from '../src/viem';
import { ethers } from '../src/ethers';

const ADDR = '0x0000000000000000000000000000000000000001' as const;

describe('getTransactionCount handles block 0', () => {
    it('raw sends 0x0 for block 0 and latest when omitted', async () => {
        const request = vi.fn().mockResolvedValue('0x2');
        const provider = raw({ request } as unknown as Provider);

        expect(await provider.getTransactionCount(ADDR, 0)).toBe(2);
        expect(request).toHaveBeenLastCalledWith({
            method: 'eth_getTransactionCount',
            params: [ADDR, '0x0'],
        });

        await provider.getTransactionCount(ADDR);
        expect(request).toHaveBeenLastCalledWith({
            method: 'eth_getTransactionCount',
            params: [ADDR, 'latest'],
        });

        await provider.getTransactionCount(ADDR, 123);
        expect(request).toHaveBeenLastCalledWith({
            method: 'eth_getTransactionCount',
            params: [ADDR, '0x7b'],
        });
    });

    it('viem passes 0n for block 0 and undefined when omitted', async () => {
        const getTransactionCount = vi.fn().mockResolvedValue(2);
        const provider = viem({ getTransactionCount, request: vi.fn() } as unknown as PublicClient);

        expect(await provider.getTransactionCount(ADDR, 0)).toBe(2);
        expect(getTransactionCount).toHaveBeenLastCalledWith({ address: ADDR, blockNumber: 0n });

        await provider.getTransactionCount(ADDR);
        expect(getTransactionCount).toHaveBeenLastCalledWith({ address: ADDR, blockNumber: undefined });
    });

    it('ethers passes 0 for block 0 and latest when omitted', async () => {
        const getTransactionCount = vi.fn().mockResolvedValue(2);
        const provider = ethers({ getTransactionCount, send: vi.fn() } as unknown as JsonRpcProvider);

        expect(await provider.getTransactionCount(ADDR, 0)).toBe(2);
        expect(getTransactionCount).toHaveBeenLastCalledWith(ADDR, 0);

        await provider.getTransactionCount(ADDR);
        expect(getTransactionCount).toHaveBeenLastCalledWith(ADDR, 'latest');
    });
});
