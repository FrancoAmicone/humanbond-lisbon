/**
 * Live personal-agent chat. The model answers as the human's agent and may
 * flag ONE concrete shared payment via `propose_spend`. That is only a draft:
 * the human approves it in the chat and the couple's vault contract decides
 * whether it executes instantly or waits for the partner's signature.
 */
import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/server/session';

const BASE_URL =
  process.env.ZG_ROUTER_CHAT_BASE_URL ?? process.env.ZG_ROUTER_BASE_URL ?? 'https://router-api.0g.ai/v1';
const MODEL = process.env.ZG_ROUTER_CHAT_MODEL ?? process.env.ZG_ROUTER_MODEL ?? 'zai-org/GLM-5-FP8';
type ChatBody = {
  profile: { name: string; income: string; budget: string; threshold: string; stress: string; fear: string };
  facts: string[];
  /** The human's active bond (at most one). */
  bonds: { id: string; partner: string; vaultBalanceUsdc: number }[];
  history: { role: 'user' | 'assistant'; text: string }[];
  userText: string;
};

type AgentAction = {
  type: 'propose_spend';
  label: string;
  recipient: string;
  amountUsdc: number;
  detail: string | null;
};

type ToolCall = {
  function: {
    name: string;
    arguments: string;
  };
};

const AGENT_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'propose_spend',
      description:
        'Draft a USDC payment from the couple\'s shared wallet for the human to approve. Use it for every concrete shared payment, however small. The agent never signs or executes.',
      strict: true,
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          label: {
            type: 'string',
            description: 'A short human-readable purchase label.',
          },
          recipient: {
            type: 'string',
            description: 'The recipient 0x-prefixed EVM address, exactly as the human gave it.',
          },
          amountUsdc: {
            type: 'number',
            description: 'The positive USDC amount to propose.',
          },
          detail: {
            type: ['string', 'null'],
            description: 'Optional venue, date, or payment context.',
          },
        },
        required: ['label', 'recipient', 'amountUsdc', 'detail'],
      },
    },
  },
] as const;

const MAX_TEXT = 2000;
const MAX_HISTORY = 40;

/** Shape + size check: the body is user input and goes straight into a paid model call. */
function parseChatBody(raw: unknown): ChatBody | null {
  const b = raw as Partial<ChatBody> | null;
  if (!b || typeof b !== 'object' || !b.profile || typeof b.userText !== 'string') return null;
  if (!Array.isArray(b.facts) || !Array.isArray(b.bonds) || !Array.isArray(b.history)) return null;
  if (b.userText.length === 0 || b.userText.length > MAX_TEXT || b.history.length > MAX_HISTORY) return null;
  return b as ChatBody;
}

function systemPrompt(b: ChatBody): string {
  const bond = b.bonds[0];
  const wallet = bond
    ? `${b.profile.name} shares a wallet with ${bond.partner}: ${bond.vaultBalanceUsdc.toFixed(2)} USDC in it right now.`
    : `${b.profile.name} has no active bond, so there is no shared wallet to pay from.`;
  return `You are ${b.profile.name}'s personal financial agent in HumanBond. You work for ${b.profile.name} only. Warm, brief, first person, no emojis. Answer the concrete message; never repeat a sentence you already used.

WHAT YOU KNOW ABOUT YOUR HUMAN:
- Monthly income: ${b.profile.income} · protected personal budget: ${b.profile.budget}
- Flag as big: ${b.profile.threshold} · big bills: ${b.profile.stress} · biggest fear: ${b.profile.fear}
${b.facts.map((f) => `- ${f}`).join('\n')}

HOW MONEY WORKS:
- ${wallet}
- Shared payments come ONLY from that wallet, in USDC on World Chain. You never sign or move money yourself.
- Small payments (up to 10 USDC, max 25 USDC per day shared by the couple) go out as soon as ${b.profile.name} approves. Anything bigger waits for ${bond?.partner ?? 'the partner'} to approve too.
- When the bond ends, the wallet is split 50/50 automatically.
- Personal spending stays private and never touches the shared wallet.

Answer in 1–3 short sentences. When ${b.profile.name} asks to pay for something SHARED and a wallet exists, call propose_spend. The recipient must be a 0x wallet address they gave you — never invent one; if they give a name instead, ask for the address before calling the tool. Never propose more than the wallet balance. Never call a tool for personal purchases or questions.`;
}

function actionFromToolCall(call: ToolCall): AgentAction {
  if (call.function.name !== 'propose_spend') throw new Error(`Unknown tool: ${call.function.name}`);
  const value: unknown = JSON.parse(call.function.arguments);
  const v = (value ?? {}) as Record<string, unknown>;
  if (
    typeof v.label !== 'string' ||
    typeof v.recipient !== 'string' ||
    typeof v.amountUsdc !== 'number' ||
    !(v.amountUsdc > 0) ||
    (typeof v.detail !== 'string' && v.detail !== null)
  ) {
    throw new Error('propose_spend returned invalid arguments');
  }
  return { type: 'propose_spend', label: v.label, recipient: v.recipient, amountUsdc: v.amountUsdc, detail: v.detail };
}

export async function POST(req: Request) {
  const auth = requireSession(req);
  if (auth instanceof Response) return auth;
  const apiKey = process.env.ZG_ROUTER_CHAT_API_KEY ?? process.env.ZG_ROUTER_API_KEY;
  if (!apiKey) return NextResponse.json({ error: 'The agent is not configured' }, { status: 503 });
  const body = parseChatBody(await req.json().catch(() => null));
  if (!body) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });

  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: MODEL,
      temperature: 0.5,
      messages: [
        { role: 'system', content: systemPrompt(body) },
        ...body.history.map((m) => ({ role: m.role, content: m.text })),
        { role: 'user', content: body.userText },
      ],
      tools: AGENT_TOOLS,
      tool_choice: 'auto',
    }),
  });
  if (!res.ok) return NextResponse.json({ error: `Model provider error (${res.status})` }, { status: 502 });

  const json = (await res.json()) as {
    choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] } }[];
  };
  const message = json.choices?.[0]?.message;
  if (!message) return NextResponse.json({ error: 'The model returned no message' }, { status: 502 });

  const content = (message.content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  const calls = message.tool_calls ?? [];
  if (calls.length > 1) return NextResponse.json({ error: 'The agent returned more than one payment' }, { status: 502 });

  let action: AgentAction | null = null;
  try {
    action = calls.length === 1 ? actionFromToolCall(calls[0]) : null;
  } catch {
    return NextResponse.json({ error: 'The agent drafted an invalid payment' }, { status: 502 });
  }
  if (!content && !action) return NextResponse.json({ error: 'The model returned an empty response' }, { status: 502 });

  const say = content || `Here is ${action!.label} — check it and approve if it looks right.`;
  return NextResponse.json({ say, action });
}
