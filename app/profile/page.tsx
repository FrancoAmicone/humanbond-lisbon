/**
 * Your profile: your bond, what your agent knows about you (editable), and the
 * one big action — talk to your agent.
 */
'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { MessageCircle, Plus, X } from 'lucide-react';
import { USE_MOCKS } from '@/lib/config';
import { META } from '@/lib/design';
import { formatMoney } from '@/lib/vault/usdc';
import { ENS_PARENT } from '@/lib/contracts/registrar';
import { useRouteGuard } from '@/lib/hooks/useLiveStage';
import { useAgentStore } from '@/lib/agent/agentStore';
import { useAgentHydrated } from '@/lib/agent/useAgentHydrated';
import { useBondSync } from '@/lib/agent/useBondSync';
import { useHumanName } from '@/lib/agent/useHumanName';
import { BOND_ID, BOND_PATH } from '@/lib/agent/bondRoute';
import { INTERVIEW_QUESTIONS, answerLabel } from '@/lib/agent/interview';
import { AliveCta } from '@/app/components/agent/AliveCta';
import { StageLoading } from '@/app/components/StageLoading';

const FACT_PREFIX: Record<string, string> = {
  name: 'Name',
  job: 'Work',
  income: 'Monthly income',
  budget: 'Protected personal budget',
  stress: 'Big bills',
  fear: 'Biggest money fear',
  threshold: 'Flag as big',
};

function FactRow({ text, onRemove }: { text: string; onRemove?: () => void }) {
  return (
    <div className="px-5 py-3.5 flex items-center justify-between gap-3">
      <p className="text-[13px] font-medium text-gray-700">{text}</p>
      {onRemove ? (
        <button onClick={onRemove} aria-label="Remove" className="text-gray-300 hover:text-red-500 transition-colors">
          <X size={14} />
        </button>
      ) : null}
    </div>
  );
}

export default function ProfilePage() {
  const router = useRouter();
  const stage = useRouteGuard('/profile');
  const hydrated = useAgentHydrated();
  const agentReady = useAgentStore((s) => s.agentReady);
  const answers = useAgentStore((s) => s.answers);
  const customFacts = useAgentStore((s) => s.customFacts);
  const bond = useAgentStore((s) => s.bonds.find((b) => b.id === BOND_ID && b.status === 'active') ?? null);
  const balance = useAgentStore((s) => s.vaultBalances[BOND_ID] ?? 0);
  const { vault, partnerUsername } = useBondSync();
  const humanName = useHumanName();
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (hydrated && USE_MOCKS && !agentReady) router.replace('/home');
  }, [hydrated, agentReady, router]);

  if (!hydrated || (USE_MOCKS ? !agentReady : stage !== 'dashboard')) return <StageLoading />;

  const ensLabel = vault?.ensLabel ?? null;
  const { addFact, removeFact } = useAgentStore.getState();
  const interviewFacts = INTERVIEW_QUESTIONS.filter((q) => answers[q.id]).map((q) => ({
    id: q.id,
    text: `${FACT_PREFIX[q.id] ?? q.id}: ${answerLabel(q.id, answers)}`,
  }));

  const submitFact = () => {
    const text = draft.trim();
    if (!text) return;
    addFact(text);
    setDraft('');
  };

  return (
    <div className="min-h-dvh bg-[#E8E8E8] flex flex-col">
      <header className="px-6 pt-4 pb-4 max-w-lg w-full mx-auto">
        <h1 className="text-2xl font-anton text-black tracking-wide truncate">{humanName.toUpperCase()}</h1>
      </header>

      <main className="flex-1 overflow-y-auto px-6 pb-16 space-y-8 max-w-lg w-full mx-auto">
        {bond ? (
          <Link
            href={BOND_PATH}
            className="block w-full bg-white rounded-2xl px-5 py-4 transition-all hover:shadow-md active:scale-[0.99]"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xl font-anton text-black tracking-wide truncate min-w-0">
                {ensLabel ? (
                  <>
                    {ensLabel.toUpperCase()}
                    <span className={META}>.{ENS_PARENT.toUpperCase()}</span>
                  </>
                ) : (
                  `YOU & ${(partnerUsername ?? 'your partner').toUpperCase()}`
                )}
              </h2>
              <p className="text-2xl font-anton text-black tracking-wide tabular-nums shrink-0">{formatMoney(balance)}</p>
            </div>
            <p className={`${META} mt-0.5`}>Shared wallet · USDC</p>
          </Link>
        ) : null}

        <section className="space-y-3">
          <div>
            <h2 className="text-2xl font-anton text-black tracking-wide">WHAT YOUR AGENT KNOWS</h2>
            <p className={`${META} mt-0.5`}>Visible only to you · it uses this to help you</p>
          </div>
          <div className="bg-white rounded-2xl divide-y divide-gray-100">
            {interviewFacts.map((f) => (
              <FactRow key={f.id} text={f.text} />
            ))}
            {customFacts.map((f) => (
              <FactRow key={f.id} text={f.text} onRemove={() => removeFact(f.id)} />
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitFact();
              }}
              className="px-5 py-3 flex items-center gap-2"
            >
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Add something your agent should know…"
                className="flex-1 bg-transparent text-[13px] font-medium text-gray-800 placeholder:text-gray-300 outline-none"
              />
              <button
                type="submit"
                disabled={!draft.trim()}
                aria-label="Add"
                className="w-8 h-8 rounded-full bg-black text-white flex items-center justify-center disabled:bg-gray-200"
              >
                <Plus size={14} />
              </button>
            </form>
          </div>
        </section>

        <AliveCta
          onClick={() => router.push('/agent')}
          className="w-full px-5 py-4 rounded-2xl text-[11px] tracking-[0.15em] flex items-center justify-center gap-2"
        >
          <MessageCircle size={14} />
          Talk to your agent
        </AliveCta>
      </main>
    </div>
  );
}
