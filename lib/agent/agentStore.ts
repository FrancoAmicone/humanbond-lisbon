/**
 * Personal-agent state: the interview, the second brain, the chat, and the
 * mirror of the couple's bond (written by useBondSync — the chain in live, the
 * vault simulation in mock).
 *
 * The agent never moves money. A `propose_spend` from the model becomes
 * `pendingAgentSpend`, a draft the human approves on the agent page; only that
 * approval sends the real `proposeSpend` transaction.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { USE_MOCKS } from '@/lib/config';
import { answerLabel, type InterviewAnswer } from '@/lib/agent/interview';

/** A fact in your second brain, added by you. */
export type BrainFact = { id: string; text: string };

export type Bond = {
  id: string;
  partner: string;
  status: 'active' | 'dissolved';
};

/** An open dissolution request — mock mode only; live reads it from the chain.
 *  Mirrors `HumanBond.dissolutionRequests`: started by ONE partner alone (the
 *  other has no veto), cancellable only by the requester inside the delay. */
export type Dissolution = {
  requester: 'you' | 'partner';
  /** Epoch ms. The mock panel back-dates this to walk the timer without waiting. */
  requestedAt: number;
};

/** `dissolutionDelay()` on mainnet = 3 days between requesting and executing. */
export const DISSOLUTION_DELAY_MS = 3 * 24 * 60 * 60 * 1000;

export type ChatMessage = {
  id: string;
  role: 'agent' | 'user';
  text: string;
  /** Types out on screen. Cleared on persist, so history renders instantly. */
  typed?: boolean;
};

/** A shared spend the model drafted. Nothing is sent until the human approves it. */
export type AgentSpendDraft = {
  label: string;
  recipient: string;
  amountUsdc: number;
  detail: string | null;
};

type ChatReply = {
  say: string;
  action: ({ type: 'propose_spend' } & AgentSpendDraft) | { type: 'cancel_spend' } | null;
  error?: string;
};

const HISTORY_SENT_TO_MODEL = 10;

const message = (role: ChatMessage['role'], text: string): ChatMessage => ({
  id: crypto.randomUUID(),
  role,
  text,
  typed: role === 'agent',
});

type AgentState = {
  answers: Record<string, InterviewAnswer>;
  agentReady: boolean;
  customFacts: BrainFact[];

  bonds: Bond[];
  vaultBalances: Record<string, number>;
  bondEnsLabel: string | null;
  dissolutions: Record<string, Dissolution>;

  messages: ChatMessage[];
  /** True while the model is answering. Not persisted. */
  thinking: boolean;
  pendingAgentSpend: AgentSpendDraft | null;

  answer: (questionId: string, answer: InterviewAnswer) => void;
  completeInterview: () => void;
  addFact: (text: string) => void;
  removeFact: (id: string) => void;
  setBondEnsLabel: (label: string) => void;
  requestDissolution: (bondId: string, by?: Dissolution['requester']) => void;
  cancelDissolution: (bondId: string) => void;
  executeDissolution: (bondId: string) => void;
  /** Free text to the model. `humanName` is what the agent calls you. */
  sendToAgent: (userText: string, humanName: string) => Promise<void>;
  agentSays: (text: string) => void;
  clearPendingAgentSpend: () => void;
};

type PersistedAgent = Pick<
  AgentState,
  'answers' | 'agentReady' | 'customFacts' | 'bonds' | 'vaultBalances' | 'bondEnsLabel' | 'dissolutions' | 'messages' | 'pendingAgentSpend'
>;

const withoutKey = <T>(record: Record<string, T>, key: string): Record<string, T> => {
  const next = { ...record };
  delete next[key];
  return next;
};

export const useAgentStore = create<AgentState>()(
  persist(
    (set, get) => ({
      answers: {},
      agentReady: false,
      customFacts: [],
      bonds: [],
      vaultBalances: {},
      bondEnsLabel: null,
      dissolutions: {},
      messages: [],
      thinking: false,
      pendingAgentSpend: null,

      answer: (questionId, answer) => set((s) => ({ answers: { ...s.answers, [questionId]: answer } })),

      completeInterview: () =>
        set({
          agentReady: true,
          messages: [
            message(
              'agent',
              'Hi — I’m your agent. Tell me about a shared expense and I’ll draft a payment from your shared wallet. Nothing is sent until you approve it.',
            ),
          ],
        }),

      addFact: (text) => set((s) => ({ customFacts: [...s.customFacts, { id: crypto.randomUUID(), text }] })),

      removeFact: (id) => set((s) => ({ customFacts: s.customFacts.filter((f) => f.id !== id) })),

      setBondEnsLabel: (label) => set({ bondEnsLabel: label }),

      requestDissolution: (bondId, by = 'you') =>
        set((s) => {
          if (s.dissolutions[bondId]) throw new Error(`dissolution already open on ${bondId}`);
          return { dissolutions: { ...s.dissolutions, [bondId]: { requester: by, requestedAt: Date.now() } } };
        }),

      cancelDissolution: (bondId) =>
        set((s) => {
          const open = s.dissolutions[bondId];
          if (!open) throw new Error(`no dissolution request on ${bondId}`);
          // Contract truth: the partner has no cancel, and the window shuts the
          // moment the delay elapses. Offering it here would only revert.
          if (open.requester !== 'you') throw new Error(`only the requester can cancel ${bondId}`);
          if (Date.now() - open.requestedAt >= DISSOLUTION_DELAY_MS) throw new Error(`cancel window closed on ${bondId}`);
          return { dissolutions: withoutKey(s.dissolutions, bondId) };
        }),

      executeDissolution: (bondId) =>
        set((s) => {
          const open = s.dissolutions[bondId];
          if (!open) throw new Error(`no dissolution request on ${bondId}`);
          if (Date.now() - open.requestedAt < DISSOLUTION_DELAY_MS) throw new Error(`dissolution delay not met on ${bondId}`);
          return {
            dissolutions: withoutKey(s.dissolutions, bondId),
            vaultBalances: { ...s.vaultBalances, [bondId]: 0 },
            bonds: s.bonds.map((b) => (b.id === bondId ? { ...b, status: 'dissolved' as const } : b)),
          };
        }),

      sendToAgent: async (userText, humanName) => {
        const s = get();
        set({ messages: [...s.messages, message('user', userText)], thinking: true });
        const activeBonds = s.bonds.filter((b) => b.status === 'active');
        try {
          const res = await fetch('/api/agent/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              profile: {
                name: humanName,
                income: answerLabel('income', s.answers),
                budget: answerLabel('budget', s.answers),
                threshold: answerLabel('threshold', s.answers),
                stress: answerLabel('stress', s.answers),
                fear: answerLabel('fear', s.answers),
              },
              facts: s.customFacts.map((f) => f.text),
              bonds: activeBonds.map((b) => ({
                id: b.id,
                partner: b.partner,
                type: 'couple',
                isDefault: true,
                vaultBalanceUsdc: s.vaultBalances[b.id] ?? 0,
              })),
              history: s.messages
                .slice(-HISTORY_SENT_TO_MODEL)
                .map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', text: m.text })),
              userText,
            }),
          });
          const reply = (await res.json()) as ChatReply;
          if (!res.ok) throw new Error(reply.error ?? `chat API ${res.status}`);
          const draft = reply.action?.type === 'propose_spend' ? reply.action : null;
          set((st) => ({
            thinking: false,
            messages: [...st.messages, message('agent', reply.say)],
            pendingAgentSpend: draft
              ? { label: draft.label, recipient: draft.recipient, amountUsdc: draft.amountUsdc, detail: draft.detail }
              : st.pendingAgentSpend,
          }));
        } catch (e) {
          const reason = e instanceof Error ? e.message : 'unknown error';
          set((st) => ({
            thinking: false,
            messages: [...st.messages, message('agent', `Something broke on my side: ${reason}`)],
          }));
        }
      },

      agentSays: (text) => set((s) => ({ messages: [...s.messages, message('agent', text)] })),

      clearPendingAgentSpend: () => set({ pendingAgentSpend: null }),
    }),
    {
      // Mode-scoped keys: the live app must never rehydrate playground data.
      name: USE_MOCKS ? 'humanbond-agent-dummy-v2' : 'humanbond-agent-live-v1',
      // v0 carried the scripted demo (payments, heirs, investments, staged
      // messages without text). Only the human's own answers and facts survive.
      version: 1,
      migrate: (persisted): PersistedAgent => {
        const old = (persisted ?? {}) as Partial<PersistedAgent>;
        return {
          answers: old.answers ?? {},
          agentReady: old.agentReady ?? false,
          customFacts: (old.customFacts ?? []).map((f) => ({ id: f.id, text: f.text })),
          bonds: [],
          vaultBalances: {},
          bondEnsLabel: null,
          dissolutions: {},
          messages: [],
          pendingAgentSpend: null,
        };
      },
      partialize: (s): PersistedAgent => ({
        answers: s.answers,
        agentReady: s.agentReady,
        customFacts: s.customFacts,
        bonds: s.bonds,
        vaultBalances: s.vaultBalances,
        bondEnsLabel: s.bondEnsLabel,
        dissolutions: s.dissolutions,
        messages: s.messages.map((m) => (m.typed ? { ...m, typed: false } : m)),
        pendingAgentSpend: s.pendingAgentSpend,
      }),
    },
  ),
);
