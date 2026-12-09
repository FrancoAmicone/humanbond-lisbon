'use client';

/**
 * Mirrors the couple's one bond into the agent store — the same way in both
 * modes, so every page reads the same partner name, ENS label and balance.
 *
 * The source is `useBondVault`: the chain in live, the vault simulation in
 * mock. The partner's name is their World username (a demo persona in mock,
 * where usernames do not resolve). Nothing is seeded; a bond without a created
 * wallet is not mirrored.
 */
import { useEffect } from 'react';
import { USE_MOCKS } from '@/lib/config';
import { useMarriage } from '@/lib/marriage/context';
import { useBondVault } from '@/lib/hooks/useBondVault';
import { useWorldProfile } from '@/lib/worldcoin/useWorldProfile';
import { useAgentStore } from '@/lib/agent/agentStore';
import { BOND_ID } from '@/lib/agent/bondRoute';
import { MOCK_USERNAMES } from '@/lib/mocks/personas';

const capitalize = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/** Returns the bond's vault and the partner's World username for direct reads. */
export function useBondSync() {
  const { dashboard, marriageView } = useMarriage();
  const { vault } = useBondVault(
    (marriageView?.partnerA ?? null) as `0x${string}` | null,
    (marriageView?.partnerB ?? null) as `0x${string}` | null,
    (marriageView?.bondId ?? null) as `0x${string}` | null,
  );
  const { profile } = useWorldProfile(dashboard?.partner ?? null);
  const partnerUsername = USE_MOCKS ? MOCK_USERNAMES.partner : profile.username;

  const hasVault = vault !== undefined && vault !== null;
  const isCreated = vault?.isCreated ?? false;
  const balanceUsdc = vault ? Number(vault.balance) / 1e6 : 0;
  const ensLabel = vault?.ensLabel ?? null;

  useEffect(() => {
    if (!hasVault) return;
    const s = useAgentStore.getState();
    // No wallet for the current bond (e.g. re-bonded, not created yet): drop any
    // label left over from a previous bond so nothing offers it as payable.
    if (!isCreated) {
      if (s.bondEnsLabel !== null) useAgentStore.setState({ bondEnsLabel: null });
      return;
    }
    // A dissolved bond has no vault left to mirror (mock: the sim would hand
    // the settled money straight back).
    const current = s.bonds[0];
    if (current?.status === 'dissolved') return;

    const partner = capitalize(partnerUsername ?? 'partner');
    // Idempotence guard: this hook mounts on several pages at once and re-runs
    // on every balance refetch. Only write when something real changed.
    const unchanged =
      s.bonds.length === 1 &&
      current?.id === BOND_ID &&
      current.partner === partner &&
      (s.vaultBalances[BOND_ID] ?? 0) === balanceUsdc &&
      s.bondEnsLabel === ensLabel;
    if (unchanged) return;

    useAgentStore.setState({
      bonds: [{ id: BOND_ID, partner, status: 'active' }],
      vaultBalances: { [BOND_ID]: balanceUsdc },
      bondEnsLabel: ensLabel,
    });
  }, [hasVault, isCreated, balanceUsdc, ensLabel, partnerUsername]);

  return { vault: vault ?? null, partnerUsername };
}
