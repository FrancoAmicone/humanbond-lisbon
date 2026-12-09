/**
 * Write actions against the bond vault.
 *
 * Every action goes through MiniKit.sendTransaction, matching how the rest of
 * the app writes to chain. In mock mode they drive the simulated vault store
 * instead, so the whole flow is exercisable without a deploy.
 *
 * An action only counts as done once its transaction is MINED successfully
 * (lib/tx/waitForTx.ts) — MiniKit resolves on submission, which is too early
 * to say "sent", to notify the partner, or to refetch. After confirmation every
 * vault query (balance, spends, activity) is invalidated in one go.
 *
 * Each action has its own status (lib/tx/useTxRunner.ts), so approving one
 * payment can never flip the Send form to "success" or vice versa.
 */
import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { USE_MOCKS } from '@/lib/config';
import { simulateTx } from '@/lib/mocks/mockTx';
import { buildCreateVaultTx } from '@/lib/vault/createVault';
import { useMockVaultStore } from '@/lib/mocks/vaultStore';
import { sendNotification } from '@/lib/hooks/useNotify';
import { formatUsdc } from '@/lib/vault/usdc';
import { invalidateVaultQueries } from '@/lib/vault/queries';
import { MiniKitError, sendAndConfirm } from '@/lib/tx/sendAndConfirm';
import { moduleCall, readProposeReceipt, receiptExecuted } from '@/lib/vault/sendVaultTx';
import { useTxRunner, type ActionStatus as TxActionStatus } from '@/lib/tx/useTxRunner';

export type { TxPhase, TxState } from '@/lib/tx/useTxRunner';

type VaultActionKind = 'create' | 'propose' | 'approve' | 'cancel';
export type ActionStatus = TxActionStatus<VaultActionKind>;

export type ProposeOutcome = {
  /** True when the spend cleared the small-spend rules and the USDC already moved. */
  executed: boolean;
  /** Null only if the live receipt could not be decoded. */
  spendId: `0x${string}` | null;
};

type UseVaultActionsArgs = {
  bondId: `0x${string}` | null;
  partnerA: `0x${string}` | null;
  partnerB: `0x${string}` | null;
  /** The other partner, for notifications. */
  partner: `0x${string}` | null;
  /** Called after a transaction is CONFIRMED (vault queries are already invalidated). */
  onDone?: () => void;
};

export function useVaultActions({ bondId, partnerA, partnerB, partner, onDone }: UseVaultActionsArgs) {
  const queryClient = useQueryClient();

  const onConfirmed = useCallback(async () => {
    if (!USE_MOCKS) await invalidateVaultQueries(queryClient);
    onDone?.();
  }, [queryClient, onDone]);
  // Once submitted, chain state may have changed even if confirmation failed.
  const onFailedAfterSubmit = useCallback(() => {
    void invalidateVaultQueries(queryClient);
  }, [queryClient]);

  const { run, reset, statusOf, latest } = useTxRunner<VaultActionKind>({ onConfirmed, onFailedAfterSubmit });

  const mockPropose = useMockVaultStore((s) => s.proposeSpend);
  const mockApprove = useMockVaultStore((s) => s.approveSpend);
  const mockCancel = useMockVaultStore((s) => s.cancelSpend);
  const mockCreate = useMockVaultStore((s) => s.createVault);

  /**
   * @param ensLabel Already-normalised ENS label — mandatory. Every vault claims its
   *   `<label>.humanbond.eth` subname as the third call of the same batch, so the wallet
   *   and the name come into existence together, or not at all. Callers that let the
   *   user skip naming must resolve an automatic label first (lib/ens/autoLabel.ts).
   * @returns true once the wallet exists on-chain.
   */
  const createVault = useCallback(
    async (ensLabel: string): Promise<boolean> => {
      const created = await run('create', 'create', async ({ confirming }) => {
        if (USE_MOCKS) {
          await simulateTx(undefined, `Create wallet + name it ${ensLabel}`);
          // Dev preview: name the wallet "gaserror" to see the insufficient-gas error UI locally,
          // without actually running a wallet out of gas. Mock-only.
          if (ensLabel === 'gaserror') {
            throw new MiniKitError({
              status: 'error',
              error_code: 'user_insufficient_funds_for_paymaster',
              details: { amount: '0.0111', token: 'WLD', reason: 'gas_usage' },
            });
          }
          mockCreate(ensLabel);
          return true;
        }
        if (!partnerA || !partnerB || !bondId) throw new Error('Missing bond information');

        const { transaction } = await buildCreateVaultTx(partnerA, partnerB, bondId, ensLabel);
        await sendAndConfirm(transaction as never, confirming);

        // Either partner can create it, so the other one needs to hear about it.
        if (partner) void sendNotification(partner, 'vault_created');
        return true;
      });
      return created === true;
    },
    [run, bondId, partnerA, partnerB, partner, mockCreate],
  );

  /**
   * @param willExecuteImmediately The client-side prediction from the live rules
   *   the form previews. Live, the receipt is the authority (SpendExecuted in the
   *   same tx); the prediction is only the fallback if its logs can't be decoded.
   *   It decides which notification the partner gets — "your signature is
   *   needed" for a payment that already went through is alarming and wrong.
   * @returns the outcome once mined, or null on failure.
   */
  const proposeSpend = useCallback(
    (to: `0x${string}`, amount: bigint, willExecuteImmediately: boolean) =>
      run<ProposeOutcome>('propose', 'propose', async ({ confirming }) => {
        let outcome: ProposeOutcome;
        if (USE_MOCKS) {
          await simulateTx(undefined, `Send ${formatUsdc(amount)} USDC`);
          // The simulated store is authoritative here.
          outcome = mockPropose(to, amount);
        } else {
          const receipt = await sendAndConfirm(moduleCall('proposeSpend', [to, amount.toString()]), confirming);
          outcome = readProposeReceipt(receipt) ?? { executed: willExecuteImmediately, spendId: null };
        }

        if (!partner) return outcome;
        const usdc = { amount: formatUsdc(amount), token: 'USDC' };
        if (outcome.executed) {
          void sendNotification(partner, 'vault_spend_executed', usdc);
        } else {
          void sendNotification(partner, 'vault_spend_proposed', { ...usdc, spendId: outcome.spendId ?? undefined });
        }
        return outcome;
      }),
    [run, partner, mockPropose],
  );

  /** @returns whether the payment executed once mined, or null on failure. */
  const approveSpend = useCallback(
    (spendId: `0x${string}`) =>
      run(spendId, 'approve', async ({ confirming }) => {
        let executed = true;
        if (USE_MOCKS) {
          await simulateTx(undefined, 'Approve & send');
          mockApprove(spendId);
        } else {
          const receipt = await sendAndConfirm(moduleCall('approveSpend', [spendId]), confirming);
          executed = receiptExecuted(receipt, spendId);
        }
        // "Approved — it has been sent" must only go out when the money actually moved.
        if (partner && executed) void sendNotification(partner, 'vault_spend_approved');
        return executed;
      }),
    [run, partner, mockApprove],
  );

  /** @returns true once the cancellation is mined, or null on failure. */
  const cancelSpend = useCallback(
    (spendId: `0x${string}`) =>
      run(spendId, 'cancel', async ({ confirming }) => {
        if (USE_MOCKS) {
          await simulateTx(undefined, 'Cancel payment');
          mockCancel(spendId);
        } else {
          await sendAndConfirm(moduleCall('cancelSpend', [spendId]), confirming);
        }
        if (partner) void sendNotification(partner, 'vault_spend_cancelled');
        return true;
      }),
    [run, partner, mockCancel],
  );

  const resetPropose = useCallback(() => reset('propose'), [reset]);

  return {
    // One shared state, for callers that show a single status for every action.
    state: latest.state,
    phase: latest.phase,
    error: latest.error,
    txError: latest.txError,
    reset,
    // Per action.
    propose: statusOf('propose'),
    resetPropose,
    /** Status of the approve/cancel running (or last run) on one spend. */
    spendAction: statusOf,
    createVault,
    proposeSpend,
    approveSpend,
    cancelSpend,
  };
}
