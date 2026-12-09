/**
 * Per-action transaction status: one entry per key ('create', 'propose', or a
 * spendId), so concurrent actions never overwrite each other's progress.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { explainTxError, type FriendlyTxError } from '@/lib/worldcoin/txErrors';
import { MiniKitError } from '@/lib/vault/sendVaultTx';

/** Coarse state: 'sending' spans BOTH signing in World App and waiting for the block. */
export type TxState = 'idle' | 'sending' | 'success' | 'error';
/** Fine-grained state for UI copy: "Confirm in wallet…" vs "Confirming…". */
export type TxPhase = 'idle' | 'signing' | 'confirming' | 'success' | 'error';
export type VaultActionKind = 'create' | 'propose' | 'approve' | 'cancel';

export type ActionStatus = {
  kind: VaultActionKind | null;
  phase: TxPhase;
  state: TxState;
  error: string | null;
  txError: FriendlyTxError | null;
};

const IDLE_STATUS: ActionStatus = { kind: null, phase: 'idle', state: 'idle', error: null, txError: null };

export type TxContext = {
  /** Call once World App accepted the tx and we are waiting for the block. */
  confirming: () => void;
};

type RunHooks = {
  /** After success, before the status flips — e.g. invalidate queries. */
  onConfirmed: () => Promise<void>;
  /** After a failure that happened once the tx was already submitted. */
  onFailedAfterSubmit: () => void;
};

function toStatus(kind: VaultActionKind, phase: TxPhase, txError: FriendlyTxError | null = null): ActionStatus {
  const state: TxState = phase === 'signing' || phase === 'confirming' ? 'sending' : phase;
  return { kind, phase, state, error: txError?.message ?? null, txError };
}

export function useTxRunner({ onConfirmed, onFailedAfterSubmit }: RunHooks) {
  const [statuses, setStatuses] = useState<Record<string, ActionStatus>>({});
  const [lastKey, setLastKey] = useState<string | null>(null);
  // Synchronous double-submit guard: state lands too late to stop a double tap.
  const inFlight = useRef(new Set<string>());

  // Latest hooks in a ref, so `run` (and every action built on it) stays stable
  // even when callers pass inline callbacks.
  const hooksRef = useRef<RunHooks>({ onConfirmed, onFailedAfterSubmit });
  useEffect(() => {
    hooksRef.current = { onConfirmed, onFailedAfterSubmit };
  }, [onConfirmed, onFailedAfterSubmit]);

  const setStatus = useCallback((key: string, status: ActionStatus) => {
    setStatuses((prev) => ({ ...prev, [key]: status }));
  }, []);

  /** Resolves with the action's result, or null if it failed or is already running. */
  const run = useCallback(
    async <T,>(key: string, kind: VaultActionKind, fn: (ctx: TxContext) => Promise<T>): Promise<T | null> => {
      if (inFlight.current.has(key)) return null;
      inFlight.current.add(key);
      setLastKey(key);
      setStatus(key, toStatus(kind, 'signing'));

      let submitted = false;
      const ctx: TxContext = {
        confirming: () => {
          submitted = true;
          setStatus(key, toStatus(kind, 'confirming'));
        },
      };

      try {
        const result = await fn(ctx);
        await hooksRef.current.onConfirmed();
        setStatus(key, toStatus(kind, 'success'));
        return result;
      } catch (err) {
        if (submitted) hooksRef.current.onFailedAfterSubmit();
        setStatus(key, toStatus(kind, 'error', explainTxError(err instanceof MiniKitError ? err.payload : err)));
        return null;
      } finally {
        inFlight.current.delete(key);
      }
    },
    [setStatus],
  );

  /** Clears finished statuses — all of them, or just `key`. In-flight ones stay. */
  const reset = useCallback((key?: string) => {
    setStatuses((prev) => {
      const next: Record<string, ActionStatus> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (inFlight.current.has(k) || (key !== undefined && k !== key)) next[k] = v;
      }
      return next;
    });
  }, []);

  const statusOf = useCallback((key: string): ActionStatus => statuses[key] ?? IDLE_STATUS, [statuses]);

  // For callers that show one state for everything: busy while ANY action runs,
  // otherwise the most recent action's result.
  const latest = useMemo<ActionStatus>(() => {
    const active = Object.values(statuses).find((s) => s.state === 'sending');
    if (active) return active;
    return (lastKey && statuses[lastKey]) || IDLE_STATUS;
  }, [statuses, lastKey]);

  return { run, reset, statusOf, latest };
}
