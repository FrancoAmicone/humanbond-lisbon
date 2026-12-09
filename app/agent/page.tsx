/**
 * Conversation with your personal agent.
 *
 * The agent talks and DRAFTS shared spends; it never moves money. A draft
 * becomes a real `proposeSpend` on the couple's vault only when the human taps
 * the card, and the agent then reports exactly what the chain did.
 */
'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import { useAgentStore, type AgentSpendDraft } from '@/lib/agent/agentStore';
import { useAgentHydrated } from '@/lib/agent/useAgentHydrated';
import { useBondSync } from '@/lib/agent/useBondSync';
import { useHumanName } from '@/lib/agent/useHumanName';
import { BOND_PATH } from '@/lib/agent/bondRoute';
import { useMarriage } from '@/lib/marriage/context';
import { useVaultActions } from '@/lib/hooks/useVaultActions';
import { formatUsdc, parseUsdc, shortAddress } from '@/lib/vault/usdc';
import { AgentMessage, ThinkingBubble } from '@/app/components/agent/AgentMessage';
import { SpendApprovalCard } from '@/app/components/agent/SpendApprovalCard';
import { StageLoading } from '@/app/components/StageLoading';

const EVM_ADDRESS = /^0x[a-fA-F0-9]{40}$/;

type ValidDraft = { to: `0x${string}`; amount: bigint };

function validateDraft(draft: AgentSpendDraft): ValidDraft | string {
  if (!EVM_ADDRESS.test(draft.recipient)) return `I can only pay a wallet address, not "${draft.recipient}".`;
  const amount = parseUsdc(String(draft.amountUsdc));
  if (amount === null || amount <= BigInt(0)) return `That amount doesn't look right: ${draft.amountUsdc}.`;
  return { to: draft.recipient as `0x${string}`, amount };
}

export default function AgentChatPage() {
  const router = useRouter();
  const hydrated = useAgentHydrated();
  const agentReady = useAgentStore((s) => s.agentReady);
  const messages = useAgentStore((s) => s.messages);
  const thinking = useAgentStore((s) => s.thinking);
  const draft = useAgentStore((s) => s.pendingAgentSpend);
  const humanName = useHumanName();
  const { vault, partnerUsername } = useBondSync();
  const partnerName = partnerUsername ?? 'your partner';
  const { dashboard, marriageView } = useMarriage();
  const { propose, resetPropose, proposeSpend } = useVaultActions({
    bondId: marriageView?.bondId ?? null,
    partnerA: marriageView?.partnerA ?? null,
    partnerB: marriageView?.partnerB ?? null,
    partner: (dashboard?.partner ?? null) as `0x${string}` | null,
  });
  const [input, setInput] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (hydrated && !agentReady) router.replace('/agent/create');
  }, [hydrated, agentReady, router]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, thinking, draft]);

  if (!hydrated || !agentReady) return <StageLoading />;

  const validated = draft ? validateDraft(draft) : null;
  const invalidReason = typeof validated === 'string' ? validated : null;
  const instant =
    vault !== null &&
    typeof validated === 'object' &&
    validated !== null &&
    validated.amount <= vault.smallSpendThreshold &&
    validated.amount <= vault.remainingFreeAllowance;

  const send = () => {
    const text = input.trim();
    if (!text || thinking) return;
    setInput('');
    void useAgentStore.getState().sendToAgent(text, humanName);
  };

  const approve = async () => {
    if (!draft || typeof validated !== 'object' || validated === null) return;
    const outcome = await proposeSpend(validated.to, validated.amount, instant);
    if (!outcome) return; // The error stays on the card.
    const { agentSays, clearPendingAgentSpend } = useAgentStore.getState();
    clearPendingAgentSpend();
    resetPropose();
    const paid = `${formatUsdc(validated.amount)} USDC to ${shortAddress(validated.to)}`;
    agentSays(
      outcome.executed
        ? `Sent — ${paid} paid from your shared wallet.`
        : `Proposed ${paid}. Waiting for ${partnerName} to approve.`,
    );
  };

  const discard = () => {
    useAgentStore.getState().clearPendingAgentSpend();
    resetPropose();
  };

  return (
    <div className="min-h-dvh bg-[#E8E8E8] flex flex-col">
      <header className="px-6 pt-4 pb-4 flex items-center gap-4 max-w-lg w-full mx-auto">
        <div className="flex-1">
          <h1 className="text-base font-black text-gray-900 tracking-tight">Your agent</h1>
          <p className="text-[9px] font-bold uppercase tracking-[0.25em] text-gray-400">Drafts spends · you approve</p>
        </div>
        <Link
          href={BOND_PATH}
          className="text-[10px] font-black text-gray-500 hover:text-gray-800 uppercase tracking-widest transition-colors"
        >
          Wallet
        </Link>
      </header>

      <main className="flex-1 overflow-y-auto px-6 pb-56 space-y-4 max-w-lg w-full mx-auto">
        {messages.map((m) => (
          <AgentMessage key={m.id} message={m} />
        ))}
        {thinking ? <ThinkingBubble /> : null}
        <div ref={endRef} />
      </main>

      <div className="fixed bottom-0 inset-x-0 bg-gradient-to-t from-[#E8E8E8] via-[#E8E8E8] to-transparent pt-10 pb-[calc(2rem+env(safe-area-inset-bottom))] px-6">
        <div className="max-w-lg mx-auto space-y-3">
          {draft && !thinking ? (
            <SpendApprovalCard
              draft={draft}
              partnerName={partnerName}
              instant={instant}
              phase={propose.phase}
              txError={propose.txError}
              invalidReason={invalidReason}
              onApprove={() => void approve()}
              onDiscard={discard}
            />
          ) : null}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
            className="flex items-center gap-2 bg-white rounded-full border border-gray-200 pl-5 pr-1.5 py-1.5"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Tell your agent about an expense…"
              className="flex-1 bg-transparent text-sm font-medium text-gray-900 placeholder:text-gray-400 outline-none"
            />
            <button
              type="submit"
              disabled={!input.trim() || thinking}
              aria-label="Send"
              className="w-9 h-9 rounded-full bg-gray-900 text-white flex items-center justify-center disabled:opacity-30 transition-opacity"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
