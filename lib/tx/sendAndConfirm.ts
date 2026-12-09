/**
 * Sends a batch through MiniKit and resolves only once it is mined.
 *
 * MiniKit resolves `sendTransaction` on SUBMISSION, which is too early to show
 * success, notify anyone or refetch — every write in the app goes through here.
 */
import { MiniKit } from '@worldcoin/minikit-js';
import type { TransactionReceipt } from 'viem';
import { waitForMiniKitTx } from '@/lib/tx/waitForTx';

/** Carries the raw MiniKit error payload up to the runner, so the friendly
 *  explanation (and the paymaster/gas details) survives instead of being flattened to a string. */
export class MiniKitError extends Error {
  constructor(public readonly payload: unknown) {
    super('MiniKit transaction error');
    this.name = 'MiniKitError';
  }
}

export type MiniKitTransaction = Parameters<typeof MiniKit.commandsAsync.sendTransaction>[0]['transaction'];

/**
 * @param onSubmitted Called once World App accepted the tx — i.e. signing is over
 *   and we are waiting for the block (TxContext.confirming).
 * @throws MiniKitError when World App refuses it, TxConfirmationError when it never lands.
 */
export async function sendAndConfirm(
  transaction: MiniKitTransaction,
  onSubmitted: () => void,
): Promise<TransactionReceipt> {
  const { finalPayload } = await MiniKit.commandsAsync.sendTransaction({ transaction });
  if (finalPayload.status === 'error') throw new MiniKitError(finalPayload);
  onSubmitted();
  return waitForMiniKitTx(finalPayload.transaction_id);
}
