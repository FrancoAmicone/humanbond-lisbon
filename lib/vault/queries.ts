/**
 * React Query keys + freshness policy for everything vault-related.
 *
 * One place, so a confirmed transaction can invalidate the balance, the spends
 * and the activity together instead of each screen remembering which refetches
 * to call (and calling them before the tx was even mined).
 */
import type { QueryClient } from '@tanstack/react-query';

export const vaultQueryKeys = {
  vault: (bondId: `0x${string}` | null) => ['bondVault', bondId] as const,
  spends: (bondId: `0x${string}` | null) => ['vaultSpends', bondId] as const,
  transfers: (vaultAddress: `0x${string}` | null) => ['vaultTransfers', vaultAddress] as const,
};

/**
 * Background freshness: the partner can move money from their phone at any time,
 * so these screens must catch up on their own. Polling pauses while the page is
 * hidden (refetchIntervalInBackground defaults to false) and catches up on focus.
 */
export const vaultPollingOptions = {
  refetchInterval: 15_000,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
} as const;

/**
 * Invalidates every vault query (all bonds — there is at most one live one).
 *
 * The explorer behind the activity list indexes a few seconds behind the chain,
 * so transfers get two late follow-ups; chain reads are already fresh at receipt time.
 */
export function invalidateVaultQueries(queryClient: QueryClient): Promise<void> {
  const transfers = () => queryClient.invalidateQueries({ queryKey: ['vaultTransfers'] });
  setTimeout(() => void transfers(), 4_000);
  setTimeout(() => void transfers(), 12_000);
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ['bondVault'] }),
    queryClient.invalidateQueries({ queryKey: ['vaultSpends'] }),
    transfers(),
  ]).then(() => undefined);
}
