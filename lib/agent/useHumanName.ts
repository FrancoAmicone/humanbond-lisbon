'use client';

/**
 * What the agent calls you: the name you typed in the interview, otherwise
 * your World username (a demo persona in mock, where usernames do not resolve).
 */
import { USE_MOCKS } from '@/lib/config';
import { useMarriage } from '@/lib/marriage/context';
import { useWorldProfile } from '@/lib/worldcoin/useWorldProfile';
import { useAgentStore } from '@/lib/agent/agentStore';
import { WORLD_USERNAME_OPTION } from '@/lib/agent/interview';
import { MOCK_USERNAMES } from '@/lib/mocks/personas';

export function useHumanName(): string {
  const { address } = useMarriage();
  const { profile } = useWorldProfile(address ?? null);
  const typedName = useAgentStore((s) =>
    s.answers.name && s.answers.name.id !== WORLD_USERNAME_OPTION ? s.answers.name.text : null,
  );
  const username = USE_MOCKS ? MOCK_USERNAMES.self : profile.username;
  return typedName ?? username ?? 'you';
}
