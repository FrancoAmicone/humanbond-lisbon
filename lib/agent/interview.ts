/**
 * The agent-creation interview: a fixed question structure. The agent's
 * phrasing of each question comes live from /api/agent/onboard.
 */
export type InterviewAnswerOption = { id: string; label: string };

export type InterviewQuestion = {
  id: string;
  ask: string;
  options: InterviewAnswerOption[];
};

/** An answer: either a picked option (id set) or free text (id null). */
export type InterviewAnswer = { id: string | null; text: string };

/** Picking this option means "call me by my World username". */
export const WORLD_USERNAME_OPTION = 'world';

export const INTERVIEW_QUESTIONS: InterviewQuestion[] = [
  {
    id: 'name',
    ask: 'First things first — what should I call you?',
    options: [{ id: WORLD_USERNAME_OPTION, label: 'Use my World username' }],
  },
  {
    id: 'job',
    ask: 'What does your work life look like right now?',
    options: [
      { id: 'employed', label: 'Employed' },
      { id: 'self', label: 'Self-employed' },
      { id: 'between', label: 'Between jobs' },
    ],
  },
  {
    id: 'income',
    ask: 'Roughly, what lands in your account each month?',
    options: [
      { id: 'lt2k', label: 'Under 2,000 USDC' },
      { id: '2k4k', label: '2,000–4,000 USDC' },
      { id: 'gt4k', label: '4,000+ USDC' },
    ],
  },
  {
    id: 'budget',
    ask: 'How much personal spending per month should stay untouched by shared plans?',
    options: [
      { id: 'b200', label: '200 USDC' },
      { id: 'b500', label: '500 USDC' },
      { id: 'b1000', label: '1,000 USDC' },
    ],
  },
  {
    id: 'stress',
    ask: 'A big unexpected bill arrives. Honestly — what happens inside you?',
    options: [
      { id: 'calm', label: 'I stay calm' },
      { id: 'stress', label: 'Stress, instantly' },
      { id: 'avoid', label: 'I avoid looking at it' },
    ],
  },
  {
    id: 'fear',
    ask: 'And your biggest money fear?',
    options: [
      { id: 'emergency', label: 'No emergency buffer' },
      { id: 'debt', label: 'Debt' },
      { id: 'conflict', label: 'Fighting about money' },
    ],
  },
  {
    id: 'threshold',
    ask: 'Last one: above which amount should I flag a shared spend as big?',
    options: [
      { id: 't50', label: 'Everything over 50 USDC' },
      { id: 't200', label: 'Over 200 USDC' },
      { id: 'unusual', label: 'Only unusual things' },
    ],
  },
];

/** What the human answered, in words — the picked option's label, or their own text. */
export function answerLabel(questionId: string, answers: Record<string, InterviewAnswer>): string {
  const answer = answers[questionId];
  if (!answer) return '—';
  if (!answer.id) return answer.text;
  const question = INTERVIEW_QUESTIONS.find((q) => q.id === questionId);
  return question?.options.find((o) => o.id === answer.id)?.label ?? answer.text;
}
