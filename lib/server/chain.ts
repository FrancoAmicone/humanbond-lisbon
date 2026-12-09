/**
 * Server-side public client for Worldchain Mainnet (chain 480).
 *
 * `WORLDCHAIN_RPC_URL` (server-only) wins, then `NEXT_PUBLIC_WORLDCHAIN_RPC`,
 * then viem's default public endpoint.
 */
import { createPublicClient, http, type PublicClient } from 'viem';
import { worldchain } from 'viem/chains';

let client: PublicClient | null = null;

export function getServerPublicClient(): PublicClient {
  if (!client) {
    const rpc = process.env.WORLDCHAIN_RPC_URL || process.env.NEXT_PUBLIC_WORLDCHAIN_RPC || undefined;
    client = createPublicClient({ chain: worldchain, transport: http(rpc) }) as PublicClient;
  }
  return client;
}
