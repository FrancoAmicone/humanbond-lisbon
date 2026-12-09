/**
 * Sends a batch through MiniKit and resolves only once it is mined, plus the
 * receipt decoding the vault actions need.
 */
import { MiniKit } from '@worldcoin/minikit-js';
import { parseEventLogs, type TransactionReceipt } from 'viem';
import { BOND_VAULT_MODULE_ABI, VAULT_ADDRESSES } from '@/lib/contracts/vault';
import { waitForMiniKitTx } from '@/lib/vault/waitForTx';

/** Carries the raw MiniKit error payload up to the runner, so the friendly
 *  explanation (and the paymaster/gas details) survives instead of being flattened to a string. */
export class MiniKitError extends Error {
  constructor(public readonly payload: unknown) {
    super('MiniKit transaction error');
    this.name = 'MiniKitError';
  }
}

type MiniKitTransaction = Parameters<typeof MiniKit.commandsAsync.sendTransaction>[0]['transaction'];

export async function sendAndConfirm(
  transaction: MiniKitTransaction,
  onSubmitted: () => void,
): Promise<TransactionReceipt> {
  const { finalPayload } = await MiniKit.commandsAsync.sendTransaction({ transaction });
  if (finalPayload.status === 'error') throw new MiniKitError(finalPayload);
  onSubmitted();
  return waitForMiniKitTx(finalPayload.transaction_id);
}

/** One BondVaultModule call, in MiniKit's transaction shape. */
export function moduleCall(functionName: 'proposeSpend' | 'approveSpend' | 'cancelSpend', args: unknown[]): MiniKitTransaction {
  return [
    {
      address: VAULT_ADDRESSES.BOND_VAULT_MODULE,
      abi: BOND_VAULT_MODULE_ABI as never,
      functionName,
      args,
    },
  ];
}

const sameHex = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Module events from a receipt, ignoring anything other contracts emitted. */
function moduleEvents(receipt: TransactionReceipt) {
  return parseEventLogs({
    abi: BOND_VAULT_MODULE_ABI,
    logs: receipt.logs.filter((l) => sameHex(l.address, VAULT_ADDRESSES.BOND_VAULT_MODULE)),
    eventName: ['SpendProposed', 'SpendExecuted'],
  });
}

/** Whether the receipt contains SpendExecuted for this spend — i.e. the USDC moved. */
export function receiptExecuted(receipt: TransactionReceipt, spendId: `0x${string}`): boolean {
  return moduleEvents(receipt).some((e) => e.eventName === 'SpendExecuted' && sameHex(e.args.spendId, spendId));
}

/**
 * Reads a proposeSpend receipt: the new spendId and whether it executed on the
 * spot. Returns null if the module events are missing (caller falls back to its prediction).
 */
export function readProposeReceipt(
  receipt: TransactionReceipt,
): { spendId: `0x${string}`; executed: boolean } | null {
  for (const event of moduleEvents(receipt)) {
    if (event.eventName === 'SpendProposed') {
      return { spendId: event.args.spendId, executed: receiptExecuted(receipt, event.args.spendId) };
    }
    if (event.eventName === 'SpendExecuted') {
      return { spendId: event.args.spendId, executed: true };
    }
  }
  return null;
}
