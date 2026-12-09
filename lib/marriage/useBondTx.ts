/**
 * Transaction runner for HumanBond proxy writes (propose, accept, dissolve, …).
 *
 * Same contract as the vault actions: an action only counts as done once its
 * transaction is MINED (lib/tx/sendAndConfirm.ts), and every bond read is
 * invalidated before the status flips to success — so the next render already
 * shows the new chain state, no timers, no remount.
 */
'use client';

import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CONTRACT_ADDRESSES, HUMAN_BOND_ABI } from '@/lib/contracts';
import type { MiniKitTransaction } from '@/lib/tx/sendAndConfirm';
import { useTxRunner } from '@/lib/tx/useTxRunner';
import { invalidateMarriageQueries } from '@/lib/marriage/queries';

/** One HumanBond proxy call, in MiniKit's transaction shape. */
export function humanBondCall(functionName: string, args: unknown[]): MiniKitTransaction {
  return [
    {
      address: CONTRACT_ADDRESSES.HUMAN_BOND,
      abi: HUMAN_BOND_ABI as never,
      functionName,
      args,
    },
  ];
}

export function useBondTx<K extends string>() {
  const queryClient = useQueryClient();
  const onConfirmed = useCallback(() => invalidateMarriageQueries(queryClient), [queryClient]);
  // Once submitted, chain state may have changed even if confirmation failed.
  const onFailedAfterSubmit = useCallback(() => {
    void invalidateMarriageQueries(queryClient);
  }, [queryClient]);
  return useTxRunner<K>({ onConfirmed, onFailedAfterSubmit });
}
