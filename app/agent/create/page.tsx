/**
 * Personal-agent creation: a short interview. The question structure is fixed
 * (lib/agent/interview.ts); the agent's phrasing of each question and the final
 * profile summary come live from /api/agent/onboard.
 */
'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUp, Check } from 'lucide-react';
import { useAgentStore } from '@/lib/agent/agentStore';
import { useAgentHydrated } from '@/lib/agent/useAgentHydrated';
import { BOND_PATH } from '@/lib/agent/bondRoute';
import { INTERVIEW_QUESTIONS, answerLabel, type InterviewQuestion } from '@/lib/agent/interview';

const TYPE_INTERVAL_MS = 16;

/** Ids that already played their typing animation — never replay on remount. */
const typedOnce = new Set<string>();

function TypingText({ id, text }: { id: string; text: string }) {
  const [shown, setShown] = useState(() => (typedOnce.has(id) ? text.length : 0));
  const done = shown >= text.length;
  useEffect(() => {
    if (done) {
      typedOnce.add(id);
      return;
    }
    const t = setTimeout(() => setShown((n) => n + 1), TYPE_INTERVAL_MS);
    return () => clearTimeout(t);
  }, [done, shown, id]);
  return (
    <>
      {text.slice(0, shown)}
      {done ? null : <span className="inline-block w-[2px] h-[1em] bg-gray-400 align-middle ml-0.5 animate-pulse" />}
    </>
  );
}

function AgentBubble({ children }: { children: React.ReactNode }) {
  return (
    <div className="animate-in fade-in slide-in-from-bottom-2 duration-500">
      <div className="bg-white rounded-3xl rounded-bl-lg px-5 py-4 border border-gray-100 max-w-[85%]">
        <p className="text-sm text-gray-800 font-medium leading-relaxed">{children}</p>
      </div>
    </div>
  );
}

function ThinkingDot({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 pl-1 animate-in fade-in duration-300">
      <div className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse shadow-[0_0_12px_2px_rgba(245,158,11,.4)]" />
      <p className="text-[11px] font-bold text-gray-400 uppercase tracking-[0.2em]">{label}</p>
    </div>
  );
}

type OnboardBody =
  | { mode: 'react'; next: { intent: string; options: string[] } }
  | { mode: 'summary' };

async function postOnboard<T>(body: OnboardBody, history: { question: string; answer: string }[]): Promise<T> {
  const res = await fetch('/api/agent/onboard', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, history }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? `Onboarding failed (${res.status})`);
  return json as T;
}

export default function AgentCreatePage() {
  const router = useRouter();
  const hydrated = useAgentHydrated();
  const answers = useAgentStore((s) => s.answers);
  const agentReady = useAgentStore((s) => s.agentReady);
  const hasBond = useAgentStore((s) => s.bonds.some((b) => b.status === 'active'));
  const [input, setInput] = useState('');
  // The agent's live phrasing per question id, plus the final summary.
  const [liveAsk, setLiveAsk] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const answered = INTERVIEW_QUESTIONS.filter((q) => answers[q.id]);
  const current = INTERVIEW_QUESTIONS.find((q) => !answers[q.id]) ?? null;

  const history = useCallback(
    () =>
      INTERVIEW_QUESTIONS.filter((q) => answers[q.id]).map((q) => ({
        question: liveAsk[q.id] ?? q.ask,
        answer: answerLabel(q.id, answers),
      })),
    [answers, liveAsk],
  );

  const fetchAsk = useCallback(
    (q: InterviewQuestion) => {
      inFlight.current = q.id;
      setError(null);
      postOnboard<{ text: string }>(
        { mode: 'react', next: { intent: q.ask, options: q.options.map((o) => o.label) } },
        history(),
      )
        .then((j) => setLiveAsk((m) => ({ ...m, [q.id]: j.text })))
        .catch((e: Error) => setError(e.message))
        .finally(() => {
          inFlight.current = null;
        });
    },
    [history],
  );

  const fetchSummary = useCallback(() => {
    inFlight.current = 'summary';
    setError(null);
    postOnboard<{ lines: string[] }>({ mode: 'summary' }, history())
      .then((j) => setSummary(j.lines))
      .catch((e: Error) => setError(e.message))
      .finally(() => {
        inFlight.current = null;
      });
  }, [history]);

  const currentId = current?.id ?? null;
  const needsAsk = current !== null && !liveAsk[current.id];
  const needsSummary = current === null && summary === null;

  useEffect(() => {
    if (!hydrated || error || inFlight.current) return;
    if (current && needsAsk) fetchAsk(current);
    else if (needsSummary) fetchSummary();
    // Fetch once per question: `current` is identified by currentId.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, currentId, needsAsk, needsSummary, error]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [answered.length, summary]);

  useEffect(() => {
    if (hydrated && agentReady) router.replace(hasBond ? BOND_PATH : '/agent');
  }, [hydrated, agentReady, hasBond, router]);

  const { answer, completeInterview } = useAgentStore.getState();

  const submitText = () => {
    const text = input.trim();
    if (!text || !current) return;
    answer(current.id, { id: null, text });
    setInput('');
  };

  const retry = () => {
    setError(null);
    if (current) fetchAsk(current);
    else fetchSummary();
  };

  return (
    <div className="min-h-dvh bg-[#E8E8E8] flex flex-col">
      <header className="px-6 pt-6 pb-4 flex items-center gap-4 max-w-lg w-full mx-auto">
        <Link
          href="/home"
          aria-label="Back"
          className="w-10 h-10 bg-white rounded-xl flex items-center justify-center text-gray-400 hover:text-gray-600 shadow-sm transition-colors"
        >
          <ArrowLeft size={16} />
        </Link>
        <div className="flex-1">
          <h1 className="text-lg font-black text-gray-900 tracking-tight">Meet your agent</h1>
          <p className="text-[9px] font-bold text-gray-400 uppercase tracking-[0.25em]">It works for you. Only you.</p>
        </div>
        <div className="flex gap-1">
          {INTERVIEW_QUESTIONS.map((q) => (
            <div
              key={q.id}
              className={`w-1.5 h-1.5 rounded-full transition-colors ${
                answers[q.id] ? 'bg-black' : q.id === currentId ? 'bg-gray-400' : 'bg-gray-300'
              }`}
            />
          ))}
        </div>
      </header>

      <main className="flex-1 overflow-y-auto px-6 pb-56 space-y-4 max-w-lg w-full mx-auto">
        <AgentBubble>
          Hi — I’m about to become <span className="font-black">your</span> agent. A few quick questions so I
          can help you two keep the shared wallet fair.
        </AgentBubble>

        {answered.map((q) => (
          <div key={q.id} className="space-y-3">
            <AgentBubble>{liveAsk[q.id] ?? q.ask}</AgentBubble>
            <div className="flex justify-end">
              <div className="bg-gray-500 text-white rounded-3xl rounded-br-lg px-5 py-3 max-w-[85%]">
                <p className="text-sm font-bold">{answerLabel(q.id, answers)}</p>
              </div>
            </div>
          </div>
        ))}

        {current && liveAsk[current.id] ? (
          <AgentBubble key={current.id}>
            <TypingText id={`ask-${current.id}`} text={liveAsk[current.id]} />
          </AgentBubble>
        ) : null}

        {error ? (
          <div className="bg-white rounded-3xl rounded-bl-lg px-5 py-4 border border-red-200 max-w-[85%] space-y-2">
            <p className="text-[12px] text-red-500 font-bold break-words">{error}</p>
            <button
              onClick={retry}
              className="text-[10px] font-black uppercase tracking-widest text-gray-500 hover:text-black underline underline-offset-2"
            >
              Try again
            </button>
          </div>
        ) : (current && !liveAsk[current.id]) || (!current && !summary) ? (
          <ThinkingDot label={current ? 'Thinking…' : 'Writing down who you are…'} />
        ) : null}

        {!current && summary ? (
          <div className="animate-in fade-in zoom-in duration-500 bg-[#1A1A1A] rounded-[2rem] p-7 space-y-5 shadow-2xl">
            <div>
              <h3 className="text-base font-black text-white tracking-tight">Here’s how I’ll look out for you</h3>
              <p className="text-[9px] font-bold text-amber-500/60 uppercase tracking-widest mt-1">
                Your profile · visible only to you
              </p>
            </div>
            <ul className="space-y-3">
              {summary.map((line, i) => (
                <li key={i} className="flex items-start gap-2.5">
                  <Check size={13} className="text-amber-400/80 mt-0.5 shrink-0" />
                  <p className="text-[13px] text-gray-300 font-medium leading-relaxed">
                    <TypingText id={`sum-${i}`} text={line} />
                  </p>
                </li>
              ))}
            </ul>
            <button
              onClick={completeInterview}
              className="w-full bg-white text-black px-8 py-4 rounded-2xl text-xs font-black uppercase tracking-[0.2em] hover:bg-gray-100 transition-all active:scale-95"
            >
              That’s me — start
            </button>
          </div>
        ) : null}
        <div ref={endRef} />
      </main>

      {current && liveAsk[current.id] ? (
        <div className="fixed bottom-0 inset-x-0 bg-gradient-to-t from-[#E8E8E8] via-[#E8E8E8] to-transparent pt-10 pb-[calc(2rem+env(safe-area-inset-bottom))] px-6">
          <div className="max-w-lg mx-auto space-y-3">
            <div className="flex flex-wrap gap-2 justify-end">
              {current.options.map((o) => (
                <button
                  key={o.id}
                  onClick={() => answer(current.id, { id: o.id, text: o.label })}
                  className="px-4 py-2.5 bg-white border border-gray-200 rounded-2xl text-[13px] font-bold text-gray-800 hover:bg-black hover:text-white hover:border-black transition-all active:scale-95 shadow-sm"
                >
                  {o.label}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitText();
              }}
              className="bg-white rounded-full border border-gray-100 pl-5 pr-2 py-2 flex items-center gap-2"
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Or type your own answer…"
                className="flex-1 bg-transparent text-sm text-gray-800 font-medium placeholder:text-gray-300 outline-none"
              />
              <button
                type="submit"
                disabled={!input.trim()}
                aria-label="Send"
                className="w-10 h-10 bg-black rounded-full flex items-center justify-center text-white disabled:bg-gray-200 disabled:text-gray-400 shrink-0"
              >
                <ArrowUp size={16} />
              </button>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
