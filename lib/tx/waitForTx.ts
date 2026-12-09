/**
 * Turns a MiniKit `sendTransaction` result into a mined, successful receipt.
 *
 * MiniKit 1.x resolves `sendTransaction` on SUBMISSION and hands back a
 * `transaction_id` — an id for World App's relayer, not a chain tx hash. The hash
 * only exists once the relayer has bundled it, so confirmation is two steps:
 *
 *   1. Poll the Developer Portal for the hash
 *      GET https://developer.worldcoin.org/api/v2/minikit/transaction/{id}?app_id=…&type=transaction
 *      (the same endpoint @worldcoin/minikit-react's useWaitForTransactionReceipt polls).
 *   2. Wait for the receipt on Worldchain (480) with viem, and treat `reverted` as failure.
 *
 * This is the ONLY place that knows about relayer ids. MiniKit 2 returns a
 * userOpHash instead; swapping to that flow (e.g. waitForUserOperationReceipt)
 * should only touch this file — callers just get a receipt or a TxConfirmationError.
 */
import type { Hash, TransactionReceipt } from 'viem';
import { getPublicClient } from '@wagmi/core';
import { wagmiConfig } from '@/lib/wagmi/config';
import { worldchain } from '@/lib/wagmi/worldchain';
import { WORLD_APP_CONFIG } from '@/lib/contracts';

const PORTAL_TX_ENDPOINT = 'https://developer.worldcoin.org/api/v2/minikit/transaction';

/** Long enough for a congested relayer; short enough that the UI never hangs forever. */
const DEFAULT_TIMEOUT_MS = 120_000;
const POLL_INTERVAL_MS = 2_000;

type TxConfirmationErrorCode =
  /** Not mined in time. The tx may STILL land — never present this as "nothing happened". */
  | 'confirmation_timeout'
  /** The relayer reported the transaction as failed before it reached a block. */
  | 'transaction_failed'
  /** Mined, but the contract reverted. */
  | 'transaction_reverted';

const MESSAGES: Record<TxConfirmationErrorCode, string> = {
  confirmation_timeout:
    'Your transaction was sent but is taking longer than usual to confirm. It may still go through — check again in a minute before retrying.',
  transaction_failed: 'The network did not accept this transaction, so nothing moved.',
  transaction_reverted:
    'The transaction was rejected on-chain (a condition was not met, e.g. the payment was already handled). Nothing moved.',
};

/**
 * Shaped like a MiniKit error payload (`error_code` + `description`) so
 * `explainTxError` (lib/worldcoin/txErrors.ts) renders it without special cases.
 */
export class TxConfirmationError extends Error {
  readonly error_code: TxConfirmationErrorCode;
  readonly description: string;

  constructor(code: TxConfirmationErrorCode) {
    super(MESSAGES[code]);
    this.name = 'TxConfirmationError';
    this.error_code = code;
    this.description = MESSAGES[code];
  }
}

type PortalTxResponse = {
  transactionHash?: string | null;
  transactionStatus?: string;
};

const TX_HASH = /^0x[0-9a-fA-F]{64}$/;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One portal lookup. Returns the hash once known, null while still pending —
 * including 404 (not indexed yet) and transient network errors, which are retried.
 */
async function lookupTransactionHash(url: string): Promise<Hash | null> {
  const res = await fetch(url, { cache: 'no-store' }).catch(() => null);
  if (!res?.ok) return null;
  const body = (await res.json().catch(() => ({}))) as PortalTxResponse;
  if (body.transactionStatus === 'failed') throw new TxConfirmationError('transaction_failed');
  return body.transactionHash && TX_HASH.test(body.transactionHash) ? (body.transactionHash as Hash) : null;
}

/** Step 1: relayer id → chain tx hash, polled until the deadline. */
async function resolveTransactionHash(transactionId: string, appId: string, deadline: number): Promise<Hash> {
  const url = `${PORTAL_TX_ENDPOINT}/${encodeURIComponent(transactionId)}?app_id=${encodeURIComponent(appId)}&type=transaction`;
  while (Date.now() < deadline) {
    const hash = await lookupTransactionHash(url);
    if (hash) return hash;
    await sleep(POLL_INTERVAL_MS);
  }
  throw new TxConfirmationError('confirmation_timeout');
}

/**
 * Steps 1 + 2: waits until the transaction behind a MiniKit `transaction_id` is
 * mined successfully on Worldchain and returns its receipt.
 *
 * @throws TxConfirmationError on timeout, relayer failure or revert.
 */
export async function waitForMiniKitTx(
  transactionId: string,
  { timeoutMs = DEFAULT_TIMEOUT_MS, appId = WORLD_APP_CONFIG.APP_ID }: { timeoutMs?: number; appId?: string } = {},
): Promise<TransactionReceipt> {
  const deadline = Date.now() + timeoutMs;
  const hash = await resolveTransactionHash(transactionId, appId, deadline);

  const client = getPublicClient(wagmiConfig, { chainId: worldchain.id });
  if (!client) throw new Error('No Worldchain client configured');

  const receipt = await client
    .waitForTransactionReceipt({
      hash,
      pollingInterval: POLL_INTERVAL_MS,
      timeout: Math.max(5_000, deadline - Date.now()),
    })
    .catch(() => {
      throw new TxConfirmationError('confirmation_timeout');
    });

  if (receipt.status !== 'success') throw new TxConfirmationError('transaction_reverted');
  return receipt;
}
