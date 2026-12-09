'use client';

import { memo, useEffect, useState } from 'react';
import type { ChatMessage } from '@/lib/agent/agentStore';

const TYPE_INTERVAL_MS = 18;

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

/** One chat bubble. Memoized: the list re-renders on every new message. */
export const AgentMessage = memo(function AgentMessage({ message }: { message: ChatMessage }) {
  if (message.role === 'user') {
    return (
      <div className="flex justify-end animate-in fade-in slide-in-from-bottom-2 duration-300">
        <div className="bg-gray-500 text-white rounded-3xl rounded-br-lg px-5 py-3 max-w-[85%]">
          <p className="text-sm font-bold">{message.text}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="animate-in fade-in slide-in-from-bottom-2 duration-300">
      <div className="bg-white rounded-3xl rounded-bl-lg px-5 py-3.5 border border-gray-100 max-w-[85%]">
        <p className="text-sm text-gray-800 font-medium leading-relaxed">
          {message.typed ? <TypingText id={message.id} text={message.text} /> : message.text}
        </p>
      </div>
    </div>
  );
});

export function ThinkingBubble() {
  return (
    <div className="animate-in fade-in duration-300">
      <div className="bg-white rounded-3xl rounded-bl-lg px-5 py-4 border border-gray-100 inline-flex items-center gap-1.5">
        <span className="w-1.5 h-1.5 rounded-full bg-gray-300 animate-bounce [animation-delay:0ms]" />
        <span className="w-1.5 h-1.5 rounded-full bg-gray-300 animate-bounce [animation-delay:150ms]" />
        <span className="w-1.5 h-1.5 rounded-full bg-gray-300 animate-bounce [animation-delay:300ms]" />
      </div>
    </div>
  );
}
