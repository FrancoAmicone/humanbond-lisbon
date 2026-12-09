/**
 * React Query keys + freshness policy for every bond read (the vault has its own,
 * lib/vault/queries.ts).
 *
 * One place, so a confirmed propose/accept/dissolution invalidates the dashboard,
 * the proposals, the bond view and the NFTs together instead of each screen
 * remembering which refetches to call.
 */
import type { QueryClient } from '@tanstack/react-query';

type Address = string | null | undefined;

export const marriageQueryKeys = {
  dashboard: (address: Address) => ['userDashboard', address] as const,
  proposals: (address: Address) => ['proposals', address] as const,
  bondDetails: (address: Address, partner: Address) => ['bondDetails', address, partner] as const,
  cooldown: (address: Address) => ['cooldownStatus', address] as const,
  activeBondCount: () => ['activeBondCount'] as const,
  bondNFTs: (address: Address) => ['bondNFTs', address] as const,
  milestoneNFTs: (address: Address) => ['milestoneNFTs', address] as const,
};

/** The first segment of every key above. */
const MARRIAGE_QUERY_ROOTS: ReadonlySet<unknown> = new Set([
  'userDashboard',
  'proposals',
  'bondDetails',
  'cooldownStatus',
  'activeBondCount',
  'bondNFTs',
  'milestoneNFTs',
]);

/**
 * For the reads that decide which screen the user belongs on (dashboard,
 * proposals, bond view): the partner acts from their own phone, so coming back
 * to the app must show it. The app-wide default is off (MiniKit popups blur the
 * webview), and a focus refetch only fires once the data is past its staleTime.
 */
export const marriageFocusRefetch = { refetchOnWindowFocus: true } as const;

/** Invalidates every bond read; resolves once the active ones have refetched. */
export function invalidateMarriageQueries(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ predicate: (q) => MARRIAGE_QUERY_ROOTS.has(q.queryKey[0]) });
}
