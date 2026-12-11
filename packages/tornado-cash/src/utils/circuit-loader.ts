import { Network } from "@kohaku-eth/plugins";

async function fetchOk(network: Network, url: string): Promise<Response> {
  const res = await network.fetch(url);

  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
  }

  return res;
}

export async function loadCircuitFiles(network: Network, circuitUrl: string, provingKeyUrl: string) {

  const [circuitRes, provingKeyRes] = await Promise.all([
    fetchOk(network, circuitUrl),
    fetchOk(network, provingKeyUrl),
  ]);

  const [circuitText, provingKey] = await Promise.all([
    circuitRes.text(),
    provingKeyRes.arrayBuffer(),
  ]);

  return { circuitText, provingKey };
}
