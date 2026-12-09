/**
 * The couple's shared wallet: balance, send/receive, payments waiting on a
 * signature, activity, the vault's real rules, and — last — ending the bond.
 * Every number here is chain truth (or the mock vault simulation).
 */
'use client';

import Link from 'next/link';
import { formatUnits } from 'viem';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ArrowDownToLine, MessageCircle, Send } from 'lucide-react';
import { formatMoney, formatUsdc } from '@/lib/vault/usdc';
import { VAULT_RULES } from '@/lib/contracts/vault';
import { ENS_PARENT } from '@/lib/contracts/registrar';
import { USE_MOCKS } from '@/lib/config';
import { META } from '@/lib/design';
import { useAgentStore } from '@/lib/agent/agentStore';
import { useAgentHydrated } from '@/lib/agent/useAgentHydrated';
import { useBondSync } from '@/lib/agent/useBondSync';
import { BOND_ID } from '@/lib/agent/bondRoute';
import { useRouteGuard } from '@/lib/hooks/useLiveStage';
import { useMarriage } from '@/lib/marriage/context';
import { useVaultActions } from '@/lib/hooks/useVaultActions';
import { useVaultSpends } from '@/lib/hooks/useVaultSpends';
import { useDissolution } from '@/lib/hooks/useDissolution';
import { useMockVaultStore } from '@/lib/mocks/vaultStore';
import { SendFundsForm } from '@/app/components/vault/SendFundsForm';
import { PendingMoney } from '@/app/components/bond/PendingMoney';
import { ReceiveDialog } from '@/app/components/bond/ReceiveDialog';
import { VaultActivity } from '@/app/components/bond/VaultActivity';
import { DissolveBond } from '@/app/components/bond/DissolveBond';
import { BondDissolutionOverlay } from '@/app/components/marriage/BondDissolutionOverlay';
import { StageLoading } from '@/app/components/StageLoading';

type Ceremony = 'off' | 'confirming' | 'done';

export default function BondWalletPage() {
  const router = useRouter();
  useRouteGuard('/bond');
  const hydrated = useAgentHydrated();
  const { vault, partnerUsername } = useBondSync();
  const { dashboard, marriageView, address: myWallet } = useMarriage();
  const bondId = (marriageView?.bondId ?? null) as `0x${string}` | null;
  const partnerA = (marriageView?.partnerA ?? null) as `0x${string}` | null;
  const partnerB = (marriageView?.partnerB ?? null) as `0x${string}` | null;
  const partnerName = partnerUsername ?? 'your partner';

  const bondStatus = useAgentStore((s) => s.bonds.find((b) => b.id === BOND_ID)?.status ?? null);
  const balance = useAgentStore((s) => s.vaultBalances[BOND_ID] ?? 0);
  const mockActingAs = useMockVaultStore((s) => s.actingAs);
  const viewer = USE_MOCKS ? mockActingAs : myWallet;

  const { propose, proposeSpend, resetPropose, approveSpend, cancelSpend, spendAction } = useVaultActions({
    bondId,
    partnerA,
    partnerB,
    partner: (dashboard?.partner ?? null) as `0x${string}` | null,
  });
  const { spends } = useVaultSpends(bondId, partnerA, partnerB);
  const dissolutionTx = useDissolution(BOND_ID);

  const [sendOpen, setSendOpen] = useState(false);
  const [receiveOpen, setReceiveOpen] = useState(false);
  // Claimed BEFORE the dissolution lands: the bond flips to 'dissolved' and the
  // redirect below would otherwise unmount the goodbye.
  const [ceremony, setCeremony] = useState<Ceremony>('off');

  useEffect(() => {
    if (hydrated && bondStatus === 'dissolved' && ceremony === 'off') router.replace('/home');
  }, [hydrated, bondStatus, ceremony, router]);

  if (!hydrated) return <StageLoading />;

  const ensLabel = vault?.ensLabel ?? null;
  const canSend = vault?.isCreated === true;

  const executeDissolution = async () => {
    setCeremony('confirming');
    const ok = await dissolutionTx.execute();
    setCeremony(ok ? 'done' : 'off');
    return ok;
  };

  const rules = [
    {
      k: 'No approval needed',
      v: `Under ${formatUsdc(vault?.smallSpendThreshold ?? VAULT_RULES.SMALL_SPEND_THRESHOLD, 0)} USDC`,
    },
    { k: 'Shared instant budget', v: `${formatUsdc(vault?.dailyFreeLimit ?? VAULT_RULES.DAILY_FREE_LIMIT, 0)} USDC / 24h` },
    { k: `${partnerName} co-signs`, v: 'Above that, both approve' },
    { k: 'If the bond ends', v: '50/50 split, automatic' },
  ];

  return (
    <div className="min-h-dvh bg-[#E8E8E8] flex flex-col">
      <header className="px-6 pt-4 pb-4 max-w-lg w-full mx-auto">
        <h1 className="text-2xl font-anton text-black tracking-wide truncate">
          {ensLabel ? (
            <>
              {ensLabel.toUpperCase()}
              <span className="text-sm text-gray-400">.{ENS_PARENT.toUpperCase()}</span>
            </>
          ) : (
            `YOU & ${partnerName.toUpperCase()}`
          )}
        </h1>
      </header>

      <main className="flex-1 overflow-y-auto px-6 pb-24 space-y-8 max-w-lg w-full mx-auto">
        <section className="bg-[#1A1A1A] rounded-[2rem] p-6">
          <p className={META}>Shared wallet</p>
          <p className="text-4xl font-anton text-white tracking-wide mt-1">
            {formatMoney(balance)}
            <span className="text-gray-500 ml-2">USDC</span>
          </p>
          {vault ? (
            <p className={`${META} mt-1`}>{formatUsdc(vault.remainingFreeAllowance)} USDC instant budget left today</p>
          ) : null}
          {vault && vault.foreignAssets.length > 0 ? (
            // Tokens the module cannot move or split — shown so they never look lost.
            <p className="mt-2 text-[11px] font-medium text-amber-300">
              Also holds {vault.foreignAssets.map((a) => `${formatUnits(a.balance, a.decimals)} ${a.symbol}`).join(', ')} —
              not managed by the app and not part of the 50/50 split.
            </p>
          ) : null}
          <div className="mt-4 flex gap-2">
            {canSend ? (
              <button
                onClick={() => setSendOpen(true)}
                className="flex-1 py-3.5 rounded-xl bg-white text-black text-[11px] font-black uppercase tracking-[0.15em] flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
              >
                <Send size={14} />
                Send
              </button>
            ) : null}
            <button
              onClick={() => setReceiveOpen(true)}
              className="flex-1 py-3.5 rounded-xl bg-white/10 text-white text-[11px] font-black uppercase tracking-[0.15em] flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
            >
              <ArrowDownToLine size={14} />
              Receive
            </button>
          </div>
        </section>

        <ReceiveDialog
          open={receiveOpen}
          onOpenChange={setReceiveOpen}
          ensLabel={ensLabel}
          address={vault?.address ?? null}
        />
        {canSend && vault ? (
          <SendFundsForm
            open={sendOpen}
            onOpenChange={setSendOpen}
            vault={vault}
            partnerName={partnerName}
            txState={propose.state}
            txPhase={propose.phase}
            error={propose.error}
            txError={propose.txError}
            onSend={proposeSpend}
            onReset={resetPropose}
          />
        ) : null}

        <PendingMoney
          spends={spends}
          viewer={viewer}
          partnerName={partnerName}
          spendAction={spendAction}
          onApprove={(id) => void approveSpend(id)}
          onCancel={(id) => void cancelSpend(id)}
        />

        <VaultActivity address={vault?.address ?? null} />

        <section className="space-y-3">
          <h2 className="text-2xl font-anton text-black tracking-wide">RULES</h2>
          <div className="bg-white rounded-2xl divide-y divide-gray-100">
            {rules.map((row) => (
              <div key={row.k} className="px-5 py-3.5 flex items-center justify-between gap-4">
                <p className="font-anton text-[11px] text-gray-700 uppercase tracking-wide">{row.v}</p>
                <p className={`${META} shrink-0 text-right`}>{row.k}</p>
              </div>
            ))}
          </div>
          <Link
            href={`/marriage/gallery?bond=${BOND_ID}`}
            className={`block ${META} hover:text-gray-700 transition-colors`}
          >
            Your bond certificate & anniversaries →
          </Link>
        </section>

        <DissolveBond
          partner={partnerName}
          balance={balance}
          dissolution={dissolutionTx.dissolution}
          delayMs={dissolutionTx.delayMs}
          busy={dissolutionTx.state === 'sending'}
          error={dissolutionTx.error}
          onRequest={dissolutionTx.request}
          onCancel={dissolutionTx.cancel}
          onExecute={executeDissolution}
        />
      </main>

      <Link
        href="/agent"
        className={`fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom))] ${USE_MOCKS ? 'right-20' : 'right-5'} z-40 flex items-center gap-2 bg-[#1A1A1A] text-white pl-3.5 pr-4 py-2.5 rounded-full shadow-[0_10px_30px_rgba(0,0,0,0.25)] active:scale-95 transition-all`}
      >
        <MessageCircle size={14} />
        <span className="text-[11px] font-bold">Your agent</span>
      </Link>

      {ceremony !== 'off' ? (
        <BondDissolutionOverlay
          isReady={ceremony === 'done'}
          partnerName={partnerName}
          onComplete={() => router.replace('/home')}
        />
      ) : null}
    </div>
  );
}
