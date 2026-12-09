'use client';

import type { AgentSpendDraft } from '@/lib/agent/agentStore';
import type { FriendlyTxError } from '@/lib/worldcoin/txErrors';
import { txBusyLabel, type TxPhase } from '@/lib/tx/useTxRunner';
import { shortAddress } from '@/lib/vault/usdc';
import { AliveCta } from '@/app/components/agent/AliveCta';
import { TxErrorNotice } from '@/app/components/TxErrorNotice';

type Props = {
  draft: AgentSpendDraft;
  partnerName: string;
  /** Whether the vault rules let this spend execute without the partner. */
  instant: boolean;
  phase: TxPhase;
  txError: FriendlyTxError | null;
  /** Problem with the draft itself (bad address or amount): blocks approval. */
  invalidReason: string | null;
  onApprove: () => void;
  onDiscard: () => void;
};

/**
 * The agent only DRAFTS a spend. This card shows exactly what will be signed —
 * recipient and amount from the draft — and the human decides.
 */
export function SpendApprovalCard({
  draft,
  partnerName,
  instant,
  phase,
  txError,
  invalidReason,
  onApprove,
  onDiscard,
}: Props) {
  const busyLabel = txBusyLabel(phase);
  const busy = busyLabel !== null;
  const recipient = /^0x[a-fA-F0-9]{40}$/.test(draft.recipient) ? shortAddress(draft.recipient) : draft.recipient;

  return (
    <div className="space-y-2 animate-in fade-in slide-in-from-bottom-2 duration-300">
      <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3">
        <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-600">From the shared wallet</p>
        <p className="mt-1 text-sm font-black text-gray-900">{draft.label}</p>
        <p className="mt-1 text-xs font-medium leading-5 text-gray-700">
          {draft.amountUsdc.toFixed(2)} USDC to <span className="font-mono">{recipient}</span>
        </p>
        {draft.detail ? <p className="mt-1 text-[11px] text-gray-500">{draft.detail}</p> : null}
        <p className="mt-2 text-[11px] font-bold text-gray-500">
          {instant ? 'Small enough to go out right away.' : `${partnerName} has to approve before it is paid.`}
        </p>
      </div>

      {invalidReason ? <p className="text-right text-[11px] text-red-500">{invalidReason}</p> : null}
      {txError ? <TxErrorNotice error={txError} /> : null}

      <div className="flex gap-2 justify-end items-center">
        <button
          onClick={onDiscard}
          disabled={busy}
          className="px-4 py-3 rounded-2xl text-[11px] font-bold text-gray-500 hover:text-gray-800 bg-white/70 border border-gray-200 transition-all disabled:opacity-50"
        >
          Discard
        </button>
        <AliveCta
          onClick={onApprove}
          disabled={busy || invalidReason !== null}
          className="px-5 py-3.5 rounded-2xl text-[11px] tracking-[0.15em]"
        >
          {busyLabel ?? (instant ? 'Pay now' : `Ask ${partnerName}`)}
        </AliveCta>
      </div>
    </div>
  );
}
