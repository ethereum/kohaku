import { describe, expect, it, vi } from 'vitest';
import { createPublicClient, custom } from 'viem';
import { viem } from '../src/viem';

const ADDRESS = '0x0000000000000000000000000000000000000001';
const TOPIC = `0x${'ab'.repeat(32)}` as const;
const TX = `0x${'cd'.repeat(32)}`;

type RpcRequest = { method: string; params?: unknown };

const providerFor = (request: (req: RpcRequest) => Promise<unknown>) =>
    viem(createPublicClient({ transport: custom({ request }) }));

describe('viem provider logs', () => {
    it('sends the topics filter to eth_getLogs', async () => {
        const request = vi.fn<(req: RpcRequest) => Promise<unknown>>(async () => []);

        await providerFor(request).getLogs({ address: ADDRESS, fromBlock: 1n, toBlock: 16n, topics: [TOPIC] });

        expect(request.mock.calls[0]?.[0]).toEqual({
            method: 'eth_getLogs',
            params: [{ address: ADDRESS, fromBlock: '0x1', toBlock: '0x10', topics: [TOPIC] }],
        });
    });

    it('returns the logs as TxLog', async () => {
        const request = vi.fn<(req: RpcRequest) => Promise<unknown>>(async () => [{
            blockNumber: '0x10',
            topics: [TOPIC],
            data: '0x',
            address: ADDRESS,
            logIndex: '0x3',
            transactionHash: TX,
        }]);
        const [log] = await providerFor(request).getLogs({ fromBlock: 1n, toBlock: 16n });

        expect(log).toMatchObject({ blockNumber: 16n, topics: [TOPIC], logIndex: 3, transactionHash: TX });
    });
});
