import { Network } from "@kohaku-eth/plugins";
import {
  IQuoteRequest,
  IQuoteResponse,
  IRelayerClient,
  IRelayerFeeResponse,
  IRelayFeesRequest,
  IRelayRequest,
  IRelayRequestBody,
  IRelayResponse,
  ISuccessfullRelayResponse,
} from "./interfaces/relayer-client.interface";
import { toHex } from "viem";
import { addressToHex } from "../utils";
import { withTimeout } from "../state/utils/async.utils";

const MAX_RESPONSE_BYTES = 64 * 1024;

async function readResponse(response: Response, signal: AbortSignal): Promise<string> {
  if (Number(response.headers.get('content-length')) > MAX_RESPONSE_BYTES) {
    void response.body?.cancel().catch(() => {});
    throw new RelayerError('Relayer response exceeds 64 KiB');
  }

  const reader = response.body?.getReader();

  if (!reader) return '';

  const cancel = () => { void reader.cancel().catch(() => {}); };
  const decoder = new TextDecoder();
  let size = 0;
  let body = '';

  signal.addEventListener('abort', cancel, { once: true });

  try {
    for (;;) {
      const { done, value } = await reader.read();

      if (done) return body + decoder.decode();

      size += value.byteLength;

      if (size > MAX_RESPONSE_BYTES) throw new RelayerError('Relayer response exceeds 64 KiB');

      body += decoder.decode(value, { stream: true });
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}

export interface IRelayerClientParams {
  network: Network;
}

export class RelayerError extends Error {
  /**
   * @param requiredFeeBPS The fee a relayer names when it refuses (HTTP 400) a quote above the pool's
   * maximum relay fee, instead of returning the quote:
   * - 0xBow relayer: `{ code: 'FEE_TOO_HIGH', details: { feeBPS: '3763', maxRelayFeeBPS: '1000', suggestedMinAmount } }`
   * - Cloaked Relay: `{ code: 'RELAY_FEE_EXCEEDS_POOL_MAX', requiredRelayFeeBPS: '5375', maxRelayFeeBPS: 1000 }`
   *
   * Only the fee is read: `quoteThunk` reports `fee-too-high` when it exceeds the pool's on-chain
   * maximum, never the relayer's.
   */
  constructor(message: string, readonly requiredFeeBPS?: bigint) {
    super(message);
  }
}

/** A failed request's body as JSON, or as text when it is not JSON. */
function parseErrorBody(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}

function quoteErrorMessage(parsed: unknown, body: string): string {
  if (typeof parsed === 'string') return parsed;

  if (parsed && typeof parsed === 'object') {
    const { error, message } = parsed as { error?: unknown; message?: unknown };

    // Before `error`, which some relayers fill with only the status text ("Bad request")
    if (typeof message === 'string') return message;

    if (typeof error === 'string') return error;

    if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') return error.message;
  }

  return body;
}

/** See `RelayerError`'s `requiredFeeBPS`. */
function refusedFeeBPS(parsed: unknown): bigint | undefined {
  const { details, requiredRelayFeeBPS } = (parsed && typeof parsed === 'object' ? parsed : {}) as { details?: { feeBPS?: unknown }; requiredRelayFeeBPS?: unknown };
  const fee = details?.feeBPS ?? requiredRelayFeeBPS;

  return typeof fee === 'string' && /^\d+$/.test(fee) ? BigInt(fee) : undefined;
}

export class RelayerClient implements IRelayerClient {
  private fetch: Network["fetch"];

  constructor({ network: { fetch } }: IRelayerClientParams) {
    this.fetch = fetch;
  }

  private request<T>(url: string | URL, init: RequestInit, label: string, timeoutMs = 30_000): Promise<T> {
    return withTimeout(timeoutMs, label, async signal => {
      const response = await this.fetch(url, { ...init, signal });

      if (signal.aborted) {
        void response.body?.cancel().catch(() => {});
        throw signal.reason;
      }

      const body = await readResponse(response, signal);

      if (!response.ok) {
        const parsed = parseErrorBody(body);
        const reason = quoteErrorMessage(parsed, body).trim().slice(0, 512);

        throw new RelayerError(`${label} failed (HTTP ${response.status})${reason ? `: ${reason}` : ''}`, refusedFeeBPS(parsed));
      }

      return JSON.parse(body) as T;
    });
  }

  async getQuote({
    asset,
    recipient,
    chainId,
    amount,
    relayerUrl,
    ...body
  }: IQuoteRequest): Promise<IQuoteResponse> {
    return this.request(`${relayerUrl}/quote`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            asset: addressToHex(asset),
            recipient: addressToHex(recipient),
            chainId: toHex(chainId),
            amount: amount.toString(10),
            ...body,
        })
    }, 'Quote request');
  }

  /** Acknowledgement only: a timeout does not mean the withdrawal was not submitted. */
  async relay({
    chainId,
    scope,
    relayerUrl,
    ...params
  }: IRelayRequest): Promise<ISuccessfullRelayResponse> {
    const relayBody: IRelayRequestBody = {
        ...params,
        chainId: toHex(chainId),
        scope: toHex(scope),
    }
    const response = await this.request<IRelayResponse>(`${relayerUrl}/request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(relayBody),
    }, 'Relay request', 180_000);

    if (response?.success === false && typeof response.error === 'string') {
        throw new RelayerError(response.error);
    }

    if (response?.success !== true || typeof response.requestId !== 'string' || !response.requestId.trim() ||
        !Number.isFinite(response.timestamp) || typeof response.txHash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(response.txHash)) {
      throw new RelayerError('Invalid relayer acknowledgement');
    }

    return response;
  }

  async getFees({ assetAddress, chainId, relayerUrl }: IRelayFeesRequest): Promise<IRelayerFeeResponse> {
    const feesUrl = new URL(`${relayerUrl}/details`);

    feesUrl.searchParams.append('assetAddress', toHex(assetAddress));
    feesUrl.searchParams.append('chainId', chainId.toString(10));

    return this.request(feesUrl, {}, 'Fee request');
  }
}
