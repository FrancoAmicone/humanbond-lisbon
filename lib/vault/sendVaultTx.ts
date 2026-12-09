/**
 * BondVaultModule specifics on top of the generic send-and-confirm
 * (lib/tx/sendAndConfirm.ts): building module calls and decoding their receipts.
 */
import { parseEventLogs, type TransactionReceipt } from 'viem';
import { BOND_VAULT_MODULE_ABI, VAULT_ADDRESSES } from '@/lib/contracts/vault';
import type { MiniKitTransaction } from '@/lib/tx/sendAndConfirm';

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
