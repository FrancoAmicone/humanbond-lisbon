/**
 * Ending a bond — state and writes, in one place, for both modes.
 *
 * This is the migration of the dissolution logic that used to live inline in
 * `MarriageDashboard` (deleted). The contract semantics are the product here,
 * so they are named once and obeyed everywhere:
 *
 *   request  — either partner ALONE. The other has no veto, ever.
 *   cancel   — only the requester, only inside the delay.
 *   execute  — permissionless once the delay elapsed; the vault settles 50/50.
 *
 * Live reads come from the chain via `useMarriage()`; mock reads from the agent
 * store, which the playground panel drives. Callers get ONE normalised shape and
 * never branch on USE_MOCKS themselves.
 */
'use client';

import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { readContract } from '@wagmi/core';
import { wagmiConfig } from '@/lib/wagmi/config';
import { USE_MOCKS } from '@/lib/config';
import { simulateTx } from '@/lib/mocks/mockTx';
import { CONTRACT_ADDRESSES, HUMAN_BOND_ABI } from '@/lib/contracts';
import { sendNotification } from '@/lib/hooks/useNotify';
import { useMarriage } from '@/lib/marriage/context';
import { humanBondCall, useBondTx } from '@/lib/marriage/useBondTx';
import { sendAndConfirm, type MiniKitTransaction } from '@/lib/tx/sendAndConfirm';
import { useAgentStore, DISSOLUTION_DELAY_MS, type Dissolution } from '@/lib/agent/agentStore';
import { useMockVaultStore } from '@/lib/mocks/vaultStore';

type DissolutionAction = 'request' | 'cancel' | 'execute';

/**
 * `dissolutionDelay()` straight from the proxy. Verified 2026-07-31 as 259200s
 * (3 days), matching the initializer — but it is `onlyOwner`-settable, so a
 * hardcoded constant would silently desync the countdown the day someone
 * shortens it for a demo. The constant stays as the pre-read fallback.
 */
function useDissolutionDelayMs(): number {
  const { data } = useQuery({
    queryKey: ['dissolutionDelay'],
    queryFn: async () =>
      (await readContract(wagmiConfig, {
        address: CONTRACT_ADDRESSES.HUMAN_BOND as `0x${string}`,
        abi: HUMAN_BOND_ABI,
        functionName: 'dissolutionDelay',
      })) as bigint,
    enabled: !USE_MOCKS,
    staleTime: 60 * 60 * 1000,
  });
  return data ? Number(data) * 1000 : DISSOLUTION_DELAY_MS;
}

export function useDissolution(bondId: string, onDone?: () => void) {
  const delayMs = useDissolutionDelayMs();
  const { run, reset, latest } = useBondTx<DissolutionAction>();

  const { address: myWallet, dashboard, dissolutionRequest } = useMarriage();
  const partnerAddress = (dashboard?.partner ?? null) as `0x${string}` | null;

  const mockDissolution = useAgentStore((s) => s.dissolutions[bondId]);
  const mockRequest = useAgentStore((s) => s.requestDissolution);
  const mockCancel = useAgentStore((s) => s.cancelDissolution);
  const mockExecute = useAgentStore((s) => s.executeDissolution);

  // The chain stores `requester` as an address and `requestedAt` in seconds;
  // the UI only ever needs "was it me" and a millisecond deadline.
  const liveDissolution: Dissolution | undefined =
    dissolutionRequest?.active
      ? {
          requester:
            dissolutionRequest.requester.toLowerCase() === myWallet?.toLowerCase()
              ? 'you'
              : 'partner',
          requestedAt: Number(dissolutionRequest.requestedAt) * 1000,
        }
      : undefined;

  const dissolution = USE_MOCKS ? mockDissolution : liveDissolution;

  /**
   * Runs one dissolution write; resolves true once it is MINED (bond reads are
   * already invalidated by then). `afterConfirmed` is where notifications and
   * store clean-up go — never before the receipt.
   */
  const runAction = useCallback(
    async (
      action: DissolutionAction,
      call: (me: `0x${string}`, partner: `0x${string}`) => MiniKitTransaction,
      afterConfirmed: (partner: `0x${string}`) => void,
      mock: () => Promise<void>,
    ): Promise<boolean> => {
      const done = await run(action, action, async ({ confirming }) => {
        if (USE_MOCKS) {
          await mock();
          return true;
        }
        if (!partnerAddress || !myWallet) throw new Error('Missing partner or wallet information');
        await sendAndConfirm(call(myWallet, partnerAddress), confirming);
        afterConfirmed(partnerAddress);
        return true;
      });
      if (done) onDone?.();
      return done === true;
    },
    [run, partnerAddress, myWallet, onDone],
  );

  const request = useCallback(
    () =>
      runAction(
        'request',
        (_me, partner) => humanBondCall('requestDissolution', [partner]),
        // They cannot stop it, but they must not learn about it from a balance.
        (partner) => void sendNotification(partner, 'dissolution_requested'),
        async () => {
          await simulateTx(undefined, 'Start dissolution');
          mockRequest(bondId, 'you');
        },
      ),
    [runAction, bondId, mockRequest],
  );

  const cancel = useCallback(
    () =>
      runAction(
        'cancel',
        (_me, partner) => humanBondCall('cancelDissolutionRequest', [partner]),
        (partner) => void sendNotification(partner, 'dissolution_cancelled'),
        async () => {
          await simulateTx(undefined, 'Cancel dissolution');
          mockCancel(bondId);
        },
      ),
    [runAction, bondId, mockCancel],
  );

  const execute = useCallback(
    () =>
      runAction(
        'execute',
        // `executeDissolution(a, b)` is permissionless and order-independent.
        (me, partner) => humanBondCall('executeDissolution', [me, partner]),
        (partner) => {
          // The old bond's name and vault mirror must not survive into a new bond.
          useAgentStore.setState({ bondEnsLabel: null, bonds: [], vaultBalances: {} });
          void sendNotification(partner, 'dissolution_executed');
        },
        async () => {
          // 'cooldown', not 'single': the contract writes lastDissolutionTimestamp,
          // so an ex-partner is unbonded AND barred from re-bonding for 30 days.
          // Landing on 'single' would show a fresh user who can propose again.
          await simulateTx('cooldown', 'Dissolve the bond');
          // Settle the simulated Safe too, or the vault mirror would restore the
          // pre-dissolution balance a tick later and the money would come back.
          useMockVaultStore.getState().settle();
          mockExecute(bondId);
        },
      ),
    [runAction, bondId, mockExecute],
  );

  return {
    dissolution,
    delayMs,
    state: latest.state,
    /** "Confirm in wallet…" vs "Confirming…" — see txBusyLabel. */
    phase: latest.phase,
    error: latest.error,
    txError: latest.txError,
    request,
    cancel,
    execute,
    reset,
  };
}
